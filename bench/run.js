#!/usr/bin/env node
// Micro + macro benchmarks. Everything runs locally (a loopback server simulates latency),
// so numbers are reproducible and never hit real sites.
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.SITECTL_HOME = mkdtempSync(join(tmpdir(), 'sitectl-bench-'));
const { compile } = await import('../src/core/expr.js');
const { parseHTML, selectAll, extract } = await import('../src/html/select.js');
const { runSteps } = await import('../src/pipeline/steps.js');
const { configureHttp, request } = await import('../src/core/http.js');
const { extractArticle } = await import('../src/html/markdown.js');

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sitectl.js');
const rows = [];
const fmt = (n) => (n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(n >= 10 ? 1 : 2));
async function bench(name, fn, { runs = 5, unit = 'ms', per } = {}) {
  await fn();
  const times = [];
  for (let i = 0; i < runs; i++) { const t0 = performance.now(); await fn(); times.push(performance.now() - t0); }
  times.sort((a, b) => a - b);
  const med = times[Math.floor(times.length / 2)];
  const row = { benchmark: name, median: `${fmt(med)} ms` };
  if (per) row.throughput = `${fmt(per / (med / 1000))} ${unit}/s`;
  rows.push(row);
  console.error(`${name}: ${row.median}${row.throughput ? ` (${row.throughput})` : ''}`);
}

// 1. CLI cold start
await bench('cold start: sitectl --version', () => spawnSync(process.execPath, [BIN, '--version']), { runs: 9 });
await bench('cold start: sitectl list (all adapters)', () => spawnSync(process.execPath, [BIN, 'list', '-f', 'json']), { runs: 5 });

// 2. Expression engine
const fn = compile('item.score * 2 + (item.title | len) > 10 ? upper(item.by) : "x"');
const items = Array.from({ length: 1_000_000 }, (_, i) => ({ score: i, title: 'hello world', by: 'pg' }));
await bench('expressions: 1M compiled evals', () => { for (const item of items) fn({ item }); }, { per: 1_000_000, unit: 'evals' });

// 3. HTML parsing + selectors
const page = `<html><body>${Array.from({ length: 5000 }, (_, i) => `<div class="row" data-id="${i}"><h2><a href="/p/${i}">Post ${i} &amp; more</a></h2><span class="score">${i * 3}</span><p>Some <b>text</b> here</p></div>`).join('')}</body></html>`;
const mb = page.length / 1e6;
await bench(`html: parse ${mb.toFixed(1)} MB page`, () => parseHTML(page), { per: mb, unit: 'MB' });
const doc = parseHTML(page);
await bench('html: select + extract 5,000 rows x 3 fields', () => selectAll(doc, 'div.row').map((el) => ({ t: extract(el, 'h2 a'), u: extract(el, 'a@href', 'https://x.test/'), s: extract(el, '.score') })), { per: 5000, unit: 'rows' });
await bench('html: article -> markdown', () => extractArticle(`<article><h1>T</h1>${'<p>Lorem ipsum dolor sit amet, consectetur, adipiscing elit. </p>'.repeat(2000)}</article>`));

// 4. Network pipeline against a local server with 40 ms latency per request
const server = createServer((req, res) => setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: req.url, title: 't', score: 1 })); }, 40));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
configureHttp({ cacheTtlMs: 0, retries: 0 });
const fanout = (n, c) => runSteps([{ value: `{{ range(${n}) }}` }, { fetch: { url: `${base}/item/{{ item }}?r={{ vars.r }}`, concurrency: c } }], null, { args: {}, vars: { r: Math.random() } });
await bench('fan-out: 100 requests @ 40 ms, sequential', () => fanout(100, 1), { runs: 3, per: 100, unit: 'req' });
await bench('fan-out: 100 requests @ 40 ms, concurrency 16 (default)', () => fanout(100, 16), { runs: 3, per: 100, unit: 'req' });
configureHttp({ concurrency: 50 });
await bench('fan-out: 100 requests @ 40 ms, --concurrency 50', () => fanout(100, 50), { runs: 3, per: 100, unit: 'req' });
configureHttp({ cacheTtlMs: 60_000 });
await request({ url: `${base}/cached` });
await bench('cache hit (in-memory layer)', () => request({ url: `${base}/cached` }), { runs: 50 });
server.close();

const out = ['| Benchmark | Median | Throughput |', '| --- | ---: | ---: |', ...rows.map((r) => `| ${r.benchmark} | ${r.median} | ${r.throughput ?? ''} |`)].join('\n');
console.log(`${out}\n\n_Node ${process.version}, ${process.platform}/${process.arch}_`);
