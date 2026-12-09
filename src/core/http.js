// HTTP client: keep-alive fetch with timeouts, retries (exponential backoff + jitter,
// honouring Retry-After), a global concurrency gate, in-flight de-duplication,
// an optional disk cache, and record/replay of responses for offline, deterministic runs.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError, TimeoutError } from './errors.js';
import { cacheGet, cacheSet, cacheKey } from './cache.js';
import { VERSION } from './version.js';

export const UA = {
  default: `sitectl/${VERSION} (+https://github.com/Ralpberry-Labs/sitectl)`,
  browser: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const settings = {
  timeoutMs: 20_000,
  retries: 2,
  cacheTtlMs: 0,
  noCache: false,
  concurrency: 16,
  rate: 0,
  record: null,
  replay: null,
  verbose: false,
  fetchImpl: null,
  log: null,
};

export function configureHttp(opts) {
  for (const [k, v] of Object.entries(opts)) if (v !== undefined && k in settings) settings[k] = v;
  if ('log' in opts) settings.log = opts.log;
}
export function httpSettings() { return { ...settings }; }

export const stats = { requests: 0, cacheHits: 0, deduped: 0, retries: 0, bytes: 0, replayed: 0 };
export function resetStats() { for (const k of Object.keys(stats)) stats[k] = 0; }

// ----- concurrency gate
let active = 0;
const waiters = [];
async function acquire() {
  if (active < settings.concurrency) { active++; return; }
  await new Promise((r) => waiters.push(r));
  active++;
}
function release() {
  active--;
  const w = waiters.shift();
  if (w) w();
}

const inflight = new Map();

// ----- per-host rate limiting: requests to one host are spaced 1000/rps ms apart
const nextSlot = new Map();
async function rateGate(url, rps) {
  if (!rps || rps <= 0) return;
  let host;
  try { host = new URL(url).host; } catch { return; }
  const now = Date.now();
  const slot = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, slot + 1000 / rps);
  if (slot > now) await sleep(slot - now);
}
export function _resetRateLimits() { nextSlot.clear(); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildUrl(url, query) {
  if (!query || Object.keys(query).length === 0) return url;
  const u = new URL(url);
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) for (const x of v) u.searchParams.append(k, String(x));
    else u.searchParams.set(k, String(v));
  }
  return u.href;
}

function detectType(contentType, body) {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('json')) return 'json';
  if (ct.includes('xml') || ct.includes('rss') || ct.includes('atom')) return 'xml';
  if (ct.includes('html')) return 'html';
  const head = body.trimStart().slice(0, 1);
  if (head === '{' || head === '[') return 'json';
  if (head === '<') return /^<\?xml|^<(rss|feed)\b/i.test(body.trimStart()) ? 'xml' : 'html';
  return 'text';
}

/** Parse a response body according to `as` (json | text | html | xml | auto). */
export function decodeBody(text, as, contentType) {
  const kind = as === 'auto' || !as ? detectType(contentType, text) : as;
  if (kind === 'json') {
    if (text.trim() === '') return null;
    // Strip common XSSI prefixes like )]}' and JSONP wrappers.
    let t = text.replace(/^\)\]\}'?,?\s*/, '');
    const jsonp = t.match(/^\s*[\w$.]+\s*\(([\s\S]*)\)\s*;?\s*$/);
    if (jsonp) t = jsonp[1];
    try { return JSON.parse(t); } catch (e) { throw new HttpError(`Response is not valid JSON: ${e.message}`, { code: 'BAD_JSON', hint: 'Use as: "text" or "html" for non-JSON responses' }); }
  }
  return text;
}

/**
 * Perform an HTTP request.
 * @returns {Promise<{status:number, url:string, headers:Record<string,string>, body:any, text:string, cached:boolean}>}
 */
