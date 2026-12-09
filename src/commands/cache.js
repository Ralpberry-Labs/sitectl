import { emit } from '../cli.js';
import { cacheClear, cacheStats } from '../core/cache.js';
import { UsageError } from '../core/errors.js';

export default async function cache({ argv, io, o }) {
  const sub = argv.find((a) => !a.startsWith('-')) ?? 'stats';
  if (sub === 'stats') return emit(io, await cacheStats(), o);
  if (sub === 'clear') { const before = await cacheStats(); await cacheClear(); return emit(io, { cleared: before.files, bytes: before.bytes }, o); }
  throw new UsageError('Usage: sitectl cache stats|clear');
}
