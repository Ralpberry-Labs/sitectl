// `sitectl watch <site> <command> [args] [--every 60] [--key id] [--once --state seen.json]`
// Re-runs a command and prints only rows it has not seen before. With --state the seen set
// survives between runs, so `--once --state` from cron is a "new items since last time" feed.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { UsageError, EXIT, toSitectlError } from '../core/errors.js';
import { resolveArgs } from '../core/args.js';
import { execute, postProcess } from '../core/execute.js';
import { emit } from '../cli.js';
import { prepareSiteCommand } from './site.js';
import { get } from '../core/helpers.js';

const WATCH_VALUES = new Set(['every', 'key', 'state', 'times']);
const WATCH_BOOLS = new Set(['once', 'skip-initial']);

/** Pull watch-only flags out of argv so the rest parses as a normal site command. */
export function splitWatchArgs(argv) {
  const opts = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a);
    if (m && WATCH_VALUES.has(m[1])) { opts[m[1]] = m[2] ?? argv[++i]; continue; }
    if (m && WATCH_BOOLS.has(m[1])) { opts[m[1]] = true; continue; }
    rest.push(a);
  }
  return { opts, rest };
}

export function rowKey(row, key) {
  if (key) { const v = get(row, key); return v === undefined ? JSON.stringify(row) : String(v); }
  if (row && typeof row === 'object') for (const k of ['id', 'url', 'link', 'guid', 'name', 'title']) if (row[k] !== undefined && row[k] !== null && row[k] !== '') return `${k}:${row[k]}`;
  return JSON.stringify(row);
}

function loadState(file) {
  try { return new Set(JSON.parse(readFileSync(file, 'utf8')).seen ?? []); } catch { return new Set(); }
}
function saveState(file, seen) {
  mkdirSync(dirname(resolve(file)), { recursive: true });
  // Keep the newest 50k keys so state files stay small.
  writeFileSync(file, JSON.stringify({ updated: new Date().toISOString(), seen: [...seen].slice(-50_000) }));
}

export default async function watch({ argv, io, o }) {
  const { opts, rest } = splitWatchArgs(argv);
  const p = await prepareSiteCommand(rest);
  if (!p.cmd) throw new UsageError('Usage: sitectl watch <site> <command> [args] [--every <sec>] [--key <field>] [--once] [--state <file>]');
  const every = Number(opts.every ?? 60);
  if (!Number.isFinite(every) || every < 1) throw new UsageError('--every must be at least 1 second');
  const times = opts.times !== undefined ? Number(opts.times) : opts.once ? 1 : Infinity;
  const args = resolveArgs(p.cmd.args, p.positionals, p.rest);
  const seen = opts.state ? loadState(opts.state) : new Set();
  let initial = seen.size === 0;
  const fmt = o.format === 'table' && !o.output ? o : { ...o, format: o.format === 'json' ? 'jsonl' : o.format };
  let stop = false;
  const onSig = () => { stop = true; };
  process.once('SIGINT', onSig);
  try {
    for (let run = 0; run < times && !stop; run++) {
      try {
        const { data } = await execute(p.cmd, args, { ...o, where: undefined, sort: undefined, head: undefined, log: (m) => io.err(m) });
        const rows = postProcess(Array.isArray(data) ? data : data == null ? [] : [data], o);
        const fresh = rows.filter((r) => !seen.has(rowKey(r, opts.key)));
        for (const r of fresh) seen.add(rowKey(r, opts.key));
        if (opts.state) saveState(opts.state, seen);
        if (fresh.length && !(initial && opts['skip-initial'])) {
          if (fmt.format === 'table') io.err(`\x1b[2m${new Date().toLocaleTimeString()} · ${fresh.length} new\x1b[0m`);
          emit(io, fresh, fmt, { columns: p.cmd.columns });
        }
        initial = false;
      } catch (e) {
        const err = toSitectlError(e);
        io.err(`${new Date().toLocaleTimeString()} error: ${err.message}`);
        if (times === 1) return err.exit;
      }
      if (run + 1 < times && !stop) await sleepUnless(every * 1000, () => stop);
    }
  } finally {
    process.removeListener('SIGINT', onSig);
  }
  return EXIT.OK;
}

async function sleepUnless(ms, cancelled) {
  const end = Date.now() + ms;
  while (Date.now() < end && !cancelled()) await new Promise((r) => setTimeout(r, Math.min(250, end - Date.now())));
}
