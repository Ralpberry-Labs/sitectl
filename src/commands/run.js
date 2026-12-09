// `run <file> [command] [args]`: execute an adapter file without installing it.

import { resolve } from 'node:path';
import { tokenizeArgv, resolveArgs } from '../core/args.js';
import { GLOBAL_BOOLEANS, splitGlobals, emit } from '../cli.js';
import { loadAdapterFile } from '../core/registry.js';
import { execute } from '../core/execute.js';
import { UsageError, EXIT } from '../core/errors.js';
import { siteHelp, commandHelp } from './help.js';

export default async function run({ argv, io, o }) {
  const pre = tokenizeArgv(argv, { booleans: new Set(GLOBAL_BOOLEANS) });
  const [file, name] = pre.positionals;
  if (!file) throw new UsageError('Usage: sitectl run <adapter-file> [command] [args]');
  const adapter = await loadAdapterFile(resolve(file));
  const names = Object.keys(adapter.commands);
  const implicit = names.length === 1 && (!name || !adapter.commands[name]);
  const cmdName = implicit ? names[0] : name;
  if (!cmdName) { io.out(siteHelp(adapter)); return EXIT.OK; }
  const cmd = adapter.commands[cmdName];
  if (!cmd) throw new UsageError(`${file} has no command "${cmdName}"`, { hint: `Commands: ${names.join(', ')}` });
  const bools = new Set([...GLOBAL_BOOLEANS, ...cmd.args.filter((a) => a.type === 'bool').map((a) => a.name)]);
  const { positionals, flags } = tokenizeArgv(argv, { booleans: bools, aliases: { f: 'format', v: 'verbose', ...Object.fromEntries(cmd.args.filter((a) => a.alias).map((a) => [a.alias, a.name])) } });
  const { globals, rest } = splitGlobals(flags);
  if (globals.help) { io.out(commandHelp(adapter, cmd)); return EXIT.OK; }
  const skip = implicit ? 1 : 2;
  const args = resolveArgs(cmd.args, positionals.slice(skip), rest);
  const { data, meta } = await execute(cmd, args, { ...o, log: (m) => io.err(m) });
  emit(io, data, o, { columns: cmd.columns, meta });
  return EXIT.OK;
}
