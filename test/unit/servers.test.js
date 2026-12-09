import { TMP_HOME, startServer, json } from '../helpers.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTools, handleMessage, toolName } from '../../src/mcp/server.js';
import { createApp } from '../../src/commands/serve.js';
import { configureHttp } from '../../src/core/http.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'sitectl.js');
let srv;
before(async () => {
  configureHttp({ cacheTtlMs: 0, retries: 0 });
  srv = await startServer({
    'GET /rows': (req, res, url) => json(res, Array.from({ length: Number(url.searchParams.get('n') ?? 2) }, (_, i) => ({ id: i + 1, name: `r${i + 1}` }))),
    'GET /page': (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<html><head><title>Page</title></head><body><article><h1>Head</h1><p>${'Body text goes on. '.repeat(30)}</p><a class="l" href="/x">X</a></article></body></html>`); },
  });
  mkdirSync(join(TMP_HOME, 'adapters'), { recursive: true });
  writeFileSync(join(TMP_HOME, 'adapters', 'mcpdemo.js'), `export default { site: 'mcpdemo', domain: 'x.test', commands: {
    'list-rows': { description: 'rows', args: [{ name: 'base', required: true }, { name: 'n', type: 'int', default: 2 }, { name: 'mode', choices: ['a', 'b'], default: 'a' }], columns: ['id', 'name'], pipeline: [{ fetch: { url: '{{ args.base }}/rows', query: { n: '{{ args.n }}' } } }] },
    drive: { description: 'browser', pipeline: [{ open: 'https://x.test' }] },
  } };`);
});
after(() => srv.close());

describe('mcp', () => {
  let tools;
  before(async () => { tools = await buildTools({}); });
  const call = (method, params, id = 1) => handleMessage({ jsonrpc: '2.0', id, method, params }, tools);

  test('initialize', async () => {
    const r = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    assert.equal(r.result.serverInfo.name, 'sitectl');
    assert.ok(r.result.capabilities.tools);
  });
  test('notifications get no reply', async () => assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools), null));
  test('tools/list exposes adapters with schemas, hides browser tools by default', async () => {
    const r = await call('tools/list');
    const t = r.result.tools.find((x) => x.name === 'mcpdemo_list_rows');
    assert.ok(t, 'dash becomes underscore');
    assert.deepEqual(t.inputSchema.required, ['base']);
    assert.deepEqual(t.inputSchema.properties.mode.enum, ['a', 'b']);
    assert.equal(t.annotations.readOnlyHint, true);
    assert.ok(!r.result.tools.some((x) => x.name === 'mcpdemo_drive'));
    assert.ok(r.result.tools.some((x) => x.name === 'hackernews_top'));
    assert.ok(r.result.tools.some((x) => x.name === 'web_read'));
  });
  test('tools/call returns text + structured content', async () => {
    const r = await call('tools/call', { name: 'mcpdemo_list_rows', arguments: { base: srv.base, n: 3 } });
    assert.equal(r.result.isError, false);
    assert.equal(r.result.structuredContent.rows.length, 3);
    assert.equal(JSON.parse(r.result.content[0].text)[2].name, 'r3');
  });
  test('bad arguments are tool errors, not protocol errors', async () => {
    const r = await call('tools/call', { name: 'mcpdemo_list_rows', arguments: { base: srv.base, mode: 'zzz' } });
    assert.equal(r.result.isError, true);
    assert.match(r.result.content[0].text, /USAGE/);
  });
  test('web_get scrape + web_read', async () => {
    const g = await call('tools/call', { name: 'web_get', arguments: { url: `${srv.base}/page`, select: 'a.l', fields: { t: '@text', u: '@href' } } });
    assert.deepEqual(g.result.structuredContent.rows, [{ t: 'X', u: `${srv.base}/x` }]);
    const r = await call('tools/call', { name: 'web_read', arguments: { url: `${srv.base}/page` } });
    assert.equal(r.result.structuredContent.title, 'Page');
    assert.match(r.result.structuredContent.markdown, /# Head/);
  });
  test('unknown tool / method', async () => {
    assert.equal((await call('tools/call', { name: 'nope' })).error.code, -32602);
    assert.equal((await call('bogus/method')).error.code, -32601);
    assert.ok((await call('ping')).result);
  });
  test('toolName', () => assert.equal(toolName('a-b', 'c-d'), 'a_b_c_d'));
  test('browser tools appear with --browser', async () => {
    const t = await buildTools({ browser: true });
    assert.ok(t.has('browser_snapshot') && t.has('mcpdemo_drive'));
  });
  test('stdio end-to-end', async () => {
    const child = spawn(process.execPath, [BIN, 'mcp', '--sites', 'mcpdemo'], { env: { ...process.env, SITECTL_HOME: TMP_HOME, SITECTL_CACHE: '0' } });
    const lines = [];
    let buf = '';
    child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
    const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'mcpdemo_list_rows', arguments: { base: srv.base } } });
    child.stdin.write('not json\n');
    child.stdin.end();
    await new Promise((r) => child.on('close', r));
    const byId = Object.fromEntries(lines.map((l) => [l.id, l]));
    assert.equal(byId[1].result.serverInfo.name, 'sitectl');
    assert.deepEqual(byId[2].result.tools.map((t) => t.name).sort(), ['mcpdemo_list_rows', 'web_get', 'web_read']);
    assert.equal(byId[3].result.structuredContent.rows.length, 2);
    assert.equal(byId.null.error.code, -32700);
  });
});

describe('http api', () => {
  let api, base;
  before(async () => {
    api = createServer(createApp({ token: 'sekret' }));
    await new Promise((r) => api.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${api.address().port}`;
  });
  after(() => new Promise((r) => api.close(r)));
  const get = (p, auth = true) => fetch(`${base}${p}`, { headers: auth ? { authorization: 'Bearer sekret' } : {} });

  test('token required', async () => assert.equal((await get('/', false)).status, 401));
  test('token via query', async () => assert.equal((await fetch(`${base}/?token=sekret`)).status, 200));
  test('index', async () => assert.ok((await (await get('/')).json()).data.some((s) => s.site === 'mcpdemo')));
  test('site description', async () => assert.equal((await (await get('/api/mcpdemo')).json()).data.commands[0].input.type, 'object'));
  test('run command with args + post-processing', async () => {
    const j = await (await get(`/api/mcpdemo/list-rows?base=${encodeURIComponent(srv.base)}&n=4&where=id%3E1&head=2&fields=name`)).json();
    assert.deepEqual(j.data, [{ name: 'r2' }, { name: 'r3' }]);
    assert.equal(j.meta.count, 2);
  });
  test('csv output', async () => {
    const r = await get(`/api/mcpdemo/list-rows?base=${encodeURIComponent(srv.base)}&format=csv`);
    assert.match(r.headers.get('content-type'), /text\/csv/);
    assert.equal((await r.text()).split('\n')[0], 'id,name');
  });
  test('400 on bad args, 404 on unknown', async () => {
    assert.equal((await get('/api/mcpdemo/list-rows')).status, 400);
    assert.equal((await get('/api/nope/x')).status, 404);
    assert.equal((await get('/api/mcpdemo/nope')).status, 404);
    assert.equal((await get('/elsewhere')).status, 404);
  });
  test('only GET', async () => assert.equal((await fetch(`${base}/`, { method: 'POST', headers: { authorization: 'Bearer sekret' } })).status, 405));
});
