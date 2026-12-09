// Response cache: a small on-disk store keyed by request hash, plus an in-memory
// layer so repeated reads in one process never touch the disk twice.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rm, readdir, stat, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { paths } from './paths.js';

const memory = new Map();

export function cacheKey(parts) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40);
}

function fileFor(key, dir = paths.cache) {
  return join(dir, key.slice(0, 2), `${key}.json`);
}

export async function cacheGet(key, ttlMs, dir) {
  if (!ttlMs || ttlMs <= 0) return null;
  const now = Date.now();
  const mem = memory.get(key);
  if (mem && now - mem.t <= ttlMs) return mem;
  try {
    const entry = JSON.parse(await readFile(fileFor(key, dir), 'utf8'));
    if (now - entry.t > ttlMs) return null;
    memory.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export async function cacheSet(key, entry, dir) {
  const e = { ...entry, t: entry.t ?? Date.now() };
  memory.set(key, e);
  const file = fileFor(key, dir);
  try {
    await mkdir(join(file, '..'), { recursive: true });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, JSON.stringify(e));
    await rename(tmp, file); // atomic replace, safe with concurrent writers
  } catch { /* cache is best-effort */ }
}

export async function cacheClear(dir = paths.cache) {
  memory.clear();
  await rm(dir, { recursive: true, force: true });
}

export async function cacheStats(dir = paths.cache) {
  let files = 0, bytes = 0;
  let shards = [];
  try { shards = await readdir(dir); } catch { return { files, bytes, dir }; }
  for (const s of shards) {
    let entries = [];
    try { entries = await readdir(join(dir, s)); } catch { continue; }
    for (const f of entries) {
      try { const st = await stat(join(dir, s, f)); files++; bytes += st.size; } catch { /* raced */ }
    }
  }
  return { files, bytes, dir };
}

export function clearMemoryCache() { memory.clear(); }
