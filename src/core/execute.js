// Run one adapter command: build the context, run its pipeline or `run` function,
// then apply the caller's generic post-processing (where / sort / head / fields).

import { runSteps } from '../pipeline/steps.js';
import { compile } from './expr.js';
import { cmp, get } from './helpers.js';
import { stats, resetStats } from './http.js';
import { EmptyResultError } from './errors.js';

export async function execute(cmd, args, opts = {}) {
  const t0 = performance.now();
  resetStats();
  let browser = null;
  let page = null;
  const trace = [];
  const ctx = {
    args,
    vars: {},
    env: {},
    concurrency: opts.concurrency,
    ua: cmd.ua,
    rate: opts.rate ?? cmd.rateLimit,
    browserFetch: !!opts.viaBrowser || cmd.auth === 'browser' || cmd.auth === 'cookie',
    log: opts.log,
    trace: opts.verbose ? (t) => { trace.push(t); opts.log?.(`step ${t.index + 1} ${t.step}: ${t.ms} ms -> ${t.size}`); } : null,
    page: async () => {
      if (page) return page;
      const { Browser } = await import('../browser/page.js');
      browser = await Browser.connect({ headless: opts.headless });
      page = await browser.page(opts.session ?? null);
      return page;
    },
  };
  ctx.root = undefined;
  let data;
  try {
    if (typeof cmd.run === 'function') {
      const { request } = await import('./http.js');
      data = await cmd.run(args, { ...ctx, request: (r) => request({ rate: ctx.rate, ...r }), steps: (s, d) => runSteps(s, d, ctx) });
    } else {
      data = await runSteps(cmd.pipeline, undefined, ctx);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
  data = postProcess(data, opts);
  if (opts.failOnEmpty && (data === null || data === undefined || (Array.isArray(data) && data.length === 0))) throw new EmptyResultError();
  const meta = {
    site: cmd.site,
    command: cmd.name,
    count: Array.isArray(data) ? data.length : data === null || data === undefined ? 0 : 1,
    ms: Math.round(performance.now() - t0),
    requests: stats.requests,
    cacheHits: stats.cacheHits,
  };
  if (opts.verbose) meta.trace = trace;
  return { data, meta };
}

export function postProcess(data, { where, sort, head, fields } = {}) {
  if (Array.isArray(data)) {
    for (const w of [].concat(where ?? [])) {
      const fn = compile(w);
      data = data.filter((item, index) => fn({ item, index, ...(item && typeof item === 'object' ? item : {}) }));
    }
    if (sort) {
      const keys = String(sort).split(',').map((k) => { k = k.trim(); const desc = k.startsWith('-') || /\s+desc$/i.test(k); return { by: k.replace(/^-/, '').replace(/\s+(asc|desc)$/i, ''), desc }; });
      data = [...data].sort((a, b) => { for (const { by, desc } of keys) { const c = cmp(get(a, by), get(b, by)); if (c) return desc ? -c : c; } return 0; });
    }
    if (head !== undefined) data = data.slice(0, Number(head));
  }
  return data;
}
