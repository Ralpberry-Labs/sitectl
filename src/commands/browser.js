// `sitectl browser ...`: drive Chrome over CDP. Each call is its own process; named
// sessions (--session, default "main") keep the same tab between calls.

import { tokenizeArgv } from '../core/args.js';
import { GLOBAL_BOOLEANS, splitGlobals, emit } from '../cli.js';
import { UsageError, EXIT } from '../core/errors.js';
import { extractArticle } from '../html/markdown.js';

const SUBS = {
  start: 'Launch the managed Chrome (headless unless --headed)',
  stop: 'Close the managed Chrome',
  status: 'Show browser + session status',
  login: '<url>  open a visible window to sign in; cookies persist in the sitectl profile',
  open: '<url>  navigate the session tab',
  snapshot: 'list interactive elements with refs (@e1...) for click/type',
  click: '<@ref|selector>',
  type: '<@ref|selector> <text> [--submit]',
  press: '<key>  Enter, Tab, Escape, ArrowDown...',
  select: '<@ref|selector> <value>',
  scroll: '[times]',
  wait: '<selector|ms> | --text <text>',
  eval: '<js expression>',
  text: 'visible page text',
  markdown: 'readable page content as Markdown',
  html: 'page HTML',
  screenshot: '[file.png] [--full]',
  network: '[url] [--all] [--ms 3000]  list API requests the page makes (great for writing adapters)',
  cookies: 'cookies for the current page',
  tabs: 'list open tabs',
  close: 'close the session tab',
};

