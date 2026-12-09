// Adapter registry. Built-in adapters live in /adapters, user adapters in ~/.sitectl/adapters
// (single .js/.mjs/.json files) and plugins in ~/.sitectl/plugins/<name> (folders with adapters/).
// Site modules load lazily: `sitectl hackernews top` imports exactly one file.

import { readdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, basename, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AdapterError } from './errors.js';
import { paths } from './paths.js';
import { getStep } from '../pipeline/steps.js';

const BUILTIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'adapters');
const EXTS = new Set(['.js', '.mjs', '.json']);

function scanDir(dir, source) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (f.startsWith('_') || f.startsWith('.')) continue;
    const ext = extname(f);
    if (!EXTS.has(ext)) continue;
    out.push({ site: basename(f, ext), file: join(dir, f), source });
  }
  return out;
}

/** List adapter files. Later sources override earlier ones (user beats built-in). */
export function discover({ builtinDir = BUILTIN_DIR, userDir = paths.adapters, pluginDir = paths.plugins } = {}) {
  const map = new Map();
  for (const e of scanDir(builtinDir, 'builtin')) map.set(e.site, e);
  if (existsSync(pluginDir)) {
    for (const p of readdirSync(pluginDir)) {
      const dir = join(pluginDir, p);
      try { if (!statSync(dir).isDirectory()) continue; } catch { continue; }
      for (const e of scanDir(join(dir, 'adapters'), `plugin:${p}`)) map.set(e.site, e);
      for (const e of scanDir(dir, `plugin:${p}`)) if (!map.has(e.site) || map.get(e.site).source === 'builtin') map.set(e.site, e);
    }
  }
  for (const e of scanDir(userDir, 'user')) map.set(e.site, e);
  return map;
}

const loaded = new Map();

export async function loadAdapterFile(file) {
  if (loaded.has(file)) return loaded.get(file);
  let def;
  if (file.endsWith('.json')) def = JSON.parse(readFileSync(file, 'utf8'));
  else def = (await import(pathToFileURL(file).href)).default;
  const adapter = normalizeAdapter(def, file);
  loaded.set(file, adapter);
  return adapter;
}

export function normalizeAdapter(def, file = '<inline>') {
  if (!def || typeof def !== 'object') throw new AdapterError(`${file}: adapter must export an object`);
  const site = def.site;
  if (!site || !/^[a-z0-9][a-z0-9-]*$/.test(site)) throw new AdapterError(`${file}: "site" must be lowercase letters, digits or dashes`);
  const commands = {};
  for (const [name, cmd] of Object.entries(def.commands || {})) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new AdapterError(`${file}: bad command name "${name}"`);
    if (!cmd.pipeline && typeof cmd.run !== 'function') throw new AdapterError(`${site} ${name}: needs a "pipeline" or a "run" function`);
    const args = (cmd.args || []).map((a) => normalizeArg(a, `${site} ${name}`));
    commands[name] = { ...cmd, name, site, args, rateLimit: cmd.rateLimit ?? def.rateLimit, ua: cmd.ua ?? def.ua, access: cmd.access ?? 'read', browser: !!cmd.browser || usesBrowser(cmd.pipeline) };
  }
  if (!Object.keys(commands).length) throw new AdapterError(`${file}: adapter "${site}" has no commands`);
  return { ...def, site, commands, file };
}

const ARG_TYPES = new Set(['string', 'int', 'number', 'bool', 'list', 'enum']);
function normalizeArg(a, where) {
  if (!a.name || !/^[a-z][a-z0-9-]*$/i.test(a.name)) throw new AdapterError(`${where}: bad arg name "${a.name}"`);
  const type = a.type ?? (a.choices ? 'enum' : typeof a.default === 'number' ? 'int' : typeof a.default === 'boolean' ? 'bool' : 'string');
  if (!ARG_TYPES.has(type)) throw new AdapterError(`${where}: arg "${a.name}" has unknown type "${type}"`);
  return { ...a, type };
}

function usesBrowser(pipeline) {
  const walk = (steps) => (steps || []).some((s) => {
    const [name, p] = Object.entries(s)[0] || [];
    if (getStep(name)?.meta?.browser) return true;
    if (name === 'fetch' && p && typeof p === 'object' && p.browser) return true;
    if (name === 'parallel') return Array.isArray(p) ? p.some(walk) : p && typeof p === 'object' ? Object.values(p).some((b) => Array.isArray(b) && walk(b)) : false;
    if (name === 'paginate') return walk(p.steps);
    return false;
  });
  return walk(pipeline);
}

export async function getAdapter(site, opts) {
  const entry = discover(opts).get(site);
  if (!entry) return null;
  return loadAdapterFile(entry.file);
}

export async function loadAll(opts) {
  const out = [];
  const errors = [];
  await Promise.all([...discover(opts).values()].map(async (e) => {
    try { out.push({ ...(await loadAdapterFile(e.file)), source: e.source }); } catch (err) { errors.push({ site: e.site, file: e.file, error: err.message }); }
  }));
  out.sort((a, b) => a.site.localeCompare(b.site));
  return { adapters: out, errors };
}

export { BUILTIN_DIR };
