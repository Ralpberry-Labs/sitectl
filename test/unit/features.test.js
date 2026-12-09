// v1.1 features: --output files, --stdin batches, watch, per-host rate limiting.
import { TMP_HOME, fakeIO, startServer, json } from '../helpers.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../../src/cli.js';
import { request, configureHttp, _resetRateLimits } from '../../src/core/http.js';
import { splitWatchArgs, rowKey } from '../../src/commands/watch.js';

let srv, counter = 0;
before(async () => {
  srv = await startServer({
    'GET /user': (req, res, url) => (url.searchParams.get('name') === 'bad' ? json(res, {}, 404) : json(res, { name: url.searchParams.get('name'), len: url.searchParams.get('name').length })),
    'GET /feed': (req, res) => { counter++; json(res, Array.from({ length: counter + 1 }, (_, i) => ({ id: i, title: `t${i}` }))); },
    'GET /ping': (req, res) => json(res, { t: Date.now() }),
  });
  mkdirSync(join(TMP_HOME, 'adapters'), { recursive: true });
  writeFileSync(join(TMP_HOME, 'adapters', 'feat.js'), `export default { site: 'feat', rateLimit: 0, commands: {
    user: { description: 'u', args: [{ name: 'base', required: true }, { name: 'name', positional: true, required: true }], columns: ['name', 'len'], pipeline: [{ fetch: { url: '{{ args.base }}/user', query: { name: '{{ args.name }}' } } }] },
    feed: { description: 'f', args: [{ name: 'base', required: true }], columns: ['id', 'title'], pipeline: [{ fetch: '{{ args.base }}/feed' }] },
  } };`);
});
after(() => srv.close());

async function run(argv, { stdin, isTTY } = {}) {
  const f = fakeIO({ isTTY });
  if (stdin !== undefined) f.io.readStdin = async () => stdin;
  const code = await main(argv, f.io);
  return { code, out: f.stdout, err: f.stderr, json: () => JSON.parse(f.stdout) };
}

describe('--output', () => {
  test('format inferred from extension, nothing on stdout', async () => {
    const file = join(TMP_HOME, 'out', 'u.csv');
    const r = await run(['feat', 'user', 'ada', '--base', srv.base, '-o', file]);
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
    assert.match(r.err, /wrote 1 row to .*u\.csv \(csv\)/);
    assert.equal(readFileSync(file, 'utf8'), 'name,len\nada,3\n');
  });
  test('explicit format wins over extension', async () => {
    const file = join(TMP_HOME, 'out', 'u.txt');
    await run(['feat', 'user', 'ada', '--base', srv.base, '--output', file, '-f', 'json']);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { name: 'ada', len: 3 });
  });
  test('yaml and md by extension', async () => {
    for (const [ext, re] of [['yaml', /^name: ada/], ['md', /^\| name \| len \|/], ['jsonl', /^\{"name":"ada"/]]) {
      const file = join(TMP_HOME, 'out', `u.${ext}`);
      await run(['feat', 'user', 'ada', '--base', srv.base, '-o', file, '-q']);
      assert.match(readFileSync(file, 'utf8'), re, ext);
    }
  });
});

describe('--stdin batch', () => {
  test('runs once per line, tags rows with _input, keeps going on errors', async () => {
    const r = await run(['feat', 'user', '--base', srv.base, '--stdin'], { stdin: 'ada\n# comment\n\nbad\ngrace\n' });
    assert.equal(r.code, 0);
    assert.deepEqual(r.json(), [{ _input: 'ada', name: 'ada', len: 3 }, { _input: 'grace', name: 'grace', len: 5 }]);
    assert.match(r.err, /bad: HTTP 404/);
  });
  test('post-processing applies to the combined rows', async () => {
    const r = await run(['feat', 'user', '--base', srv.base, '--stdin', '--sort-by', '-len', '--head', '1', '--fields', 'name'], { stdin: 'al\nmargaret\nbo' });
    assert.deepEqual(r.json(), [{ name: 'margaret' }]);
  });
  test('csv includes _input column first', async () => {
    const r = await run(['feat', 'user', '--base', srv.base, '--stdin', '-f', 'csv'], { stdin: 'x' });
    assert.equal(r.out.split('\n')[0], '_input,name,len');
  });
  test('all lines failing is a failure', async () => assert.equal((await run(['feat', 'user', '--base', srv.base, '--stdin'], { stdin: 'bad' })).code, 1));
  test('empty input is a usage error', async () => assert.equal((await run(['feat', 'user', '--base', srv.base, '--stdin'], { stdin: '\n' })).code, 64));
});

