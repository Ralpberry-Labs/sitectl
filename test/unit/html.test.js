import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML, selectAll, selectOne, extract, matches } from '../../src/html/select.js';
import { serialize } from '../../src/html/parse.js';

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><title>T &amp; T</title><meta name="description" content="desc"><style>p{color:red}</style>
<script>if (a < b && "</div>") {}</script></head>
<body>
  <!-- a comment <p>not real</p> -->
  <div id="main" class="container wide">
    <h1 class="title">Hello <em>World</em></h1>
    <ul class="list">
      <li class="item first" data-id="1"><a href="/one">One</a><span class="score">10</span>
      <li class="item" data-id="2"><a href="https://ex.com/two">Two</a><span class="score">20</span>
      <li class="item last" data-id="3"><a href="three">Three</a>
        <ul><li class="sub">nested</li></ul>
    </ul>
    <p>First para<p>Second para with <br>break
    <table><tr><th>a<th>b<tr><td>1<td>2</table>
    <input type="text" name="q" value="x" disabled>
    <img src="/i.png" alt="pic">
    <a href="#top">top</a> &lt;not a tag&gt; 5 < 6
  </div>
  <div class="empty"></div>
  <p lang="en-US">lang</p>
</body></html>`;

const doc = parseHTML(PAGE);
const texts = (sel) => selectAll(doc, sel).map((e) => e.text());

describe('parser', () => {
  test('title with entity', () => assert.equal(selectOne(doc, 'title').text(), 'T & T'));
  test('script is raw text and does not break the tree', () => {
    assert.match(selectOne(doc, 'script').rawText(), /"<\/div>"/);
    assert.ok(selectOne(doc, '#main'));
  });
  test('comments are dropped', () => assert.equal(texts('p').includes('not real'), false));
  test('implicit </li>', () => assert.equal(selectAll(doc, 'ul.list > li').length, 3));
  test('nested list stays nested', () => assert.equal(selectOne(doc, 'li.sub').parent.parent.attr('data-id'), '3'));
  test('implicit </p>', () => assert.deepEqual(texts('#main > p'), ['First para', 'Second para with break']));
  test('implicit table cells', () => assert.deepEqual([texts('th'), texts('td')], [['a', 'b'], ['1', '2']]));
  test('void elements have no children', () => assert.equal(selectOne(doc, 'input').children.length, 0));
  test('boolean attributes', () => assert.equal(selectOne(doc, 'input').attr('disabled'), ''));
  test('stray < is text', () => assert.match(selectOne(doc, '#main').text(), /5 < 6/));
  test('entities decoded in text', () => assert.match(selectOne(doc, '#main').text(), /<not a tag>/));
  test('unclosed tags at EOF', () => assert.equal(parseHTML('<div><p>a<span>b').text(), 'ab'));
  test('attributes: unquoted, single quotes, no value', () => {
    const d = parseHTML(`<a href=/x data-a='1' hidden x="a&quot;b">`);
    const a = selectOne(d, 'a');
    assert.deepEqual([a.attr('href'), a.attr('data-a'), a.attr('hidden'), a.attr('x')], ['/x', '1', '', 'a"b']);
  });
  test('uppercase tags normalise in html mode', () => assert.ok(selectOne(parseHTML('<DIV CLASS="A">x</DIV>'), 'div.A')));
  test('self-closing in html', () => assert.equal(selectAll(parseHTML('<div/><span>x</span>'), 'span').length, 1));
  test('empty input', () => assert.equal(parseHTML('').children.length, 0));
  test('garbage does not throw', () => { for (const s of ['<', '<<>>', '</>', '<a href="', '<!--', '<![CDATA[', '<a =x>', '<1>']) parseHTML(s); });
  test('serialize round trip keeps structure', () => {
    const s = serialize(parseHTML('<div class="a"><p>x &amp; y</p><br></div>'));
    assert.equal(s, '<div class="a"><p>x &amp; y</p><br></div>');
  });
  test('deeply nested input does not overflow', () => {
    const deep = '<div>'.repeat(20000) + 'x' + '</div>'.repeat(20000);
    assert.equal(selectAll(parseHTML(deep), 'div').length, 20000);
  });
});

describe('xml mode', () => {
  const xml = parseHTML(`<?xml version="1.0"?><rss><channel><item><title>A</title><link>http://a</link><dc:creator>Ann</dc:creator><description><![CDATA[<b>bold</b> & more]]></description></item><item><title>B</title><Link>http://b</Link></item></channel></rss>`, { xml: true });
  test('case-sensitive tags', () => assert.deepEqual([selectAll(xml, 'link').length, selectAll(xml, 'Link').length], [1, 1]));
  test('link is not void in xml', () => assert.equal(selectOne(xml, 'link').text(), 'http://a'));
  test('CDATA kept verbatim', () => assert.equal(selectOne(xml, 'description').text(), '<b>bold</b> & more'));
  test('namespaced tags via escape', () => assert.equal(selectOne(xml, 'dc\\:creator').text(), 'Ann'));
});

