// `sitectl adapter new|check|test|install|remove|list|path`

import { mkdirSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tokenizeArgv, resolveArgs } from '../core/args.js';
import { GLOBAL_BOOLEANS, RESERVED, emit, splitGlobals } from '../cli.js';
import { UsageError, AdapterError, EXIT, toSitectlError } from '../core/errors.js';
import { paths } from '../core/paths.js';
import { discover, loadAdapterFile, getAdapter, loadAll } from '../core/registry.js';
import { getStep } from '../pipeline/steps.js';
import { parse as parseExpr } from '../core/expr.js';
import { execute } from '../core/execute.js';

const TEMPLATE = (site, domain) => `// sitectl adapter for ${domain}
// Docs: https://github.com/Ralpberry-Labs/sitectl/blob/main/docs/adapters.md
export default {
  site: '${site}',
  title: '${site}',
  domain: '${domain}',
  description: 'Commands for ${domain}',
  commands: {
    top: {
      description: 'Example: list links on the home page',
      args: [{ name: 'limit', type: 'int', default: 10, help: 'Rows to return' }],
      columns: ['rank', 'title', 'url'],
      examples: ['--limit 5'],
      pipeline: [
        { fetch: { url: 'https://${domain}/', as: 'html' } },
        { html: { select: 'a[href]', fields: { title: '@text', url: '@href' } } },
        { filter: 'item.title' },
        { map: { rank: '{{ index + 1 }}', title: '{{ item.title }}', url: '{{ item.url }}' } },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
`;

