// Templates: strings containing `{{ expr }}`. A string that is exactly one `{{ expr }}`
// returns the raw value (number, array, object...); mixed text interpolates as strings.
// Parsed templates are cached as arrays of literal parts and compiled expressions.

import { compile } from './expr.js';

const cache = new Map();

function scanParts(tpl) {
  const parts = [];
  let i = 0;
  while (i < tpl.length) {
    const open = tpl.indexOf('{{', i);
    if (open === -1) { parts.push(tpl.slice(i)); break; }
    if (open > i) parts.push(tpl.slice(i, open));
    // Find the matching `}}` outside string literals.
    let j = open + 2, quote = null, depth = 0;
    for (; j < tpl.length; j++) {
      const c = tpl[j];
      if (quote) { if (c === '\\') j++; else if (c === quote) quote = null; continue; }
      if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') depth++;
      else if (c === '}') { if (depth === 0 && tpl[j + 1] === '}') break; depth = Math.max(0, depth - 1); }
    }
    if (j >= tpl.length) { parts.push(tpl.slice(open)); break; }
    parts.push({ expr: compile(tpl.slice(open + 2, j).trim()) });
    i = j + 2;
  }
  return parts;
}

function compileTemplate(tpl) {
  let c = cache.get(tpl);
  if (c) return c;
  const parts = scanParts(tpl);
  if (parts.length === 1 && typeof parts[0] === 'object') {
    const e = parts[0].expr;
    c = (scope) => e(scope);
  } else if (parts.every((p) => typeof p === 'string')) {
    const s = parts.join('');
    c = () => s;
  } else {
    c = (scope) => {
      let out = '';
      for (const p of parts) {
        if (typeof p === 'string') out += p;
        else { const v = p.expr(scope); out += v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); }
      }
      return out;
    };
  }
  if (cache.size > 5000) cache.clear();
  cache.set(tpl, c);
  return c;
}

export function hasTemplate(v) {
  return typeof v === 'string' && v.includes('{{');
}

/** Render a template value. Objects and arrays are rendered deeply. */
export function render(value, scope) {
  if (typeof value === 'string') return value.includes('{{') ? compileTemplate(value)(scope) : value;
  if (Array.isArray(value)) return value.map((v) => render(v, scope));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = render(v, scope);
    return out;
  }
  return value;
}

/** Collect identifier roots referenced by a template, e.g. "item", "args". Cheap heuristic. */
export function referencesItem(value) {
  if (typeof value === 'string') return /\{\{[^}]*\b(item|index)\b/.test(value);
  if (Array.isArray(value)) return value.some(referencesItem);
  if (value && typeof value === 'object') return Object.values(value).some(referencesItem);
  return false;
}