describe('selectors', () => {
  const cases = [
    ['li', 4], ['ul > li', 4], ['ul.list > li', 3], ['.item', 3], ['li.item.first', 1], ['#main', 1], ['div#main.container', 1],
    ['[data-id]', 3], ['[data-id="2"]', 1], ['[data-id=2]', 1], ['[class~=wide]', 1], ['[href^=https]', 1], ['[href$=".png"]', 0], ['[src$=".png"]', 1],
    ['[href*=ex]', 1], ['[lang|=en]', 2], ['[CLASS=item i]', 1], ['[class="ITEM" i]', 1], ['li + li', 2], ['li.first ~ li', 2], ['h1 em', 1], ['body > em', 0],
    ['li:first-child', 2], ['li:last-child', 2], ['li:nth-child(2)', 1], ['li:nth-child(odd)', 3], ['li:nth-child(2n+1)', 3], ['ul.list li:nth-child(-n+2)', 3],
    ['li:nth-last-child(1)', 2], ['li:not(.first)', 3], ['li:has(a[href^=http])', 1], ['li:contains("two")', 1], ['div:empty', 1], ['html:root', 1],
    ['h1, input, img', 3], ['*', null], ['a:first-of-type', null], ['span:nth-of-type(1)', 2], ['li:has(> ul)', 1], ['li:is(.first, .last)', 2],
    ['input:disabled', 1], ['a:link', 4],
  ];
  for (const [sel, n] of cases) test(sel, () => { const got = selectAll(doc, sel).length; if (n === null) assert.ok(got > 0); else assert.equal(got, n); });
  test('selectOne returns first in document order', () => assert.equal(selectOne(doc, 'li').attr('data-id'), '1'));
  test('scoped selection', () => assert.equal(selectAll(selectOne(doc, 'li.last'), 'li').length, 1));
  test('matches()', () => assert.ok(matches(selectOne(doc, 'li'), 'ul > .item')));
  test('bad selectors throw', () => { for (const s of ['li[', ':nth-child(x)', 'li >', ':unknownpseudo', '']) assert.throws(() => selectAll(doc, s)); });
});

describe('extract', () => {
  const li = selectOne(doc, 'li.item');
  const base = 'https://site.test/dir/';
  test('text of descendant', () => assert.equal(extract(li, 'a'), 'One'));
  test('attribute', () => assert.equal(extract(li, 'a@href'), '/one'));
  test('href resolves against base', () => assert.equal(extract(li, 'a@href', base), 'https://site.test/one'));
  test('relative href resolves', () => assert.equal(extract(selectOne(doc, 'li.last'), 'a@href', base), 'https://site.test/dir/three'));
  test('own attribute', () => assert.equal(extract(li, '@data-id'), '1'));
  test('own text', () => assert.equal(extract(li, '@text'), 'One10'));
  test('html/outer/tag', () => assert.deepEqual([extract(li, 'span@html'), extract(li, 'span@outer'), extract(li, 'span@tag')], ['10', '<span class="score">10</span>', 'span']));
  test('missing gives null', () => assert.equal(extract(li, '.nope'), null));
  test('all matches', () => assert.deepEqual(extract(doc, 'ul.list > li@data-id[]'), ['1', '2', '3']));
  test('@ inside attribute selector is not the marker', () => assert.equal(extract(parseHTML('<a data-x="a@b" href="/h">t</a>'), 'a[data-x="a@b"]@href'), '/h'));
});
