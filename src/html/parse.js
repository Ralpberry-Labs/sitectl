// A forgiving HTML/XML parser producing a light DOM. Hand-rolled single-pass scanner:
// no regex backtracking over the whole document, handles unclosed tags, void elements,
// raw-text elements (script/style), implicit end tags (p, li, td...) and CDATA in XML mode.

import { decodeEntities } from '../core/helpers.js';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'template', 'xmp']);
// Opening one of these closes an open element of the listed tags.
const AUTO_CLOSE = {
  p: ['p'], li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'],
  option: ['option'], optgroup: ['optgroup', 'option'], thead: ['tbody', 'tfoot'], tbody: ['thead', 'tbody', 'tfoot'], tfoot: ['thead', 'tbody'],
  rt: ['rt', 'rp'], rp: ['rt', 'rp'],
};
const BLOCK_CLOSES_P = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'dl', 'fieldset', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'pre', 'section', 'table', 'ul', 'figure', 'details']);
// Scopes that stop an implicit close from walking further up.
const SCOPE = new Set(['table', 'ul', 'ol', 'dl', 'select', 'html', 'body', 'div', 'td', 'th', 'blockquote', 'section', 'article']);

export class Node {
  constructor(type, parent = null) { this.type = type; this.parent = parent; }
}

export class Element extends Node {
  constructor(tag, attrs, parent) {
    super('element', parent);
    this.tag = tag;
    this.attrs = attrs;
    this.children = [];
  }
  get id() { return this.attrs.id ?? ''; }
  get classList() {
    if (this._classes === undefined) this._classes = (this.attrs.class || '').split(/\s+/).filter(Boolean);
    return this._classes;
  }
  get elementChildren() { return this.children.filter((c) => c.type === 'element'); }
  attr(name) { const v = this.attrs[name.toLowerCase()] ?? this.attrs[name]; return v === undefined ? null : v; }
  /** Raw text, concatenated. */
  rawText() {
    let out = '';
    const walk = (n) => {
      for (const c of n.children) {
        if (c.type === 'text') out += c.text;
        else if (c.type === 'element' && c.tag !== 'script' && c.tag !== 'style') {
          if (c.tag === 'br') out += '\n';
          walk(c);
          if (BLOCK_CLOSES_P.has(c.tag) || c.tag === 'p' || c.tag === 'li' || c.tag === 'tr') out += '\n';
        }
      }
    };
    walk(this);
    return out;
  }
  /** Visible text with whitespace collapsed. */
  text() { return this.rawText().replace(/\s+/g, ' ').trim(); }
  html() { return this.children.map(serialize).join(''); }
  outerHtml() { return serialize(this); }
  querySelectorAll(sel) { return selectAll(this, sel); }
  querySelector(sel) { return selectOne(this, sel); }
  *descendants() {
    const stack = [...this.children].reverse();
    while (stack.length) {
      const n = stack.pop();
      if (n.type !== 'element') continue;
      yield n;
      for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
    }
  }
}

export class Text extends Node {
  constructor(text, parent) { super('text', parent); this.text = text; }
}

export class Document extends Element {
  constructor(xml = false) { super('#document', {}, null); this.type = 'document'; this.xml = xml; }
}

// Late-bound to avoid a cycle with select.js
let selectAll, selectOne;
export function _bindSelect(all, one) { selectAll = all; selectOne = one; }

