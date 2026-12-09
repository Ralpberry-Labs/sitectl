import { TMP_HOME, startServer, json } from '../helpers.js';
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { request, configureHttp, stats, resetStats, decodeBody } from '../../src/core/http.js';
import { cacheClear, cacheStats } from '../../src/core/cache.js';
import { HttpError, TimeoutError, EXIT } from '../../src/core/errors.js';

let srv;
before(async () => {
  srv = await startServer({
    'GET /json': (req, res, url) => json(res, { ok: true, q: url.searchParams.get('q'), ua: req.headers['user-agent'] }),
    'GET /text': (req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('hello'); },
    'GET /flaky': (req, res, url, n) => (n < 3 ? json(res, { e: 1 }, 503) : json(res, { n })),
    'GET /ratelimited': (req, res, url, n) => (n < 2 ? json(res, {}, 429, { 'retry-after': '0' }) : json(res, { n })),
    'GET /404': (req, res) => json(res, { error: 'missing' }, 404),
    'GET /403': (req, res) => json(res, {}, 403),
    'GET /slow': (req, res) => setTimeout(() => json(res, { slow: true }), 400),
    'GET /count': (req, res, url, n) => setTimeout(() => json(res, { n }), 50),
    'POST /echo': (req, res) => json(res, { method: req.method, body: req.body, ct: req.headers['content-type'] }),
    'GET /jsonp': (req, res) => { res.writeHead(200, { 'content-type': 'application/javascript' }); res.end('cb({"a":1});'); },
    'GET /xssi': (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(")]}'\n{\"a\":2}"); },
    'GET /bad': (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{nope'); },
    'GET /concurrent': async (req, res) => { srv.active = (srv.active ?? 0) + 1; srv.peak = Math.max(srv.peak ?? 0, srv.active); await new Promise((r) => setTimeout(r, 30)); srv.active--; json(res, {}); },
  });
});
after(() => srv.close());
beforeEach(async () => { configureHttp({ retries: 2, timeoutMs: 5000, cacheTtlMs: 0, concurrency: 16, record: null, replay: null }); resetStats(); await cacheClear(); });

describe('requests', () => {
  test('json + query params', async () => {
    const r = await request({ url: `${srv.base}/json`, query: { q: 'a b', skip: '', none: null } });
    assert.equal(r.status, 200);
    assert.equal(r.body.q, 'a b');
    assert.match(r.body.ua, /^sitectl\//);
  });
  test('browser user agent', async () => assert.match((await request({ url: `${srv.base}/json`, ua: 'browser' })).body.ua, /Chrome/));
  test('text auto-detect', async () => assert.equal((await request({ url: `${srv.base}/text` })).body, 'hello'));
  test('POST json', async () => {
    const r = await request({ url: `${srv.base}/echo`, method: 'post', json: { x: 1 } });
    assert.deepEqual(r.body, { method: 'POST', body: '{"x":1}', ct: 'application/json' });
  });
  test('POST form', async () => assert.equal((await request({ url: `${srv.base}/echo`, method: 'POST', form: { a: '1 2' } })).body.body, 'a=1+2'));
  test('JSONP and XSSI prefixes', async () => {
    assert.deepEqual((await request({ url: `${srv.base}/jsonp`, as: 'json' })).body, { a: 1 });
    assert.deepEqual((await request({ url: `${srv.base}/xssi` })).body, { a: 2 });
  });
  test('bad JSON is a clear error', async () => assert.rejects(request({ url: `${srv.base}/bad` }), /not valid JSON/));
  test('non-http URLs rejected', async () => assert.rejects(request({ url: 'file:///etc/passwd' }), /Only http/));
});

describe('errors and retries', () => {
  test('retries 503 then succeeds', async () => {
    const r = await request({ url: `${srv.base}/flaky` });
    assert.equal(r.body.n, 3);
    assert.equal(stats.retries, 2);
  });
  test('honours Retry-After on 429', async () => assert.equal((await request({ url: `${srv.base}/ratelimited` })).body.n, 2));
  test('no retries when disabled', async () => {
    srv.hits['GET /flaky'] = 0;
    await assert.rejects(request({ url: `${srv.base}/flaky`, retries: 0 }), (e) => e instanceof HttpError && e.status === 503 && e.exit === EXIT.TEMPFAIL);
  });
  test('404 has hint + exit code', async () => {
    await assert.rejects(request({ url: `${srv.base}/404` }), (e) => e.code === 'HTTP_404' && /Check/.test(e.hint) && e.exit === EXIT.UNAVAILABLE);
  });
  test('403 maps to NOPERM', async () => assert.rejects(request({ url: `${srv.base}/403`, retries: 0 }), (e) => e.exit === EXIT.NOPERM));
  test('okStatus allows a 404 body through', async () => assert.equal((await request({ url: `${srv.base}/404`, okStatus: [404] })).body.error, 'missing'));
  test('timeout', async () => assert.rejects(request({ url: `${srv.base}/slow`, timeoutMs: 100, retries: 0 }), TimeoutError));
  test('connection refused is a network error', async () => assert.rejects(request({ url: 'http://127.0.0.1:1/', retries: 0 }), (e) => e.code === 'NETWORK'));
});

describe('performance features', () => {
  test('identical in-flight GETs are de-duplicated', async () => {
    srv.hits['GET /count'] = 0;
    const rs = await Promise.all(Array.from({ length: 10 }, () => request({ url: `${srv.base}/count` })));
    assert.equal(srv.hits['GET /count'], 1);
    assert.equal(stats.deduped, 9);
    assert.ok(rs.every((r) => r.body.n === 1));
  });
  test('concurrency gate caps parallel requests', async () => {
    configureHttp({ concurrency: 3 });
    srv.peak = 0;
    await Promise.all(Array.from({ length: 12 }, (_, i) => request({ url: `${srv.base}/concurrent?i=${i}` })));
    assert.ok(srv.peak <= 3 && srv.peak >= 2, `peak ${srv.peak}`);
  });
  test('disk cache serves repeats without the network', async () => {
    srv.hits['GET /count'] = 0;
    const a = await request({ url: `${srv.base}/count`, cacheTtlMs: 60_000 });
    const b = await request({ url: `${srv.base}/count`, cacheTtlMs: 60_000 });
    assert.equal(srv.hits['GET /count'], 1);
    assert.equal(b.cached, true);
    assert.deepEqual(a.body, b.body);
    assert.ok((await cacheStats()).files >= 1);
  });
  test('errors are not cached', async () => {
    srv.hits['GET /404'] = 0;
    for (let i = 0; i < 2; i++) await request({ url: `${srv.base}/404`, cacheTtlMs: 60_000 }).catch(() => {});
    assert.equal(srv.hits['GET /404'], 2);
  });
  test('cache dir lives under SITECTL_HOME', async () => assert.ok((await cacheStats()).dir.startsWith(TMP_HOME)));
});

describe('record and replay', () => {
  test('replays exactly what was recorded, offline', async () => {
    const dir = mkdtempSync(join(TMP_HOME, 'rec-'));
    const live = await request({ url: `${srv.base}/json`, query: { q: 'r' }, record: dir });
    assert.equal(readdirSync(dir).length, 1);
    const replayed = await request({ url: `${srv.base}/json`, query: { q: 'r' }, replay: dir });
    assert.deepEqual(replayed.body, live.body);
    assert.equal(stats.replayed, 1);
  });
  test('missing replay is a clear error', async () => {
    const dir = mkdtempSync(join(TMP_HOME, 'rec-'));
    await assert.rejects(request({ url: `${srv.base}/other`, replay: dir }), (e) => e.code === 'NO_REPLAY');
  });
});

describe('decodeBody', () => {
  test('auto detection', () => {
    assert.deepEqual(decodeBody('[1]', 'auto', ''), [1]);
    assert.equal(decodeBody('<html>', 'auto', ''), '<html>');
    assert.equal(decodeBody('{"a":1}', 'text', 'application/json'), '{"a":1}');
  });
});
