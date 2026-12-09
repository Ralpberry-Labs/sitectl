// Shared test helpers: isolated SITECTL_HOME, fake IO for main(), a local HTTP server.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';

export const TMP_HOME = mkdtempSync(join(tmpdir(), 'sitectl-test-'));
process.env.SITECTL_HOME = TMP_HOME;
process.env.SITECTL_CACHE = '0';
process.env.NO_COLOR = '1';

export function fakeIO({ isTTY = false, columns = 200 } = {}) {
  const out = [], err = [];
  return {
    io: { out: (s) => out.push(s), err: (s) => err.push(s), isTTY, columns },
    get stdout() { return out.join('\n'); },
    get stderr() { return err.join('\n'); },
    json() { return JSON.parse(out.join('\n')); },
  };
}

/** Start a server with a route table { 'GET /path': (req, res, url) => ... }. */
export async function startServer(routes) {
  const hits = {};
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const key = `${req.method} ${url.pathname}`;
    hits[key] = (hits[key] ?? 0) + 1;
    const h = routes[key] ?? routes[`* ${url.pathname}`];
    if (!h) { res.writeHead(404); res.end('nope'); return; }
    let body = '';
    for await (const c of req) body += c;
    req.body = body;
    try { await h(req, res, url, hits[key]); } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, hits, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

export const json = (res, obj, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
export const html = (res, s, status = 200) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }); res.end(s); };
