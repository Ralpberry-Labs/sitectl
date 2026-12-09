// Built-in pipeline steps. A step is `async (params, data, ctx) => data`.
// `ctx` carries args, vars, the logger and a lazy browser page.

import { render, referencesItem } from '../core/template.js';
import { compile } from '../core/expr.js';
import { request } from '../core/http.js';
import { AdapterError, SitectlError } from '../core/errors.js';
import { cmp, get as getPath } from '../core/helpers.js';
import { parseHTML, selectAll, extract } from '../html/select.js';
import { extractArticle, toMarkdown } from '../html/markdown.js';

const steps = new Map();

export function registerStep(name, fn, meta = {}) {
  if (typeof fn !== 'function') throw new AdapterError(`Step "${name}" must be a function`);
  fn.meta = meta;
  steps.set(name, fn);
}
export function getStep(name) { return steps.get(name); }
export function stepNames() { return [...steps.keys()].sort(); }

export function scopeFor(ctx, data, item, index) {
  return { args: ctx.args, vars: ctx.vars, data, item, index, root: ctx.root, env: ctx.env };
}

const asArray = (d) => (Array.isArray(d) ? d : d === null || d === undefined ? [] : [d]);

/** Run `fn` over items with at most `limit` in flight, preserving order. */
export async function mapConcurrent(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Path lookup with `*` wildcards: "data.children.*.data" maps over arrays. */
export function selectPath(data, path) {
  if (path === '' || path === '.' || path === undefined || path === null) return data;
  const parts = String(path).split('.').filter(Boolean);
  const walk = (cur, i) => {
    if (i === parts.length) return cur;
    const p = parts[i];
    if (p === '*') return asArray(cur).flatMap((x) => { const r = walk(x, i + 1); return r === undefined ? [] : [r]; });
    return walk(getPath(cur, p), i + 1);
  };
  return walk(data, 0);
}

// ---------------------------------------------------------------- data steps

registerStep('fetch', async (params, data, ctx) => {
  const spec = typeof params === 'string' ? { url: params } : { ...params };
  const perItem = spec.each ?? (Array.isArray(data) && referencesItem(spec));
  const concurrency = Number(spec.concurrency ?? ctx.concurrency ?? 16);
  const one = async (item, index) => {
    const r = render({ url: spec.url, method: spec.method, query: spec.query, headers: spec.headers, body: spec.body, json: spec.json, form: spec.form }, scopeFor(ctx, data, item, index));
    if (!r.url) throw new AdapterError('fetch step needs a url');
    const opts = { ...r, as: spec.as, ua: spec.ua ?? ctx.ua, okStatus: spec.okStatus, timeoutMs: spec.timeout !== undefined ? Number(spec.timeout) * 1000 : undefined, retries: spec.retries, rate: spec.rate ?? ctx.rate, cacheTtlMs: spec.cache !== undefined ? Number(spec.cache) * 1000 : undefined };
    try {
      const res = spec.browser || ctx.browserFetch ? await browserFetch(ctx, opts) : await request(opts);
      ctx.vars.url = res.url;
      ctx.vars.status = res.status;
      return res.body;
    } catch (err) {
      if (spec.skipErrors && perItem) { ctx.log?.(`skip: ${err.message}`); return undefined; }
      throw err;
    }
  };
  if (perItem) {
    const results = await mapConcurrent(asArray(data), concurrency, one);
    return spec.skipErrors ? results.filter((x) => x !== undefined) : results;
  }
  return one(undefined, 0);
}, { doc: 'HTTP request. String url or {url, method, query, headers, json, form, body, as, ua, each, concurrency, cache (s), timeout (s), retries, browser, skipErrors, okStatus}' });

async function browserFetch(ctx, opts) {
  const page = await ctx.page();
  const res = await page.fetch(opts);
  const { decodeBody } = await import('../core/http.js');
  return { ...res, body: decodeBody(res.text, opts.as || 'auto', res.headers?.['content-type']) };
}

registerStep('select', (path, data, ctx) => selectPath(data, render(path, scopeFor(ctx, data))), { doc: 'Pick a sub-path, e.g. "data.children.*.data"' });
registerStep('path', (path, data) => selectPath(data, path));

registerStep('value', (tpl, data, ctx) => render(tpl, scopeFor(ctx, data)), { doc: 'Replace data with a rendered template' });

registerStep('map', (tpl, data, ctx) => {
  const items = asArray(data);
  if (typeof tpl === 'string') return items.map((item, index) => render(tpl, scopeFor(ctx, data, item, index)));
  const entries = Object.entries(tpl);
  return items.map((item, index) => {
    const scope = scopeFor(ctx, data, item, index);
    const out = {};
    for (const [k, v] of entries) { out[k] = render(v, scope); scope.out = out; }
    return out;
  });
}, { doc: 'Transform each item. Object of templates or a single template' });

registerStep('extend', (tpl, data, ctx) => asArray(data).map((item, index) => ({ ...item, ...render(tpl, scopeFor(ctx, data, item, index)) })), { doc: 'Add fields to each item' });

registerStep('filter', (expr, data, ctx) => {
  const fn = compile(String(expr).replace(/^\{\{|\}\}$/g, ''));
  return asArray(data).filter((item, index) => fn(scopeFor(ctx, data, item, index)));
}, { doc: 'Keep items where the expression is truthy' });

registerStep('sort', (spec, data, ctx) => {
  const keys = (Array.isArray(spec) ? spec : typeof spec === 'string' ? spec.split(',') : [spec]).map((k) => {
    if (typeof k === 'object') return { by: k.by, desc: /^desc/i.test(k.order ?? '') };
    let s = String(render(k.trim(), scopeFor(ctx, data))).trim();
    let desc = false;
    if (s.startsWith('-')) { desc = true; s = s.slice(1); }
    const m = s.match(/^(.*?)\s+(asc|desc)$/i);
    if (m) { s = m[1]; desc = m[2].toLowerCase() === 'desc'; }
    return { by: s, desc };
  });
  return [...asArray(data)].sort((a, b) => {
    for (const { by, desc } of keys) {
      const c = cmp(getPath(a, by), getPath(b, by));
      if (c) return desc ? -c : c;
    }
    return 0;
  });
}, { doc: 'Sort by fields: "score desc", "-score", ["a", "-b"]' });

registerStep('limit', (n, data, ctx) => {
  const v = Number(render(n, scopeFor(ctx, data)));
  if (!Array.isArray(data) || !Number.isFinite(v)) return data;
  return data.slice(0, Math.max(0, v));
}, { doc: 'Keep the first N items' });

registerStep('skip', (n, data, ctx) => (Array.isArray(data) ? data.slice(Math.max(0, Number(render(n, scopeFor(ctx, data))) || 0)) : data));

registerStep('unique', (key, data, ctx) => {
  const seen = new Set();
  return asArray(data).filter((item, index) => {
    const k = key === true || key === null ? JSON.stringify(item) : typeof key === 'string' && key.includes('{{') ? render(key, scopeFor(ctx, data, item, index)) : getPath(item, key);
    const sk = typeof k === 'object' ? JSON.stringify(k) : k;
    if (seen.has(sk)) return false;
    seen.add(sk);
    return true;
  });
}, { doc: 'De-duplicate items by a field or template' });

registerStep('flatten', (depth, data) => asArray(data).flat(Number(depth) || 1));

registerStep('reverse', (_p, data) => [...asArray(data)].reverse());

registerStep('set', (vars, data, ctx) => {
  const scope = scopeFor(ctx, data);
  for (const [k, v] of Object.entries(vars)) ctx.vars[k] = render(v, scope);
  return data;
}, { doc: 'Store values in vars for later steps' });

registerStep('assert', (spec, data, ctx) => {
  const { expr, message } = typeof spec === 'string' ? { expr: spec } : spec;
  if (!compile(expr)(scopeFor(ctx, data))) throw new SitectlError(render(message ?? `Assertion failed: ${expr}`, scopeFor(ctx, data)), { code: 'ASSERT', exit: 65 });
  return data;
}, { doc: 'Fail with a clear error unless expr holds' });

registerStep('json', (spec, data, ctx) => {
  const src = spec && typeof spec === 'object' && spec.from ? render(spec.from, scopeFor(ctx, data)) : data;
  if (typeof src !== 'string') return src;
  let text = src.trim();
  if (spec && typeof spec === 'object' && spec.between) {
    const [a, b] = spec.between;
    const i = text.indexOf(a);
    if (i < 0) throw new AdapterError(`json: marker ${JSON.stringify(a)} not found`);
    const j = text.indexOf(b, i + a.length);
    text = text.slice(i + a.length, j < 0 ? undefined : j);
  }
  try { return JSON.parse(text); } catch (e) { throw new AdapterError(`json: could not parse (${e.message})`); }
}, { doc: 'Parse a JSON string (optionally between two markers)' });

function htmlStep(xml) {
  return (spec, data, ctx) => {
    const s = typeof spec === 'string' ? { select: spec } : spec || {};
    const base = s.base ? render(s.base, scopeFor(ctx, data)) : ctx.vars.url;
    const docs = (s.from ? asArray(data).map((item, index) => render(s.from, scopeFor(ctx, data, item, index))) : [data]);
    const out = [];
    docs.forEach((src, di) => {
      const doc = typeof src === 'string' ? parseHTML(src, { xml }) : src;
      if (!doc || typeof doc.querySelectorAll !== 'function') throw new AdapterError(`${xml ? 'xml' : 'html'} step expects markup text`);
      const nodes = s.select ? selectAll(doc, s.select) : [doc];
      const parentItem = s.from ? asArray(data)[di] : undefined;
      for (const el of nodes) {
        if (!s.fields) { out.push(s.attr ? extract(el, `@${s.attr}`, base) : el.text()); continue; }
        const row = {};
        for (const [k, f] of Object.entries(s.fields)) row[k] = fieldValue(el, f, base, ctx, row, parentItem);
        out.push(row);
      }
    });
    return s.first ? out[0] ?? null : out;
  };
}

function fieldValue(el, f, base, ctx, row, parentItem) {
  if (f && typeof f === 'object') {
    // nested list: { select, fields }
    const nodes = f.select ? selectAll(el, f.select) : [el];
    if (!f.fields) return nodes.map((n) => n.text());
    return nodes.map((n) => { const r = {}; for (const [k, ff] of Object.entries(f.fields)) r[k] = fieldValue(n, ff, base, ctx, r); return r; });
  }
  const spec = String(f);
  // "selector@attr | filter(...)" — split on the first top-level pipe that is not "||"
  const pipe = spec.search(/\s\|\s/);
  const raw = extract(el, pipe === -1 ? spec : spec.slice(0, pipe), base);
  if (pipe === -1) return raw;
  return compile(`value ${spec.slice(pipe)}`)({ value: raw, row, item: parentItem, args: ctx.args, vars: ctx.vars });
}

registerStep('html', htmlStep(false), { doc: 'Scrape HTML: {select, fields: {name: "css@attr | filter"}, from, first}' });
registerStep('xml', htmlStep(true), { doc: 'Scrape XML/RSS/Atom, same spec as html' });

registerStep('article', (spec, data, ctx) => {
  if (typeof data !== 'string') throw new AdapterError('article step expects HTML text');
  return extractArticle(data, ctx.vars.url);
}, { doc: 'Extract readable article {title, byline, markdown, ...} from HTML' });

registerStep('markdown', (spec, data, ctx) => {
  const doc = parseHTML(String(data ?? ''));
  return toMarkdown(doc, ctx.vars.url);
});

registerStep('regex', (spec, data, ctx) => {
  const s = typeof spec === 'string' ? { pattern: spec } : spec;
  const re = new RegExp(s.pattern, (s.flags ?? '').replace('g', '') + 'g');
  const text = s.from ? String(render(s.from, scopeFor(ctx, data))) : String(data ?? '');
  const out = [];
  for (const m of text.matchAll(re)) {
    if (!s.fields) out.push(m[1] ?? m[0]);
    else { const row = {}; for (const [k, g] of Object.entries(s.fields)) row[k] = typeof g === 'number' ? m[g] ?? null : m.groups?.[g] ?? null; out.push(row); }
    if (out.length >= 100_000) break;
  }
  return out;
}, { doc: 'Regex matches: {pattern, flags, fields: {name: group}}' });

registerStep('parallel', async (branches, data, ctx) => {
  const run = (b) => runSteps(b, data, { ...ctx, vars: { ...ctx.vars } });
  if (Array.isArray(branches)) return (await Promise.all(branches.map(run))).flatMap(asArray);
  if (!branches || typeof branches !== 'object') throw new AdapterError('parallel expects an array of step lists or an object of named step lists');
  const names = Object.keys(branches);
  const results = await Promise.all(names.map((n) => run(branches[n])));
  return Object.fromEntries(names.map((n, i) => [n, results[i]]));
}, { doc: 'Run sub-pipelines concurrently: [[...], [...]] concatenates results, {a: [...], b: [...]} returns {a, b}' });

registerStep('paginate', async (spec, data, ctx) => {
  const pages = Number(render(spec.pages ?? 1, scopeFor(ctx, data)));
  const want = spec.limit !== undefined ? Number(render(spec.limit, scopeFor(ctx, data))) : Infinity;
  const start = Number(spec.start ?? 1);
  const all = [];
  for (let p = start; p < start + pages; p++) {
    const chunk = asArray(await runSteps(spec.steps, data, { ...ctx, vars: { ...ctx.vars, page: p, cursor: ctx.vars.cursor } }));
    if (spec.cursor) ctx.vars.cursor = render(spec.cursor, scopeFor(ctx, data));
    all.push(...chunk);
    if (!chunk.length || all.length >= want) break;
  }
  return Number.isFinite(want) ? all.slice(0, want) : all;
}, { doc: 'Repeat sub-steps for vars.page = start..start+pages-1, concatenating, stopping on an empty page' });

registerStep('tap', (spec, data, ctx) => {
  ctx.log?.(`tap: ${JSON.stringify(spec ? render(spec, scopeFor(ctx, data)) : data)?.slice(0, 500)}`);
  return data;
});

// ---------------------------------------------------------------- browser steps

const pageStep = (fn) => async (params, data, ctx) => fn(await ctx.page(), params, data, ctx);

registerStep('open', pageStep(async (page, p, data, ctx) => {
  const url = render(typeof p === 'string' ? p : p.url, scopeFor(ctx, data));
  await page.goto(url, { waitUntil: p.waitUntil });
  ctx.vars.url = url;
  return data;
}), { doc: 'Browser: navigate to a URL', browser: true });

registerStep('wait', pageStep(async (page, p, data, ctx) => {
  if (typeof p === 'number') await new Promise((r) => setTimeout(r, p));
  else await page.waitFor(render(typeof p === 'string' ? p : p.selector, scopeFor(ctx, data)), { timeout: p.timeout, text: p.text });
  return data;
}), { browser: true, doc: 'Browser: wait for a selector, text or ms' });

registerStep('click', pageStep(async (page, p, data, ctx) => { await page.click(render(p, scopeFor(ctx, data))); return data; }), { browser: true });
registerStep('type', pageStep(async (page, p, data, ctx) => {
  const r = render(p, scopeFor(ctx, data));
  await page.type(r.selector, String(r.text), { submit: r.submit });
  return data;
}), { browser: true });
registerStep('scroll', pageStep(async (page, p) => { await page.scroll(typeof p === 'number' ? p : p?.times ?? 3); return undefined; }), { browser: true });
registerStep('eval', pageStep(async (page, p, data, ctx) => page.evaluate(render(p, scopeFor(ctx, data)))), { browser: true, doc: 'Browser: evaluate JS in the page, returns its value' });
registerStep('content', pageStep(async (page) => page.content()), { browser: true, doc: 'Browser: page HTML' });
registerStep('snapshot', pageStep(async (page) => page.snapshot()), { browser: true });

// ---------------------------------------------------------------- runner

export async function runSteps(stepList, data, ctx) {
  let cur = data;
  for (const [i, step] of (stepList || []).entries()) {
    const entries = Object.entries(step);
    if (entries.length !== 1) throw new AdapterError(`Step #${i + 1} must have exactly one key, got: ${Object.keys(step).join(', ') || '(none)'}`);
    const [name, params] = entries[0];
    const fn = steps.get(name);
    if (!fn) throw new AdapterError(`Unknown step "${name}"`, { hint: `Known steps: ${stepNames().join(', ')}` });
    const t0 = performance.now();
    cur = await fn(params, cur, ctx);
    if (ctx.trace) ctx.trace({ step: name, index: i, ms: +(performance.now() - t0).toFixed(2), size: Array.isArray(cur) ? cur.length : typeof cur });
  }
  return cur;
}
