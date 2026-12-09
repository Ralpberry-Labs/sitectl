// Drives a real headless Chrome (isolated profile + port) against a local test site.
// Skips cleanly when no Chrome is installed.
import { fakeIO, startServer, html, json } from '../helpers.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { findChrome, stopChrome } from '../../src/browser/chrome.js';
import { Browser } from '../../src/browser/page.js';
import { main } from '../../src/cli.js';
import { normalizeAdapter } from '../../src/core/registry.js';
import { execute } from '../../src/core/execute.js';

process.env.SITECTL_CHROME_PORT = String(9400 + Math.floor(Math.random() * 400));
process.env.SITECTL_HEADLESS = '1';
const skip = !findChrome() && 'Chrome not installed';

const FORM = `<!doctype html><html><head><title>Form Page</title></head><body>
<h1>Sign up</h1>
<input id="name" placeholder="Your name">
<select id="plan"><option value="free">Free</option><option value="pro">Pro</option></select>
<button id="go" onclick="document.getElementById('out').textContent = 'Hello ' + document.getElementById('name').value + ' on ' + document.getElementById('plan').value">Submit</button>
<a href="/next">Next page</a>
<div id="out"></div>
<div id="late"></div>
<script>setTimeout(() => { document.getElementById('late').innerHTML = '<span class="ready">ready!</span>'; }, 300);
document.addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('out').textContent = 'enter pressed'; });</script>
</body></html>`;

let srv, browser;
before(async () => {
  if (skip) return;
  srv = await startServer({
    'GET /form': (req, res) => html(res, FORM),
    'GET /next': (req, res) => html(res, '<title>Next</title><p>arrived</p>'),
    'GET /login': (req, res) => { res.writeHead(200, { 'set-cookie': 'sid=abc123; Path=/; HttpOnly', 'content-type': 'text/html' }); res.end('<title>in</title>logged in'); },
    'GET /api/me': (req, res) => (/sid=abc123/.test(req.headers.cookie ?? '') ? json(res, { user: 'alice' }) : json(res, { error: 'auth' }, 401)),
    'GET /spa': (req, res) => html(res, `<title>SPA</title><ul id="list"></ul><script>fetch('/api/items').then(r => r.json()).then(xs => { document.getElementById('list').innerHTML = xs.map(x => '<li class="it"><a href="/i/' + x.id + '">' + x.name + '</a></li>').join(''); });</script>`),
    'GET /api/items': (req, res) => json(res, [{ id: 1, name: 'Alpha' }, { id: 2, name: 'Beta' }]),
    'GET /article': (req, res) => html(res, `<title>Story</title><article><h1>Story</h1><p>${'Rendered words go here. '.repeat(30)}</p></article>`),
  });
  browser = await Browser.connect({ headless: true });
});
after(async () => {
  if (skip) return;
  await browser?.close();
  await stopChrome();
  await srv.close();
});

