// `sitectl serve`: a local HTTP JSON API.
//   GET /                       index of sites and commands
//   GET /api/<site>/<command>?arg=value&format=csv
//   GET /api/<site>             site description

import { createServer } from 'node:http';
import { tokenizeArgv, resolveArgs } from '../core/args.js';
import { GLOBAL_BOOLEANS, emit } from '../cli.js';
import { loadAll, getAdapter } from '../core/registry.js';
import { execute } from '../core/execute.js';
import { render, normalizeFormat } from '../core/output.js';
import { toSitectlError, EXIT } from '../core/errors.js';
import { commandSchema } from './list.js';

const CT = { json: 'application/json', jsonl: 'application/x-ndjson', csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown', yaml: 'application/yaml', plain: 'text/plain', table: 'text/plain' };

export function createApp({ token } = {}) {
  return async (req, res) => {
    const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }); res.end(body); };
    try {
      const url = new URL(req.url, 'http://localhost');
      if (token && req.headers.authorization !== `Bearer ${token}` && url.searchParams.get('token') !== token) return send(401, JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Bad or missing token' } }));
      if (req.method !== 'GET') return send(405, JSON.stringify({ ok: false, error: { code: 'METHOD', message: 'Only GET is supported' } }));
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length === 0 || (parts.length === 1 && parts[0] === 'api')) {
        const { adapters } = await loadAll();
        return send(200, JSON.stringify({ ok: true, data: adapters.map((a) => ({ site: a.site, domain: a.domain ?? null, commands: Object.values(a.commands).map((c) => ({ name: c.name, description: c.description ?? '', path: `/api/${a.site}/${c.name}` })) })) }));
      }
      if (parts[0] !== 'api' || parts.length > 3) return send(404, JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: 'Use /api/<site>/<command>' } }));
      const adapter = await getAdapter(parts[1]);
      if (!adapter) return send(404, JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: `Unknown site ${parts[1]}` } }));
      if (parts.length === 2) return send(200, JSON.stringify({ ok: true, data: { site: adapter.site, commands: Object.values(adapter.commands).map((c) => ({ name: c.name, description: c.description, input: commandSchema(adapter, c) })) } }));
      const cmd = adapter.commands[parts[2]];
      if (!cmd) return send(404, JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: `Unknown command ${parts[2]}` } }));
      const flags = {};
      let format = 'json';
      const post = {};
      for (const [k, v] of url.searchParams) {
        if (k === 'format') format = normalizeFormat(v);
        else if (k === 'where' || k === 'sort-by' || k === 'head' || k === 'fields') post[k] = v;
        else if (k !== 'token') flags[k] = k in flags ? [].concat(flags[k], v) : v;
      }
      const args = resolveArgs(cmd.args, [], flags);
      const { data, meta } = await execute(cmd, args, { where: post.where, sort: post['sort-by'], head: post.head, fields: post.fields });
      const fields = post.fields?.split(',');
      const { projectFields } = await import('../core/output.js');
      const out = projectFields(data, fields);
      if (format === 'json') return send(200, JSON.stringify({ ok: true, data: out, meta }));
      return send(200, render(out, format, { columns: fields ?? cmd.columns, width: 200 }), CT[format]);
    } catch (e) {
      const err = toSitectlError(e);
      const status = err.exit === EXIT.USAGE ? 400 : err.status && err.status >= 400 ? 502 : err.exit === EXIT.TEMPFAIL ? 504 : 500;
      send(status, JSON.stringify({ ok: false, error: err.toJSON() }));
    }
  };
}

export default async function serve({ argv, io, o }) {
  const { flags } = tokenizeArgv(argv, { booleans: new Set(GLOBAL_BOOLEANS) });
  const port = Number(flags.port ?? 7777);
  const host = String(flags.host ?? '127.0.0.1');
  const token = flags.token ? String(flags.token) : process.env.SITECTL_TOKEN;
  if (host !== '127.0.0.1' && host !== 'localhost' && !token) io.err('warning: listening beyond localhost without --token; anyone who can reach this port can run commands');
  const server = createServer(createApp({ token }));
  await new Promise((r) => server.listen(port, host, r));
  const addr = server.address();
  emit(io, { listening: `http://${host}:${addr.port}`, example: `http://${host}:${addr.port}/api/hackernews/top?limit=5` }, o);
  await new Promise((r) => { process.once('SIGINT', r); process.once('SIGTERM', r); });
  server.close();
  return 0;
}
