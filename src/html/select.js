// CSS selector engine. Supports: type, *, #id, .class, [attr], [attr=v|~=|^=|$=|*=||=] (with i flag),
// combinators (descendant, >, +, ~), selector lists, and pseudo-classes:
// :first-child :last-child :only-child :nth-child(an+b|odd|even) :nth-last-child :first-of-type
// :last-of-type :nth-of-type :not(sel) :has(sel) :contains(text) :empty :root
// Selectors compile once to matcher functions and are cached.

import { _bindSelect, parseHTML } from './parse.js';
import { SitectlError, EXIT } from '../core/errors.js';

class SelectorError extends SitectlError {
  constructor(message) { super(message, { code: 'SELECTOR', exit: EXIT.USAGE, hint: 'Check the CSS selector syntax' }); }
}

function tokenizeSelector(src) {
  const out = [];
  let i = 0;
  const s = src.trim();
  const readName = () => {
    const m = /^(?:\\.|[\w -￿-])+/.exec(s.slice(i));
    if (!m) throw new SelectorError(`Bad selector near "${s.slice(i)}" in "${src}"`);
    i += m[0].length;
    return m[0].replace(/\\(.)/g, '$1');
  };
  const readParen = () => {
    let depth = 1, j = i + 1, q = null;
    for (; j < s.length; j++) {
      const c = s[j];
      if (q) { if (c === q) q = null; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    if (depth !== 0) throw new SelectorError(`Unclosed "(" in "${src}"`);
    const inner = s.slice(i + 1, j);
    i = j + 1;
    return inner;
  };
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (i < s.length && !/[>+~,]/.test(s[i]) && out.length && out[out.length - 1].t !== 'comb' && out[out.length - 1].t !== 'comma') out.push({ t: 'comb', v: ' ' });
      continue;
    }
    if (c === '>' || c === '+' || c === '~') {
      if (out.length && out[out.length - 1].t === 'comb') out.pop();
      out.push({ t: 'comb', v: c }); i++;
      while (i < s.length && /\s/.test(s[i])) i++;
      continue;
    }
    if (c === ',') { if (out.length && out[out.length - 1].t === 'comb') out.pop(); out.push({ t: 'comma' }); i++; while (/\s/.test(s[i] ?? '')) i++; continue; }
    if (c === '*') { out.push({ t: 'tag', v: '*' }); i++; continue; }
    if (c === '#') { i++; out.push({ t: 'id', v: readName() }); continue; }
    if (c === '.') { i++; out.push({ t: 'class', v: readName() }); continue; }
    if (c === '[') {
      const end = findAttrEnd(s, i);
      const body = s.slice(i + 1, end).trim();
      i = end + 1;
      const m = /^([\w:.-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))\s*(i)?)?$/.exec(body);
      if (!m) throw new SelectorError(`Bad attribute selector [${body}] in "${src}"`);
      out.push({ t: 'attr', name: m[1].toLowerCase(), op: m[2], value: m[3] ?? m[4] ?? m[5], ci: !!m[6] });
      continue;
    }
    if (c === ':') {
      i++;
      if (s[i] === ':') i++; // ::pseudo-elements are ignored as names
      const name = readName().toLowerCase();
      let arg = null;
      if (s[i] === '(') arg = readParen();
      out.push({ t: 'pseudo', name, arg });
      continue;
    }
    out.push({ t: 'tag', v: readName() });
  }
  return out;
}

function findAttrEnd(s, i) {
  let q = null;
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === ']') return j;
  }
  throw new SelectorError(`Unclosed "[" in "${s}"`);
}

function parseNth(arg) {
  const a = arg.replace(/\s+/g, '').toLowerCase();
  if (a === 'odd') return [2, 1];
  if (a === 'even') return [2, 0];
  const m = /^([+-]?\d*)?n([+-]\d+)?$/.exec(a);
  if (m) {
    const k = m[1] === '' || m[1] === undefined || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]);
    return [k, Number(m[2] || 0)];
  }
  if (/^[+-]?\d+$/.test(a)) return [0, Number(a)];
  throw new SelectorError(`Bad nth expression "${arg}"`);
}
const nthMatch = ([a, b], pos) => (a === 0 ? pos === b : (pos - b) / a >= 0 && (pos - b) % a === 0);

function siblings(el) { return el.parent ? el.parent.children.filter((c) => c.type === 'element') : [el]; }