/** Static checks on an adapter. Returns a list of problems (empty = valid). */
export function lintAdapter(adapter) {
  const problems = [];
  const checkTemplates = (v, where) => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
        try { parseExpr(m[1].trim()); } catch (e) { problems.push(`${where}: ${e.message}`); }
      }
    } else if (Array.isArray(v)) v.forEach((x, i) => checkTemplates(x, `${where}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) checkTemplates(x, `${where}.${k}`);
  };
  const checkSteps = (steps, where) => {
    if (!Array.isArray(steps)) { problems.push(`${where}: pipeline must be an array`); return; }
    steps.forEach((s, i) => {
      const keys = Object.keys(s ?? {});
      if (keys.length !== 1) { problems.push(`${where}[${i}]: a step needs exactly one key`); return; }
      const [name] = keys;
      if (!getStep(name)) problems.push(`${where}[${i}]: unknown step "${name}"`);
      if (name === 'filter' && typeof s.filter === 'string') { try { parseExpr(s.filter.replace(/^\{\{|\}\}$/g, '')); } catch (e) { problems.push(`${where}[${i}].filter: ${e.message}`); } }
      if (name === 'parallel') {
        const br = s.parallel;
        const entries = Array.isArray(br) ? br.map((b, j) => [j, b]) : br && typeof br === 'object' ? Object.entries(br) : null;
        if (!entries) problems.push(`${where}[${i}]: parallel expects an array of step lists or an object of named step lists`);
        else for (const [j, b] of entries) if (Array.isArray(b)) checkSteps(b, `${where}[${i}].parallel.${j}`); else problems.push(`${where}[${i}].parallel.${j}: expected a list of steps`);
      }
      else if (name === 'paginate') checkSteps(s.paginate.steps, `${where}[${i}].paginate.steps`);
      else checkTemplates(s[name], `${where}[${i}].${name}`);
    });
  };
  for (const cmd of Object.values(adapter.commands)) {
    const where = `${adapter.site} ${cmd.name}`;
    if (!cmd.description) problems.push(`${where}: missing description`);
    for (const a of cmd.args) {
      if (RESERVED.has(a.name)) problems.push(`${where}: arg "${a.name}" clashes with a global flag`);
      if (a.alias && ['f', 'v', 'q', 'h', 'V', 'o'].includes(a.alias)) problems.push(`${where}: alias "-${a.alias}" clashes with a global flag`);
      if (a.type === 'enum' && !a.choices?.length) problems.push(`${where}: enum arg "${a.name}" needs choices`);
      if (a.default !== undefined && a.type === 'enum' && !a.choices?.includes(a.default)) problems.push(`${where}: default of "${a.name}" is not one of its choices`);
    }
    const posReq = cmd.args.filter((a) => a.positional);
    const firstOptional = posReq.findIndex((a) => !a.required);
    if (firstOptional !== -1 && posReq.slice(firstOptional).some((a) => a.required)) problems.push(`${where}: required positional after an optional one`);
    if (cmd.pipeline) checkSteps(cmd.pipeline, `${where} pipeline`);
  }
  return problems;
}

function argsFromExample(cmd, example) {
  const words = example.match(/"[^"]*"|'[^']*'|\S+/g)?.map((w) => w.replace(/^["']|["']$/g, '')) ?? [];
  const bools = new Set([...GLOBAL_BOOLEANS, ...cmd.args.filter((a) => a.type === 'bool').map((a) => a.name)]);
  const { positionals, flags } = tokenizeArgv(words, { booleans: bools, aliases: Object.fromEntries(cmd.args.filter((a) => a.alias).map((a) => [a.alias, a.name])) });
  return resolveArgs(cmd.args, positionals, splitGlobals(flags).rest);
}

/** Run every example of every command live and report pass/fail. */
export async function testAdapter(adapter, { only, log } = {}) {
  const results = [];
  for (const cmd of Object.values(adapter.commands)) {
    if (only && cmd.name !== only) continue;
    const examples = cmd.examples?.length ? cmd.examples : cmd.args.some((a) => a.required) ? [] : [''];
    if (!examples.length) { results.push({ command: cmd.name, example: '', status: 'skip', note: 'no examples' }); continue; }
    for (const ex of examples) {
      const t0 = performance.now();
      try {
        if (cmd.browser || cmd.access === 'write') { results.push({ command: cmd.name, example: ex, status: 'skip', note: cmd.access === 'write' ? 'write command' : 'needs browser' }); continue; }
        const { data } = await execute(cmd, argsFromExample(cmd, ex), {});
        const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
        const missing = cmd.columns && Array.isArray(data) && data.length ? cmd.columns.filter((c) => data.every((r) => r?.[c] === undefined || r?.[c] === null || r?.[c] === '')) : [];
        results.push({ command: cmd.name, example: ex, status: rows ? (missing.length ? 'warn' : 'pass') : 'empty', rows, ms: Math.round(performance.now() - t0), note: missing.length ? `always empty: ${missing.join(', ')}` : '' });
      } catch (e) {
        const err = toSitectlError(e);
        results.push({ command: cmd.name, example: ex, status: 'fail', ms: Math.round(performance.now() - t0), note: `${err.code}: ${err.message}`.slice(0, 200) });
      }
      log?.(results.at(-1));
    }
  }
  return results;
}

export default async function adapter({ argv, io, o }) {
  const { positionals, flags } = tokenizeArgv(argv, { booleans: new Set([...GLOBAL_BOOLEANS, 'force']) });
  const { rest } = splitGlobals(flags);
  const [sub, target, extra] = positionals;
  switch (sub) {
    case 'list': {
      const rows = [...discover().values()].map((e) => ({ site: e.site, source: e.source, file: e.file }));
      return emit(io, rows, o);
    }
    case 'path': io.out(paths.adapters); return EXIT.OK;
    case 'new': {
      if (!target) throw new UsageError('Usage: sitectl adapter new <site> [domain]');
      const site = target.toLowerCase().replace(/[^a-z0-9-]/g, '-');
      const domain = extra ?? `${site}.com`;
      mkdirSync(paths.adapters, { recursive: true });
      const file = join(paths.adapters, `${site}.js`);
      if (existsSync(file) && !rest.force) throw new UsageError(`${file} already exists`, { hint: 'Pass --force to overwrite' });
      writeFileSync(file, TEMPLATE(site, domain));
      emit(io, { created: file, try: `sitectl ${site} top` }, o);
      return EXIT.OK;
    }
    case 'check': {
      const list = target ? [await loadOne(target)] : (await loadAll()).adapters;
      const rows = list.map((a) => { const problems = lintAdapter(a); return { site: a.site, commands: Object.keys(a.commands).length, ok: problems.length === 0, problems: problems.join('; ') }; });
      emit(io, rows, o);
      return rows.every((r) => r.ok) ? EXIT.OK : EXIT.CONFIG;
    }
    case 'test': {
      if (!target) throw new UsageError('Usage: sitectl adapter test <site|file> [command]');
      const a = await loadOne(target);
      const results = await testAdapter(a, { only: extra, log: o.verbose ? (r) => io.err(`${r.status} ${r.command} ${r.example}`) : null });
      emit(io, results, o);
      return results.some((r) => r.status === 'fail') ? EXIT.FAIL : EXIT.OK;
    }
    case 'install': {
      if (!target) throw new UsageError('Usage: sitectl adapter install <github:user/repo | git-url | path/to/adapter.js>');
      return install(target, io, o, rest);
    }
    case 'remove': {
      if (!target) throw new UsageError('Usage: sitectl adapter remove <site|plugin>');
      let removed = [];
      for (const ext of ['.js', '.mjs', '.json']) { const f = join(paths.adapters, target + ext); if (existsSync(f)) { rmSync(f); removed.push(f); } }
      const pdir = join(paths.plugins, target);
      if (existsSync(pdir)) { rmSync(pdir, { recursive: true, force: true }); removed.push(pdir); }
      if (!removed.length) throw new UsageError(`No user adapter or plugin named "${target}"`, { hint: 'Built-in adapters cannot be removed; override them with a user adapter of the same site name' });
      emit(io, { removed }, o);
      return EXIT.OK;
    }
    default:
      io.out(`sitectl adapter <command>

  new <site> [domain]      scaffold ~/.sitectl/adapters/<site>.js
  check [site|file]        validate steps, expressions and args (all adapters if omitted)
  test <site|file> [cmd]   run each command's examples live and report pass/fail
  install <source>         github:user/repo, a git URL, or a local .js/.json file
  remove <name>            remove a user adapter or plugin
  list                     where every adapter comes from
  path                     print the user adapter directory`);
      return sub ? EXIT.USAGE : EXIT.OK;
  }
}

async function loadOne(target) {
  if (/[/.]/.test(target) && existsSync(target)) return loadAdapterFile(resolve(target));
  const a = await getAdapter(target);
  if (!a) throw new UsageError(`Unknown site "${target}"`);
  return a;
}

async function install(src, io, o, rest) {
  if (existsSync(src) && /\.(m?js|json)$/.test(src)) {
    const a = await loadAdapterFile(resolve(src));
    const problems = lintAdapter(a);
    if (problems.length && !rest.force) throw new AdapterError(`Adapter has problems:\n  ${problems.join('\n  ')}`, { hint: 'Pass --force to install anyway' });
    mkdirSync(paths.adapters, { recursive: true });
    const dest = join(paths.adapters, `${a.site}${src.endsWith('.json') ? '.json' : '.js'}`);
    writeFileSync(dest, (await import('node:fs')).readFileSync(src));
    emit(io, { installed: a.site, file: dest, commands: Object.keys(a.commands) }, o);
    return EXIT.OK;
  }
  let url = src;
  const gh = /^github:([\w.-]+\/[\w.-]+)(?:#(.+))?$/.exec(src);
  let ref;
  if (gh) { url = `https://github.com/${gh[1]}.git`; ref = gh[2]; }
  if (!/^(https:\/\/|git@)/.test(url)) throw new UsageError(`Unsupported source "${src}"`);
  const name = basename(url).replace(/\.git$/, '').replace(/^sitectl-(plugin-)?/, '');
  const dest = join(paths.plugins, name);
  if (existsSync(dest)) {
    if (!rest.force) throw new UsageError(`Plugin "${name}" is already installed`, { hint: 'Pass --force to reinstall' });
    rmSync(dest, { recursive: true, force: true });
  }
  mkdirSync(paths.plugins, { recursive: true });
  try {
    execFileSync('git', ['clone', '--depth', '1', ...(ref ? ['--branch', ref] : []), url, dest], { stdio: 'pipe' });
  } catch (e) {
    throw new AdapterError(`git clone failed: ${e.stderr?.toString().trim() || e.message}`);
  }
  const dirs = [join(dest, 'adapters'), dest].filter(existsSync);
  const files = dirs.flatMap((d) => readdirSync(d).filter((f) => /\.(m?js|json)$/.test(f) && !f.startsWith('_') && f !== 'package.json' && f !== 'package-lock.json').map((f) => join(d, f)));
  const sites = [];
  const problems = [];
  for (const f of files) {
    try { const a = await loadAdapterFile(f); sites.push(a.site); problems.push(...lintAdapter(a)); } catch (e) { if (f.includes('/adapters/')) problems.push(`${basename(f)}: ${e.message}`); }
  }
  if (!sites.length) { rmSync(dest, { recursive: true, force: true }); throw new AdapterError(`No adapters found in ${src}`); }
  emit(io, { installed: name, sites, warnings: problems }, o);
  return EXIT.OK;
}
