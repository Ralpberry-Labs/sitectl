import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, parse, tokenize, compile } from '../../src/core/expr.js';
import { ExprError } from '../../src/core/errors.js';

const ev = (src, scope = {}) => evaluate(src, scope);

describe('literals and arithmetic', () => {
  const cases = [
    ['1 + 2 * 3', 7], ['(1 + 2) * 3', 9], ['10 / 4', 2.5], ['10 % 3', 1], ['-3 + 5', 2], ['+"4"', 4],
    ['2 * -3', -6], ['1_000 + 1', 1001], ['1e3', 1000], ['.5 + .5', 1], ['"a" + "b"', 'ab'], ["'it\\'s'", "it's"],
    ['"tab\\there"', 'tab\there'], ['"\\u0041"', 'A'], ['`back`', 'back'], ['true', true], ['false', false], ['null', null],
    ['undefined', undefined], ['[1, 2, 3]', [1, 2, 3]], ['[]', []], ['{a: 1, "b c": 2}', { a: 1, 'b c': 2 }], ['{}', {}],
    ['[1, ...[2, 3], 4]', [1, 2, 3, 4]], ['{...{a: 1}, b: 2}', { a: 1, b: 2 }], ['1 < 2', true], ['2 <= 2', true], ['3 > 4', false],
    ['3 >= 3', true], ['1 === 1', true], ['1 !== 2', true], ['"1" == 1', false], ['null == undefined', true], ['null != undefined', false],
    ['!0', true], ['!!"x"', true], ['typeof 1', 'number'], ['typeof []', 'array'], ['typeof null', 'null'],
    ['0 || "d"', 'd'], ['0 ?? "d"', 0], ['null ?? "d"', 'd'], ['1 && 2', 2], ['0 && 2', 0],
    ['1 ? "y" : "n"', 'y'], ['0 ? "y" : "n"', 'n'], ['1 ? 2 ? "a" : "b" : "c"', 'a'], ['true?.5:1', 0.5],
    ['2 in [1, 2]', true], ['"b" in {b: 1}', true], ['"x" in "xyz"', true], ['"z" in {b: 1}', false],
  ];
  for (const [src, want] of cases) test(src, () => assert.deepEqual(ev(src), want));
});

describe('scope, members and optional access', () => {
  const scope = { item: { a: { b: [10, 20, { c: 'deep' }] }, 'odd key': 5, n: null }, args: { limit: 3 }, index: 2 };
  test('dotted access', () => assert.equal(ev('item.a.b[2].c', scope), 'deep'));
  test('computed access', () => assert.equal(ev('item["odd key"]', scope), 5));
  test('negative index', () => assert.equal(ev('item.a.b[-1].c', scope), 'deep'));
  test('missing is undefined, never throws', () => assert.equal(ev('item.x.y.z', scope), undefined));
  test('null member is undefined', () => assert.equal(ev('item.n.foo', scope), undefined));
  test('optional chaining', () => assert.equal(ev('item?.a?.b?.length', scope), 3));
  test('string length + index', () => assert.deepEqual([ev('"abc".length'), ev('"abc"[1]'), ev('"abc"[-1]')], [3, 'b', 'c']));
  test('index arithmetic', () => assert.equal(ev('index + 1', scope), 3));
  test('unknown identifier is undefined', () => assert.equal(ev('nope', scope), undefined));
  test('Math', () => assert.deepEqual([ev('Math.max(1, 5, 3)'), ev('Math.floor(2.7)'), ev('Math.PI > 3')], [5, 2, true]));
  test('object keys from scope with shorthand', () => assert.deepEqual(ev('{index}', scope), { index: 2 }));
});

describe('methods and arrows', () => {
  const s = { xs: [3, 1, 2], people: [{ n: 'a', age: 30 }, { n: 'b', age: 20 }], str: '  Hello World  ' };
  test('array map with arrow', () => assert.deepEqual(ev('xs.map(x => x * 2)', s), [6, 2, 4]));
  test('arrow with index', () => assert.deepEqual(ev('xs.map((x, i) => x + i)', s), [3, 2, 4]));
  test('filter', () => assert.deepEqual(ev('people.filter(p => p.age > 25).map(p => p.n)', s), ['a']));
  test('map by key string', () => assert.deepEqual(ev('people.map("n")', s), ['a', 'b']));
  test('find/some/every', () => assert.deepEqual([ev('people.find(p => p.n == "b").age', s), ev('xs.some(x => x > 2)', s), ev('xs.every(x => x > 2)', s)], [20, true, false]));
  test('sort does not mutate', () => { const scope = { xs: [3, 1, 2] }; assert.deepEqual(ev('xs.sort()', scope), [1, 2, 3]); assert.deepEqual(scope.xs, [3, 1, 2]); });
  test('reverse does not mutate', () => { const scope = { xs: [1, 2] }; ev('xs.reverse()', scope); assert.deepEqual(scope.xs, [1, 2]); });
  test('reduce', () => assert.equal(ev('xs.reduce((a, b) => a + b, 0)', s), 6));
  test('string methods chain', () => assert.equal(ev('str.trim().toLowerCase().split(" ").join("-")', s), 'hello-world'));
  test('string replaceAll is literal', () => assert.equal(ev('"a.b.c".replaceAll(".", "/")'), 'a/b/c'));
  test('number toFixed', () => assert.equal(ev('(1.23456).toFixed(2)'), '1.23'));
  test('nested closures see outer params', () => assert.deepEqual(ev('[1, 2].map(a => [10, 20].map(b => a + b))'), [[11, 21], [12, 22]]));
  test('method on null is undefined', () => assert.equal(ev('nothing.trim()', {}), undefined));
});

