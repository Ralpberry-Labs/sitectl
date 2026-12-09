import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { HELPERS as H, cmp, parseNum, toDate, decodeEntities } from '../../src/core/helpers.js';
import { render, referencesItem, hasTemplate } from '../../src/core/template.js';

describe('number parsing', () => {
  const cases = [['1,234', 1234], ['1.5k', 1500], ['2M', 2e6], ['3.2b', 3.2e9], [' 42 ', 42], ['1_000', 1000], ['-7', -7], ['abc', NaN]];
  for (const [i, o] of cases) test(i, () => assert.ok(Object.is(parseNum(i), o) || parseNum(i) === o));
  test('int/float/num', () => assert.deepEqual([H.int('12.9'), H.float('1.5k'), H.num('x'), H.int(null)], [12, 1500, null, null]));
});

describe('strings', () => {
  test('case + trim', () => assert.deepEqual([H.upper('a'), H.lower('B'), H.title('hello world'), H.trim('  x ')], ['A', 'b', 'Hello World', 'x']));
  test('squish', () => assert.equal(H.squish(' a \n\t b  '), 'a b'));
  test('truncate keeps short strings', () => assert.equal(H.truncate('abc', 5), 'abc'));
  test('slug', () => assert.equal(H.slug('Héllo, Wörld! 2024'), 'hello-world-2024'));
  test('strip_html', () => assert.equal(H.strip_html('<p>Hi &amp; <b>bye</b></p><script>x()</script><p>next</p>'), 'Hi & bye\n\nnext'));
  test('decode entities incl numeric', () => assert.equal(decodeEntities('&lt;a&gt; &#39;q&#x27; &hellip; &bogus;'), "<a> 'q' … &bogus;"));
  test('match + groups', () => assert.deepEqual([H.match('v1.2.3', '(\\d+)\\.(\\d+)', 2), H.match('x', '\\d'), H.match_all('a1b22', '\\d+')], ['2', null, ['1', '22']]));
  test('replace and replace_re', () => assert.deepEqual([H.replace('a-b-c', '-', '+'), H.replace_re('a1b2', '\\d', '#')], ['a+b+c', 'a#b#']));
  test('url helpers', () => {
    assert.equal(H.url_join('https://x.com/a/b', '../c'), 'https://x.com/c');
    assert.equal(H.host('https://www.example.com/p'), 'example.com');
    assert.equal(H.query({ a: 1, b: '', c: null, d: 'x y' }), 'a=1&d=x+y');
    assert.equal(H.url_encode('a b&c'), 'a%20b%26c');
    assert.equal(H.url_decode('%zz'), '%zz');
  });
  test('contains is case-insensitive for strings', () => assert.ok(H.contains('Hello', 'ELL')));
  test('base64 roundtrip', () => assert.equal(H.unbase64(H.base64('héllo')), 'héllo'));
});

describe('values and arrays', () => {
  test('coalesce', () => assert.equal(H.coalesce(null, '', 0, 1), 0));
  test('get with path', () => assert.equal(H.get({ a: { b: [1, { c: 2 }] } }, 'a.b.1.c'), 2));
  test('get blocks proto', () => assert.equal(H.get({}, '__proto__.x', 'safe'), 'safe'));
  test('len of many types', () => assert.deepEqual([H.len('abc'), H.len([1]), H.len({ a: 1, b: 2 }), H.len(null), H.len(12345)], [3, 1, 2, 0, 5]));
  test('first/last', () => assert.deepEqual([H.first([1, 2]), H.last([1, 2]), H.first('ab'), H.first(null)], [1, 2, 'a', undefined]));
  test('unique/flatten/pluck', () => assert.deepEqual([H.unique([1, 1, 2]), H.flatten([[1], [2, [3]]]), H.pluck([{ a: 1 }, { a: 2 }], 'a')], [[1, 2], [1, 2, [3]], [1, 2]]));
  test('sum/avg/min/max', () => assert.deepEqual([H.sum([1, '2', 'x']), H.avg([2, 4]), H.min([3, 1]), H.max(3, 9, 'x'), H.avg([])], [3, 3, 1, 9, null]));
  test('range', () => assert.deepEqual([H.range(3), H.range(1, 7, 2), H.range(3, 0, -1)], [[0, 1, 2], [1, 3, 5], [3, 2, 1]]));
  test('sort_by', () => assert.deepEqual(H.sort_by([{ n: 'b' }, { n: 'a' }, { n: 'C' }], 'n').map((x) => x.n), ['a', 'b', 'C']));
  test('entries/pick', () => assert.deepEqual([H.entries({ a: 1 }), H.pick({ a: 1, b: 2 }, 'b')], [[{ key: 'a', value: 1 }], { b: 2 }]));
  test('zip', () => assert.deepEqual(H.zip([1, 2, 3], ['a', 'b']), [[1, 'a'], [2, 'b']]));
});

