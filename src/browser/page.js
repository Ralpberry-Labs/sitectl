// High-level page automation over CDP: navigation, waiting, real mouse/keyboard input,
// accessibility-style snapshots with stable element refs, in-page fetch with cookies,
// screenshots and network capture. Named sessions map to tabs across CLI invocations.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { CDP } from './cdp.js';
import { resolveEndpoint } from './chrome.js';
import { BrowserError, TimeoutError } from '../core/errors.js';
import { paths } from '../core/paths.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadSessions() { try { return JSON.parse(readFileSync(paths.sessions, 'utf8')); } catch { return {}; } }
function saveSessions(s) { mkdirSync(dirname(paths.sessions), { recursive: true }); writeFileSync(paths.sessions, JSON.stringify(s, null, 2)); }

export class Browser {
  static async connect(opts = {}) {
    const ep = await resolveEndpoint(opts);
    const cdp = await CDP.connect(ep.wsUrl);
    return new Browser(cdp, ep);
  }
  constructor(cdp, endpoint) { this.cdp = cdp; this.endpoint = endpoint; this.pages = new Set(); }

  async targets() {
    const { targetInfos } = await this.cdp.send('Target.getTargets');
    return targetInfos.filter((t) => t.type === 'page');
  }

  /** Open (or reuse) the tab bound to a session name. */
  async page(session = null) {
    const sessions = loadSessions();
    let targetId = session ? sessions[session] : null;
    if (targetId && !(await this.targets()).some((t) => t.targetId === targetId)) targetId = null;
    let owned = false;
    if (!targetId) {
      ({ targetId } = await this.cdp.send('Target.createTarget', { url: 'about:blank', background: true }));
      owned = !session;
      if (session) { sessions[session] = targetId; saveSessions(sessions); }
    }
    const { sessionId } = await this.cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(this, targetId, sessionId, { owned, session });
    await page.init();
    this.pages.add(page);
    return page;
  }

  async closeSession(session) {
    const sessions = loadSessions();
    const targetId = sessions[session];
    if (!targetId) return false;
    await this.cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    delete sessions[session];
    saveSessions(sessions);
    return true;
  }

  listSessions() { return loadSessions(); }

  async close() {
    for (const p of this.pages) if (p.owned) await p.close().catch(() => {});
    this.cdp.close();
  }
}

export class Page {
  constructor(browser, targetId, sessionId, { owned, session }) {
    this.browser = browser;
    this.cdp = browser.cdp;
    this.targetId = targetId;
    this.sessionId = sessionId;
    this.owned = owned;
    this.session = session;
    this.timeoutMs = Number(process.env.SITECTL_BROWSER_TIMEOUT || 30) * 1000;
  }

  send(method, params, opts) { return this.cdp.send(method, params, { sessionId: this.sessionId, timeoutMs: this.timeoutMs, ...opts }); }
  onEvent(fn) { return this.cdp.on((m) => { if (m.sessionId === this.sessionId) fn(m); }); }

  async init() {
    await Promise.all([this.send('Page.enable'), this.send('Runtime.enable')]);
    // Soften the most common headless fingerprints.
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(navigator,'webdriver',{get:()=>undefined});" }).catch(() => {});
  }

  async goto(url, { waitUntil = 'load', timeoutMs = this.timeoutMs } = {}) {
    if (!/^(https?|file|about|data):/i.test(url)) url = `https://${url}`;
    const loaded = this.cdp.waitFor((m) => m.sessionId === this.sessionId && m.method === (waitUntil === 'domcontentloaded' ? 'Page.domContentEventFired' : 'Page.loadEventFired'), { timeoutMs })
      .catch(() => null); // fall back to readyState polling below
    const res = await this.send('Page.navigate', { url });
    if (res.errorText) throw new BrowserError(`Navigation failed: ${res.errorText} (${url})`);
    await loaded;
    await this.waitForFunction(`document.readyState === 'complete' || document.readyState === 'interactive'`, { timeoutMs: 5000 }).catch(() => {});
    return this.url();
  }

