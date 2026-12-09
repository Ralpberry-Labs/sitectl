import { startServer, json, html } from '../helpers.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { runSteps, selectPath, mapConcurrent, registerStep, stepNames } from '../../src/pipeline/steps.js';
import { configureHttp } from '../../src/core/http.js';
import { normalizeAdapter } from '../../src/core/registry.js';
import { execute, postProcess } from '../../src/core/execute.js';

let srv;
const ITEMS = { 1: { id: 1, title: 'One', score: 5 }, 2: { id: 2, title: 'Two', score: 50 }, 3: { id: 3, dead: true }, 4: { id: 4, title: 'Four', score: 20 } };
before(async () => {
  configureHttp({ cacheTtlMs: 0, retries: 0 });
  srv = await startServer({
    'GET /ids': (req, res) => json(res, [1, 2, 3, 4]),
    '* /item': (req, res, url) => setTimeout(() => json(res, ITEMS[url.searchParams.get('id')] ?? null), 20),
    'GET /page': (req, res, url) => { const p = Number(url.searchParams.get('p')); json(res, p <= 2 ? [{ p, i: 1 }, { p, i: 2 }] : []); },
    'GET /html': (req, res) => html(res, `<ul><li class="r"><a href="/a">A</a><b>3</b></li><li class="r"><a href="b">B</a><b>1,200</b></li></ul><script id="data" type="application/json">{"k":[1,2]}</script>`),
    'GET /feed': (req, res) => { res.writeHead(200, { 'content-type': 'application/rss+xml' }); res.end('<rss><channel><item><title>X</title><link>http://x</link></item></channel></rss>'); },
    'GET /article': (req, res) => html(res, `<html><head><title>Art</title><meta name="author" content="Ann"></head><body><nav>menu menu</nav><article><h1>Big</h1><p>${'Words and more words, here. '.repeat(20)}</p></article><footer>foot</footer></body></html>`),
  });
});
after(() => srv.close());

const ctx = (args = {}) => ({ args, vars: {} });

describe('fetch', () => {
  test('per-item fan-out keeps order', async () => {
    const out = await runSteps([
      { fetch: `${srv.base}/ids` },
      { fetch: `${srv.base}/item?id={{ item }}` },
      { filter: 'item.title' },
      { map: { id: '{{ item.id }}', t: '{{ item.title | upper }}' } },
    ], undefined, ctx());
    assert.deepEqual(out, [{ id: 1, t: 'ONE' }, { id: 2, t: 'TWO' }, { id: 4, t: 'FOUR' }]);
  });
  test('fan-out runs concurrently', async () => {
    const t0 = performance.now();
    await runSteps([{ value: '{{ range(20) }}' }, { fetch: { url: `${srv.base}/item?id={{ item }}`, concurrency: 20 } }], undefined, ctx());
    assert.ok(performance.now() - t0 < 300, 'should take ~1 round trip, not 20');
  });
  test('query templating and vars.url', async () => {
    const c = ctx({ id: 2 });
    const out = await runSteps([{ fetch: { url: `${srv.base}/item`, query: { id: '{{ args.id }}' } } }], undefined, c);
    assert.equal(out.title, 'Two');
    assert.equal(c.vars.url, `${srv.base}/item?id=2`);
  });
  test('skipErrors drops failed items', async () => {
    const out = await runSteps([{ value: '{{ [1, 2] }}' }, { fetch: { url: `${srv.base}/missing/{{ item }}`, skipErrors: true } }], undefined, { ...ctx(), log: () => {} });
    assert.deepEqual(out, []);
  });
});

