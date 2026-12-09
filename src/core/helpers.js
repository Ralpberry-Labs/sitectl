// Whitelisted functions available inside expressions, both as calls `upper(x)`
// and as pipe filters `x | upper`. Every helper is total: bad input yields a sensible
// empty value instead of throwing, because scraped data is messy.

import { ExprError } from './errors.js';

const isNil = (v) => v === null || v === undefined;
const toStr = (v) => (isNil(v) ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const toArr = (v) => (Array.isArray(v) ? v : isNil(v) ? [] : [v]);
const MAX_REPEAT = 10_000;

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
export const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•', laquo: '«', raquo: '»', times: '×', euro: '€', pound: '£', yen: '¥', cent: '¢', deg: '°' };
export { decodeEntities };

function safeRegex(pattern, flags = '') {
  if (typeof pattern !== 'string') throw new ExprError('Regex pattern must be a string');
  if (pattern.length > 500) throw new ExprError('Regex pattern too long');
  try { return new RegExp(pattern, flags.replace(/[^gimsuy]/g, '')); } catch (e) { throw new ExprError(`Bad regex /${pattern}/: ${e.message}`); }
}

function toDate(v) {
  if (isNil(v) || v === '') return null;
  if (v instanceof Date) return v;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v); // seconds or ms
  if (/^\d{9,13}$/.test(String(v))) return toDate(Number(v));
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function ago(v, now = Date.now()) {
  const d = toDate(v);
  if (!d) return '';
  let s = Math.round((now - d.getTime()) / 1000);
  const future = s < 0; s = Math.abs(s);
  const units = [['y', 31536000], ['mo', 2592000], ['d', 86400], ['h', 3600], ['m', 60], ['s', 1]];
  for (const [u, n] of units) if (s >= n || u === 's') { const k = Math.floor(s / n); return future ? `in ${k}${u}` : `${k}${u} ago`; }
  return '';
}

function compact(n, digits = 1) {
  const x = Number(n);
  if (!Number.isFinite(x)) return toStr(n);
  const abs = Math.abs(x);
  for (const [suffix, v] of [['T', 1e12], ['B', 1e9], ['M', 1e6], ['K', 1e3]]) {
    if (abs >= v) return `${+(x / v).toFixed(digits)}${suffix}`;
  }
  return String(x);
}

function parseNum(v) {
  if (typeof v === 'number') return v;
  if (isNil(v)) return NaN;
  const s = String(v).trim().replace(/[,\s_]/g, '');
  const m = s.match(/^(-?\d*\.?\d+)([kmbt])?$/i);
  if (m) {
    const mult = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2]?.toLowerCase()] ?? 1;
    return Number(m[1]) * mult;
  }
  return Number(s);
}

