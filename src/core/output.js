// Output renderers: table, json, jsonl, csv, tsv, md, yaml, plain.
// Tables are width-aware (CJK and emoji count as two cells) and fit the terminal.

import { UsageError } from './errors.js';

export const FORMATS = ['table', 'json', 'jsonl', 'csv', 'tsv', 'md', 'yaml', 'plain'];
const ALIASES = { yml: 'yaml', markdown: 'md', ndjson: 'jsonl', txt: 'plain', text: 'plain' };

export function normalizeFormat(f) {
  const v = ALIASES[f] ?? f;
  if (!FORMATS.includes(v)) throw new UsageError(`--format must be one of: ${FORMATS.join(', ')}`, { hint: `got ${JSON.stringify(f)}` });
  return v;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function cellText(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(cellText).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function charWidth(cp) {
  if (cp === 0 || cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (cp >= 0x300 && cp <= 0x36f) return 0; // combining marks
  if (cp === 0x200b || cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) || (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x20000 && cp <= 0x3fffd)
  ) return 2;
  return 1;
}

export function displayWidth(s) {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0));
  return w;
}

export function truncateTo(s, max) {
  if (displayWidth(s) <= max) return s;
  let w = 0, out = '';
  for (const ch of s) {
    const cw = charWidth(ch.codePointAt(0));
    if (w + cw > max - 1) break;
    out += ch; w += cw;
  }
  return out + '…';
}

const padTo = (s, w, right) => { const gap = Math.max(0, w - displayWidth(s)); return right ? ' '.repeat(gap) + s : s + ' '.repeat(gap); };

/** Turn any data into rows + columns. */
export function toRows(data, columns) {
  let rows;
  if (Array.isArray(data)) rows = data.map((r) => (isObj(r) ? r : { value: r }));
  else if (isObj(data)) rows = [data];
  else rows = data === undefined || data === null ? [] : [{ value: data }];
  let cols = columns && columns.length ? columns : null;
  if (!cols) {
    const seen = new Set();
    for (const r of rows.slice(0, 200)) for (const k of Object.keys(r)) seen.add(k);
    cols = [...seen];
  }
  return { rows, cols };
}

export function renderTable(data, { columns, width = process.stdout.columns || 120, color = false } = {}) {
  const { rows, cols } = toRows(data, columns);
  if (!rows.length) return color ? '\x1b[2m(no results)\x1b[0m' : '(no results)';
  const cells = rows.map((r) => cols.map((c) => cellText(r[c]).replace(/\s+/g, ' ').trim()));
  const numeric = cols.map((_, i) => cells.every((r) => r[i] === '' || /^-?[\d,.]+%?$/.test(r[i])));
  let widths = cols.map((c, i) => Math.max(displayWidth(c), ...cells.map((r) => displayWidth(r[i]))));
  const sep = 2;
  const total = () => widths.reduce((a, b) => a + b, 0) + sep * (cols.length - 1);
  // Shrink the widest columns until the table fits.
  // Shrink the currently-widest column one cell at a time so space is shared fairly.
  let excess = total() - width;
  while (excess > 0) {
    const max = Math.max(...widths);
    if (max <= 8) break;
    widths[widths.indexOf(max)]--;
    excess--;
  }
  widths = widths.map((w, i) => Math.max(w, Math.min(displayWidth(cols[i]), 8)));
  const dim = (s) => (color ? `\x1b[2m${s}\x1b[0m` : s);
  const bold = (s) => (color ? `\x1b[1m${s}\x1b[0m` : s);
  const line = (vals, style = (s) => s) => vals.map((v, i) => style(padTo(truncateTo(v, widths[i]), widths[i], numeric[i]))).join(' '.repeat(sep)).trimEnd();
  const out = [line(cols, bold), dim(widths.map((w) => '─'.repeat(w)).join(' '.repeat(sep)))];
  for (const r of cells) out.push(line(r));
  return out.join('\n');
}

