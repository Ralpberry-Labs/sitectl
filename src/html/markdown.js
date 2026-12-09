// Readable-content extraction and HTML -> Markdown conversion.
// `extractArticle` scores candidate blocks by text density and link density (a compact
// take on readability heuristics) and `toMarkdown` renders the chosen subtree.

import { parseHTML, selectAll, selectOne } from './select.js';

const NOISE = 'script, style, noscript, template, svg, iframe, form, nav, footer, aside, header nav, [role=navigation], [role=banner], [role=contentinfo], [aria-hidden=true], .ad, .ads, .advert, .advertisement, .cookie, .cookies, .newsletter, .share, .social, .related, .comments, #comments, .sidebar, .breadcrumb, .breadcrumbs, .skip-link, button, dialog';
const NEGATIVE = /(comment|meta|footer|footnote|sidebar|sponsor|promo|related|share|social|nav|menu|banner|cookie|subscribe|popup|modal|widget|ad-|-ad\b|advert)/i;
const POSITIVE = /(article|body|content|entry|main|page|post|text|blog|story|prose|markdown)/i;

function remove(el) {
  if (!el.parent) return;
  const i = el.parent.children.indexOf(el);
  if (i >= 0) el.parent.children.splice(i, 1);
}

function linkDensity(el) {
  const total = el.text().length || 1;
  let links = 0;
  for (const a of selectAll(el, 'a')) links += a.text().length;
  return links / total;
}

function meta(doc, ...names) {
  for (const n of names) {
    const el = selectOne(doc, `meta[property="${n}"], meta[name="${n}"]`);
    const v = el?.attr('content');
    if (v) return v.trim();
  }
  return null;
}

/** Pull title/byline/date/main content out of a page. */
export function extractArticle(html, url) {
  const doc = typeof html === 'string' ? parseHTML(html) : html;
  const title = meta(doc, 'og:title', 'twitter:title') || selectOne(doc, 'title')?.text() || selectOne(doc, 'h1')?.text() || '';
  const info = {
    title: title.trim(),
    byline: meta(doc, 'author', 'article:author', 'parsely-author') || selectOne(doc, '[rel=author], .author, .byline')?.text() || null,
    published: meta(doc, 'article:published_time', 'date', 'pubdate', 'parsely-pub-date') || selectOne(doc, 'time[datetime]')?.attr('datetime') || null,
    description: meta(doc, 'og:description', 'description', 'twitter:description'),
    image: meta(doc, 'og:image', 'twitter:image'),
    site: meta(doc, 'og:site_name') || (url ? safeHost(url) : null),
    lang: selectOne(doc, 'html')?.attr('lang') || null,
  };

  for (const el of selectAll(doc, NOISE)) remove(el);

  let best = selectOne(doc, 'article') || selectOne(doc, '[itemprop=articleBody]') || selectOne(doc, 'main') || selectOne(doc, '[role=main]');
  if (!best || best.text().length < 200) {
    let bestScore = 0;
    const scores = new Map();
    for (const p of selectAll(doc, 'p, pre, td, blockquote, li')) {
      const len = p.text().length;
      if (len < 25) continue;
      const score = 1 + Math.min(Math.floor(len / 100), 3) + (p.text().split(/[,，]/).length - 1);
      for (let anc = p.parent, depth = 0; anc && anc.type === 'element' && depth < 3; anc = anc.parent, depth++) {
        scores.set(anc, (scores.get(anc) ?? classWeight(anc)) + score / (depth + 1));
      }
    }
    for (const [el, s] of scores) {
      const adj = s * (1 - linkDensity(el));
      if (adj > bestScore) { bestScore = adj; best = el; }
    }
  }
  best ??= selectOne(doc, 'body') || doc;
  // Drop link farms and very short negative-looking blocks inside the winner.
  for (const el of selectAll(best, 'div, section, ul, table')) {
    const cls = `${el.attr('class') || ''} ${el.attr('id') || ''}`;
    if (NEGATIVE.test(cls) && !POSITIVE.test(cls)) { remove(el); continue; }
    const t = el.text();
    if (t.length < 400 && linkDensity(el) > 0.6 && !selectOne(el, 'img, pre')) remove(el);
  }
  const markdown = toMarkdown(best, url);
  return { ...info, markdown, text: best.text(), words: best.text().split(/\s+/).filter(Boolean).length };
}

function classWeight(el) {
  const cls = `${el.attr('class') || ''} ${el.attr('id') || ''}`;
  let w = 0;
  if (POSITIVE.test(cls)) w += 25;
  if (NEGATIVE.test(cls)) w -= 25;
  return w;
}

function safeHost(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return null; } }

function abs(u, base) {
  if (!u) return '';
  if (!base) return u;
  try { return new URL(u, base).href; } catch { return u; }
}

