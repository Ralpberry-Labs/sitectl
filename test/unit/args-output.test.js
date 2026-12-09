import '../helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeArgv, resolveArgs } from '../../src/core/args.js';
import { render, renderTable, renderYaml, toRows, displayWidth, truncateTo, projectFields, normalizeFormat, cellText } from '../../src/core/output.js';
import { UsageError } from '../../src/core/errors.js';

describe('tokenizeArgv', () => {
  const t = (argv, o) => tokenizeArgv(argv, o);
  test('flags and positionals', () => assert.deepEqual(t(['a', '--x', '1', 'b', '--y=2']), { positionals: ['a', 'b'], flags: { x: '1', y: '2' } }));
  test('boolean flags do not eat values', () => assert.deepEqual(t(['--v', 'pos'], { booleans: new Set(['v']) }), { positionals: ['pos'], flags: { v: true } }));
  test('explicit boolean values', () => assert.deepEqual(t(['--v', 'false'], { booleans: new Set(['v']) }).flags, { v: false }));
  test('--no-x negation', () => assert.deepEqual(t(['--no-cache']).flags, { cache: false }));
  test('flag at end is true', () => assert.deepEqual(t(['--x']).flags, { x: true }));
  test('flag followed by flag is true', () => assert.deepEqual(t(['--x', '--y', '1']).flags, { x: true, y: '1' }));
  test('negative numbers are values', () => assert.deepEqual(t(['--n', '-5', '-3']), { positionals: ['-3'], flags: { n: '-5' } }));
  test('short flags and aliases', () => assert.deepEqual(t(['-f', 'json', '-n=3'], { aliases: { f: 'format' } }).flags, { format: 'json', n: '3' }));
  test('combined short booleans', () => assert.deepEqual(t(['-vq'], { booleans: new Set(['v', 'q']) }).flags, { v: true, q: true }));
  test('repeated flags collect', () => assert.deepEqual(t(['--h', 'a', '--h', 'b', '--h', 'c']).flags, { h: ['a', 'b', 'c'] }));
  test('-- stops parsing', () => assert.deepEqual(t(['--a', '1', '--', '--b', 'x']), { positionals: ['--b', 'x'], flags: { a: '1' } }));
  test('lone dash is positional', () => assert.deepEqual(t(['-']).positionals, ['-']));
});

describe('resolveArgs', () => {
  const specs = [
    { name: 'query', positional: true, required: true, type: 'string' },
    { name: 'limit', type: 'int', default: 10, min: 1, max: 100 },
    { name: 'ratio', type: 'number' },
    { name: 'deep', type: 'bool', default: false },
    { name: 'kind', type: 'enum', choices: ['a', 'b'], default: 'a' },
    { name: 'tags', type: 'list', alias: 't' },
  ];
  test('defaults and coercion', () => assert.deepEqual(resolveArgs(specs, ['hi'], { limit: '5', ratio: '0.5', deep: 'yes', tags: ['x,y', 'z'] }), { query: 'hi', limit: 5, ratio: 0.5, deep: true, kind: 'a', tags: ['x', 'y', 'z'] }));
  test('alias resolves', () => assert.deepEqual(resolveArgs(specs, ['q'], { t: 'a' }).tags, ['a']));
  test('missing required', () => assert.throws(() => resolveArgs(specs, [], {}), (e) => e instanceof UsageError && /<query>/.test(e.message)));
  test('bad int', () => assert.throws(() => resolveArgs(specs, ['q'], { limit: 'x' }), /integer/));
  test('bounds', () => { assert.throws(() => resolveArgs(specs, ['q'], { limit: '0' }), />= 1/); assert.throws(() => resolveArgs(specs, ['q'], { limit: '101' }), /<= 100/); });
  test('bad enum lists choices', () => assert.throws(() => resolveArgs(specs, ['q'], { kind: 'z' }), /one of: a, b/));
  test('bad bool', () => assert.throws(() => resolveArgs(specs, ['q'], { deep: 'maybe' }), /true or false/));
  test('unknown option lists options', () => assert.throws(() => resolveArgs(specs, ['q'], { nope: '1' }), (e) => /--nope/.test(e.message) && /--limit/.test(e.hint)));
  test('extra positionals rejected', () => assert.throws(() => resolveArgs(specs, ['a', 'b'], {}), /Unexpected argument/));
  test('last repeated scalar wins', () => assert.equal(resolveArgs(specs, ['q'], { limit: ['1', '2'] }).limit, 2));
  test('trailing list positional swallows the rest', () => assert.deepEqual(resolveArgs([{ name: 'ids', positional: true, type: 'list' }], ['a', 'b,c'], {}), { ids: ['a', 'b', 'c'] }));
});