describe('page api', { skip }, () => {
  test('navigate, title, text', async () => {
    const p = await browser.page('t1');
    await p.goto(`${srv.base}/form`);
    assert.equal(await p.title(), 'Form Page');
    assert.match(await p.text(), /Sign up/);
  });
  test('snapshot gives refs; type, select, click by ref', async () => {
    const p = await browser.page('t1');
    const snap = await p.snapshot();
    const input = snap.elements.find((e) => e.name === 'Your name');
    const button = snap.elements.find((e) => e.role === 'button' && e.name === 'Submit');
    const link = snap.elements.find((e) => e.role === 'link');
    assert.ok(input && button && link, JSON.stringify(snap.elements));
    assert.equal(link.href, `${srv.base}/next`);
    assert.ok(snap.headings.includes('h1: Sign up'));
    await p.type(`@${input.ref}`, 'Ada');
    await p.select('#plan', 'Pro');
    await p.click(`@${button.ref}`);
    assert.equal(await p.evaluate("document.getElementById('out').textContent"), 'Hello Ada on pro');
  });
  test('keyboard', async () => {
    const p = await browser.page('t1');
    await p.evaluate('document.activeElement.blur()');
    await p.press('Enter');
    assert.equal(await p.evaluate("document.getElementById('out').textContent"), 'enter pressed');
  });
  test('waitFor selector and text', async () => {
    const p = await browser.page('t1');
    await p.goto(`${srv.base}/form`);
    await p.waitFor('.ready', { timeout: 5000 });
    await p.waitFor(null, { text: 'ready!', timeout: 5000 });
    await assert.rejects(p.waitFor('.never', { timeout: 300 }), /Timed out/);
  });
  test('errors are clear', async () => {
    const p = await browser.page('t1');
    await assert.rejects(p.click('#missing'), /No element matches/);
    await assert.rejects(p.evaluate('throw new Error("boom")'), /boom/);
    await assert.rejects(p.select('#plan', 'gold'), /No option/);
  });
  test('sessions persist the same tab across connections', async () => {
    const p = await browser.page('persist');
    await p.goto(`${srv.base}/next`);
    const b2 = await Browser.connect({});
    const p2 = await b2.page('persist');
    assert.equal(await p2.title(), 'Next');
    assert.equal(p2.targetId, p.targetId);
    await b2.close();
  });
  test('in-page fetch carries cookies', async () => {
    const p = await browser.page('t2');
    await p.goto(`${srv.base}/login`);
    const r = await p.fetch({ url: `${srv.base}/api/me` });
    assert.deepEqual(JSON.parse(r.text), { user: 'alice' });
    assert.ok((await p.cookies()).some((c) => c.name === 'sid' && c.httpOnly));
  });
  test('network capture finds API calls', async () => {
    const p = await browser.page('t3');
    const reqs = await p.captureNetwork(() => p.goto(`${srv.base}/spa`), { ms: 500, filter: 'api' });
    const api = reqs.find((r) => r.url.endsWith('/api/items'));
    assert.ok(api, JSON.stringify(reqs));
    assert.equal(api.status, 200);
    assert.deepEqual(JSON.parse(await p.responseBody(api.requestId)), [{ id: 1, name: 'Alpha' }, { id: 2, name: 'Beta' }]);
  });
  test('screenshots are real PNGs', async () => {
    const p = await browser.page('t1');
    const file = join(tmpdir(), `sitectl-shot-${process.pid}.png`);
    const r = await p.screenshot(file, { fullPage: true });
    assert.ok(r.bytes > 1000);
    assert.deepEqual([...readFileSync(file).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    rmSync(file);
  });
});

describe('browser adapters', { skip }, () => {
  test('pipeline with open/wait/content/html scrapes a JS-rendered page', async () => {
    const a = normalizeAdapter({ site: 'spa', commands: { items: { description: 'x', pipeline: [
      { open: `${srv.base}/spa` }, { wait: '.it' }, { content: null }, { html: { select: 'li.it', fields: { name: 'a', url: 'a@href' } } },
    ] } } });
    assert.equal(a.commands.items.browser, true);
    const { data } = await execute(a.commands.items, {}, {});
    assert.deepEqual(data, [{ name: 'Alpha', url: `${srv.base}/i/1` }, { name: 'Beta', url: `${srv.base}/i/2` }]);
  });
  test('eval step returns page values', async () => {
    const a = normalizeAdapter({ site: 'ev', commands: { t: { description: 'x', args: [{ name: 'u', required: true }], pipeline: [{ open: '{{ args.u }}' }, { eval: 'document.title + "!"' }] } } });
    assert.equal((await execute(a.commands.t, { u: `${srv.base}/next` }, {})).data, 'Next!');
  });
  test('cookie auth: fetch runs inside the browser', async () => {
    const a = normalizeAdapter({ site: 'ck', commands: { me: { description: 'x', auth: 'cookie', args: [{ name: 'b', required: true }], pipeline: [{ fetch: '{{ args.b }}/api/me' }] } } });
    const { data } = await execute(a.commands.me, { b: srv.base }, { session: 't2' });
    assert.deepEqual(data, { user: 'alice' });
  });
});

describe('cli: sitectl browser ...', { skip }, () => {
  const run = async (...argv) => { const f = fakeIO(); const code = await main(argv, f.io); return { code, out: f.stdout, err: f.stderr, json: () => JSON.parse(f.stdout) }; };
  test('status', async () => assert.equal((await run('browser', 'status')).json().running, true));
  test('open -> snapshot -> type -> click -> eval', async () => {
    assert.equal((await run('browser', 'open', `${srv.base}/form`, '--session', 'cli')).json().title, 'Form Page');
    const snap = (await run('browser', 'snapshot', '--session', 'cli')).json();
    const input = snap.elements.find((e) => e.name === 'Your name');
    const btn = snap.elements.find((e) => e.name === 'Submit');
    assert.equal((await run('browser', 'type', `@${input.ref}`, 'Grace', '--session', 'cli')).code, 0);
    assert.equal((await run('browser', 'click', `@${btn.ref}`, '--session', 'cli')).code, 0);
    assert.equal((await run('browser', 'eval', "document.getElementById('out').textContent", '--session', 'cli')).json(), 'Hello Grace on free');
  });
  test('markdown of a rendered page', async () => {
    await run('browser', 'open', `${srv.base}/article`, '--session', 'cli');
    assert.match((await run('browser', 'markdown', '--session', 'cli', '-f', 'plain')).out, /^# Story/);
  });
  test('get --browser and read --browser', async () => {
    const g = await run('get', `${srv.base}/spa`, '--browser', '--select', 'li.it', '--pick', 'n=a');
    assert.deepEqual(g.json(), [{ n: 'Alpha' }, { n: 'Beta' }]);
    assert.match((await run('read', `${srv.base}/article`, '--browser', '-f', 'json')).json().markdown, /Rendered words/);
  });
  test('network', async () => {
    const rows = (await run('browser', 'network', `${srv.base}/spa`, '--ms', '500', '--session', 'cli')).json();
    assert.ok(rows.some((r) => r.url.endsWith('/api/items')));
  });
  test('tabs lists sessions, close removes one', async () => {
    assert.ok((await run('browser', 'tabs')).json().some((t) => t.session === 'cli'));
    assert.equal((await run('browser', 'close', '--session', 'cli')).json().closed, true);
    assert.ok(!(await run('browser', 'tabs')).json().some((t) => t.session === 'cli'));
  });
  test('usage errors', async () => {
    assert.equal((await run('browser', 'click')).code, 64);
    assert.equal((await run('browser', 'bogus')).code, 64);
  });
});
