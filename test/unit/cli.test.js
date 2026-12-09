import { TMP_HOME, fakeIO, startServer, json } from '../helpers.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../../src/cli.js';
import { discover, getAdapter, normalizeAdapter } from '../../src/core/registry.js';
import { complete } from '../../src/commands/completion.js';
import { suggest } from '../../src/commands/site.js';
import { EXIT } from '../../src/core/errors.js';

let srv;
const ADAPTERS = join(TMP_HOME, 'adapters');
before(async () => {
  srv = await startServer({
    'GET /rows': (req, res, url) => json(res, Array.from({ length: Number(url.searchParams.get('n') ?? 3) }, (_, i) => ({ id: i + 1, name: `row${i + 1}`, score: (i + 1) * 10, nested: { k: i } }))),
    'GET /fail': (req, res) => json(res, { e: 1 }, 500),
  });
  mkdirSync(ADAPTERS, { recursive: true });
  writeFileSync(join(ADAPTERS, 'demo.js'), `export default {
    site: 'demo', title: 'Demo', domain: 'demo.test', description: 'test adapter',
    commands: {
      rows: {
        description: 'rows from the test server',
        args: [{ name: 'base', positional: true, required: true }, { name: 'n', type: 'int', default: 3, alias: 'c' }, { name: 'loud', type: 'bool', default: false }],
        columns: ['id', 'name', 'score'],
        examples: ['${srv.base} --n 2'],
        pipeline: [{ fetch: { url: '{{ args.base }}/rows', query: { n: '{{ args.n }}' } } }, { map: { id: '{{ item.id }}', name: '{{ args.loud ? upper(item.name) : item.name }}', score: '{{ item.score }}', k: '{{ item.nested.k }}' } }],
      },
      boom: { description: 'fails', args: [{ name: 'base', positional: true, required: true }], pipeline: [{ fetch: '{{ args.base }}/fail' }] },
    },
  };`);
  writeFileSync(join(ADAPTERS, 'broken.js'), 'export default { site: "broken" };');
  writeFileSync(join(ADAPTERS, 'jsonsite.json'), JSON.stringify({ site: 'jsonsite', commands: { hi: { description: 'hi', pipeline: [{ value: { msg: 'hello' } }] } } }));
});
after(() => srv.close());

async function run(argv, opts) {
  const f = fakeIO(opts);
  const code = await main(argv, f.io);
  return { code, out: f.stdout, err: f.stderr, json: () => JSON.parse(f.stdout) };
}

describe('basics', () => {
  test('help', async () => { const r = await run([]); assert.equal(r.code, 0); assert.match(r.out, /USAGE/); });
  test('--version and version', async () => { assert.match((await run(['--version'])).out, /^\d+\.\d+\.\d+$/); assert.match((await run(['version'])).out, /^\d+\./); });
  test('help <site> <cmd>', async () => assert.match((await run(['help', 'demo', 'rows'])).out, /--n <n>/));
  test('site with no command shows its commands', async () => assert.match((await run(['demo'])).out, /rows[\s\S]*boom/));
  test('command --help', async () => { const r = await run(['demo', 'rows', '--help']); assert.equal(r.code, 0); assert.match(r.out, /EXAMPLES/); });
  test('unknown site suggests', async () => { const r = await run(['dmeo', 'rows']); assert.equal(r.code, EXIT.USAGE); assert.match(r.err, /Did you mean: demo/); });
  test('unknown command suggests', async () => { const r = await run(['demo', 'row']); assert.equal(r.code, EXIT.USAGE); assert.match(r.err, /rows/); });
});

describe('running commands', () => {
  test('json when piped', async () => {
    const r = await run(['demo', 'rows', srv.base]);
    assert.equal(r.code, 0);
    assert.deepEqual(r.json().map((x) => x.name), ['row1', 'row2', 'row3']);
  });
  test('table on a TTY', async () => assert.match((await run(['demo', 'rows', srv.base], { isTTY: true })).out, /id\s+name\s+score/));
  test('args, alias and bool', async () => assert.deepEqual((await run(['demo', 'rows', srv.base, '-c', '2', '--loud'])).json().map((x) => x.name), ['ROW1', 'ROW2']));
  test('global post-processing', async () => {
    const r = await run(['demo', 'rows', srv.base, '--n', '5', '--where', 'score >= 20', '--sort-by', '-score', '--head', '2', '--fields', 'name,score']);
    assert.deepEqual(r.json(), [{ name: 'row5', score: 50 }, { name: 'row4', score: 40 }]);
  });
  test('every format renders', async () => {
    for (const f of ['table', 'json', 'jsonl', 'csv', 'tsv', 'md', 'yaml', 'plain']) {
      const r = await run(['demo', 'rows', srv.base, '-f', f]);
      assert.equal(r.code, 0, f);
      assert.match(r.out, /row1/, f);
    }
  });
  test('csv respects declared columns', async () => assert.equal((await run(['demo', 'rows', srv.base, '-f', 'csv'])).out.split('\n')[0], 'id,name,score'));
  test('agent envelope with meta', async () => {
    const r = await run(['--agent', 'demo', 'rows', srv.base]);
    const j = r.json();
    assert.equal(j.ok, true);
    assert.equal(j.meta.count, 3);
    assert.equal(j.meta.requests, 1);
    assert.ok(!r.out.includes('\n'), 'compact');
  });
  test('json adapter files work', async () => assert.deepEqual((await run(['jsonsite', 'hi'])).json(), { msg: 'hello' }));
  test('fail-empty exits 66', async () => assert.equal((await run(['demo', 'rows', srv.base, '--n', '0', '--fail-empty'])).code, EXIT.EMPTY));
  test('verbose traces to stderr', async () => { const r = await run(['demo', 'rows', srv.base, '-v']); assert.match(r.err, /step 1 fetch/); assert.match(r.err, /GET http/); });
});