describe('pipes and helpers', () => {
  test('pipe filter', () => assert.equal(ev('"Hello" | upper'), 'HELLO'));
  test('pipe chain with args', () => assert.equal(ev('"  a long sentence here " | trim | truncate(8)'), 'a long…'));
  test('pipe binds looser than ||', () => assert.equal(ev('x || "fallback" | upper', {}), 'FALLBACK'));
  test('helpers as functions', () => assert.equal(ev('join(compact([1, null, 2, ""]), "+")'), '1+2'));
  test('default', () => assert.deepEqual([ev('null | default("d")'), ev('"" | default("d")'), ev('0 | default("d")')], ['d', 'd', 0]));
  test('pipes inside brackets', () => assert.equal(ev('["a", "b"][("1" | int)]'), 'b'));
  test('|| still works next to |', () => assert.equal(ev('0 || 5 | str'), '5'));
});

describe('safety', () => {
  const bad = ['item.__proto__', 'item.constructor', 'item["constructor"]', 'item.prototype', '"x".constructor', '[].constructor', 'xs.constructor("return 1")', '({}).__proto__', '{"__proto__": 1}', 'item.__defineGetter__'];
  for (const src of bad) test(`blocks ${src}`, () => assert.throws(() => ev(src, { item: {}, xs: [] }), ExprError));
  test('inherited object members are invisible', () => assert.equal(ev('item.toString', { item: {} }), undefined));
  test('cannot call arbitrary scope values', () => assert.throws(() => ev('fn()', { fn: () => 1 }), ExprError));
  test('cannot call methods on plain objects', () => assert.throws(() => ev('item.foo()', { item: { foo: () => 1 } }), ExprError));
  test('unknown filter fails at compile time', () => assert.throws(() => compile('1 | nope'), /Unknown filter/));
  test('unknown function', () => assert.throws(() => ev('nope(1)'), /Unknown function/));
  test('no global access', () => assert.equal(ev('process', {}), undefined));
  test('no eval through helpers', () => assert.equal(ev('globalThis', {}), undefined));
  test('repeat is capped', () => assert.ok(ev('"ab".repeat(1e9)').length <= 10_000));
  test('regex helpers reject long patterns', () => assert.throws(() => ev(`test("a", "${'a'.repeat(600)}")`), /too long/));
  test('spread skips blocked keys', () => assert.deepEqual(ev('{...x}', { x: JSON.parse('{"__proto__": {"p": 1}, "ok": 2}') }), { ok: 2 }));
});

describe('syntax errors are clear', () => {
  const bad = ['1 +', '(1', '[1, 2', '"open', 'a.', '1 ? 2', '@', 'a b', '{a 1}', 'x |'];
  for (const src of bad) test(JSON.stringify(src), () => assert.throws(() => parse(src), ExprError));
});

describe('tokenizer', () => {
  test('distinguishes ?. from ternary with decimals', () => {
    assert.deepEqual(tokenize('a?.b').map((t) => t.v).slice(0, 3), ['a', '?.', 'b']);
    assert.deepEqual(tokenize('a?.5:1').map((t) => t.v).slice(0, 3), ['a', '?', 0.5]);
  });
  test('positions are reported', () => assert.match(String((() => { try { parse('1 + )'); } catch (e) { return e.message; } })()), /at 4/));
});

describe('compile cache', () => {
  test('same source returns same function', () => assert.equal(compile('a + 1'), compile('a + 1')));
  test('fast enough: 100k evals under 250 ms', () => {
    const fn = compile('item.score * 2 + (item.title | len)');
    const t0 = performance.now();
    let acc = 0;
    for (let i = 0; i < 100_000; i++) acc += fn({ item: { score: i, title: 'hello' } });
    assert.ok(acc > 0);
    assert.ok(performance.now() - t0 < 250, `took ${performance.now() - t0} ms`);
  });
});
