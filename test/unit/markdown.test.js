import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from '../../src/html/select.js';
import { toMarkdown, extractArticle } from '../../src/html/markdown.js';

const md = (html, base) => toMarkdown(parseHTML(html), base);

describe('toMarkdown', () => {
  test('headings and paragraphs', () => assert.equal(md('<h1>T</h1><p>a <b>b</b> <i>c</i></p><h3>s</h3>'), '# T\n\na **b** _c_\n\n### s\n'));
  test('links resolve, anchors/js links become text', () => assert.equal(md('<p><a href="/x">X</a> <a href="#top">T</a> <a href="javascript:void 0">J</a></p>', 'https://s.test/a/'), '[X](https://s.test/x) T J\n'));
  test('images', () => assert.equal(md('<img src="i.png" alt="a*b">', 'https://s.test/'), '![a\\*b](https://s.test/i.png)\n'));
  test('data: images are dropped', () => assert.equal(md('<p>x<img src="data:image/png;base64,AAA"></p>'), 'x\n'));
  test('lists, nested and ordered', () => assert.equal(md('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol start="3"><li>x</li><li>y</li></ol>'), '- a\n  - b\n- c\n\n3. x\n4. y\n'));
  test('code blocks keep whitespace and language', () => assert.equal(md('<pre><code class="language-js">if (a) {\n  b();\n}</code></pre>'), '```js\nif (a) {\n  b();\n}\n```\n'));
  test('inline code with backticks', () => assert.equal(md('<p><code>a`b</code></p>'), '``a`b``\n'));
  test('blockquote', () => assert.equal(md('<blockquote><p>q1</p><p>q2</p></blockquote>'), '> q1\n>\n> q2\n'));
  test('tables', () => assert.equal(md('<table><tr><th>a</th><th>b</th></tr><tr><td>1|2</td><td>3</td></tr></table>'), '| a | b |\n| --- | --- |\n| 1\\|2 | 3 |\n'));
  test('markdown characters are escaped in text', () => assert.equal(md('<p>use *stars* and [brackets]</p>'), 'use \\*stars\\* and \\[brackets\\]\n'));
  test('scripts and forms vanish', () => assert.equal(md('<p>a</p><script>x</script><button>b</button><input value=z>'), 'a\n'));
  test('hr and br', () => assert.equal(md('<p>a<br>b</p><hr><p>c</p>'), 'a\\\nb\n\n---\n\nc\n'));
});

describe('extractArticle', () => {
  const page = `<html lang="en"><head><title>Fallback</title>
    <meta property="og:title" content="The Real Title"><meta name="author" content="Jo Writer">
    <meta property="article:published_time" content="2024-05-01T00:00:00Z"><meta property="og:site_name" content="Site">
  </head><body>
    <header><nav><a href="/">Home</a><a href="/a">About</a></nav></header>
    <div class="sidebar"><a href="/1">l1</a><a href="/2">l2</a></div>
    <div class="post-content">
      <h1>The Real Title</h1>
      <p>${'This is meaningful prose, with commas, and length. '.repeat(8)}</p>
      <p>${'Another paragraph of article text, still going. '.repeat(6)}</p>
      <div class="share-buttons"><a href="/s">Share</a></div>
      <ul class="related"><li><a href="/r">Related</a></li></ul>
    </div>
    <div class="comments">Bad comment, spam, junk, more junk, again junk.</div>
    <footer>© footer</footer>
  </body></html>`;
  const a = extractArticle(page, 'https://site.test/post');
  test('metadata', () => {
    assert.equal(a.title, 'The Real Title');
    assert.equal(a.byline, 'Jo Writer');
    assert.equal(a.published, '2024-05-01T00:00:00Z');
    assert.equal(a.site, 'Site');
    assert.equal(a.lang, 'en');
  });
  test('main content found, chrome removed', () => {
    assert.match(a.markdown, /meaningful prose/);
    assert.match(a.markdown, /Another paragraph/);
    for (const junk of ['Home', 'l1', 'Share', 'Related', 'spam', 'footer']) assert.doesNotMatch(a.markdown, new RegExp(junk), junk);
  });
  test('word count', () => assert.ok(a.words > 100));
  test('falls back to <title> and body', () => {
    const b = extractArticle('<html><head><title>Only</title></head><body><p>short</p></body></html>');
    assert.equal(b.title, 'Only');
    assert.equal(b.markdown, 'short\n');
  });
  test('prefers <article>', () => assert.match(extractArticle(`<body><div><p>${'noise, '.repeat(50)}</p></div><article><p>${'real text here. '.repeat(20)}</p></article></body>`).markdown, /^real text/));
});