describe('transforms', () => {
  const rows = [{ n: 'b', s: 2 }, { n: 'a', s: 10 }, { n: 'c', s: 2 }, { n: 'a', s: 1 }];
  const run = (steps, data = rows, args = {}) => runSteps(steps, data, ctx(args));
  test('sort multi-key', async () => assert.deepEqual((await run([{ sort: ['-s', 'n'] }])).map((r) => r.n + r.s), ['a10', 'b2', 'c2', 'a1']));
  test('sort "field desc" string', async () => assert.deepEqual((await run([{ sort: 's desc' }]))[0].s, 10));
  test('limit from args', async () => assert.equal((await run([{ limit: '{{ args.n }}' }], rows, { n: 2 })).length, 2));
  test('skip', async () => assert.equal((await run([{ skip: 3 }])).length, 1));
  test('unique by field', async () => assert.deepEqual((await run([{ unique: 'n' }])).map((r) => r.n), ['b', 'a', 'c']));
  test('unique by template', async () => assert.equal((await run([{ unique: '{{ item.s > 1 }}' }])).length, 2));
  test('filter with index', async () => assert.equal((await run([{ filter: 'index < 2' }])).length, 2));
  test('filter accepts {{ }} wrapper', async () => assert.equal((await run([{ filter: '{{ item.s == 2 }}' }])).length, 2));
  test('map string template', async () => assert.deepEqual(await run([{ map: '{{ item.n }}' }]), ['b', 'a', 'c', 'a']));
  test('map fields can see earlier fields via out', async () => assert.deepEqual((await run([{ map: { a: '{{ item.s }}', b: '{{ out.a * 2 }}' } }]))[0], { a: 2, b: 4 }));
  test('extend', async () => assert.deepEqual((await run([{ extend: { d: '{{ item.s * 2 }}' } }]))[0], { n: 'b', s: 2, d: 4 }));
  test('select path with wildcard', async () => assert.deepEqual(await run([{ select: 'a.*.b' }], { a: [{ b: 1 }, { c: 2 }, { b: 3 }] }), [1, 3]));
  test('flatten + reverse', async () => assert.deepEqual(await run([{ flatten: 1 }, { reverse: null }], [[1], [2, 3]]), [3, 2, 1]));
  test('set vars then use them', async () => assert.equal(await run([{ set: { k: '{{ args.x + 1 }}' } }, { value: '{{ vars.k }}' }], null, { x: 1 }), 2));
  test('assert passes and fails', async () => {
    assert.equal(await run([{ assert: 'data.length > 0' }]), rows);
    await assert.rejects(run([{ assert: { expr: 'data.length > 10', message: 'only {{ data.length }}' } }]), /only 4/);
  });
  test('json between markers', async () => assert.deepEqual(await run([{ json: { between: ['var x = ', ';'] } }], 'junk var x = {"a":[1]}; more'), { a: [1] }));
  test('regex with named groups', async () => assert.deepEqual(await run([{ regex: { pattern: '(?<k>\\w+)=(?<v>\\d+)', fields: { k: 'k', v: 'v' } } }], 'a=1, b=22'), [{ k: 'a', v: '1' }, { k: 'b', v: '22' }]));
  test('regex simple', async () => assert.deepEqual(await run([{ regex: '#(\\d+)' }], 'see #12 and #7'), ['12', '7']));
});

