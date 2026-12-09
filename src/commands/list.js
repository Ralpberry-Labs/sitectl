import { loadAll } from '../core/registry.js';
import { tokenizeArgv } from '../core/args.js';
import { GLOBAL_BOOLEANS, emit } from '../cli.js';
import { loadCommand } from './site.js';
import { commandHelp, siteHelp } from './help.js';
import { stepNames, getStep } from '../pipeline/steps.js';
import { HELPERS } from '../core/helpers.js';
import { UsageError } from '../core/errors.js';

export function commandSchema(adapter, cmd) {
  const properties = {};
  const required = [];
  for (const a of cmd.args) {
    const t = a.type === 'int' ? 'integer' : a.type === 'number' ? 'number' : a.type === 'bool' ? 'boolean' : a.type === 'list' ? 'array' : 'string';
    const p = { type: t };
    if (a.type === 'list') p.items = { type: 'string' };
    if (a.choices) p.enum = a.choices;
    if (a.help) p.description = a.help;
    if (a.default !== undefined) p.default = a.default;
    if (a.min !== undefined) p.minimum = a.min;
    if (a.max !== undefined) p.maximum = a.max;
    properties[a.name] = p;
    if (a.required) required.push(a.name);
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

export default async function list({ name, argv, io, o }) {
  const { positionals } = tokenizeArgv(argv, { booleans: new Set(GLOBAL_BOOLEANS) });
  if (name === 'steps') {
    return emit(io, stepNames().map((s) => ({ step: s, browser: !!getStep(s).meta?.browser, doc: getStep(s).meta?.doc ?? '' })), o);
  }
  if (name === 'helpers') {
    return emit(io, Object.keys(HELPERS).sort().map((h) => ({ helper: h })), { ...o, format: o.format === 'table' ? 'plain' : o.format });
  }
  if (name === 'info') {
    const [site, cmdName] = positionals;
    if (!site) throw new UsageError('Usage: sitectl info <site> [command]');
    const { adapter, cmd } = await loadCommand(site, cmdName);
    if (o.format === 'table' || o.format === 'plain') { io.out(cmd ? commandHelp(adapter, cmd) : siteHelp(adapter)); return; }
    const describe = (c) => ({ site: adapter.site, command: c.name, description: c.description ?? '', access: c.access, browser: c.browser, columns: c.columns ?? null, examples: c.examples ?? [], input: commandSchema(adapter, c) });
    return emit(io, cmd ? describe(cmd) : { site: adapter.site, title: adapter.title ?? adapter.site, domain: adapter.domain ?? null, description: adapter.description ?? '', commands: Object.values(adapter.commands).map(describe) }, o);
  }
  const { adapters, errors } = await loadAll();
  for (const e of errors) io.err(`warning: could not load ${e.file}: ${e.error}`);
  if (name === 'sites') {
    return emit(io, adapters.map((a) => ({ site: a.site, commands: Object.keys(a.commands).length, domain: a.domain ?? '', source: a.source, description: a.description ?? '' })), o);
  }
  const q = positionals.join(' ').toLowerCase();
  const rows = [];
  for (const a of adapters) for (const c of Object.values(a.commands)) {
    const row = { command: `${a.site} ${c.name}`, description: c.description ?? '', access: c.access, browser: c.browser };
    if (!q || `${row.command} ${row.description} ${a.domain ?? ''}`.toLowerCase().includes(q)) rows.push(row);
  }
  emit(io, rows, o, { columns: ['command', 'description', 'access', 'browser'] });
}