function stripHtml(v) {
  return decodeEntities(toStr(v).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function get(obj, path, dflt) {
  let cur = obj;
  for (const part of String(path).split('.').filter(Boolean)) {
    if (cur === null || typeof cur !== 'object') return dflt;
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') return dflt;
    cur = Array.isArray(cur) && /^-?\d+$/.test(part) ? cur.at(Number(part)) : Object.hasOwn(cur, part) ? cur[part] : undefined;
  }
  return cur === undefined ? dflt : cur;
}

/** Replacement for replace/replace_re: a string, or an expression arrow `(m, g1, g2) => ...`. */
function replacer(b) {
  if (typeof b !== 'function') return toStr(b);
  return (...m) => {
    const groups = typeof m.at(-1) === 'object' && m.at(-1) !== null ? m.slice(0, -3) : m.slice(0, -2);
    return toStr(b(...groups));
  };
}

export const HELPERS = Object.freeze({
  // types
  int: (v) => { const n = parseNum(v); return Number.isFinite(n) ? Math.trunc(n) : null; },
  float: (v) => { const n = parseNum(v); return Number.isFinite(n) ? n : null; },
  num: (v) => { const n = parseNum(v); return Number.isFinite(n) ? n : null; },
  str: toStr,
  bool: (v) => (typeof v === 'string' ? !['', '0', 'false', 'no', 'off'].includes(v.toLowerCase()) : !!v),
  json: (v, indent) => JSON.stringify(v, null, indent),
  parse_json: (v) => { try { return JSON.parse(toStr(v)); } catch { return null; } },
  type: (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v),
  is_empty: (v) => isNil(v) || v === '' || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && Object.keys(v).length === 0),

  // strings
  lower: (v) => toStr(v).toLowerCase(),
  upper: (v) => toStr(v).toUpperCase(),
  title: (v) => toStr(v).replace(/\b\w/g, (c) => c.toUpperCase()),
  trim: (v) => toStr(v).trim(),
  squish: (v) => toStr(v).replace(/\s+/g, ' ').trim(),
  truncate: (v, n = 80, end = '…') => { const s = toStr(v); return s.length > n ? s.slice(0, Math.max(0, n - end.length)).trimEnd() + end : s; },
  replace: (v, a, b = '') => toStr(v).replaceAll(toStr(a), replacer(b)),
  replace_re: (v, re, b = '', flags = 'g') => toStr(v).replace(safeRegex(re, flags), replacer(b)),
  split: (v, sep = ',') => toStr(v).split(toStr(sep)),
  match: (v, re, group = 0, flags = '') => { const m = toStr(v).match(safeRegex(re, flags)); return m ? (m[group] ?? null) : null; },
  match_all: (v, re, group = 0) => [...toStr(v).matchAll(safeRegex(re, 'g'))].map((m) => m[group] ?? null),
  test: (v, re, flags = '') => safeRegex(re, flags).test(toStr(v)),
  starts_with: (v, p) => toStr(v).startsWith(toStr(p)),
  ends_with: (v, p) => toStr(v).endsWith(toStr(p)),
  contains: (v, p) => (Array.isArray(v) ? v.includes(p) : toStr(v).toLowerCase().includes(toStr(p).toLowerCase())),
  pad: (v, n, c = ' ') => toStr(v).padStart(n, c),
  slug: (v) => toStr(v).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  strip_html: stripHtml,
  decode_entities: (v) => decodeEntities(toStr(v)),
  url_encode: (v) => encodeURIComponent(toStr(v)),
  url_decode: (v) => { try { return decodeURIComponent(toStr(v)); } catch { return toStr(v); } },
  url_join: (base, rel) => { try { return new URL(toStr(rel), toStr(base)).href; } catch { return toStr(rel); } },
  host: (v) => { try { return new URL(toStr(v)).hostname.replace(/^www\./, ''); } catch { return ''; } },
  query: (obj) => new URLSearchParams(Object.entries(obj ?? {}).filter(([, x]) => !isNil(x) && x !== '').map(([k, x]) => [k, toStr(x)])).toString(),
  base64: (v) => Buffer.from(toStr(v)).toString('base64'),
  unbase64: (v) => Buffer.from(toStr(v), 'base64').toString('utf8'),

  // values
  default: (v, d) => (isNil(v) || v === '' || (typeof v === 'number' && Number.isNaN(v)) ? d : v),
  coalesce: (...vals) => vals.find((v) => !isNil(v) && v !== ''),
  get,
  len: (v) => (isNil(v) ? 0 : typeof v === 'string' || Array.isArray(v) ? v.length : typeof v === 'object' ? Object.keys(v).length : String(v).length),
  keys: (v) => (v && typeof v === 'object' ? Object.keys(v) : []),
  values: (v) => (v && typeof v === 'object' ? Object.values(v) : []),
  entries: (v) => (v && typeof v === 'object' ? Object.entries(v).map(([key, value]) => ({ key, value })) : []),
  pick: (v, ...ks) => { const out = {}; for (const k of ks.flat()) if (v && Object.hasOwn(v, k)) out[k] = v[k]; return out; },

  // arrays
  first: (v) => (typeof v === 'string' ? v[0] : toArr(v)[0]),
  last: (v) => (typeof v === 'string' ? v.at(-1) : toArr(v).at(-1)),
  join: (v, sep = ', ') => toArr(v).map(toStr).join(sep),
  compact: (v) => toArr(v).filter((x) => !isNil(x) && x !== ''),
  unique: (v) => [...new Set(toArr(v))],
  flatten: (v, depth = 1) => toArr(v).flat(depth),
  pluck: (v, key) => toArr(v).map((x) => get(x, key)),
  sum: (v) => toArr(v).reduce((a, b) => a + (Number(b) || 0), 0),
  avg: (v) => { const a = toArr(v); return a.length ? a.reduce((x, y) => x + (Number(y) || 0), 0) / a.length : null; },
  min: (...v) => { const a = v.flat().map(Number).filter(Number.isFinite); return a.length ? Math.min(...a) : null; },
  max: (...v) => { const a = v.flat().map(Number).filter(Number.isFinite); return a.length ? Math.max(...a) : null; },
  count: (v) => toArr(v).length,
  range: (a, b, step = 1) => { if (b === undefined) { b = a; a = 0; } const out = []; for (let i = a; step > 0 ? i < b : i > b; i += step) { out.push(i); if (out.length > 100_000) break; } return out; },
  sort_by: (v, key, dir = 'asc') => [...toArr(v)].sort((x, y) => cmp(get(x, key), get(y, key)) * (dir === 'desc' ? -1 : 1)),
  slice: (v, a, b) => (typeof v === 'string' ? v.slice(a, b) : toArr(v).slice(a, b)),
  zip: (...arrs) => { const n = Math.min(...arrs.map((a) => toArr(a).length)); return Array.from({ length: n }, (_, i) => arrs.map((a) => a[i])); },

  // numbers
  round: (v, d = 0) => { const n = Number(v); if (!Number.isFinite(n)) return null; const f = 10 ** d; return Math.round(n * f) / f; },
  abs: (v) => Math.abs(Number(v)),
  floor: (v) => Math.floor(Number(v)),
  ceil: (v) => Math.ceil(Number(v)),
  clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v))),
  compact_num: compact,
  percent: (v, d = 1) => (Number.isFinite(Number(v)) ? `${(Number(v) * 100).toFixed(d)}%` : ''),
  bytes: (v) => { let n = Number(v); if (!Number.isFinite(n)) return ''; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; } return `${+n.toFixed(1)} ${u[i]}`; },
  number: (v, locale = 'en-US') => (Number.isFinite(Number(v)) ? Number(v).toLocaleString(locale) : toStr(v)),

  // dates
  now: () => Date.now(),
  date: (v, fmt = 'iso') => {
    const d = toDate(v);
    if (!d) return '';
    if (fmt === 'iso') return d.toISOString();
    if (fmt === 'date') return d.toISOString().slice(0, 10);
    if (fmt === 'time') return d.toISOString().slice(11, 19);
    if (fmt === 'unix') return Math.floor(d.getTime() / 1000);
    if (fmt === 'ms') return d.getTime();
    return d.toISOString().slice(0, 16).replace('T', ' ');
  },
  ago,
  timestamp: (v) => { const d = toDate(v); return d ? Math.floor(d.getTime() / 1000) : null; },
});

