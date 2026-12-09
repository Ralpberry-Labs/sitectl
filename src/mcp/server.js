// `sitectl mcp`: a Model Context Protocol server over stdio (JSON-RPC 2.0, newline-delimited).
// Every adapter command becomes a tool named `<site>_<command>` with a JSON Schema input,
// plus generic tools: web_get, web_read, and (with --browser) browser automation tools.

import { createInterface } from 'node:readline';
import { loadAll } from '../core/registry.js';
import { execute } from '../core/execute.js';
import { resolveArgs } from '../core/args.js';
import { toSitectlError } from '../core/errors.js';
import { VERSION } from '../core/version.js';
import { commandSchema } from '../commands/list.js';
import { request } from '../core/http.js';
import { extractArticle } from '../html/markdown.js';
import { runSteps, selectPath } from '../pipeline/steps.js';
import { tokenizeArgv } from '../core/args.js';
import { GLOBAL_BOOLEANS } from '../cli.js';

const PROTOCOL = '2025-06-18';

export function toolName(site, cmd) { return `${site}_${cmd}`.replace(/-/g, '_'); }

export async function buildTools({ browser = false, sites } = {}) {
  const { adapters } = await loadAll();
  const tools = new Map();
  for (const a of adapters) {
    if (sites && !sites.includes(a.site)) continue;
    for (const c of Object.values(a.commands)) {
      if (c.browser && !browser) continue;
      tools.set(toolName(a.site, c.name), {
        def: {
          name: toolName(a.site, c.name),
          title: `${a.title ?? a.site}: ${c.name}`,
          description: `${c.description ?? ''}${a.domain ? ` (${a.domain})` : ''}${c.columns ? ` Returns rows with: ${c.columns.join(', ')}.` : ''}`.trim(),
          inputSchema: commandSchema(a, c),
          annotations: { readOnlyHint: c.access !== 'write', openWorldHint: true },
        },
        call: async (input) => {
          const args = resolveArgs(c.args, [], Object.fromEntries(Object.entries(input ?? {}).filter(([, v]) => v !== undefined && v !== null)));
          return (await execute(c, args, {})).data;
        },
      });
    }
  }
  tools.set('web_get', {
    def: {
      name: 'web_get',
      title: 'Fetch a URL',
      description: 'Fetch any URL. With `select` (CSS) and `fields` ({name: "css@attr"}), returns scraped rows; with `path`, returns part of a JSON response; otherwise the body (truncated to 100k chars).',
      inputSchema: { type: 'object', properties: { url: { type: 'string' }, select: { type: 'string' }, fields: { type: 'object', additionalProperties: { type: 'string' } }, path: { type: 'string' } }, required: ['url'] },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    call: async ({ url, select, fields, path }) => {
      const res = await request({ url, as: select ? 'text' : 'auto' });
      if (select) return runSteps([{ html: { select, fields } }], res.text, { args: {}, vars: { url: res.url } });
      if (path) return selectPath(res.body, path);
      return typeof res.body === 'string' ? res.body.slice(0, 100_000) : res.body;
    },
  });
  tools.set('web_read', {
    def: {
      name: 'web_read',
      title: 'Read a page as Markdown',
      description: 'Fetch a web page and return its main readable content as Markdown with title, byline and date.',
      inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    call: async ({ url }) => {
      const res = await request({ url, as: 'text', ua: 'browser' });
      const { text, ...art } = extractArticle(res.text, res.url);
      return { url: res.url, ...art, markdown: art.markdown.slice(0, 200_000) };
    },
  });
  if (browser) addBrowserTools(tools);
  return tools;
}

function addBrowserTools(tools) {
  let browserP = null;
  const page = async () => {
    browserP ??= (async () => { const { Browser } = await import('../browser/page.js'); const b = await Browser.connect({}); return { b, p: await b.page('mcp') }; })();
    return (await browserP).p;
  };
  const t = (name, description, properties, required, fn) => tools.set(name, { def: { name, description, inputSchema: { type: 'object', properties, ...(required ? { required } : {}) } }, call: fn });
  t('browser_open', 'Navigate the browser tab to a URL. Returns title and url.', { url: { type: 'string' } }, ['url'], async ({ url }) => { const p = await page(); await p.goto(url); return { url: await p.url(), title: await p.title() }; });
  t('browser_snapshot', 'List interactive elements with refs like e12 for browser_click/browser_type, plus headings.', {}, null, async () => (await page()).snapshot());
  t('browser_click', 'Click an element by ref (e12) or CSS selector.', { target: { type: 'string' } }, ['target'], async ({ target }) => { const p = await page(); await p.click(target); await new Promise((r) => setTimeout(r, 400)); return { url: await p.url() }; });
  t('browser_type', 'Type text into an input by ref or selector; submit presses Enter.', { target: { type: 'string' }, text: { type: 'string' }, submit: { type: 'boolean' } }, ['target', 'text'], async ({ target, text, submit }) => { const p = await page(); await p.type(target, text, { submit }); return { ok: true }; });
  t('browser_press', 'Press a key (Enter, Tab, Escape, ArrowDown...).', { key: { type: 'string' } }, ['key'], async ({ key }) => { await (await page()).press(key); return { ok: true }; });
  t('browser_read', 'Return the current page as readable Markdown.', {}, null, async () => { const p = await page(); const { text, ...a } = extractArticle(await p.content(), await p.url()); return a; });
  t('browser_eval', 'Evaluate a JavaScript expression in the page and return its JSON value.', { expression: { type: 'string' } }, ['expression'], async ({ expression }) => (await page()).evaluate(expression));
}

export async function handleMessage(msg, tools) {
  const { id, method, params } = msg;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize':
      return reply({ protocolVersion: params?.protocolVersion ?? PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'sitectl', version: VERSION }, instructions: 'Tools named <site>_<command> run website adapters and return JSON rows. web_get and web_read work on any URL.' });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: [...tools.values()].map((t) => t.def) });
    case 'tools/call': {
      const tool = tools.get(params?.name);
      if (!tool) return fail(-32602, `Unknown tool: ${params?.name}`);
      try {
        const data = await tool.call(params.arguments ?? {});
        const structured = Array.isArray(data) ? { rows: data } : data && typeof data === 'object' ? data : { value: data };
        return reply({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }], structuredContent: structured, isError: false });
      } catch (e) {
        const err = toSitectlError(e);
        return reply({ content: [{ type: 'text', text: JSON.stringify({ error: err.toJSON() }) }], isError: true });
      }
    }
    default:
      if (id === undefined) return null; // unknown notification
      return fail(-32601, `Method not found: ${method}`);
  }
}

export default async function mcp({ argv }) {
  const { flags } = tokenizeArgv(argv, { booleans: new Set([...GLOBAL_BOOLEANS, 'browser']) });
  const sites = flags.sites ? String(flags.sites).split(',') : undefined;
  const tools = await buildTools({ browser: !!flags.browser, sites });
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const write = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);
  const pending = new Set();
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    const batch = Array.isArray(msg) ? msg : [msg];
    for (const m of batch) {
      const p = handleMessage(m, tools).then((r) => { if (r) write(r); }).finally(() => pending.delete(p));
      pending.add(p);
    }
  }
  await Promise.all(pending);
  return 0;
}