describe('formatting', () => {
  test('compact_num', () => assert.deepEqual([H.compact_num(999), H.compact_num(1234), H.compact_num(2_500_000), H.compact_num('x')], ['999', '1.2K', '2.5M', 'x']));
  test('bytes', () => assert.deepEqual([H.bytes(512), H.bytes(2048), H.bytes(5 * 1024 ** 3)], ['512 B', '2 KB', '5 GB']));
  test('percent/round', () => assert.deepEqual([H.percent(0.1234), H.round(1.005, 2), H.round('x')], ['12.3%', 1, null]));
});

describe('dates', () => {
  test('seconds vs milliseconds', () => assert.equal(toDate(1_700_000_000).getTime(), toDate(1_700_000_000_000).getTime()));
  test('numeric strings', () => assert.equal(toDate('1700000000').toISOString(), '2023-11-14T22:13:20.000Z'));
  test('date formats', () => {
    assert.equal(H.date('2024-03-05T10:20:30Z', 'date'), '2024-03-05');
    assert.equal(H.date('2024-03-05T10:20:30Z', 'time'), '10:20:30');
    assert.equal(H.date('2024-03-05T10:20:30Z', 'unix'), 1709634030);
    assert.equal(H.date('garbage'), '');
  });
  test('ago', () => {
    const now = Date.now();
    assert.equal(H.ago(now - 90_000), '1m ago');
    assert.equal(H.ago(now - 3 * 86400_000), '3d ago');
    assert.equal(H.ago(now + 7200_000).startsWith('in '), true);
    assert.equal(H.ago(null), '');
  });
});

describe('cmp ordering', () => {
  test('numbers and numeric strings', () => assert.deepEqual(['10', '9', '100'].sort(cmp), ['9', '10', '100']));
  test('nulls last', () => assert.deepEqual([null, 2, undefined, 1].sort(cmp), [1, 2, null, undefined]));
  test('natural string order', () => assert.deepEqual(['item10', 'item2', 'Item1'].sort(cmp), ['Item1', 'item2', 'item10']));
});

describe('templates', () => {
  const scope = { item: { n: 5, tags: ['a', 'b'] }, args: { q: 'x y' } };
  test('single expression returns raw value', () => assert.deepEqual(render('{{ item.tags }}', scope), ['a', 'b']));
  test('number stays a number', () => assert.equal(render('{{ item.n * 2 }}', scope), 10));
  test('interpolation', () => assert.equal(render('n={{ item.n }}, q={{ args.q | url_encode }}', scope), 'n=5, q=x%20y'));
  test('null interpolates empty', () => assert.equal(render('[{{ item.none }}]', scope), '[]'));
  test('objects interpolate as JSON', () => assert.equal(render('t={{ item.tags }}', scope), 't=["a","b"]'));
  test('braces in strings do not end the expression', () => assert.equal(render('{{ "}}" + "x" }}', scope), '}}x'));
  test('object literal inside expression', () => assert.equal(render('{{ {a: 1}.a }}', scope), 1));
  test('deep render of objects/arrays', () => assert.deepEqual(render({ a: '{{ item.n }}', b: ['{{ args.q }}', 3], c: null }, scope), { a: 5, b: ['x y', 3], c: null }));
  test('plain strings pass through', () => assert.equal(render('no templates', scope), 'no templates'));
  test('unterminated template stays literal', () => assert.equal(render('a {{ b', scope), 'a {{ b'));
  test('referencesItem', () => assert.deepEqual([referencesItem({ url: 'x/{{ item.id }}' }), referencesItem('{{ args.q }}'), referencesItem(['{{ index }}'])], [true, false, true]));
  test('hasTemplate', () => assert.deepEqual([hasTemplate('a{{b}}'), hasTemplate('ab'), hasTemplate(3)], [true, false, false]));
});