function cmp(a, b) {
  if (a === b) return 0;
  if (isNil(a)) return 1;
  if (isNil(b)) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const na = Number(a), nb = Number(b);
  if (a !== '' && b !== '' && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}
export { cmp, toDate, parseNum, stripHtml, get };

const fnOrKey = (f) => (typeof f === 'function' ? f : (x) => get(x, f));

export const STRING_METHODS = Object.freeze({
  slice: (s, a, b) => s.slice(a, b),
  substring: (s, a, b) => s.substring(a, b),
  toLowerCase: (s) => s.toLowerCase(),
  toUpperCase: (s) => s.toUpperCase(),
  trim: (s) => s.trim(),
  trimStart: (s) => s.trimStart(),
  trimEnd: (s) => s.trimEnd(),
  split: (s, sep, lim) => s.split(toStr(sep), lim),
  replace: (s, a, b) => s.replace(toStr(a), replacer(b)),
  replaceAll: (s, a, b) => s.replaceAll(toStr(a), toStr(b)),
  includes: (s, x) => s.includes(toStr(x)),
  startsWith: (s, x) => s.startsWith(toStr(x)),
  endsWith: (s, x) => s.endsWith(toStr(x)),
  indexOf: (s, x) => s.indexOf(toStr(x)),
  lastIndexOf: (s, x) => s.lastIndexOf(toStr(x)),
  padStart: (s, n, c) => s.padStart(Math.min(n, MAX_REPEAT), c),
  padEnd: (s, n, c) => s.padEnd(Math.min(n, MAX_REPEAT), c),
  repeat: (s, n) => s.repeat(Math.min(Math.max(0, n | 0), Math.floor(MAX_REPEAT / Math.max(1, s.length)))),
  charAt: (s, i) => s.charAt(i),
  at: (s, i) => s.at(i),
  concat: (s, ...xs) => s.concat(...xs.map(toStr)),
  toString: (s) => s,
  normalize: (s, f) => s.normalize(f),
  match: (s, re, group = 0) => HELPERS.match(s, re, group),
});

export const ARRAY_METHODS = Object.freeze({
  map: (a, f) => a.map((x, i) => fnOrKey(f)(x, i)),
  filter: (a, f) => a.filter((x, i) => fnOrKey(f)(x, i)),
  find: (a, f) => a.find((x, i) => fnOrKey(f)(x, i)),
  findIndex: (a, f) => a.findIndex((x, i) => fnOrKey(f)(x, i)),
  some: (a, f) => a.some((x, i) => fnOrKey(f)(x, i)),
  every: (a, f) => a.every((x, i) => fnOrKey(f)(x, i)),
  flatMap: (a, f) => a.flatMap((x, i) => fnOrKey(f)(x, i)),
  reduce: (a, f, init) => (typeof f === 'function' ? a.reduce((acc, x, i) => f(acc, x, i), init) : init),
  join: (a, sep = ',') => a.map(toStr).join(sep),
  slice: (a, x, y) => a.slice(x, y),
  includes: (a, x) => a.includes(x),
  indexOf: (a, x) => a.indexOf(x),
  concat: (a, ...xs) => a.concat(...xs),
  flat: (a, d = 1) => a.flat(d),
  reverse: (a) => [...a].reverse(),
  sort: (a, f) => [...a].sort(typeof f === 'function' ? (x, y) => Number(f(x, y)) || 0 : cmp),
  at: (a, i) => a.at(i),
  toString: (a) => a.map(toStr).join(','),
});

export const NUMBER_METHODS = Object.freeze({
  toFixed: (n, d) => n.toFixed(Math.min(Math.max(d | 0, 0), 100)),
  toString: (n, r) => n.toString(r),
  toPrecision: (n, p) => n.toPrecision(p),
  toLocaleString: (n, l) => n.toLocaleString(l),
});

export const MATH = Object.freeze({
  min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil, round: Math.round, abs: Math.abs,
  pow: Math.pow, sqrt: Math.sqrt, log: Math.log, log10: Math.log10, sign: Math.sign, trunc: Math.trunc, random: Math.random,
  PI: Math.PI, E: Math.E,
});
