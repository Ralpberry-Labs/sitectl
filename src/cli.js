// CLI entry: global flags, dispatch to built-in commands or `<site> <command>`.

import { tokenizeArgv, resolveArgs } from './core/args.js';
import { SitectlError, UsageError, EXIT, toSitectlError } from './core/errors.js';
import { render, normalizeFormat, projectFields } from './core/output.js';
import { configureHttp } from './core/http.js';
import { VERSION } from './core/version.js';

export const GLOBAL_BOOLEANS = ['verbose', 'quiet', 'envelope', 'agent', 'compact', 'headed', 'fail-empty', 'help', 'version', 'json', 'color', 'cache-off', 'via-browser'];
export const GLOBAL_VALUES = ['format', 'fields', 'where', 'sort-by', 'head', 'cache', 'timeout', 'retries', 'concurrency', 'record', 'replay', 'session'];
const GLOBAL_ALIASES = { f: 'format', v: 'verbose', q: 'quiet', h: 'help', V: 'version' };
const RESERVED = new Set([...GLOBAL_BOOLEANS, ...GLOBAL_VALUES]);
export { RESERVED };

const BUILTINS = {
  list: () => import('./commands/list.js'),
  sites: () => import('./commands/list.js'),
  info: () => import('./commands/list.js'),
  get: () => import('./commands/get.js'),
  read: () => import('./commands/get.js'),
  run: () => import('./commands/run.js'),
  browser: () => import('./commands/browser.js'),
  adapter: () => import('./commands/adapter.js'),
  mcp: () => import('./mcp/server.js'),
  serve: () => import('./commands/serve.js'),
  completion: () => import('./commands/completion.js'),
  doctor: () => import('./commands/doctor.js'),
  cache: () => import('./commands/cache.js'),
  steps: () => import('./commands/list.js'),
  helpers: () => import('./commands/list.js'),
  help: null,
  version: null,
};

export function splitGlobals(flags) {
  const g = {}, rest = {};
  for (const [k, v] of Object.entries(flags)) (RESERVED.has(k) ? g : rest)[k] = v;
  return { globals: g, rest };
}

/** Build output/runtime options from global flags. */
export function outputOptions(g, { isTTY = process.stdout.isTTY } = {}) {
  const last = (v) => (Array.isArray(v) ? v[v.length - 1] : v);
  const agent = !!g.agent || process.env.SITECTL_AGENT === '1';
  let format = g.json || agent ? 'json' : last(g.format) ? normalizeFormat(String(last(g.format))) : isTTY ? 'table' : 'json';
  const num = (v, name) => {
    if (v === undefined) return undefined;
    const n = Number(last(v));
    if (!Number.isFinite(n) || n < 0) throw new UsageError(`--${name} must be a non-negative number`);
    return n;
  };
  const cache = g.cache === false || g['cache-off'] ? 0 : g.cache === true ? 300 : num(g.cache, 'cache') ?? Number(process.env.SITECTL_CACHE ?? 30);
  return {
    format,
    envelope: agent || !!g.envelope,
    compact: agent || !!g.compact,
    color: g.color ?? (isTTY && !process.env.NO_COLOR),
    fields: g.fields ? [].concat(g.fields).flatMap((f) => String(f).split(',')).map((s) => s.trim()).filter(Boolean) : null,
    where: g.where ? [].concat(g.where).map(String) : undefined,
    sort: last(g['sort-by']),
    head: num(g.head, 'head'),
    cacheTtlMs: cache * 1000,
    timeoutMs: g.timeout !== undefined ? num(g.timeout, 'timeout') * 1000 : undefined,
    retries: num(g.retries, 'retries'),
    concurrency: num(g.concurrency, 'concurrency'),
    verbose: !!g.verbose,
    quiet: !!g.quiet,
    record: last(g.record),
    replay: last(g.replay),
    session: last(g.session),
    headless: g.headed ? false : undefined,
    failOnEmpty: !!g['fail-empty'],
    viaBrowser: !!g['via-browser'] || process.env.SITECTL_VIA_BROWSER === '1',
  };
}

