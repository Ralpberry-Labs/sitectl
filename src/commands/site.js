import { tokenizeArgv, resolveArgs } from '../core/args.js';
import { getAdapter, discover } from '../core/registry.js';
import { UsageError, EXIT } from '../core/errors.js';
import { execute, postProcess } from '../core/execute.js';
import { mapConcurrent } from '../pipeline/steps.js';
import { GLOBAL_BOOLEANS, splitGlobals, emit } from '../cli.js';
import { commandHelp, siteHelp } from './help.js';

export const GLOBAL_ALIASES = { f: 'format', v: 'verbose', q: 'quiet', h: 'help', o: 'output' };

export function suggest(word, options) {
  const dist = (a, b) => {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[a.length][b.length];
  };
  return options.map((o) => [o, o.startsWith(word) ? 0 : dist(word, o)]).filter(([, d]) => d <= Math.max(2, word.length / 3)).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([o]) => o);
}

export async function loadCommand(site, name) {
  const adapter = await getAdapter(site);
  if (!adapter) {
    const s = suggest(site, [...discover().keys()]);
    throw new UsageError(`Unknown command or site "${site}"`, { hint: s.length ? `Did you mean: ${s.join(', ')}?` : 'Run `sitectl list` to see everything' });
  }
  if (!name) return { adapter };
  const cmd = adapter.commands[name];
  if (!cmd) {
    const s = suggest(name, Object.keys(adapter.commands));
    throw new UsageError(`"${site}" has no command "${name}"`, { hint: s.length ? `Did you mean: ${s.join(', ')}?` : `Commands: ${Object.keys(adapter.commands).join(', ')}` });
  }
  return { adapter, cmd };
}

/** Parse argv for `<site> <command> ...` into the command and its resolved args. */
export async function prepareSiteCommand(argv) {
  const pre = tokenizeArgv(argv, { booleans: new Set(GLOBAL_BOOLEANS), aliases: GLOBAL_ALIASES });
  const [site, name] = pre.positionals;
  const { adapter, cmd } = await loadCommand(site, name);
  if (!cmd) return { adapter };
  const bools = new Set([...GLOBAL_BOOLEANS, ...cmd.args.filter((a) => a.type === 'bool').map((a) => a.name)]);
  const aliases = { ...GLOBAL_ALIASES };
  for (const a of cmd.args) if (a.alias) aliases[a.alias] = a.name;
  const { positionals, flags } = tokenizeArgv(argv, { booleans: bools, aliases });
  const { globals, rest } = splitGlobals(flags);
  return { adapter, cmd, globals, rest, positionals: positionals.slice(2) };
}

export async function readStdinLines(io) {
  const text = io.readStdin ? await io.readStdin() : await new Promise((resolve, reject) => {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { buf += d; });
    process.stdin.on('end', () => resolve(buf));
    process.stdin.on('error', reject);
  });
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

export async function runSiteCommand({ argv, io, o }) {
  const p = await prepareSiteCommand(argv);
  if (!p.cmd) { io.out(siteHelp(p.adapter)); return EXIT.OK; }
  const { adapter, cmd, globals, rest, positionals } = p;
  if (globals.help) { io.out(commandHelp(adapter, cmd)); return EXIT.OK; }
  const log = (m) => io.err(`\x1b[2m${m}\x1b[0m`);
  if (o.stdin) return runBatch({ cmd, rest, positionals, io, o, log });
  const args = resolveArgs(cmd.args, positionals, rest);
  const { data, meta } = await execute(cmd, args, { ...o, log });
  emit(io, data, o, { columns: cmd.columns, meta });
  if (o.failOnEmpty && Array.isArray(data) && !data.length) return EXIT.EMPTY;
  return EXIT.OK;
}

/** `--stdin`: run the command once per input line (the line is appended as a positional). */
async function runBatch({ cmd, rest, positionals, io, o, log }) {
  const lines = await readStdinLines(io);
  if (!lines.length) throw new UsageError('--stdin: no input lines');
  const t0 = performance.now();
  let failed = 0;
  const results = await mapConcurrent(lines, Math.min(8, o.concurrency ?? 4), async (line) => {
    try {
      const args = resolveArgs(cmd.args, [...positionals, line], rest);
      const { data } = await execute(cmd, args, { ...o, where: undefined, sort: undefined, head: undefined, log });
      const rows = Array.isArray(data) ? data : data === null || data === undefined ? [] : [data];
      return rows.map((r) => (r && typeof r === 'object' && !Array.isArray(r) ? { _input: line, ...r } : { _input: line, value: r }));
    } catch (e) {
      failed++;
      io.err(`${line}: ${e.message}`);
      return [];
    }
  });
  const data = postProcess(results.flat(), o);
  const columns = cmd.columns ? ['_input', ...cmd.columns] : undefined;
  emit(io, data, o, { columns, meta: { site: cmd.site, command: cmd.name, inputs: lines.length, failed, count: data.length, ms: Math.round(performance.now() - t0) } });
  return failed === lines.length ? EXIT.FAIL : EXIT.OK;
}