describe('output', () => {
  const rows = [{ a: 1, b: 'x,y', c: { d: 1 } }, { a: 22, b: 'he said "hi"', e: [1, 2] }];
  test('format aliases', () => assert.deepEqual(['yml', 'markdown', 'ndjson', 'txt'].map(normalizeFormat), ['yaml', 'md', 'jsonl', 'plain']));
  test('bad format', () => assert.throws(() => normalizeFormat('xml'), UsageError));
  test('json + envelope', () => {
    assert.deepEqual(JSON.parse(render(rows, 'json')), rows);
    assert.deepEqual(JSON.parse(render(rows, 'json', { envelope: true, meta: { n: 1 } })), { ok: true, data: rows, meta: { n: 1 } });
    assert.equal(render([1], 'json', { compact: true }), '[1]');
  });
  test('jsonl', () => assert.equal(render(rows, 'jsonl').split('\n').length, 2));
  test('csv escaping', () => assert.equal(render(rows, 'csv'), 'a,b,c,e\n1,"x,y","{""d"":1}",\n22,"he said ""hi""",,"1, 2"'));
  test('tsv flattens tabs/newlines', () => assert.equal(render([{ a: 'x\ty\nz' }], 'tsv'), 'a\nx y z'));
  test('markdown table escapes pipes', () => assert.equal(render([{ a: 'x|y' }], 'md'), '| a |\n| --- |\n| x\\|y |'));
  test('explicit columns order', () => assert.equal(render(rows, 'csv', { columns: ['b', 'a'] }).split('\n')[0], 'b,a'));
  test('table alignment and numbers right-aligned', () => {
    const t = renderTable([{ n: 1, s: 'a' }, { n: 100, s: 'bb' }], { width: 80 });
    assert.deepEqual(t.split('\n'), ['  n  s', '───  ──', '  1  a', '100  bb']);
  });
  test('table fits the terminal', () => {
    const t = renderTable([{ a: 'x'.repeat(200), b: 'y'.repeat(200) }], { width: 60 });
    for (const line of t.split('\n')) assert.ok(displayWidth(line) <= 60, line.length);
  });
  test('table of an object is key/value', () => assert.match(render({ k: 'v' }, 'table', { width: 80 }), /key\s+value[\s\S]*k\s+v/));
  test('empty table', () => assert.equal(render([], 'table'), '(no results)'));
  test('yaml', () => {
    assert.equal(renderYaml({ a: 1, b: 'yes', c: [1, { d: 'x y' }], e: {}, f: 'line1\nline2', g: null, 'h k': '10' }),
      'a: 1\nb: "yes"\nc:\n  - 1\n  - d: x y\ne: {}\nf: |-\n  line1\n  line2\ng: null\nh k: "10"');
  });
  test('plain', () => { assert.equal(render('s', 'plain'), 's'); assert.equal(render({ a: 1 }, 'plain'), 'a: 1'); assert.equal(render(rows, 'plain', { columns: ['a'] }), '1\n22'); });
  test('wide characters', () => { assert.equal(displayWidth('漢字'), 4); assert.equal(displayWidth('a🎉'), 3); assert.equal(displayWidth('é'), 1); });
  test('truncate wide strings to width', () => { const s = truncateTo('漢字漢字漢字', 5); assert.ok(displayWidth(s) <= 5); assert.ok(s.endsWith('…')); });
  test('toRows from scalars', () => { assert.deepEqual(toRows([1, 2]).rows, [{ value: 1 }, { value: 2 }]); assert.deepEqual(toRows(null).rows, []); });
  test('cellText', () => assert.deepEqual([cellText(null), cellText([1, [2]]), cellText(true)], ['', '1, 2', 'true']));
  test('projectFields with dotted paths', () => assert.deepEqual(projectFields([{ a: { b: 1 }, c: 2, l: [5] }], ['a.b', 'l.0', 'zz']), [{ 'a.b': 1, 'l.0': 5, zz: undefined }]));
});
