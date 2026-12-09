#!/usr/bin/env node
// Runs every example of every built-in adapter against the live sites and prints a report.
// Usage: node scripts/live-check.js [site...]
import { loadAll } from '../src/core/registry.js';
import { testAdapter } from '../src/commands/adapter.js';
import { configureHttp } from '../src/core/http.js';

configureHttp({ cacheTtlMs: 0, timeoutMs: 30_000 });
const only = process.argv.slice(2);
const { adapters } = await loadAll({ userDir: '/nonexistent', pluginDir: '/nonexistent' });
const results = [];
await Promise.all(adapters.filter((a) => !only.length || only.includes(a.site)).map(async (a) => {
  for (const r of await testAdapter(a)) results.push({ site: a.site, ...r });
}));
results.sort((x, y) => (x.site + x.command).localeCompare(y.site + y.command));
const icon = { pass: '✓', warn: '!', empty: '∅', fail: '✗', skip: '-' };
for (const r of results) console.log(`${icon[r.status]} ${r.site} ${r.command} ${r.example}`.padEnd(60), r.ms !== undefined ? `${r.ms} ms` : '', r.note ?? '');
const count = (s) => results.filter((r) => r.status === s).length;
console.log(`\n${count('pass')} pass, ${count('warn')} warn, ${count('empty')} empty, ${count('fail')} fail, ${count('skip')} skipped`);
process.exitCode = count('fail') ? 1 : 0;