const escMd = (s) => s.replace(/([\\`*_[\]])/g, '\\$1');

/** Convert an element subtree to GitHub-flavoured Markdown. */
export function toMarkdown(root, baseUrl) {
  const out = render(root, { baseUrl, listDepth: 0, pre: false });
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function inline(nodes, ctx) { return nodes.map((n) => render(n, ctx)).join(''); }

function render(node, ctx) {
  if (node.type === 'text') {
    if (ctx.pre) return node.text;
    return escMd(node.text.replace(/\s+/g, ' '));
  }
  if (node.type === 'document') return inline(node.children, ctx);
  const tag = node.tag;
  const kids = () => inline(node.children, ctx);
  switch (tag) {
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
      const t = kids().trim();
      return t ? `\n\n${'#'.repeat(Number(tag[1]))} ${t}\n\n` : '';
    }
    case 'p': case 'section': case 'article': case 'main': case 'header': case 'figure': { const t = kids().trim(); return t ? `\n\n${t}\n\n` : ''; }
    case 'div': { const t = kids(); return t.trim() ? `\n${t}\n` : ''; }
    case 'br': return '\\\n';
    case 'hr': return '\n\n---\n\n';
    case 'strong': case 'b': { const t = kids().trim(); return t ? `**${t}**` : ''; }
    case 'em': case 'i': { const t = kids().trim(); return t ? `_${t}_` : ''; }
    case 'del': case 's': case 'strike': { const t = kids().trim(); return t ? `~~${t}~~` : ''; }
    case 'code': {
      if (ctx.pre) return node.rawText();
      const t = node.rawText();
      const fence = t.includes('`') ? '``' : '`';
      return t ? `${fence}${t}${fence}` : '';
    }
    case 'pre': {
      const codeEl = node.children.find((c) => c.type === 'element' && c.tag === 'code');
      const lang = (codeEl?.attr('class') || node.attr('class') || '').match(/(?:language|lang)-([\w+-]+)/)?.[1] ?? '';
      const t = (codeEl ?? node).rawText().replace(/\n+$/, '');
      return `\n\n\`\`\`${lang}\n${t}\n\`\`\`\n\n`;
    }
    case 'a': {
      const t = kids().trim();
      const href = node.attr('href');
      if (!href || href.startsWith('javascript:') || href.startsWith('#')) return t;
      return t ? `[${t}](${abs(href, ctx.baseUrl)})` : '';
    }
    case 'img': {
      const src = node.attr('src') || node.attr('data-src');
      if (!src || src.startsWith('data:')) return '';
      return `![${escMd(node.attr('alt') || '')}](${abs(src, ctx.baseUrl)})`;
    }
    case 'blockquote': {
      const t = kids().trim();
      return t ? `\n\n${t.replace(/\n{3,}/g, '\n\n').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')}\n\n` : '';
    }
    case 'ul': case 'ol': {
      const items = node.children.filter((c) => c.type === 'element' && c.tag === 'li');
      const inner = { ...ctx, listDepth: ctx.listDepth + 1 };
      const pad = '';
      const start = Number(node.attr('start') || 1);
      const lines = items.map((li, i) => {
        const marker = tag === 'ol' ? `${start + i}.` : '-';
        const body = inline(li.children, inner).trim().replace(/\n{2,}/g, '\n').replace(/\n/g, `\n${pad}  `);
        return `${pad}${marker} ${body}`;
      });
      return `\n\n${lines.join('\n')}\n\n`;
    }
    case 'li': return `- ${kids().trim()}\n`;
    case 'table': return renderTable(node, ctx);
    case 'dl': return `\n\n${kids()}\n\n`;
    case 'dt': return `\n**${kids().trim()}**\n`;
    case 'dd': return `: ${kids().trim()}\n`;
    case 'sup': return `^${kids()}`;
    case 'figcaption': { const t = kids().trim(); return t ? `\n_${t}_\n` : ''; }
    case 'script': case 'style': case 'noscript': case 'template': case 'svg': case 'head': case 'button': case 'input': case 'select': case 'iframe': return '';
    default: return kids();
  }
}

function renderTable(table, ctx) {
  const rows = selectAll(table, 'tr').filter((tr) => {
    // skip rows belonging to nested tables
    for (let p = tr.parent; p; p = p.parent) if (p.tag === 'table') return p === table;
    return false;
  });
  if (!rows.length) return '';
  const cells = rows.map((tr) => tr.children.filter((c) => c.type === 'element' && (c.tag === 'td' || c.tag === 'th'))
    .map((c) => inline(c.children, ctx).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()));
  const width = Math.max(...cells.map((r) => r.length));
  if (width === 0) return '';
  const norm = cells.map((r) => [...r, ...Array(width - r.length).fill('')]);
  const [head, ...body] = norm;
  const line = (r) => `| ${r.join(' | ')} |`;
  return `\n\n${line(head)}\n|${' --- |'.repeat(width)}\n${body.map(line).join('\n')}\n\n`;
}
