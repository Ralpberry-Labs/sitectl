<div align="center">

# sitectl

**Turn any website into a fast, scriptable command — for you, your shell scripts, and your AI agents.**

[![npm-free](https://img.shields.io/badge/dependencies-0-brightgreen?style=flat-square)](package.json)
[![node](https://img.shields.io/badge/node-%E2%89%A522-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![tests](https://img.shields.io/badge/tests-550%2B%20passing-success?style=flat-square)](#testing)
[![sites](https://img.shields.io/badge/sites-25-blue?style=flat-square)](#built-in-sites)
[![MCP](https://img.shields.io/badge/MCP-server-8A2BE2?style=flat-square)](#for-ai-agents-mcp)
[![license](https://img.shields.io/badge/license-MIT-black?style=flat-square)](LICENSE)

</div>

```console
$ sitectl hackernews top --limit 3
rank        id  title                              score  author   comments  age     url
────  ────────  ─────────────────────────────────  ─────  ───────  ────────  ──────  ─────────────────────────────────
   1  50818064  Anneal – Formal verification for…    259  droidjj        88  5h ago  https://github.com/google/anneal
   2  50819142  The Intel 8087 chip: logarithm a…     41  signa11         8  2h ago  http://www.righto.com/2026/12/in…
   3  50818663  Kodak Revives Microfilm for Long…     75  datruck        28  3h ago  https://www.kodak.com/en/company…

$ sitectl github repo nodejs/node -f yaml --fields name,stars,language
$ sitectl npm search "cli framework" --where "score > 0.5" --sort-by -downloads -f csv > libs.csv
$ sitectl get https://example.com/blog --select article --pick title=h2 --pick url=a@href
$ sitectl read https://en.wikipedia.org/wiki/Unix | less
```

sitectl gives every website the same interface: typed arguments, clean rows, eight output formats, stable exit codes and a JSON contract that agents can rely on. Sites are described by small declarative **adapters** (a pipeline of steps with a safe expression language), and anything without an adapter is still one `get` or `read` away. When a page needs a real browser, sitectl drives Chrome directly over the DevTools Protocol — no extension, no cookie export.

## Why sitectl

- **Zero dependencies.** One `npm i -g`, nothing else is downloaded. Pure Node ≥ 22.
- **Fast.** ~25 ms cold start, lazy-loaded adapters, keep-alive HTTP, concurrent fan-out (16 parallel requests by default), in-flight request de-duplication and a two-level response cache. See [benchmarks](#benchmarks).
- **Safe by construction.** Adapter expressions are parsed and compiled by sitectl's own interpreter — no `eval`, no `new Function`, no `vm`. Prototype keys are unreachable and only whitelisted helpers run, so installing a third-party adapter can't run arbitrary code through its templates.
- **Any website, adapter or not.** `get` fetches and scrapes with CSS selectors or JSON paths; `read` turns any article into clean Markdown.
- **Real browser when you need it.** `sitectl browser …` launches a persistent Chrome profile (sign in once with `browser login`) and gives you snapshots with element refs, real mouse/keyboard input, screenshots, cookies and network capture.
- **Built for agents.** `sitectl mcp` exposes every command as an MCP tool with a JSON Schema; `sitectl serve` exposes them as an HTTP API; `--agent` gives a strict `{ok, data, meta}` envelope.
- **Deterministic.** `--record` / `--replay` capture and replay HTTP traffic, so adapters are tested offline and pipelines are reproducible.
- **Heavily tested.** 550+ tests: unit tests for every module, offline replay tests for every built-in site, and end-to-end tests that drive a real headless Chrome.

## Install

```bash
npm install -g github:Ralpberry-Labs/sitectl
```

Or run from a clone:

```bash
git clone https://github.com/Ralpberry-Labs/sitectl && cd sitectl && npm link
```

Shell completion (completes sites, commands and flags of installed adapters):

```bash
eval "$(sitectl completion zsh)"    # or bash; fish: sitectl completion fish | source
```

## Quick tour

```bash
sitectl list                       # every command;  sitectl list github  filters
sitectl info npm search            # arguments, columns, examples
sitectl info npm search -f json    # ...as a JSON Schema
sitectl hackernews search "sqlite" --since 7d --min-points 50
sitectl weather forecast Tokyo --days 3
sitectl wikipedia summary "Alan Turing" -f yaml
sitectl arxiv search "diffusion models" --category cs.CV --order submitted --limit 5
sitectl fx convert 100 USD EUR
sitectl wayback snapshots nasa.gov --from 1997 --to 1999 --collapse year
```

### Global flags

| Flag | Meaning |
| --- | --- |
| `-f, --format` | `table` (default on a terminal), `json` (default when piped), `jsonl`, `csv`, `tsv`, `md`, `yaml`, `plain` |
| `--fields a,b.c` | keep only these fields (dotted paths allowed) |
| `--where <expr>` | filter rows, e.g. `--where "score > 100 && contains(title, 'rust')"` (repeatable) |
| `--sort-by f,-g` | sort rows; `-` for descending |
| `--head <n>` | first n rows |
| `--cache <sec>` / `--no-cache` | response cache TTL (default 30 s) |
| `--timeout <sec>`, `--retries <n>`, `--concurrency <n>` | network tuning (defaults 20 s, 2, 16) |
| `--agent` | compact JSON envelope `{ok, data, meta}`; errors as `{ok: false, error}` on stdout |
| `--record <dir>` / `--replay <dir>` | save / replay every HTTP response |
| `--via-browser` | run the command's HTTP requests inside Chrome (real browser, your sitectl logins) |
| `--session <name>`, `--headed` | which browser tab to reuse; show the browser window |
| `-v, --verbose` | trace each pipeline step and request with timings |
| `--fail-empty` | exit 66 when there are no results |

### Exit codes

Scripts can branch on why something failed (`sysexits.h`): `0` ok · `64` usage · `65` bad data/expression · `66` empty (`--fail-empty`) · `69` unavailable/network · `70` internal · `75` timeout or rate limit (retry later) · `77` auth required · `78` adapter/config error · `130` interrupted.

## Any website, no adapter needed

```bash
# JSON APIs: pick a path (wildcards map over arrays)
sitectl get https://api.github.com/repos/nodejs/node/releases --path '*.tag_name' --head 5

# HTML: rows by CSS selector, fields by "selector@attribute | filter"
sitectl get https://news.ycombinator.com --select tr.athing \
  --pick rank='.rank | int' --pick title='.titleline > a' --pick url='.titleline > a@href'

# POST, headers, JSON bodies
sitectl get https://httpbin.org/post -X POST -H "X-Token: abc" -d '{"q": 1}'

# Readable article -> Markdown (title, byline, date, main content; nav/ads/comments stripped)
sitectl read https://example.com/some-article
sitectl read https://spa.example.com/post --browser     # render JavaScript first
```

The selector engine supports the full everyday CSS: type, `#id`, `.class`, all attribute operators (`= ~= |= ^= $= *=`, with `i`), combinators (` `, `>`, `+`, `~`), `:first-child`, `:last-child`, `:nth-child(2n+1)`, `:nth-of-type`, `:not()`, `:is()`, `:has()`, `:contains()`, `:empty` and more.

## Browser automation

sitectl talks to Chrome over the DevTools Protocol. It launches its own persistent profile (headless by default) in `~/.sitectl/chrome-profile`, or attaches to any Chrome you point it at with `SITECTL_CDP=http://127.0.0.1:9222`.

```bash
sitectl browser login https://github.com/login   # visible window: sign in once, cookies persist
sitectl browser open https://github.com/notifications
sitectl browser snapshot                          # interactive elements with refs
#   @e1  link     Pull requests
#   @e7  textbox  Search or jump to…
sitectl browser type @e7 "sitectl" --submit
sitectl browser click @e12
sitectl browser markdown                          # readable content of the current page
sitectl browser screenshot page.png --full
sitectl browser network https://example.com/app   # the API calls a page makes — great for writing adapters
sitectl browser eval "document.title"
```

Named sessions (`--session work`) keep their own tab across calls. Adapters can use the browser too: steps like `open`, `wait`, `click`, `type`, `eval` and `content`, or `auth: 'cookie'` to run their `fetch` steps inside the logged-in browser.

## For AI agents (MCP)

```bash
sitectl mcp                    # stdio MCP server: every command becomes a tool
sitectl mcp --browser          # ...plus browser_open/snapshot/click/type/read/eval tools
sitectl mcp --sites github,npm # only some sites
```

Add it to Claude Code:

```bash
claude mcp add sitectl -- sitectl mcp
```

Or any MCP client:

```json
{ "mcpServers": { "sitectl": { "command": "sitectl", "args": ["mcp"] } } }
```

Each tool (`github_repo`, `hackernews_search`, `weather_forecast`, …) carries a JSON Schema built from the adapter's typed arguments, read-only hints, and returns structured content. `web_get` and `web_read` work on any URL.

Prefer plain CLI calls? `--agent` (or `SITECTL_AGENT=1`) makes every command print one compact JSON object: `{"ok":true,"data":[…],"meta":{"count":5,"ms":412,"requests":6,"cacheHits":0}}`.

## HTTP API

```bash
sitectl serve --port 7777                   # add --token <secret> before exposing beyond localhost
curl 'localhost:7777/api/hackernews/top?limit=5'
curl 'localhost:7777/api/npm/search?query=react&format=csv&fields=name,version'
curl 'localhost:7777/api/github'            # commands + JSON Schemas
```

## Built-in sites

| Site | Commands |
| --- | --- |
| **hackernews** | `top` `new` `best` `ask` `show` `jobs` `search` `item` `user` |
| **github** | `repo` `search` `issues` `releases` `user` `contributors` `trending` |
| **npm** | `search` `info` `downloads` |
| **pypi** | `info` `releases` |
| **crates** | `search` `info` |
| **dockerhub** | `search` `tags` |
| **stackoverflow** | `search` `hot` |
| **devto** | `top` `latest` `user` |
| **lobsters** | `hot` `newest` `tag` |
| **reddit** | `hot` `new` `top` `search` `comments` |
| **wikipedia** | `search` `summary` `random` `onthisday` |
| **arxiv** | `search` `recent` |
| **openlibrary** | `search` `book` `author` |
| **dictionary** | `define` |
| **wayback** | `snapshots` `latest` |
| **weather** | `now` `forecast` |
| **coingecko** | `price` `top` `trending` |
| **fx** | `rates` `convert` |
| **countries** | `info` `search` `list` |
| **endoflife** | `product` `list` |
| **bluesky** | `profile` `posts` `search` `users` |
| **mastodon** | `trending` `tags` `user` `tag` |
| **news** (Google News) | `top` `search` |
| **bbc** | `news` |
| **rss** | `read` (any RSS 1.0/2.0 or Atom feed) |

All built-in commands are public reads that need no account. Reddit blocks requests from many networks (VPNs, cloud IPs); if you get HTTP 403, try `--via-browser` or another network.

## Write an adapter

```bash
sitectl adapter new mysite mysite.com   # scaffolds ~/.sitectl/adapters/mysite.js
sitectl mysite top                      # it's live immediately
sitectl adapter check mysite            # validates steps, expressions and args
sitectl adapter test mysite             # runs every example live and reports pass/fail
```

An adapter is a plain object. Most commands are a few declarative steps:

```js
export default {
  site: 'lobsters',
  domain: 'lobste.rs',
  commands: {
    hot: {
      description: 'Hottest stories',
      args: [{ name: 'limit', type: 'int', default: 20, help: 'Number of stories' }],
      columns: ['rank', 'title', 'score', 'url'],
      examples: ['--limit 5'],
      pipeline: [
        { fetch: 'https://lobste.rs/hottest.json' },
        { limit: '{{ args.limit }}' },
        { map: {
            rank: '{{ index + 1 }}',
            title: '{{ item.title }}',
            score: '{{ item.score }}',
            url: '{{ item.url || item.short_id_url }}',
        } },
      ],
    },
  },
};
```

Steps include `fetch` (with automatic concurrent fan-out per item), `select`, `map`, `extend`, `filter`, `sort`, `limit`, `unique`, `html`/`xml` (CSS scraping), `article`, `json`, `regex`, `paginate`, `parallel`, `set`, `assert`, and browser steps. When declarative isn't enough, a command can be a `run(args, ctx)` function. The full reference is in **[docs/adapters.md](docs/adapters.md)**.

Share adapters as a Git repo and install them anywhere:

```bash
sitectl adapter install github:you/sitectl-adapters
sitectl adapter install ./my-adapter.js
sitectl adapter list          # where each adapter comes from (user > plugin > built-in)
```

## Use it as a library

```js
import { getAdapter, execute, parseHTML, selectAll, extractArticle, evaluate } from 'sitectl';

const hn = await getAdapter('hackernews');
const { data } = await execute(hn.commands.top, { limit: 5 });

const doc = parseHTML(html);
const links = selectAll(doc, 'article a[href^="https"]').map((a) => a.attr('href'));
```

## Benchmarks

`npm run bench` (everything runs against a loopback server, no real sites):

| Benchmark | Median | Throughput |
| --- | ---: | ---: |
| cold start: `sitectl --version` | 24 ms | |
| cold start: `sitectl list` (all adapters) | 36 ms | |
| expressions: 1M compiled evals | 104 ms | 9.7M evals/s |
| html: parse 0.7 MB page | 10 ms | 72 MB/s |
| html: select + extract 5,000 rows × 3 fields | 5 ms | ~1M rows/s |
| fan-out: 100 requests @ 40 ms latency, sequential | 4,337 ms | 23 req/s |
| fan-out: 100 requests @ 40 ms latency, default concurrency | 311 ms | 321 req/s |
| cache hit | 0.01 ms | |

_Apple M-series, Node 22._

## Testing

```bash
npm test            # 520+ unit tests incl. offline replay tests for every built-in site (~5 s)
npm run test:e2e    # drives a real headless Chrome + spawns the binary
npm run test:live   # runs every adapter example against the live sites
npm run coverage
```

## Configuration

| Variable | Meaning |
| --- | --- |
| `SITECTL_HOME` | config, cache, adapters, Chrome profile (default `~/.sitectl`) |
| `SITECTL_CACHE` | default cache TTL in seconds (default 30) |
| `SITECTL_AGENT=1` | same as `--agent` everywhere |
| `SITECTL_CDP` | attach to an existing Chrome DevTools endpoint instead of launching one |
| `SITECTL_HEADLESS=0` | launch the managed Chrome with a window |
| `SITECTL_CHROME_PORT` | debugging port for the managed Chrome (default 9333) |
| `CHROME_PATH` | Chrome/Chromium binary to use |
| `NO_COLOR` | disable colors |

## License

[MIT](LICENSE) © Ralpberry Labs
