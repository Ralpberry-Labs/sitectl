import { emit } from '../cli.js';
import { loadAll } from '../core/registry.js';
import { paths } from '../core/paths.js';
import { cacheStats } from '../core/cache.js';
import { VERSION } from '../core/version.js';
import { lintAdapter } from './adapter.js';
import { EXIT } from '../core/errors.js';

export default async function doctor({ io, o }) {
  const checks = [];
  const add = (check, ok, detail) => checks.push({ check, status: ok === null ? 'info' : ok ? 'ok' : 'fail', detail });
  const major = Number(process.versions.node.split('.')[0]);
  add('node', major >= 22, `v${process.versions.node}${major >= 22 ? '' : ' (need >= 22 for built-in WebSocket)'}`);
  add('sitectl', null, VERSION);
  add('home', null, paths.home);
  const { adapters, errors } = await loadAll();
  const cmds = adapters.reduce((n, a) => n + Object.keys(a.commands).length, 0);
  add('adapters', errors.length === 0, `${adapters.length} sites, ${cmds} commands${errors.length ? `; failed: ${errors.map((e) => e.site).join(', ')}` : ''}`);
  const lint = adapters.flatMap((a) => lintAdapter(a));
  add('adapter lint', lint.length === 0, lint.length ? `${lint.length} problems (sitectl adapter check)` : 'clean');
  const st = await cacheStats();
  add('cache', null, `${st.files} entries, ${(st.bytes / 1024).toFixed(1)} KB`);
  try {
    const t0 = performance.now();
    const r = await fetch('https://example.com/', { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    add('network', r.ok, `example.com ${r.status} in ${Math.round(performance.now() - t0)} ms`);
  } catch (e) { add('network', false, e.message); }
  const chrome = await import('../browser/chrome.js');
  const bin = chrome.findChrome();
  add('chrome', bin ? true : null, bin ?? 'not found (only needed for browser commands; set CHROME_PATH)');
  const st2 = chrome.readState();
  if (process.env.SITECTL_CDP) add('cdp endpoint', null, process.env.SITECTL_CDP);
  else add('browser', null, st2 ? `managed Chrome on port ${st2.port} (${st2.headless ? 'headless' : 'headed'})` : 'not running (starts on demand)');
  emit(io, checks, o, { columns: ['check', 'status', 'detail'] });
  return checks.some((c) => c.status === 'fail') ? EXIT.FAIL : EXIT.OK;
}
