import { tokenizeArgv, resolveArgs } from '../core/args.js';
import { getAdapter, discover } from '../core/registry.js';
import { UsageError, EXIT } from '../core/errors.js';
import { execute } from '../core/execute.js';
import { GLOBAL_BOOLEANS, splitGlobals, emit } from '../cli.js';
import { commandHelp, siteHelp } from './help.js';

const GLOBAL_ALIASES = { f: 'format', v: 'verbose', q: 'quiet', h: 'help' };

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

export async function runSiteCommand({ argv, io, o }) {
  // First pass without adapter knowledge just to find site + command.
  const pre = tokenizeArgv(argv, { booleans: new Set(GLOBAL_BOOLEANS), aliases: GLOBAL_ALIASES });
  const [site, name] = pre.positionals;
  const { adapter, cmd } = await loadCommand(site, name);
  if (!cmd) { io.out(siteHelp(adapter)); return EXIT.OK; }

  const bools = new Set([...GLOBAL_BOOLEANS, ...cmd.args.filter((a) => a.type === 'bool').map((a) => a.name)]);
  const aliases = { ...GLOBAL_ALIASES };
  for (const a of cmd.args) if (a.alias) aliases[a.alias] = a.name;
  const { positionals, flags } = tokenizeArgv(argv, { booleans: bools, aliases });
  const { globals, rest } = splitGlobals(flags);
  if (globals.help) { io.out(commandHelp(adapter, cmd)); return EXIT.OK; }
  const args = resolveArgs(cmd.args, positionals.slice(2), rest);
  const { data, meta } = await execute(cmd, args, { ...o, log: (m) => io.err(`\x1b[2m${m}\x1b[0m`) });
  emit(io, data, o, { columns: cmd.columns, meta });
  if (o.failOnEmpty && Array.isArray(data) && !data.length) return EXIT.EMPTY;
  return EXIT.OK;
}
