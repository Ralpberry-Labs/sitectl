// Argument parsing: a tiny argv tokenizer plus typed coercion against adapter arg specs.

import { UsageError } from './errors.js';

/**
 * Split argv into positionals and flags. Supports --k v, --k=v, -k v, --no-k, combined
 * boolean shorts (-vq), and `--` to stop flag parsing. `booleans` lists flags that never
 * take a value.
 */
// Flags that always take the next token as their value, even if it starts with "-".
export const ALWAYS_VALUE = new Set(['sort-by', 'where', 'format', 'fields', 'head', 'session', 'record', 'replay', 'output']);

export function tokenizeArgv(argv, { booleans = new Set(), aliases = {}, values = ALWAYS_VALUE } = {}) {
  const positionals = [];
  const flags = {};
  const set = (k, v) => {
    k = aliases[k] ?? k;
    if (k in flags) flags[k] = [].concat(flags[k], v);
    else flags[k] = v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { positionals.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('--') && a.length > 2) {
      const eq = a.indexOf('=');
      if (eq !== -1) { set(a.slice(2, eq), a.slice(eq + 1)); continue; }
      const key = a.slice(2);
      if (key.startsWith('no-') && !booleans.has(key)) { set(key.slice(3), false); continue; }
      const resolved = aliases[key] ?? key;
      const nxt = argv[i + 1];
      if (values.has(resolved) && nxt !== undefined) { set(key, nxt); i++; continue; }
      if (booleans.has(resolved) || nxt === undefined || (nxt.startsWith('-') && nxt.length > 1 && !/^-\d/.test(nxt))) {
        if (booleans.has(resolved) && (nxt === 'true' || nxt === 'false')) { set(key, nxt === 'true'); i++; }
        else set(key, true);
      } else { set(key, nxt); i++; }
      continue;
    }
    if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) {
      const body = a.slice(1);
      const eq = body.indexOf('=');
      if (eq !== -1) { set(body.slice(0, eq), body.slice(eq + 1)); continue; }
      if (body.length > 1 && [...body].every((c) => booleans.has(aliases[c] ?? c))) { for (const c of body) set(c, true); continue; }
      const resolved = aliases[body] ?? body;
      const nxt = argv[i + 1];
      if (values.has(resolved) && nxt !== undefined) { set(body, nxt); i++; continue; }
      if (booleans.has(resolved) || nxt === undefined || (nxt.startsWith('-') && nxt.length > 1 && !/^-\d/.test(nxt))) set(body, true);
      else { set(body, nxt); i++; }
      continue;
    }
    positionals.push(a);
  }
  return { positionals, flags };
}

function coerce(spec, raw) {
  const where = `--${spec.name}`;
  if (spec.type === 'list') {
    const vals = [].concat(raw).flatMap((v) => (spec.split === false ? [String(v)] : String(v).split(','))).map((s) => s.trim()).filter(Boolean);
    return vals;
  }
  if (Array.isArray(raw)) raw = raw[raw.length - 1];
  switch (spec.type) {
    case 'int': {
      const n = Number(raw);
      if (!Number.isInteger(n)) throw new UsageError(`${where} must be an integer, got ${JSON.stringify(raw)}`);
      if (spec.min !== undefined && n < spec.min) throw new UsageError(`${where} must be >= ${spec.min}`);
      if (spec.max !== undefined && n > spec.max) throw new UsageError(`${where} must be <= ${spec.max}`);
      return n;
    }
    case 'number': {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new UsageError(`${where} must be a number, got ${JSON.stringify(raw)}`);
      if (spec.min !== undefined && n < spec.min) throw new UsageError(`${where} must be >= ${spec.min}`);
      if (spec.max !== undefined && n > spec.max) throw new UsageError(`${where} must be <= ${spec.max}`);
      return n;
    }
    case 'bool':
      if (typeof raw === 'boolean') return raw;
      if (/^(1|true|yes|on)$/i.test(raw)) return true;
      if (/^(0|false|no|off)$/i.test(raw)) return false;
      throw new UsageError(`${where} must be true or false`);
    case 'enum': {
      const v = String(raw);
      if (!spec.choices.includes(v)) throw new UsageError(`${where} must be one of: ${spec.choices.join(', ')}`, { hint: `got ${JSON.stringify(v)}` });
      return v;
    }
    default: return String(raw);
  }
}

/** Resolve command args from positionals + flags against a spec list. */
export function resolveArgs(specs, positionals, flags) {
  const out = {};
  const pos = specs.filter((s) => s.positional);
  const rest = [...positionals];
  for (const s of pos) {
    if (s.type === 'list' && s === pos[pos.length - 1]) { if (rest.length) out[s.name] = coerce(s, rest.splice(0)); continue; }
    if (rest.length) out[s.name] = coerce(s, rest.shift());
  }
  if (rest.length) throw new UsageError(`Unexpected argument${rest.length > 1 ? 's' : ''}: ${rest.join(' ')}`);
  const known = new Map();
  for (const s of specs) { known.set(s.name, s); if (s.alias) known.set(s.alias, s); }
  for (const [k, v] of Object.entries(flags)) {
    const s = known.get(k);
    if (!s) throw new UsageError(`Unknown option --${k}`, { hint: specs.length ? `Options: ${specs.map((x) => `--${x.name}`).join(' ')}` : 'This command takes no options' });
    out[s.name] = coerce(s, v);
  }
  for (const s of specs) {
    if (out[s.name] === undefined) {
      if (s.required) throw new UsageError(`Missing required ${s.positional ? `argument <${s.name}>` : `option --${s.name}`}`, { hint: s.help });
      if (s.default !== undefined) out[s.name] = s.default;
    }
  }
  return out;
}