function compileCompound(tokens, xml) {
  const tests = [];
  for (const tk of tokens) {
    switch (tk.t) {
      case 'tag': {
        if (tk.v === '*') break;
        const tag = xml ? tk.v : tk.v.toLowerCase();
        tests.push((el) => el.tag === tag);
        break;
      }
      case 'id': tests.push((el) => el.attrs.id === tk.v); break;
      case 'class': tests.push((el) => el.classList.includes(tk.v)); break;
      case 'attr': {
        const { name, op, ci } = tk;
        const val = ci ? tk.value?.toLowerCase() : tk.value;
        tests.push((el) => {
          let v = el.attrs[name];
          if (v === undefined) return false;
          if (!op) return true;
          if (ci) v = v.toLowerCase();
          switch (op) {
            case '=': return v === val;
            case '~=': return v.split(/\s+/).includes(val);
            case '|=': return v === val || v.startsWith(`${val}-`);
            case '^=': return val !== '' && v.startsWith(val);
            case '$=': return val !== '' && v.endsWith(val);
            case '*=': return val !== '' && v.includes(val);
          }
          return false;
        });
        break;
      }
      case 'pseudo': tests.push(compilePseudo(tk, xml)); break;
      default: throw new SelectorError(`Unexpected token ${tk.t}`);
    }
  }
  return (el, scope) => {
    for (let i = 0; i < tests.length; i++) if (!tests[i](el, scope)) return false;
    return true;
  };
}