export function applyRuntime(o, io) {
  configureHttp({
    cacheTtlMs: o.cacheTtlMs,
    timeoutMs: o.timeoutMs,
    retries: o.retries,
    concurrency: o.concurrency,
    record: o.record,
    replay: o.replay,
    log: o.verbose ? (m) => io.err(`\x1b[2m${m}\x1b[0m`) : null,
  });
}

/** Print a result according to output options. */
export function emit(io, data, o, { columns, meta } = {}) {
  let out = projectFields(data, o.fields);
  const cols = o.fields ?? columns;
  const text = render(out, o.format, { columns: cols, envelope: o.envelope, meta: o.envelope ? meta : undefined, compact: o.compact, color: o.color, width: io.columns });
  io.out(text);
  if (o.verbose && meta && !o.envelope) io.err(`\x1b[2m${meta.count} rows in ${meta.ms} ms, ${meta.requests} requests, ${meta.cacheHits} cache hits\x1b[0m`);
}

export function defaultIO() {
  return {
    out: (s) => { if (s !== undefined && s !== '') process.stdout.write(s.endsWith('\n') ? s : `${s}\n`); },
    err: (s) => process.stderr.write(`${s}\n`),
    columns: process.stdout.columns,
    isTTY: process.stdout.isTTY,
  };
}

export async function main(argv = process.argv.slice(2), io = defaultIO()) {
  let o = { envelope: process.env.SITECTL_AGENT === '1', format: 'table' };
  if (argv[0] === '__complete') {
    const { complete } = await import('./commands/completion.js');
    try { io.out((await complete(argv.slice(1))).join('\n')); } catch { /* never break the shell */ }
    return EXIT.OK;
  }
  try {
    const first = tokenizeArgv(argv, { booleans: new Set(GLOBAL_BOOLEANS), aliases: GLOBAL_ALIASES });
    const { globals } = splitGlobals(first.flags);
    o = outputOptions(globals, { isTTY: io.isTTY });
    applyRuntime(o, io);
    const [head] = first.positionals;
    if (globals.version && !head) { io.out(VERSION); return EXIT.OK; }
    if (!head || head === 'help') {
      const { printHelp } = await import('./commands/help.js');
      await printHelp(io, first.positionals.slice(1));
      return EXIT.OK;
    }
    if (head === 'version') { io.out(VERSION); return EXIT.OK; }
    if (Object.hasOwn(BUILTINS, head) && BUILTINS[head]) {
      const mod = await BUILTINS[head]();
      return (await mod.default({ name: head, argv: stripFirst(argv, head), io, o, globals })) ?? EXIT.OK;
    }
    const { runSiteCommand } = await import('./commands/site.js');
    return await runSiteCommand({ argv, io, o, globals });
  } catch (e) {
    return reportError(io, e, o);
  }
}

/** Remove the first occurrence of a positional token from argv. */
export function stripFirst(argv, token) {
  const i = argv.indexOf(token);
  return i === -1 ? argv : [...argv.slice(0, i), ...argv.slice(i + 1)];
}

export function reportError(io, e, o = {}) {
  const err = toSitectlError(e);
  if (o.envelope || (o.format === 'json' && !io.isTTY)) {
    io.out(JSON.stringify({ ok: false, error: err.toJSON() }, null, o.compact ? 0 : 2));
  }
  if (!o.envelope) {
    const red = io.isTTY ? (s) => `\x1b[31m${s}\x1b[0m` : (s) => s;
    io.err(`${red('error')} ${err.message}${err.hint ? `\n  hint: ${err.hint}` : ''}`);
    if (o.verbose && err.cause?.stack) io.err(err.cause.stack);
    else if (o.verbose && err.exit === EXIT.SOFTWARE && e?.stack) io.err(e.stack);
  }
  return err.exit ?? EXIT.FAIL;
}

export { resolveArgs, tokenizeArgv, SitectlError };