  async evaluate(expression, { awaitPromise = true, returnByValue = true } = {}) {
    const src = typeof expression === 'function' ? `(${expression})()` : String(expression);
    const r = await this.send('Runtime.evaluate', { expression: src, awaitPromise, returnByValue, userGesture: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new BrowserError(`Page script error: ${d.exception?.description?.split('\n')[0] || d.text}`);
    }
    return r.result?.value;
  }

  /** Call a function in the page with JSON-serialisable args. */
  call(fn, ...args) {
    return this.evaluate(`(${fn})(...${JSON.stringify(args)})`);
  }

  async waitForFunction(expr, { timeoutMs = this.timeoutMs, intervalMs = 100 } = {}) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const v = await this.evaluate(expr).catch(() => false);
      if (v) return v;
      if (Date.now() > deadline) throw new TimeoutError(`Timed out after ${timeoutMs} ms waiting for: ${expr.slice(0, 120)}`);
      await sleep(intervalMs);
    }
  }

  async waitFor(selector, { timeout, text } = {}) {
    const ms = timeout ?? this.timeoutMs;
    if (text) return this.waitForFunction(`document.body && document.body.innerText.includes(${JSON.stringify(text)})`, { timeoutMs: ms });
    if (/^\d+$/.test(String(selector))) { await sleep(Number(selector)); return true; }
    return this.waitForFunction(`!!document.querySelector(${JSON.stringify(resolveSelector(selector))})`, { timeoutMs: ms });
  }

  url() { return this.evaluate('location.href'); }
  title() { return this.evaluate('document.title'); }
  content() { return this.evaluate('document.documentElement.outerHTML'); }
  text() { return this.evaluate('document.body ? document.body.innerText : ""'); }

  async box(selector) {
    const sel = resolveSelector(selector);
    const b = await this.call((s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    }, sel);
    if (!b) throw new BrowserError(`No element matches ${selector}`, { hint: 'Run `sitectl browser snapshot` to see element refs' });
    return b;
  }

  async click(selector, { button = 'left', count = 1 } = {}) {
    const { x, y, w, h } = await this.box(selector);
    if (w === 0 && h === 0) {
      await this.call((s) => document.querySelector(s).click(), resolveSelector(selector));
      return;
    }
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: count });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: count });
  }

  async focus(selector) {
    const ok = await this.call((s) => { const el = document.querySelector(s); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.focus(); return true; }, resolveSelector(selector));
    if (!ok) throw new BrowserError(`No element matches ${selector}`);
  }

  async type(selector, text, { clear = true, submit = false } = {}) {
    await this.focus(selector);
    if (clear) await this.call((s) => { const el = document.querySelector(s); if ('value' in el) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } else if (el.isContentEditable) el.textContent = ''; }, resolveSelector(selector));
    await this.send('Input.insertText', { text });
    if (submit) await this.press('Enter');
  }

  async press(key) {
    const k = KEYS[key] ?? { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0, text: key.length === 1 ? key : undefined };
    await this.send('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, text: k.text });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode });
  }

  async select(selector, value) {
    const ok = await this.call((s, v) => {
      const el = document.querySelector(s);
      if (!el) return false;
      const opt = [...el.options].find((o) => o.value === v || o.textContent.trim() === v);
      if (!opt) return null;
      el.value = opt.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, resolveSelector(selector), value);
    if (ok === false) throw new BrowserError(`No element matches ${selector}`);
    if (ok === null) throw new BrowserError(`No option "${value}" in ${selector}`);
  }

  async scroll(times = 3, { delayMs = 400 } = {}) {
    for (let i = 0; i < times; i++) {
      await this.evaluate('window.scrollBy(0, Math.max(400, window.innerHeight * 0.9))');
      await sleep(delayMs);
    }
  }

  async screenshot(file, { fullPage = false, format } = {}) {
    const fmt = format ?? (file?.endsWith('.jpg') || file?.endsWith('.jpeg') ? 'jpeg' : 'png');
    const params = { format: fmt, captureBeyondViewport: fullPage };
    if (fullPage) {
      const { cssContentSize } = await this.send('Page.getLayoutMetrics');
      params.clip = { x: 0, y: 0, width: Math.ceil(cssContentSize.width), height: Math.min(Math.ceil(cssContentSize.height), 16_000), scale: 1 };
    }
    const { data } = await this.send('Page.captureScreenshot', params);
    const buf = Buffer.from(data, 'base64');
    if (file) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, buf); }
    return { file, bytes: buf.length, format: fmt };
  }

  /** Interactive elements with short refs (e1, e2...) that later commands can target as @e1. */
  snapshot({ limit = 400 } = {}) {
    return this.call(SNAPSHOT_FN, limit);
  }

  /** fetch() from inside the page, so the site's cookies and origin apply. */
  async fetch({ url, method = 'GET', headers = {}, body, json, query }) {
    let u = url;
    if (query) { const x = new URL(url); for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') x.searchParams.set(k, String(v)); u = x.href; }
    if (json !== undefined) { body = JSON.stringify(json); headers = { 'content-type': 'application/json', ...headers }; }
    const origin = new URL(u).origin;
    const here = await this.url().catch(() => 'about:blank');
    if (!here.startsWith(origin)) await this.goto(origin, { waitUntil: 'domcontentloaded' });
    const res = await this.call(async (u2, m, h, b) => {
      const r = await fetch(u2, { method: m, headers: h, body: b, credentials: 'include' });
      return { status: r.status, url: r.url, headers: { 'content-type': r.headers.get('content-type') || '' }, text: await r.text() };
    }, u, method, headers, body ?? null);
    if (res.status >= 400) {
      const { HttpError } = await import('../core/errors.js');
      throw new HttpError(`HTTP ${res.status} for ${u} (in browser)`, { status: res.status, hint: res.status === 401 || res.status === 403 ? 'Sign in first: `sitectl browser login <url>`' : undefined });
    }
    return res;
  }

  /** Record network requests while `action` runs (or for `ms` after navigation). */
  async captureNetwork(action, { ms = 3000, filter } = {}) {
    await this.send('Network.enable');
    const reqs = new Map();
    const off = this.onEvent((m) => {
      if (m.method === 'Network.requestWillBeSent') reqs.set(m.params.requestId, { url: m.params.request.url, method: m.params.request.method, type: m.params.type });
      else if (m.method === 'Network.responseReceived') { const r = reqs.get(m.params.requestId); if (r) { r.status = m.params.response.status; r.mime = m.params.response.mimeType; } }
      else if (m.method === 'Network.loadingFinished') { const r = reqs.get(m.params.requestId); if (r) { r.size = m.params.encodedDataLength; r.requestId = m.params.requestId; } }
    });
    try {
      await action();
      await sleep(ms);
    } finally { off(); }
    let list = [...reqs.values()].filter((r) => r.status);
    if (filter === 'api') list = list.filter((r) => r.type === 'XHR' || r.type === 'Fetch' || /json/.test(r.mime || ''));
    return list;
  }

  async responseBody(requestId) {
    const r = await this.send('Network.getResponseBody', { requestId });
    return r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body;
  }

  async cookies() { const { cookies } = await this.send('Network.getCookies'); return cookies; }

  async close() { await this.cdp.send('Target.closeTarget', { targetId: this.targetId }).catch(() => {}); }
}