function csvCell(v, delim) {
  const s = cellText(v);
  if (delim === '\t') return s.replace(/[\t\n\r]+/g, ' ');
  return /[",\n\r]/.test(s) || s.startsWith(' ') || s.endsWith(' ') ? `"${s.replace(/"/g, '""')}"` : s;
}

export function renderDelimited(data, { columns, delim = ',' } = {}) {
  const { rows, cols } = toRows(data, columns);
  const out = [cols.map((c) => csvCell(c, delim)).join(delim)];
  for (const r of rows) out.push(cols.map((c) => csvCell(r[c], delim)).join(delim));
  return out.join('\n');
}

export function renderMarkdown(data, { columns } = {}) {
  const { rows, cols } = toRows(data, columns);
  if (!rows.length) return '_No results_';
  const esc = (v) => cellText(v).replace(/\|/g, '\\|').replace(/\n/g, '<br>');
  return [`| ${cols.map(esc).join(' | ')} |`, `|${cols.map(() => ' --- ').join('|')}|`, ...rows.map((r) => `| ${cols.map((c) => esc(r[c])).join(' | ')} |`)].join('\n');
}

const YAML_PLAIN = /^[A-Za-z_][\w .\-/]*$/;
const YAML_RESERVED = /^(true|false|yes|no|on|off|null|~|y|n)$/i;
function yamlScalar(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = String(v);
  if (s === '' || !YAML_PLAIN.test(s) || YAML_RESERVED.test(s) || /^\d/.test(s) || s.endsWith(' ') || s.includes(': ') || s.includes(' #')) return JSON.stringify(s);
  return s;
}

export function renderYaml(v, indent = 0) {
  const pad = '  '.repeat(indent);
  if (Array.isArray(v)) {
    if (!v.length) return `${pad}[]`;
    return v.map((x) => {
      if (isObj(x) && Object.keys(x).length) {
        const inner = renderYaml(x, indent + 1).split('\n');
        return `${pad}- ${inner[0].trimStart()}\n${inner.slice(1).join('\n')}`.replace(/\n$/, '');
      }
      if (Array.isArray(x) && x.length) return `${pad}-\n${renderYaml(x, indent + 1)}`;
      return `${pad}- ${Array.isArray(x) ? '[]' : isObj(x) ? '{}' : yamlScalar(x)}`;
    }).join('\n');
  }
  if (isObj(v)) {
    const keys = Object.keys(v);
    if (!keys.length) return `${pad}{}`;
    return keys.map((k) => {
      const x = v[k];
      const key = YAML_PLAIN.test(k) && !YAML_RESERVED.test(k) ? k : JSON.stringify(k);
      if ((isObj(x) && Object.keys(x).length) || (Array.isArray(x) && x.length)) return `${pad}${key}:\n${renderYaml(x, indent + 1)}`;
      if (typeof x === 'string' && x.includes('\n')) return `${pad}${key}: |-\n${x.split('\n').map((l) => `${pad}  ${l}`).join('\n')}`;
      return `${pad}${key}: ${Array.isArray(x) ? '[]' : isObj(x) ? '{}' : yamlScalar(x)}`;
    }).join('\n');
  }
  return pad + yamlScalar(v);
}

export function renderPlain(data, { columns } = {}) {
  if (typeof data === 'string') return data;
  if (!Array.isArray(data)) {
    if (isObj(data)) return Object.entries(data).map(([k, v]) => `${k}: ${cellText(v)}`).join('\n');
    return cellText(data);
  }
  const { rows, cols } = toRows(data, columns);
  return rows.map((r) => cols.map((c) => cellText(r[c])).filter(Boolean).join('\t')).join('\n');
}

/** Render `data` in `format`. `envelope` wraps JSON output for agents. */
export function render(data, format, opts = {}) {
  switch (format) {
    case 'json': return JSON.stringify(opts.envelope ? { ok: true, data, ...(opts.meta ? { meta: opts.meta } : {}) } : data, null, opts.compact ? 0 : 2);
    case 'jsonl': return (Array.isArray(data) ? data : [data]).map((r) => JSON.stringify(r)).join('\n');
    case 'csv': return renderDelimited(data, { ...opts, delim: ',' });
    case 'tsv': return renderDelimited(data, { ...opts, delim: '\t' });
    case 'md': return renderMarkdown(data, opts);
    case 'yaml': return renderYaml(data);
    case 'plain': return renderPlain(data, opts);
    case 'table':
      if (typeof data === 'string') return data;
      if (isObj(data) && !opts.columns) return renderTable(Object.entries(data).map(([key, value]) => ({ key, value })), opts);
      return renderTable(data, opts);
    default: throw new UsageError(`Unknown format ${format}`);
  }
}

/** Keep only `fields` (dotted paths allowed) on each row, in that order. */
export function projectFields(data, fields) {
  if (!fields?.length) return data;
  const pick = (r) => {
    if (!isObj(r)) return r;
    const out = {};
    for (const f of fields) {
      let cur = r;
      for (const p of f.split('.')) cur = isObj(cur) && Object.hasOwn(cur, p) ? cur[p] : Array.isArray(cur) && /^\d+$/.test(p) ? cur[Number(p)] : undefined;
      out[f] = cur;
    }
    return out;
  };
  return Array.isArray(data) ? data.map(pick) : pick(data);
}