describe('watch', () => {
  test('splitWatchArgs', () => assert.deepEqual(splitWatchArgs(['a', '--every', '5', '--key=id', '--once', 'b']), { opts: { every: '5', key: 'id', once: true }, rest: ['a', 'b'] }));
  test('rowKey prefers id/url', () => {
    assert.equal(rowKey({ id: 3, title: 'x' }), 'id:3');
    assert.equal(rowKey({ url: 'u' }), 'url:u');
    assert.equal(rowKey({ a: 1 }), '{"a":1}');
    assert.equal(rowKey({ a: { b: 2 } }, 'a.b'), '2');
  });
  test('--once --state only prints new rows across runs', async () => {
    const state = join(TMP_HOME, 'watch', 'seen.json');
    counter = 0;
    const first = await run(['watch', 'feat', 'feed', '--base', srv.base, '--once', '--state', state]);
    assert.equal(first.out.trim().split('\n').length, 2, 'jsonl: 2 rows initially');
    const second = await run(['watch', 'feat', 'feed', '--base', srv.base, '--once', '--state', state]);
    assert.deepEqual(second.out.trim().split('\n').map((l) => JSON.parse(l).id), [2]);
    const third = await run(['watch', 'feat', 'feed', '--base', srv.base, '--once', '--state', state, '--key', 'title']);
    assert.ok(existsSync(state));
    assert.equal(JSON.parse(third.out.trim().split('\n').at(-1)).id, 3);
  });
  test('--skip-initial prints nothing on the first run', async () => {
    const state = join(TMP_HOME, 'watch', 'skip.json');
    assert.equal((await run(['watch', 'feat', 'feed', '--base', srv.base, '--once', '--skip-initial', '--state', state])).out, '');
  });
  test('loops with --times and --every', async () => {
    counter = 10;
    const t0 = Date.now();
    const r = await run(['watch', 'feat', 'feed', '--base', srv.base, '--times', '2', '--every', '1']);
    assert.ok(Date.now() - t0 >= 900);
    assert.equal(r.out.trim().split('\n').length, 13, '12 initial + 1 new');
  });
  test('errors on a single run return the exit code', async () => assert.equal((await run(['watch', 'feat', 'feed', '--base', 'http://127.0.0.1:1', '--once', '--retries', '0'])).code, 69));
  test('bad --every', async () => assert.equal((await run(['watch', 'feat', 'feed', '--base', srv.base, '--every', '0'])).code, 64));
});

describe('rate limiting', () => {
  test('requests to one host are spaced', async () => {
    _resetRateLimits();
    configureHttp({ cacheTtlMs: 0 });
    const t0 = Date.now();
    await Promise.all(Array.from({ length: 5 }, (_, i) => request({ url: `${srv.base}/ping?i=${i}`, rate: 20 })));
    const dt = Date.now() - t0;
    assert.ok(dt >= 190, `5 requests at 20/s took ${dt} ms`);
  });
  test('--rate flag applies globally', async () => {
    _resetRateLimits();
    const t0 = Date.now();
    const r = await run(['feat', 'user', '--base', srv.base, '--stdin', '--rate', '10'], { stdin: 'a\nb\nc\nd' });
    assert.equal(r.code, 0);
    assert.ok(Date.now() - t0 >= 290, `${Date.now() - t0} ms`);
    configureHttp({ rate: 0 });
  });
  test('no limit by default', async () => {
    _resetRateLimits();
    const t0 = Date.now();
    await Promise.all(Array.from({ length: 10 }, (_, i) => request({ url: `${srv.base}/ping?n=${i}` })));
    assert.ok(Date.now() - t0 < 200);
  });
});

describe('cache bypass and errors', () => {
  test('--no-cache overrides a step cache; --record captures even when cached', async () => {
    const { mkdtempSync, readdirSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    writeFileSync(join(TMP_HOME, 'adapters', 'cachey.js'), `export default { site: 'cachey', commands: { now: { description: 'n', args: [{ name: 'base', required: true }], pipeline: [{ fetch: { url: '{{ args.base }}/ping', cache: 600 } }] } } };`);
    const a = (await run(['cachey', 'now', '--base', srv.base])).json().t;
    await new Promise((r) => setTimeout(r, 5));
    assert.equal((await run(['cachey', 'now', '--base', srv.base])).json().t, a, 'step cache used');
    assert.notEqual((await run(['cachey', 'now', '--base', srv.base, '--no-cache'])).json().t, a, '--no-cache wins');
    const dir = mkdtempSync(join(tmpdir(), 'rec-'));
    await run(['cachey', 'now', '--base', srv.base, '--record', dir]);
    assert.equal(readdirSync(dir).length, 1, 'recorded despite cache');
  });
  test('plain errors keep their exit and code', async () => {
    const { toSitectlError } = await import('../../src/core/errors.js');
    const e = Object.assign(new Error('nope'), { code: 'NOT_FOUND', exit: 66 });
    assert.deepEqual([toSitectlError(e).code, toSitectlError(e).exit], ['NOT_FOUND', 66]);
    assert.deepEqual([toSitectlError(Object.assign(new Error('x'), { code: 'ENOENT', exit: 'bad' })).exit], [70]);
  });
});

describe('round-2 core fixes', () => {
  test('unknown identifier in a method call throws', async () => {
    const { evaluate } = await import('../../src/core/expr.js');
    assert.throws(() => evaluate('Object.values(x)', { x: { a: 1 } }), /Unknown identifier "Object"/);
    assert.equal(evaluate('x.keys', { x: { keys: 3 } }), 3);
    assert.equal(evaluate('missing?.foo', {}), undefined);
  });
  test('replace/replace_re accept an arrow replacement', async () => {
    const { evaluate } = await import('../../src/core/expr.js');
    assert.equal(evaluate("replace_re('a1b22', '\\\\d+', (m) => len(m))", {}), 'a1b2');
    assert.equal(evaluate("replace_re('k=v', '(\\\\w)=(\\\\w)', (m, a, b) => b + '=' + a)", {}), 'v=k');
    assert.equal(evaluate("'x-y'.replace('-', (m) => '+')", {}), 'x+y');
  });
  test('parallel with named branches; lint rejects bad shapes', async () => {
    const { runSteps } = await import('../../src/pipeline/steps.js');
    const out = await runSteps([{ parallel: { a: [{ value: 1 }], b: [{ value: [2, 3] }] } }], null, { args: {}, vars: {} });
    assert.deepEqual(out, { a: 1, b: [2, 3] });
    const { lintAdapter } = await import('../../src/commands/adapter.js');
    const { normalizeAdapter } = await import('../../src/core/registry.js');
    const probs = lintAdapter(normalizeAdapter({ site: 'x', commands: { c: { description: 'd', examples: ['e'], columns: ['a'], pipeline: [{ parallel: 'nope' }] } } }));
    assert.ok(probs.some((p) => /parallel expects/.test(p)), probs.join('\n'));
  });
});