/** "@e12" -> the element tagged by the last snapshot; anything else is a CSS selector. */
export function resolveSelector(s) {
  const m = /^@?(e\d+)$/.exec(String(s).trim());
  return m ? `[data-sitectl-ref="${m[1]}"]` : String(s);
}

const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  Home: { key: 'Home', code: 'Home', keyCode: 36 },
  End: { key: 'End', code: 'End', keyCode: 35 },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
};

// Runs in the page. Kept as a string-able function; must be self-contained.
const SNAPSHOT_FN = function snapshot(limit) {
  const sel = 'a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=combobox], [role=textbox], [contenteditable=""], [contenteditable=true], [onclick], [tabindex]:not([tabindex="-1"])';
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) !== 0;
  };
  const nameOf = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || el.innerText || el.value || el.getAttribute('alt') || el.getAttribute('name') || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const roleOf = (el) => el.getAttribute('role') || ({ a: 'link', button: 'button', select: 'combobox', textarea: 'textbox', summary: 'button' })[el.tagName.toLowerCase()] || (el.tagName === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', search: 'searchbox' })[el.type] || 'textbox' : 'generic');
  document.querySelectorAll('[data-sitectl-ref]').forEach((el) => el.removeAttribute('data-sitectl-ref'));
  const out = [];
  let n = 0;
  for (const el of document.querySelectorAll(sel)) {
    if (!visible(el)) continue;
    const ref = `e${++n}`;
    el.setAttribute('data-sitectl-ref', ref);
    const item = { ref, role: roleOf(el), name: nameOf(el) };
    if (el.tagName === 'A') item.href = el.href;
    if ('value' in el && el.tagName !== 'BUTTON' && el.value) item.value = String(el.value).slice(0, 100);
    if (el.disabled) item.disabled = true;
    if (el.checked) item.checked = true;
    out.push(item);
    if (out.length >= limit) break;
  }
  const headings = [...document.querySelectorAll('h1, h2, h3')].filter(visible).slice(0, 30).map((h) => `${h.tagName.toLowerCase()}: ${h.innerText.replace(/\s+/g, ' ').trim().slice(0, 120)}`);
  return { url: location.href, title: document.title, headings, elements: out, scroll: { y: Math.round(scrollY), height: document.documentElement.scrollHeight, viewport: innerHeight } };
}.toString();