function compilePseudo({ name, arg }, xml) {
  switch (name) {
    case 'first-child': return (el) => siblings(el)[0] === el;
    case 'last-child': return (el) => siblings(el).at(-1) === el;
    case 'only-child': return (el) => siblings(el).length === 1;
    case 'nth-child': { const nth = parseNth(arg); return (el) => nthMatch(nth, siblings(el).indexOf(el) + 1); }
    case 'nth-last-child': { const nth = parseNth(arg); return (el) => { const s = siblings(el); return nthMatch(nth, s.length - s.indexOf(el)); }; }
    case 'first-of-type': return (el) => siblings(el).find((x) => x.tag === el.tag) === el;
    case 'last-of-type': return (el) => siblings(el).filter((x) => x.tag === el.tag).at(-1) === el;
    case 'nth-of-type': { const nth = parseNth(arg); return (el) => nthMatch(nth, siblings(el).filter((x) => x.tag === el.tag).indexOf(el) + 1); }
    case 'not': { const m = compileSelector(arg, xml); return (el) => !m(el); }
    case 'is': case 'where': return compileSelector(arg, xml);
    case 'has': {
      const rel = arg.trim();
      if (/^[>+~]/.test(rel)) {
        // :has(> x) — relative to the element itself
        const inner = compileSelector(`:scope ${rel}`, xml);
        return (el) => { for (const d of el.descendants()) if (inner(d, el)) return true; for (const s of siblings(el)) if (inner(s, el)) return true; return false; };
      }
      const m = compileSelector(rel, xml);
      return (el) => { for (const d of el.descendants()) if (m(d)) return true; return false; };
    }
    case 'contains': {
      const needle = arg.trim().replace(/^["']|["']$/g, '').toLowerCase();
      return (el) => el.text().toLowerCase().includes(needle);
    }
    case 'empty': return (el) => el.children.every((c) => c.type === 'text' && c.text.trim() === '');
    case 'root': return (el) => el.parent?.type === 'document';
    case 'scope': return (el, scope) => el === scope;
    case 'checked': return (el) => 'checked' in el.attrs || 'selected' in el.attrs;
    case 'disabled': return (el) => 'disabled' in el.attrs;
    case 'link': return (el) => el.tag === 'a' && 'href' in el.attrs;
    default: throw new SelectorError(`Unsupported pseudo-class :${name}`);
  }
}

/** Compile a selector list to `(el, scope) => boolean`. */
function compileSelector(src, xml = false) {
  const tokens = tokenizeSelector(src);
  const groups = [[]];
  for (const t of tokens) { if (t.t === 'comma') groups.push([]); else groups[groups.length - 1].push(t); }
  const matchers = groups.map((g) => {
    if (!g.length) throw new SelectorError(`Empty selector in "${src}"`);
    // Split into [compound, comb, compound, comb, ...]
    const parts = [];
    let cur = [];
    for (const t of g) {
      if (t.t === 'comb') { parts.push(compileCompound(cur, xml), t.v); cur = []; } else cur.push(t);
    }
    if (!cur.length) throw new SelectorError(`Selector ends with a combinator: "${src}"`);
    parts.push(compileCompound(cur, xml));
    return (el, scope) => matchFrom(parts, parts.length - 1, el, scope);
  });
  return matchers.length === 1 ? matchers[0] : (el, scope) => matchers.some((m) => m(el, scope));
}

function matchFrom(parts, idx, el, scope) {
  const test = parts[idx];
  if (!test(el, scope)) return false;
  if (idx === 0) return true;
  const comb = parts[idx - 1];
  const prevIdx = idx - 2;
  if (comb === '>') return !!el.parent && el.parent.type === 'element' && matchFrom(parts, prevIdx, el.parent, scope);
  if (comb === ' ') {
    for (let p = el.parent; p && p.type === 'element'; p = p.parent) if (matchFrom(parts, prevIdx, p, scope)) return true;
    return false;
  }
  const sibs = siblings(el);
  const i = sibs.indexOf(el);
  if (comb === '+') return i > 0 && matchFrom(parts, prevIdx, sibs[i - 1], scope);
  if (comb === '~') { for (let k = i - 1; k >= 0; k--) if (matchFrom(parts, prevIdx, sibs[k], scope)) return true; return false; }
  return false;
}

const cache = new Map();
function getMatcher(sel, xml) {
  const key = (xml ? 'x:' : 'h:') + sel;
  let m = cache.get(key);
  if (!m) {
    m = compileSelector(sel, xml);
    if (cache.size > 2000) cache.clear();
    cache.set(key, m);
  }
  return m;
}

function isXml(root) {
  let r = root;
  while (r.parent) r = r.parent;
  return r.type === 'document' && r.xml;
}

export function selectAll(root, sel) {
  const m = getMatcher(sel, isXml(root));
  const out = [];
  for (const el of root.descendants()) if (m(el, root)) out.push(el);
  return out;
}

export function selectOne(root, sel) {
  const m = getMatcher(sel, isXml(root));
  for (const el of root.descendants()) if (m(el, root)) return el;
  return null;
}

export function matches(el, sel) { return getMatcher(sel, isXml(el))(el, null); }

_bindSelect(selectAll, selectOne);

/**
 * Extract a value relative to `el` from a field spec:
 *   "h2 a"          text of first match
 *   "h2 a@href"     attribute of first match (resolved against baseUrl for href/src)
 *   "@data-id"      attribute of el itself
 *   "@text" "@html" "@outer"  text / inner HTML / outer HTML
 *   "li[]" "a@href[]"  all matches as an array
 *   "a@href | trim"    any expression filters may follow (applied by the caller)
 */
export function extract(el, spec, baseUrl) {
  let s = spec.trim();
  let all = false;
  if (s.endsWith('[]')) { all = true; s = s.slice(0, -2).trim(); }
  let sel = s, attr = 'text';
  const at = findAttrMarker(s);
  if (at !== -1) { sel = s.slice(0, at).trim(); attr = s.slice(at + 1).trim(); }
  const targets = sel ? (all ? selectAll(el, sel) : [selectOne(el, sel)].filter(Boolean)) : [el];
  const vals = targets.map((t) => readAttr(t, attr, baseUrl));
  return all ? vals : vals[0] ?? null;
}

function findAttrMarker(s) {
  // last "@" that is not inside [...] or quotes
  let depth = 0, q = null, pos = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '[') depth++;
    else if (c === ']') depth--;
    else if (c === '@' && depth === 0) pos = i;
  }
  return pos;
}

function readAttr(el, attr, baseUrl) {
  switch (attr) {
    case 'text': return el.text();
    case 'rawtext': return el.rawText().trim();
    case 'html': return el.html();
    case 'outer': return el.outerHtml();
    case 'tag': return el.tag;
    default: {
      const v = el.attr(attr);
      if (v !== null && baseUrl && (attr === 'href' || attr === 'src' || attr === 'action' || attr === 'poster' || attr === 'data-src')) {
        try { return new URL(v, baseUrl).href; } catch { return v; }
      }
      return v;
    }
  }
}

export { parseHTML, SelectorError };
