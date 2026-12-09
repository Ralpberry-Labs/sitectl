import { VERSION } from '../core/version.js';

const b = (s) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[1m${s}\x1b[0m` : s);
const d = (s) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[2m${s}\x1b[0m` : s);

export const MAIN_HELP = () => `${b('sitectl')} ${VERSION} — turn websites into fast, scriptable commands

${b('USAGE')}
  sitectl <site> <command> [args] [flags]
  sitectl <builtin> [...]

${b('DISCOVER')}
  list [query]              every site command (filter by text)
  sites                     sites with command counts
  info <site> [command]     args, columns and examples (use -f json for schemas)
  steps | helpers           pipeline steps and expression helpers

${b('ANY WEBSITE, NO ADAPTER NEEDED')}
  get <url>                 fetch a URL; scrape with --select/--pick, --path for JSON
  read <url>                readable article as Markdown (--browser to render JS)
  run <adapter-file> [cmd]  run an adapter file directly

${b('BROWSER (Chrome over CDP, persistent logins)')}
  browser start|stop|status|login <url>
  browser open|snapshot|click|type|press|select|scroll|eval|text|markdown|screenshot|network|tabs|close

${b('BUILD & EXTEND')}
  adapter new|check|test|install|remove|list
  mcp                       serve every command as MCP tools over stdio
  serve [--port 7777]       local HTTP JSON API for every command
  completion bash|zsh|fish  shell completion
  doctor | cache stats|clear

${b('GLOBAL FLAGS')}
  -f, --format <fmt>    table | json | jsonl | csv | tsv | md | yaml | plain  ${d('(table on a TTY, json when piped)')}
  --fields a,b.c        keep only these fields         --where <expr>   filter rows, e.g. "score > 100"
  --sort-by <f[,-g]>    sort rows                       --head <n>       first n rows
  --cache <sec>         response cache TTL (default 30)  --no-cache
  --timeout <sec>       per request (default 20)         --retries <n>    (default 2)
  --concurrency <n>     parallel requests (default 16)   -v, --verbose    trace steps + requests
  --agent               JSON envelope {ok,data,meta}, compact; errors as {ok:false,error}
  --record <dir> / --replay <dir>   save / replay HTTP responses (offline, deterministic)
  --via-browser         run the command's HTTP requests inside Chrome (real browser, your sitectl logins)
  --session <name>      browser tab to reuse            --headed         show the browser window

${b('EXAMPLES')}
  sitectl hackernews top --limit 5
  sitectl github repo nodejs/node -f yaml
  sitectl npm search "cli framework" --where "score > 0.5" --fields name,version
  sitectl get https://example.com --select "a" --pick text=@text --pick url=@href
  sitectl read https://en.wikipedia.org/wiki/Unix -f plain
`;

export async function printHelp(io, topics = []) {
  if (topics.length) {
    const { loadCommand } = await import('./site.js');
    const { adapter, cmd } = await loadCommand(topics[0], topics[1]);
    io.out(cmd ? commandHelp(adapter, cmd) : siteHelp(adapter));
    return;
  }
  io.out(MAIN_HELP());
}

export function siteHelp(adapter) {
  const names = Object.keys(adapter.commands);
  const w = Math.max(...names.map((n) => n.length));
  const lines = names.map((n) => `  ${n.padEnd(w)}  ${adapter.commands[n].description ?? ''}${adapter.commands[n].browser ? d(' [browser]') : ''}`);
  return `${b(adapter.title ?? adapter.site)}${adapter.domain ? d(`  ${adapter.domain}`) : ''}
${adapter.description ? `${adapter.description}\n` : ''}
${b('COMMANDS')}
${lines.join('\n')}

Run ${b(`sitectl ${adapter.site} <command> --help`)} for options.`;
}

export function argUsage(a) {
  const meta = a.type === 'bool' ? '' : a.choices ? ` <${a.choices.join('|')}>` : ` <${a.type === 'int' || a.type === 'number' ? 'n' : a.type === 'list' ? 'a,b' : a.name}>`;
  return a.positional ? (a.required ? `<${a.name}>` : `[${a.name}]`) : `--${a.name}${meta}`;
}

export function commandHelp(adapter, cmd) {
  const pos = cmd.args.filter((a) => a.positional);
  const opts = cmd.args.filter((a) => !a.positional);
  const usage = `sitectl ${adapter.site} ${cmd.name}${pos.map((a) => ` ${argUsage(a)}`).join('')}${opts.length ? ' [options]' : ''}`;
  const rows = cmd.args.map((a) => {
    const left = a.positional ? argUsage(a) : `${a.alias ? `-${a.alias}, ` : ''}${argUsage(a)}`;
    const extra = [a.default !== undefined ? `default: ${JSON.stringify(a.default)}` : '', a.required ? 'required' : ''].filter(Boolean).join(', ');
    return [left, `${a.help ?? ''}${extra ? d(` (${extra})`) : ''}`];
  });
  const w = Math.max(0, ...rows.map((r) => r[0].length));
  const ex = (cmd.examples || []).map((e) => `  sitectl ${adapter.site} ${cmd.name} ${e}`.trimEnd());
  return `${b(usage)}

${cmd.description ?? ''}${cmd.browser ? d('\nUses the browser (Chrome over CDP).') : ''}
${rows.length ? `\n${b('ARGUMENTS')}\n${rows.map(([l, r]) => `  ${l.padEnd(w)}  ${r}`).join('\n')}\n` : ''}${cmd.columns ? `\n${b('COLUMNS')}  ${cmd.columns.join(', ')}\n` : ''}${ex.length ? `\n${b('EXAMPLES')}\n${ex.join('\n')}\n` : ''}`;
}