describe('html, xml, article', () => {
  test('html scrape with filters and base URL', async () => {
    const out = await runSteps([
      { fetch: { url: `${srv.base}/html`, as: 'html' } },
      { html: { select: 'li.r', fields: { name: 'a', url: 'a@href', n: 'b | num' } } },
    ], undefined, ctx());
    assert.deepEqual(out, [{ name: 'A', url: `${srv.base}/a`, n: 3 }, { name: 'B', url: `${srv.base}/b`, n: 1200 }]);
  });
  test('embedded JSON via html + json', async () => {
    const out = await runSteps([{ fetch: { url: `${srv.base}/html`, as: 'text' } }, { html: { select: 'script#data', first: true } }, { json: null }], undefined, ctx());
    assert.deepEqual(out, { k: [1, 2] });
  });
  test('nested field lists', async () => {
    const out = await runSteps([{ html: { select: 'ul', fields: { items: { select: 'li', fields: { t: 'a' } } } } }], '<ul><li><a>x</a></li><li><a>y</a></li></ul>', ctx());
    assert.deepEqual(out, [{ items: [{ t: 'x' }, { t: 'y' }] }]);
  });
  test('html from items', async () => {
    const out = await runSteps([{ html: { from: '{{ item.h }}', select: 'b' } }], [{ h: '<b>1</b>' }, { h: '<b>2</b><b>3</b>' }], ctx());
    assert.deepEqual(out, ['1', '2', '3']);
  });
  test('xml feed', async () => {
    const out = await runSteps([{ fetch: `${srv.base}/feed` }, { xml: { select: 'item', fields: { title: 'title', link: 'link' } } }], undefined, ctx());
    assert.deepEqual(out, [{ title: 'X', link: 'http://x' }]);
  });
  test('article extraction', async () => {
    const a = await runSteps([{ fetch: { url: `${srv.base}/article`, as: 'text' } }, { article: null }], undefined, ctx());
    assert.equal(a.title, 'Art');
    assert.equal(a.byline, 'Ann');
    assert.match(a.markdown, /^# Big/);
    assert.doesNotMatch(a.markdown, /menu|foot/);
  });
});

describe('control flow', () => {
  test('paginate stops on an empty page', async () => {
    const out = await runSteps([{ paginate: { pages: 10, steps: [{ fetch: `${srv.base}/page?p={{ vars.page }}` }] } }], undefined, ctx());
    assert.deepEqual(out.map((r) => `${r.p}.${r.i}`), ['1.1', '1.2', '2.1', '2.2']);
  });
  test('paginate respects limit', async () => assert.equal((await runSteps([{ paginate: { pages: 10, limit: 3, steps: [{ fetch: `${srv.base}/page?p={{ vars.page }}` }] } }], undefined, ctx())).length, 3));
  test('parallel concatenates branches', async () => {
    const out = await runSteps([{ parallel: [[{ value: '{{ [1, 2] }}' }], [{ value: '{{ 3 }}' }]] }], undefined, ctx());
    assert.deepEqual(out, [1, 2, 3]);
  });
  test('custom steps can be registered', async () => {
    registerStep('double', (p, data) => data.map((x) => x * 2));
    assert.ok(stepNames().includes('double'));
    assert.deepEqual(await runSteps([{ double: null }], [1, 2], ctx()), [2, 4]);
  });
  test('unknown step lists known ones', async () => assert.rejects(runSteps([{ nope: 1 }], null, ctx()), (e) => /Unknown step/.test(e.message) && /fetch/.test(e.hint)));
  test('step must have one key', async () => assert.rejects(runSteps([{ a: 1, b: 2 }], null, ctx()), /exactly one key/));
  test('trace records timings', async () => {
    const t = [];
    await runSteps([{ value: 1 }, { value: 2 }], null, { ...ctx(), trace: (x) => t.push(x) });
    assert.deepEqual(t.map((x) => x.step), ['value', 'value']);
  });
});

describe('helpers', () => {
  test('selectPath edge cases', () => {
    assert.deepEqual([selectPath({ a: 1 }, ''), selectPath({ a: 1 }, '.')], [{ a: 1 }, { a: 1 }]);
    assert.equal(selectPath(null, 'a.b'), undefined);
    assert.deepEqual(selectPath([[1], [2]], '*.0'), [1, 2]);
  });
  test('mapConcurrent preserves order and bounds concurrency', async () => {
    let active = 0, peak = 0;
    const out = await mapConcurrent([5, 1, 3, 2, 4], 2, async (x) => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, x * 3)); active--; return x * 10; });
    assert.deepEqual(out, [50, 10, 30, 20, 40]);
    assert.equal(peak, 2);
  });
  test('mapConcurrent with empty input', async () => assert.deepEqual(await mapConcurrent([], 4, async (x) => x), []));
});

describe('execute', () => {
  const adapter = normalizeAdapter({
    site: 'demo',
    commands: {
      list: { description: 'd', args: [{ name: 'n', type: 'int', default: 2 }], pipeline: [{ value: '{{ range(10).map(i => ({i, sq: i * i})) }}' }, { limit: '{{ args.n }}' }] },
      js: { description: 'js', run: async (args, c) => c.steps([{ value: '{{ [3, 1, 2] }}' }]) },
    },
  });
  test('pipeline command with meta', async () => {
    const { data, meta } = await execute(adapter.commands.list, { n: 3 });
    assert.equal(data.length, 3);
    assert.equal(meta.count, 3);
    assert.equal(meta.site, 'demo');
  });
  test('run() command gets helpers', async () => assert.deepEqual((await execute(adapter.commands.js, {})).data, [3, 1, 2]));
  test('post-processing where/sort/head', () => {
    const d = [{ a: 1, b: 'x' }, { a: 5, b: 'y' }, { a: 3, b: 'z' }];
    assert.deepEqual(postProcess(d, { where: 'a > 1', sort: '-a', head: 1 }), [{ a: 5, b: 'y' }]);
    assert.deepEqual(postProcess(d, { where: ['a > 1', 'b == "z"'] }), [{ a: 3, b: 'z' }]);
    assert.deepEqual(postProcess(d, { sort: 'b desc' }).map((r) => r.b), ['z', 'y', 'x']);
    assert.deepEqual(postProcess({ x: 1 }, { head: 0 }), { x: 1 });
  });
  test('failOnEmpty', async () => assert.rejects(execute(adapter.commands.list, { n: 0 }, { failOnEmpty: true }), (e) => e.code === 'EMPTY' && e.exit === 66));
});