describe('errors', () => {
  test('missing arg -> usage exit', async () => { const r = await run(['demo', 'rows']); assert.equal(r.code, EXIT.USAGE); assert.match(r.err, /Missing required argument <base>/); });
  test('bad option value', async () => assert.equal((await run(['demo', 'rows', srv.base, '--n', 'x'])).code, EXIT.USAGE));
  test('unknown option', async () => assert.match((await run(['demo', 'rows', srv.base, '--bogus', '1'])).err, /Unknown option --bogus/));
  test('bad format', async () => assert.equal((await run(['demo', 'rows', srv.base, '-f', 'xml'])).code, EXIT.USAGE));
  test('http 500 -> tempfail exit + JSON error when piped', async () => {
    const r = await run(['demo', 'boom', srv.base, '--retries', '0']);
    assert.equal(r.code, EXIT.TEMPFAIL);
    assert.equal(r.json().ok, false);
    assert.equal(r.json().error.code, 'HTTP_500');
  });
  test('agent errors go to stdout only', async () => {
    const r = await run(['--agent', 'demo', 'boom', srv.base, '--retries', '0']);
    assert.equal(r.json().error.code, 'HTTP_500');
    assert.equal(r.err, '');
  });
  test('bad --where expression', async () => assert.equal((await run(['demo', 'rows', srv.base, '--where', 'score >'])).code, EXIT.DATA));
});

describe('discovery commands', () => {
  test('list includes builtin + user adapters', async () => {
    const rows = (await run(['list'])).json();
    assert.ok(rows.some((r) => r.command === 'hackernews top'));
    assert.ok(rows.some((r) => r.command === 'demo rows'));
  });
  test('list filters by text', async () => assert.ok((await run(['list', 'demo'])).json().every((r) => /demo/.test(r.command + r.description))));
  test('list warns about broken adapters', async () => assert.match((await run(['list'])).err, /broken/));
  test('sites', async () => assert.ok((await run(['sites'])).json().some((s) => s.site === 'demo' && s.source === 'user')));
  test('info json has JSON schema', async () => {
    const j = (await run(['info', 'demo', 'rows', '-f', 'json'])).json();
    assert.deepEqual(j.input.required, ['base']);
    assert.equal(j.input.properties.n.type, 'integer');
  });
  test('steps + helpers', async () => {
    assert.ok((await run(['steps'])).json().some((s) => s.step === 'fetch'));
    assert.match((await run(['helpers', '-f', 'plain'])).out, /truncate/);
  });
});

