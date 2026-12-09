// Chrome lifecycle: find a binary, launch a persistent profile with remote debugging,
// or attach to an existing endpoint (SITECTL_CDP). Logins made in that profile persist,
// so cookie-backed commands work without exporting cookies anywhere.

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserError } from '../core/errors.js';
import { paths } from '../core/paths.js';

const DEFAULT_PORT = 9333;

export function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    : process.platform === 'win32'
      ? [`${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`]
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'];
  return candidates.find((c) => c && existsSync(c)) ?? null;
}

const stateFile = () => join(paths.home, 'browser.json');

export function readState() {
  try { return JSON.parse(readFileSync(stateFile(), 'utf8')); } catch { return null; }
}

async function versionInfo(httpBase, timeoutMs = 1500) {
  try {
    const r = await fetch(`${httpBase}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

/** Return {wsUrl, httpBase, managed} for a reachable Chrome, launching one if allowed. */
export async function resolveEndpoint({ launch = true, headless } = {}) {
  const env = process.env.SITECTL_CDP;
  if (env) {
    if (env.startsWith('ws')) return { wsUrl: env, httpBase: env.replace(/^ws/, 'http').replace(/\/devtools.*$/, ''), managed: false };
    const httpBase = env.replace(/\/$/, '');
    const info = await versionInfo(httpBase);
    if (!info) throw new BrowserError(`No Chrome DevTools endpoint at ${httpBase}`, { hint: 'Start Chrome with --remote-debugging-port, or unset SITECTL_CDP' });
    return { wsUrl: info.webSocketDebuggerUrl, httpBase, managed: false };
  }
  const st = readState();
  if (st) {
    const httpBase = `http://127.0.0.1:${st.port}`;
    const info = await versionInfo(httpBase);
    if (info) return { wsUrl: info.webSocketDebuggerUrl, httpBase, managed: true, headless: st.headless };
  }
  if (!launch) throw new BrowserError('Browser is not running', { hint: 'Run `sitectl browser start`' });
  return launchChrome({ headless: headless ?? process.env.SITECTL_HEADLESS !== '0' });
}

export async function launchChrome({ headless = true, port = Number(process.env.SITECTL_CHROME_PORT) || DEFAULT_PORT } = {}) {
  const bin = findChrome();
  if (!bin) throw new BrowserError('Chrome/Chromium not found', { hint: 'Install Google Chrome or set CHROME_PATH' });
  mkdirSync(paths.chromeProfile, { recursive: true });
  const args = [
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${paths.chromeProfile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-features=Translate,MediaRouter,OptimizationHints', '--disable-sync', '--mute-audio',
    '--disable-blink-features=AutomationControlled', '--window-size=1280,900',
  ];
  if (headless) args.push('--headless=new', '--hide-scrollbars');
  args.push('about:blank');
  const child = spawn(bin, args, { detached: true, stdio: 'ignore' });
  child.unref();
  const httpBase = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const info = await versionInfo(httpBase, 500);
    if (info) {
      mkdirSync(paths.home, { recursive: true });
      writeFileSync(stateFile(), JSON.stringify({ port, pid: child.pid, headless, started: new Date().toISOString() }));
      return { wsUrl: info.webSocketDebuggerUrl, httpBase, managed: true, headless };
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  try { process.kill(child.pid); } catch { /* gone */ }
  throw new BrowserError(`Chrome did not open its debugging port ${port}`, { hint: 'Another Chrome may be using this profile; run `sitectl browser stop` and retry' });
}

export async function stopChrome() {
  const st = readState();
  if (!st) return false;
  let stopped = false;
  try {
    const info = await versionInfo(`http://127.0.0.1:${st.port}`);
    if (info) {
      const { CDP } = await import('./cdp.js');
      const c = await CDP.connect(info.webSocketDebuggerUrl);
      await c.send('Browser.close').catch(() => {});
      c.close();
      stopped = true;
    }
  } catch { /* fall through to kill */ }
  if (!stopped && st.pid) { try { process.kill(st.pid); stopped = true; } catch { /* not running */ } }
  rmSync(stateFile(), { force: true });
  return stopped;
}
