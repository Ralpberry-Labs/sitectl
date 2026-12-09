// `get` and `read`: work on any URL without writing an adapter.

import { tokenizeArgv, resolveArgs } from '../core/args.js';
import { GLOBAL_BOOLEANS, splitGlobals, emit } from '../cli.js';
import { request } from '../core/http.js';
import { UsageError } from '../core/errors.js';
import { runSteps, selectPath } from '../pipeline/steps.js';
import { extractArticle } from '../html/markdown.js';
import { postProcess } from '../core/execute.js';

const GET_ARGS = [
  { name: 'url', positional: true, required: true, type: 'string' },
  { name: 'select', alias: 's', type: 'string', help: 'CSS selector for rows' },
  { name: 'pick', alias: 'p', type: 'list', split: false, help: 'name=selector@attr (repeatable)' },
  { name: 'path', type: 'string', help: 'JSON path, e.g. data.items.*.name' },
  { name: 'as', type: 'enum', choices: ['auto', 'json', 'html', 'xml', 'text'], default: 'auto' },
  { name: 'method', alias: 'X', type: 'string', default: 'GET' },
  { name: 'header', alias: 'H', type: 'list', split: false, help: 'Header "Name: value" (repeatable)' },
  { name: 'data', alias: 'd', type: 'string', help: 'Request body; JSON is sent as application/json' },
  { name: 'browser', type: 'bool', default: false, help: 'Fetch inside Chrome (cookies, JS-rendered pages)' },
  { name: 'ua', type: 'enum', choices: ['default', 'browser'], default: 'default' },
];
const READ_ARGS = [
  { name: 'url', positional: true, required: true, type: 'string' },
  { name: 'browser', type: 'bool', default: false, help: 'Render with Chrome first (JS-heavy pages)' },
  { name: 'meta', type: 'bool', default: false, help: 'Return title/byline/date/markdown as an object' },
];

function parse(argv, specs) {
  const bools = new Set([...GLOBAL_BOOLEANS, ...specs.filter((a) => a.type === 'bool').map((a) => a.name)]);
  const aliases = Object.fromEntries(specs.filter((a) => a.alias).map((a) => [a.alias, a.name]));
  const { positionals, flags } = tokenizeArgv(argv, { booleans: bools, aliases: { f: 'format', v: 'verbose', ...aliases } });
  const { rest } = splitGlobals(flags);
  return resolveArgs(specs, positionals, rest);
}

async function fetchVia(args, o) {
  if (!args.browser) {
    const headers = {};
    for (const h of args.header ?? []) {
      const i = h.indexOf(':');
      if (i < 1) throw new UsageError(`Bad header "${h}", expected "Name: value"`);
      headers[h.slice(0, i).trim()] = h.slice(i + 1).trim();
    }
    let body, json;
    if (args.data !== undefined) { try { json = JSON.parse(args.data); } catch { body = args.data; } }
    return request({ url: normalizeUrl(args.url), method: args.method, headers, body, json, as: args.as === 'auto' ? 'auto' : args.as === 'json' ? 'json' : 'text', ua: args.ua });
  }
  const { Browser } = await import('../browser/page.js');
  const browser = await Browser.connect({ headless: o.headless });
  try {
    const page = await browser.page(o.session ?? null);
    await page.goto(normalizeUrl(args.url));
    await new Promise((r) => setTimeout(r, 600));
    const text = await page.content();
    return { status: 200, url: await page.url(), body: text, text, headers: { 'content-type': 'text/html' } };
  } finally { await browser.close(); }
}

export function normalizeUrl(u) {
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

export function parsePicks(picks = []) {
  const fields = {};
  for (const p of picks) {
    const i = p.indexOf('=');
    if (i < 1) throw new UsageError(`--pick needs name=selector, got "${p}"`);
    fields[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  return fields;
}

export default async function get({ name, argv, io, o }) {
  if (name === 'read') {
    const args = parse(argv, READ_ARGS);
    const res = await fetchVia({ ...args, as: 'text' }, o);
    const art = extractArticle(String(res.text ?? res.body), res.url);
    if (args.meta || (o.format !== 'table' && o.format !== 'plain')) return emit(io, { url: res.url, ...art, text: undefined }, o);
    io.out(`# ${art.title}\n\n${art.markdown}`);
    return;
  }
  const args = parse(argv, GET_ARGS);
  const res = await fetchVia(args, o);
  let data = res.body;
  const ctx = { args: {}, vars: { url: res.url }, log: o.verbose ? (m) => io.err(m) : null };
  if (args.select || args.pick) {
    const fields = args.pick ? parsePicks(args.pick) : undefined;
    const step = args.as === 'xml' ? 'xml' : 'html';
    data = await runSteps([{ [step]: { select: args.select ?? ':root', fields } }], String(res.text ?? res.body), ctx);
  } else if (args.path) {
    data = selectPath(typeof data === 'string' ? JSON.parse(data) : data, args.path);
  }
  data = postProcess(data, o);
  if (typeof data === 'string' && (o.format === 'table' || o.format === 'json' && io.isTTY)) { io.out(data); return; }
  emit(io, data, o, { meta: { url: res.url, status: res.status, cached: res.cached } });
}