describe('get / read / run', () => {
  test('get JSON with --path', async () => assert.deepEqual((await run(['get', `${srv.base}/rows?n=2`, '--path', '*.name'])).json(), ['row1', 'row2']));
  test('get scrape with --select/--pick', async () => {
    const page = await startServer({ 'GET /': (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<a class=x href="/p">P</a><a class=x href="/q">Q</a>'); } });
    try {
      const r = await run(['get', `${page.base}/`, '--select', 'a.x', '--pick', 'name=@text', '--pick', 'url=@href']);
      assert.deepEqual(r.json(), [{ name: 'P', url: `${page.base}/p` }, { name: 'Q', url: `${page.base}/q` }]);
    } finally { await page.close(); }
  });
  test('run an adapter file', async () => {
    const f = join(TMP_HOME, 'one.js');
    writeFileSync(f, `export default { site: 'one', commands: { go: { description: 'x', args: [{ name: 'who', positional: true, default: 'world' }], pipeline: [{ value: 'hi {{ args.who }}' }] } } };`);
    assert.equal((await run(['run', f, 'there'])).json(), 'hi there');
    assert.equal((await run(['run', f, 'go'])).json(), 'hi world');
  });
});

describe('adapter tooling', () => {
  test('new scaffolds a valid adapter', async () => {
    const r = await run(['adapter', 'new', 'myblog', 'myblog.test']);
    assert.equal(r.code, 0);
    assert.ok(existsSync(join(ADAPTERS, 'myblog.js')));
    assert.match(readFileSync(join(ADAPTERS, 'myblog.js'), 'utf8'), /myblog\.test/);
    assert.equal((await run(['adapter', 'new', 'myblog'])).code, EXIT.USAGE, 'refuses to overwrite');
    assert.equal((await run(['adapter', 'check', 'myblog'])).code, 0);
  });
  test('check flags problems', async () => {
    const f = join(TMP_HOME, 'bad.js');
    writeFileSync(f, `export default { site: 'bad', commands: { x: { args: [{ name: 'format' }], pipeline: [{ nope: 1 }, { map: { a: '{{ 1 + }}' } }] } } };`);
    const r = await run(['adapter', 'check', f]);
    assert.equal(r.code, EXIT.CONFIG);
    const p = r.json()[0].problems;
    assert.match(p, /missing description/);
    assert.match(p, /clashes with a global flag/);
    assert.match(p, /unknown step "nope"/);
    assert.match(p, /Unexpected end/);
  });
  test('test runs examples', async () => {
    const r = await run(['adapter', 'test', 'demo', 'rows']);
    assert.equal(r.code, 0);
    assert.equal(r.json()[0].status, 'pass');
  });
  test('install + remove a local file', async () => {
    const f = join(TMP_HOME, 'local.js');
    writeFileSync(f, `export default { site: 'localsite', commands: { a: { description: 'a', pipeline: [{ value: 1 }] } } };`);
    assert.equal((await run(['adapter', 'install', f])).code, 0);
    assert.equal((await run(['localsite', 'a'])).json(), 1);
    assert.equal((await run(['adapter', 'remove', 'localsite'])).code, 0);
    assert.equal((await run(['localsite', 'a'])).code, EXIT.USAGE);
  });
  test('all built-in adapters pass lint', async () => {
    const r = await run(['adapter', 'check']);
    const bad = r.json().filter((x) => !x.ok && !['bad', 'broken'].includes(x.site));
    assert.deepEqual(bad, []);
  });
});

describe('registry', () => {
  test('user adapters override built-ins', async () => {
    writeFileSync(join(ADAPTERS, 'hackernews.js'), `export default { site: 'hackernews', commands: { top: { description: 'mine', pipeline: [{ value: 'override' }] } } };`);
    try {
      assert.equal(discover().get('hackernews').source, 'user');
      assert.equal((await run(['hackernews', 'top'])).json(), 'override');
    } finally { (await import('node:fs')).rmSync(join(ADAPTERS, 'hackernews.js')); }
  });
  test('builtin adapters load', async () => assert.ok((await getAdapter('hackernews')).commands.top));
  test('normalizeAdapter validation', () => {
    assert.throws(() => normalizeAdapter({ site: 'Bad Name', commands: {} }), /lowercase/);
    assert.throws(() => normalizeAdapter({ site: 'x', commands: {} }), /no commands/);
    assert.throws(() => normalizeAdapter({ site: 'x', commands: { a: {} } }), /pipeline/);
    assert.throws(() => normalizeAdapter({ site: 'x', commands: { a: { pipeline: [], args: [{ name: 'q', type: 'weird' }] } } }), /unknown type/);
    const a = normalizeAdapter({ site: 'x', commands: { a: { pipeline: [{ open: 'u' }], args: [{ name: 'n', default: 3 }, { name: 'c', choices: ['a'] }] } } });
    assert.equal(a.commands.a.browser, true);
    assert.deepEqual(a.commands.a.args.map((x) => x.type), ['int', 'enum']);
  });
});

describe('completion', () => {
  test('top level', async () => { const c = await complete(['hack']); assert.deepEqual(c, ['hackernews']); });
  test('commands of a site', async () => assert.ok((await complete(['hackernews', 't'])).includes('top')));
  test('flags of a command', async () => assert.ok((await complete(['demo', 'rows', '--'])).includes('--loud')));
  test('subcommands', async () => assert.ok((await complete(['browser', 'sn'])).includes('snapshot')));
  test('formats', async () => assert.deepEqual(await complete(['demo', 'rows', '-f', 'js']), ['json', 'jsonl']));
  test('scripts', async () => { for (const s of ['bash', 'zsh', 'fish']) assert.match((await run(['completion', s])).out, /__complete/); });
  test('__complete never fails', async () => assert.equal((await run(['__complete', 'zzz', 'yyy', 'x'])).code, 0));
  test('suggest', () => assert.deepEqual(suggest('hackrnews', ['hackernews', 'github']), ['hackernews']));
});

describe('cache command', () => {
  test('stats and clear', async () => {
    assert.ok('files' in (await run(['cache', 'stats'])).json());
    assert.ok('cleared' in (await run(['cache', 'clear'])).json());
  });
});