function isNameChar(code) {
  return (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || (code >= 48 && code <= 57) || code === 45 || code === 95 || code === 58 || code === 46 || code > 127;
}
function isSpace(code) { return code === 32 || code === 9 || code === 10 || code === 13 || code === 12; }

/** Parse a document. `xml: true` keeps tag-name case, disables HTML void/raw/implicit rules. */
export function parseHTML(src, { xml = false } = {}) {
  const s = String(src ?? '');
  const doc = new Document(xml);
  let cur = doc;
  let i = 0;
  const n = s.length;
  const norm = xml ? (t) => t : (t) => t.toLowerCase();

  const pushText = (text) => {
    if (!text) return;
    const last = cur.children[cur.children.length - 1];
    const t = decodeEntities(text);
    if (last && last.type === 'text') last.text += t;
    else cur.children.push(new Text(t, cur));
  };

  const closeTag = (tag) => {
    // Walk up to find a matching open element; ignore stray end tags.
    for (let e = cur; e && e !== doc; e = e.parent) {
      if (e.tag === tag) { cur = e.parent; return; }
      if (!xml && SCOPE.has(e.tag) && e.tag !== tag && (tag === 'li' || tag === 'p' || tag === 'td' || tag === 'tr' || tag === 'dd' || tag === 'dt')) return;
    }
  };

  while (i < n) {
    const lt = s.indexOf('<', i);
    if (lt === -1) { pushText(s.slice(i)); break; }
    if (lt > i) pushText(s.slice(i, lt));
    i = lt;
    const next = s.charCodeAt(i + 1);

    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (s.startsWith('<![CDATA[', i)) {
      const end = s.indexOf(']]>', i + 9);
      const text = s.slice(i + 9, end === -1 ? n : end);
      cur.children.push(new Text(text, cur));
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (next === 33 /* ! */ || next === 63 /* ? */) { // doctype / processing instruction
      const end = s.indexOf('>', i);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (next === 47 /* / */) {
      let j = i + 2;
      while (j < n && isNameChar(s.charCodeAt(j))) j++;
      const tag = norm(s.slice(i + 2, j));
      const end = s.indexOf('>', j);
      i = end === -1 ? n : end + 1;
      if (tag) closeTag(tag);
      continue;
    }
    // Start tag?
    let j = i + 1;
    if (!((next >= 97 && next <= 122) || (next >= 65 && next <= 90))) { pushText('<'); i++; continue; }
    while (j < n && isNameChar(s.charCodeAt(j))) j++;
    const tag = norm(s.slice(i + 1, j));
    const attrs = {};
    let selfClose = false;
    // attributes
    for (;;) {
      while (j < n && isSpace(s.charCodeAt(j))) j++;
      if (j >= n) break;
      const c = s[j];
      if (c === '>') { j++; break; }
      if (c === '/' && s[j + 1] === '>') { selfClose = true; j += 2; break; }
      if (c === '/') { j++; continue; }
      let k = j;
      while (k < n && !isSpace(s.charCodeAt(k)) && s[k] !== '=' && s[k] !== '>' && !(s[k] === '/' && s[k + 1] === '>')) k++;
      const name = norm(s.slice(j, k));
      j = k;
      while (j < n && isSpace(s.charCodeAt(j))) j++;
      let value = '';
      if (s[j] === '=') {
        j++;
        while (j < n && isSpace(s.charCodeAt(j))) j++;
        const q = s[j];
        if (q === '"' || q === "'") {
          const end = s.indexOf(q, j + 1);
          value = s.slice(j + 1, end === -1 ? n : end);
          j = end === -1 ? n : end + 1;
        } else {
          let e = j;
          while (e < n && !isSpace(s.charCodeAt(e)) && s[e] !== '>') e++;
          value = s.slice(j, e);
          j = e;
        }
      }
      if (name && !(name in attrs)) attrs[name] = decodeEntities(value);
    }
    i = j;

    if (!xml) {
      const closes = AUTO_CLOSE[tag];
      if (closes) {
        for (let e = cur; e && e !== doc; e = e.parent) {
          if (closes.includes(e.tag)) { cur = e.parent; break; }
          if (SCOPE.has(e.tag)) break;
        }
      }
      if (BLOCK_CLOSES_P.has(tag)) {
        for (let e = cur; e && e !== doc; e = e.parent) {
          if (e.tag === 'p') { cur = e.parent; break; }
          if (SCOPE.has(e.tag) || BLOCK_CLOSES_P.has(e.tag)) break;
        }
      }
    }
    const el = new Element(tag, attrs, cur);
    cur.children.push(el);
    if (selfClose || (!xml && VOID.has(tag))) continue;
    if (!xml && RAW.has(tag)) {
      const endRe = new RegExp(`</${tag}\\s*>`, 'ig');
      endRe.lastIndex = i;
      const m = endRe.exec(s);
      const body = s.slice(i, m ? m.index : n);
      if (body) el.children.push(new Text(tag === 'title' || tag === 'textarea' ? decodeEntities(body) : body, el));
      i = m ? m.index + m[0].length : n;
      continue;
    }
    cur = el;
  }
  return doc;
}

const escText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (t) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

export function serialize(node) {
  if (node.type === 'text') return node.parent && RAW.has(node.parent.tag) ? node.text : escText(node.text);
  if (node.type === 'document') return node.children.map(serialize).join('');
  const attrs = Object.entries(node.attrs).map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${escAttr(v)}"`)).join('');
  if (VOID.has(node.tag)) return `<${node.tag}${attrs}>`;
  return `<${node.tag}${attrs}>${node.children.map(serialize).join('')}</${node.tag}>`;
}