export default async function browser({ argv, io, o }) {
  const { positionals, flags } = tokenizeArgv(argv, { booleans: new Set([...GLOBAL_BOOLEANS, 'submit', 'full', 'all']) });
  const { rest } = splitGlobals(flags);
  const [sub, ...params] = positionals;
  if (!sub || !SUBS[sub]) {
    io.out(`sitectl browser <command>\n\n${Object.entries(SUBS).map(([k, v]) => `  ${k.padEnd(10)} ${v}`).join('\n')}\n\nFlags: --session <name> (default "main"), --headed, SITECTL_CDP=<http://host:port> to use your own Chrome`);
    return sub ? EXIT.USAGE : EXIT.OK;
  }
  const chrome = await import('../browser/chrome.js');
  if (sub === 'stop') { const ok = await chrome.stopChrome(); emit(io, { stopped: ok }, o); return EXIT.OK; }
  if (sub === 'status') {
    const st = chrome.readState();
    let running = false, version = null, tabs = [];
    try {
      const ep = await chrome.resolveEndpoint({ launch: false });
      const r = await fetch(`${ep.httpBase}/json/version`).then((x) => x.json());
      running = true; version = r.Browser;
      tabs = await fetch(`${ep.httpBase}/json/list`).then((x) => x.json()).then((l) => l.filter((t) => t.type === 'page').length);
    } catch { /* not running */ }
    const { Browser } = await import('../browser/page.js');
    emit(io, { running, version, headless: st?.headless ?? null, port: st?.port ?? null, tabs, chrome: chrome.findChrome(), sessions: Object.keys(Browser.prototype.listSessions.call({})) }, o);
    return EXIT.OK;
  }
  if (sub === 'start') {
    if (rest.headed || o.headless === false) await chrome.stopChrome();
    const ep = await chrome.resolveEndpoint({ headless: o.headless !== false });
    emit(io, { running: true, endpoint: ep.httpBase, headless: ep.headless ?? null }, o);
    return EXIT.OK;
  }
  if (sub === 'login') {
    if (!params[0]) throw new UsageError('Usage: sitectl browser login <url>');
    const st = chrome.readState();
    if (st?.headless) await chrome.stopChrome();
    await chrome.resolveEndpoint({ headless: false });
  }

  const { Browser } = await import('../browser/page.js');
  const b = await Browser.connect({ headless: o.headless });
  const session = o.session ?? 'main';
  try {
    if (sub === 'tabs') {
      const t = await b.targets();
      const sessions = b.listSessions();
      const byTarget = Object.fromEntries(Object.entries(sessions).map(([k, v]) => [v, k]));
      emit(io, t.map((x) => ({ session: byTarget[x.targetId] ?? '', title: x.title, url: x.url, id: x.targetId.slice(0, 8) })), o);
      return EXIT.OK;
    }
    if (sub === 'close') { emit(io, { closed: await b.closeSession(session), session }, o); return EXIT.OK; }
    const page = await b.page(session);
    const need = (n, usage) => { if (params.length < n) throw new UsageError(`Usage: sitectl browser ${sub} ${usage}`); };
    switch (sub) {
      case 'login':
      case 'open': {
        need(1, '<url>');
        await page.goto(params[0]);
        emit(io, { url: await page.url(), title: await page.title(), session }, o);
        if (sub === 'login') io.err('Sign in in the Chrome window. Your login is saved in the sitectl profile; run `sitectl browser start` afterwards to go back to headless.');
        break;
      }
      case 'snapshot': {
        const snap = await page.snapshot();
        if (o.format === 'table') {
          io.out(`${snap.title}\n${snap.url}\n${snap.headings.map((h) => `  ${h}`).join('\n')}\n`);
          emit(io, snap.elements.map((e) => ({ ref: `@${e.ref}`, role: e.role, name: e.name, extra: e.href ?? e.value ?? '' })), o);
        } else emit(io, snap, o);
        break;
      }
      case 'click': need(1, '<@ref|selector>'); await page.click(params[0]); await settle(); emit(io, { clicked: params[0], url: await page.url() }, o); break;
      case 'type': need(2, '<@ref|selector> <text>'); await page.type(params[0], params.slice(1).join(' '), { submit: !!rest.submit }); if (rest.submit) await settle(); emit(io, { typed: params[0], url: await page.url() }, o); break;
      case 'press': need(1, '<key>'); await page.press(params[0]); await settle(); emit(io, { pressed: params[0] }, o); break;
      case 'select': need(2, '<@ref|selector> <value>'); await page.select(params[0], params[1]); emit(io, { selected: params[1] }, o); break;
      case 'scroll': await page.scroll(Number(params[0] ?? 3)); emit(io, { scrolled: Number(params[0] ?? 3) }, o); break;
      case 'wait':
        if (rest.text) await page.waitFor(null, { text: String(rest.text) });
        else { need(1, '<selector|ms>'); await page.waitFor(params[0]); }
        emit(io, { ok: true }, o); break;
      case 'eval': { need(1, '<expression>'); const v = await page.evaluate(params.join(' ')); emit(io, v === undefined ? null : v, o); break; }
      case 'text': io.out(await page.text()); break;
      case 'html': io.out(await page.content()); break;
      case 'markdown': {
        const art = extractArticle(await page.content(), await page.url());
        if (o.format === 'table' || o.format === 'plain') io.out(`# ${art.title}\n\n${art.markdown}`);
        else emit(io, { ...art, text: undefined }, o);
        break;
      }
      case 'screenshot': {
        const file = params[0] ?? `screenshot-${Date.now()}.png`;
        emit(io, await page.screenshot(file, { fullPage: !!rest.full }), o);
        break;
      }
      case 'network': {
        const ms = Number(rest.ms ?? 3000);
        const reqs = await page.captureNetwork(async () => { if (params[0]) await page.goto(params[0]); else await page.evaluate('location.reload()'); }, { ms, filter: rest.all ? null : 'api' });
        emit(io, reqs.map((r) => ({ method: r.method, status: r.status, type: r.type, size: r.size ?? '', url: r.url })), o);
        break;
      }
      case 'cookies': emit(io, (await page.cookies()).map((c) => ({ name: c.name, domain: c.domain, expires: c.expires > 0 ? new Date(c.expires * 1000).toISOString() : 'session', httpOnly: c.httpOnly, secure: c.secure })), o); break;
    }
  } finally {
    await b.close();
  }
  return EXIT.OK;
}

const settle = () => new Promise((r) => setTimeout(r, 400));