export async function request(opts) {
  const method = (opts.method || 'GET').toUpperCase();
  const url = buildUrl(opts.url, opts.query);
  if (!/^https?:\/\//i.test(url)) throw new HttpError(`Only http(s) URLs are supported: ${url}`, { code: 'BAD_URL' });
  const headers = { 'user-agent': opts.ua === 'browser' ? UA.browser : UA.default, accept: '*/*', 'accept-language': 'en-US,en;q=0.9', ...lower(opts.headers) };
  let body = opts.body;
  if (opts.json !== undefined) { body = JSON.stringify(opts.json); headers['content-type'] ??= 'application/json'; }
  else if (opts.form !== undefined) { body = new URLSearchParams(opts.form).toString(); headers['content-type'] ??= 'application/x-www-form-urlencoded'; }
  const as = opts.as || 'auto';
  const recordDir = opts.record ?? settings.record;
  // --no-cache and --record always go to the network, whatever a step's own cache setting says.
  const ttl = settings.noCache || recordDir ? 0 : opts.cacheTtlMs ?? settings.cacheTtlMs;
  const key = cacheKey([method, url, body ?? null, headers.authorization ?? null, headers.cookie ?? null]);

  const replayDir = opts.replay ?? settings.replay;
  if (replayDir) {
    const entry = await readReplay(replayDir, key, method, url);
    stats.replayed++;
    return finish(entry, as, true);
  }

  if (method === 'GET' && ttl > 0) {
    const hit = await cacheGet(key, ttl);
    if (hit) { stats.cacheHits++; return finish(hit, as, true); }
  }

  if (method === 'GET' && inflight.has(key)) {
    stats.deduped++;
    return finish(await inflight.get(key), as, false);
  }

  const p = doFetch({ url, method, headers, body, timeoutMs: opts.timeoutMs ?? settings.timeoutMs, retries: opts.retries ?? settings.retries, okStatus: opts.okStatus, rate: opts.rate ?? settings.rate });
  if (method === 'GET') inflight.set(key, p);
  let entry;
  try { entry = await p; } finally { inflight.delete(key); }

  if (method === 'GET' && ttl > 0 && entry.status < 400) await cacheSet(key, entry);
  if (recordDir) await writeReplay(recordDir, key, method, url, entry);
  return finish(entry, as, false);
}

function lower(h) {
  const out = {};
  for (const [k, v] of Object.entries(h || {})) if (v !== undefined && v !== null) out[k.toLowerCase()] = String(v);
  return out;
}

function finish(entry, as, cached) {
  return { status: entry.status, url: entry.url, headers: entry.headers, text: entry.text, body: decodeBody(entry.text, as, entry.headers['content-type']), cached };
}

async function doFetch({ url, method, headers, body, timeoutMs, retries, okStatus, rate }) {
  const fetchImpl = settings.fetchImpl || globalThis.fetch;
  let attempt = 0;
  for (;;) {
    await rateGate(url, rate);
    await acquire();
    let res, text;
    const started = performance.now();
    try {
      stats.requests++;
      res = await fetchImpl(url, { method, headers, body, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      text = await res.text();
    } catch (err) {
      release();
      const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      if (attempt < retries) { attempt++; stats.retries++; await sleep(backoff(attempt)); continue; }
      if (timeout) throw new TimeoutError(`Request timed out after ${timeoutMs} ms: ${url}`, { hint: 'Raise --timeout or retry later' });
      throw new HttpError(`Network error for ${url}: ${err?.cause?.code || err?.message || err}`, { cause: err });
    }
    release();
    stats.bytes += text.length;
    if (settings.log) settings.log(`${method} ${url} -> ${res.status} (${Math.round(performance.now() - started)} ms, ${text.length} B)`);
    const status = res.status;
    const retryable = status === 429 || status === 502 || status === 503 || status === 504 || status === 500;
    if (retryable && attempt < retries) {
      attempt++; stats.retries++;
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 10_000) : backoff(attempt));
      continue;
    }
    const hdrs = {};
    for (const k of ['content-type', 'etag', 'last-modified', 'link', 'location', 'x-ratelimit-remaining', 'retry-after']) {
      const v = res.headers.get(k);
      if (v) hdrs[k] = v;
    }
    if (status >= 400 && !(okStatus || []).includes(status)) {
      const hint = status === 401 || status === 403 ? 'The site needs a login or blocked the request; retry with --via-browser (runs the request inside Chrome)' : status === 404 ? 'Check the id/name you passed' : status === 429 ? 'Rate limited; wait a bit or enable --cache' : undefined;
      throw new HttpError(`HTTP ${status} for ${url}`, { status, hint, details: { body: text.slice(0, 300) } });
    }
    return { status, url: res.url || url, headers: hdrs, text };
  }
}

function backoff(attempt) {
  return Math.min(250 * 2 ** (attempt - 1), 4000) * (0.75 + Math.random() * 0.5);
}

// ----- record / replay
function replayFile(dir, key) { return join(dir, `${key}.json`); }
async function writeReplay(dir, key, method, url, entry) {
  await mkdir(dir, { recursive: true });
  await writeFile(replayFile(dir, key), JSON.stringify({ method, url, ...entry }, null, 1));
}
async function readReplay(dir, key, method, url) {
  try {
    return JSON.parse(await readFile(replayFile(dir, key), 'utf8'));
  } catch {
    throw new HttpError(`No recorded response for ${method} ${url} in ${dir}`, { code: 'NO_REPLAY', hint: 'Record it first with --record <dir>' });
  }
}
