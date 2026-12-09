# Writing adapters

An adapter teaches sitectl one website. It is a JavaScript module (or a `.json` file) that exports an object:

```js
export default {
  site: 'example',              // lowercase letters, digits, dashes; becomes `sitectl example ...`
  title: 'Example',             // optional display name
  domain: 'example.com',        // optional, shown in help and MCP tool descriptions
  description: 'What this site offers',
  commands: {
    top: { /* command */ },
  },
};
```

Where adapters live (later sources override earlier ones with the same `site`):

1. built-in: `adapters/` in this repo
2. plugins: `~/.sitectl/plugins/<name>/` (installed with `sitectl adapter install github:user/repo`)
3. user: `~/.sitectl/adapters/<site>.js` (created by `sitectl adapter new`)

## Commands

```js
{
  description: 'Front page stories',          // required
  args: [ /* see Arguments */ ],
  columns: ['rank', 'title', 'url'],          // default column order for table/csv/md
  examples: ['--limit 5'],                    // used by `sitectl adapter test` and help
  access: 'read',                             // 'read' (default) or 'write'
  auth: 'cookie',                             // optional: run fetch steps inside the logged-in browser
  ua: 'browser',                              // optional: send a desktop browser User-Agent
  pipeline: [ /* steps */ ],                  // declarative...
  run: async (args, ctx) => data,             // ...or imperative (one of the two)
}
```

## Arguments

```js
args: [
  { name: 'query', positional: true, required: true, help: 'Search text' },
  { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Rows' },
  { name: 'order', choices: ['relevance', 'date'], default: 'relevance' },
  { name: 'tags', type: 'list', alias: 't' },              // --tags a,b or -t a -t b
  { name: 'all', type: 'bool', default: false },           // --all / --no-all
]
```

Types: `string` (default), `int`, `number`, `bool`, `list`, `enum` (inferred from `choices`). The type is also inferred from `default`. A trailing positional `list` collects the remaining words. Names must not clash with global flags (`format`, `fields`, `where`, `sort-by`, `head`, `cache`, `timeout`, `retries`, `concurrency`, `record`, `replay`, `session`, `verbose`, `help`, `version`, ...) — `sitectl adapter check` tells you.

Argument specs become JSON Schemas for `sitectl info -f json`, the MCP server and the HTTP API, so `help`, `min`/`max` and `choices` are worth filling in.

## Expressions and templates

Any string value inside a step may contain `{{ expression }}`. A string that is *only* one expression yields the raw value (number, array, object); mixed text interpolates.

```
'{{ args.limit + 5 }}'                       -> 25
'https://x.com/item/{{ item.id }}.json'      -> "https://x.com/item/42.json"
'{{ item.title | truncate(60) }}'
'{{ item.url ?? "https://news.ycombinator.com/item?id=" + item.id }}'
'{{ item.tags.map(t => t.name).join(", ") }}'
```

Variables in scope:

| Name | Meaning |
| --- | --- |
| `args` | resolved command arguments |
| `item`, `index` | the current element in per-item steps (`map`, `filter`, per-item `fetch`, ...) |
| `data` | the whole current data value |
| `vars` | values saved with `set`; `vars.url` is the last fetched URL, `vars.page` inside `paginate` |
| `out` | inside `map`, the fields computed so far for this row |

The language is a safe JavaScript subset: literals, arrays/objects (with spread), member access (`a.b`, `a[0]`, `a[-1]`, `a?.b` — missing members are just `undefined`), arithmetic, comparisons (`==` is strict except `null == undefined`), `&& || ?? !`, ternaries, `in`, `typeof`, arrow functions as arguments, and pipes `value | helper(args)`.

Methods are whitelisted: strings (`slice`, `split`, `trim`, `toLowerCase`, `replace`, `includes`, `startsWith`, `padStart`, ...), arrays (`map`, `filter`, `find`, `some`, `every`, `flatMap`, `reduce`, `join`, `slice`, `includes`, `sort`, `reverse` — the last two never mutate), numbers (`toFixed`, ...), and `Math.*`. `__proto__`, `constructor` and `prototype` are blocked, and nothing outside the scope is reachable.

### Helpers

Usable as functions (`upper(x)`) or pipe filters (`x | upper`). Run `sitectl helpers` for the full list.

- **types**: `int` `float` `num` (understand `1,234`, `1.5k`, `2M`) `str` `bool` `json` `parse_json` `type` `is_empty`
- **strings**: `lower` `upper` `title` `trim` `squish` `truncate(n)` `replace(a, b)` `replace_re(re, b)` `split` `match(re, group)` `match_all` `test(re)` `starts_with` `ends_with` `contains` `pad` `slug` `strip_html` `decode_entities`
- **urls**: `url_encode` `url_decode` `url_join(base, rel)` `host` `query({...})` `base64` `unbase64`
- **values**: `default(v, d)` `coalesce(...)` `get(obj, "a.b.0")` `len` `keys` `values` `entries` `pick`
- **arrays**: `first` `last` `join(sep)` `compact` `unique` `flatten` `pluck(key)` `sum` `avg` `min` `max` `count` `range` `sort_by(key, dir)` `slice` `zip`
- **numbers**: `round(n, digits)` `abs` `floor` `ceil` `clamp` `compact_num` (`1.2K`) `percent` `bytes` `number` (locale)
- **dates**: `now()` `date(v, "iso"|"date"|"time"|"unix"|"ms")` `ago` (`3h ago`) `timestamp` — all accept ISO strings, seconds or milliseconds

## Steps

Each step is an object with exactly one key. Data flows from one step to the next.

### `fetch`

```js
{ fetch: 'https://api.example.com/top.json' }
{ fetch: {
    url: 'https://api.example.com/search',
    method: 'GET',                       // POST, PUT...
    query: { q: '{{ args.query }}', page: 1 },   // empty values are dropped
    headers: { accept: 'application/json' },
    json: { ... },  form: { ... },  body: '...',
    as: 'auto',                          // json | text | html | xml | auto (by content-type)
    ua: 'browser',                       // desktop browser User-Agent
    cache: 300,                          // seconds; overrides --cache for this step
    timeout: 60, retries: 3,
    okStatus: [404],                     // treat these statuses as success
    browser: true,                       // run inside Chrome with its cookies
} }
```

If the incoming data is an array and the step references `item`/`index`, `fetch` runs **once per item, concurrently** (default 16 at a time, `concurrency: n` to change), preserving order. Add `skipErrors: true` to drop items whose request fails. JSONP wrappers and `)]}'` prefixes are stripped automatically.

### Shaping data

| Step | Example | Does |
| --- | --- | --- |
| `select` | `{ select: 'data.children.*.data' }` | pick a path; `*` maps over arrays |
| `value` | `{ value: '{{ data.items }}' }` / `{ value: { a: '{{ x }}' } }` | replace data with a rendered template |
| `map` | `{ map: { title: '{{ item.title }}' } }` | build one row per item (or `{ map: '{{ item.id }}' }`) |
| `extend` | `{ extend: { host: '{{ host(item.url) }}' } }` | add fields to each item |
| `filter` | `{ filter: 'item.score > 10' }` | keep matching items |
| `sort` | `{ sort: '-score' }`, `{ sort: ['-score', 'title'] }`, `{ sort: 'date desc' }` | stable multi-key sort, numbers and natural order |
| `limit` / `skip` | `{ limit: '{{ args.limit }}' }` | slice |
| `unique` | `{ unique: 'url' }` / `{ unique: '{{ lower(item.title) }}' }` | de-duplicate |
| `flatten` / `reverse` | `{ flatten: 1 }` | |
| `set` | `{ set: { since: '{{ timestamp(args.since) }}' } }` | save to `vars` |
| `assert` | `{ assert: { expr: 'data', message: 'No user {{ args.name }}' } }` | fail with a clear error |
| `json` | `{ json: null }`, `{ json: { between: ['window.__DATA__ = ', ';</script>'] } }` | parse JSON text |
| `regex` | `{ regex: { pattern: '(?<k>\\w+)=(?<v>\\d+)', fields: { k: 'k', v: 'v' } } }` | matches as rows |
| `tap` | `{ tap: null }` | log data (with `-v`) |

### Scraping: `html` and `xml`

```js
{ html: {
    select: 'article.post',                     // rows
    fields: {
      title: 'h2 a',                            // text of first match
      url: 'h2 a@href',                         // attribute (href/src resolve to absolute URLs)
      id: '@data-id',                           // attribute of the row element itself
      points: '.score | int',                   // any helper chain after " | "
      tags: '.tag[]',                           // all matches as an array
      body: '.content@html',                    // inner HTML (@outer, @text, @tag also work)
      comments: { select: '.comment', fields: { who: '.author' } },  // nested rows
    },
    first: false,                               // true: return only the first row
    from: '{{ item.html }}',                    // optional: parse a field of each item instead of data
} }
```

`xml` is the same but case-sensitive and without HTML's implicit rules — use it for RSS/Atom/APIs. Namespaced tags are escaped: `dc\\:creator`.

### `article` and `markdown`

`{ article: null }` turns an HTML page into `{ title, byline, published, description, image, site, lang, markdown, words }` using text-density scoring; `{ markdown: null }` converts HTML to Markdown as-is.

### Control flow

```js
{ paginate: { pages: '{{ args.pages }}', limit: '{{ args.limit }}', steps: [
    { fetch: 'https://api.example.com/list?page={{ vars.page }}' },
    { select: 'items' },
] } }                                                   // stops early on an empty page

{ parallel: [
    [{ fetch: 'https://a.example/top.json' }, { map: { src: 'a', t: '{{ item.title }}' } }],
    [{ fetch: 'https://b.example/top.json' }, { map: { src: 'b', t: '{{ item.name }}' } }],
] }                                                     // branches run concurrently, results concatenated

{ parallel: {                                           // named branches -> { stats, latest }
    stats:  [{ fetch: 'https://api.example/{{ args.pkg }}/stats' }],
    latest: [{ fetch: 'https://api.example/{{ args.pkg }}/latest' }],
} }
```

### Browser steps

Commands using these get `[browser]` in help and launch (or attach to) Chrome automatically:

| Step | Example |
| --- | --- |
| `open` | `{ open: 'https://example.com/{{ args.user }}' }` |
| `wait` | `{ wait: '.results' }`, `{ wait: 1500 }`, `{ wait: { text: 'Loaded' } }` |
| `click` | `{ click: 'button.more' }` |
| `type` | `{ type: { selector: 'input[name=q]', text: '{{ args.query }}', submit: true } }` |
| `scroll` | `{ scroll: 5 }` |
| `eval` | `{ eval: '[...document.querySelectorAll("h2")].map(h => h.textContent)' }` |
| `content` | `{ content: null }` → page HTML, usually followed by `html` |
| `snapshot` | `{ snapshot: null }` → interactive elements |

## Imperative commands

```js
run: async (args, ctx) => {
  const { body } = await ctx.request({ url: `https://api.example.com/x/${args.id}` });
  const rows = await ctx.steps([{ value: body.items }, { sort: '-score' }]);   // reuse steps
  const page = await ctx.page();                                               // browser, if needed
  return rows;
}
```

`ctx.request` is the same cached, retrying, de-duplicating client the `fetch` step uses.

## Custom steps

Plugins can register steps:

```js
import { registerStep } from 'sitectl';
registerStep('celsius', (params, data) => data.map((r) => ({ ...r, c: (r.f - 32) * 5 / 9 })));
```

## Workflow

```bash
sitectl browser network https://example.com/page   # find the JSON API a page uses
sitectl get https://example.com/api/x --path data.items --head 3
sitectl adapter new example example.com
$EDITOR ~/.sitectl/adapters/example.js
sitectl example top -v                             # trace every step with timings
sitectl adapter check example && sitectl adapter test example
```

To contribute a built-in adapter, add `adapters/<site>.js`, then record fixtures so it is tested offline:

```bash
sitectl <site> <cmd> --limit 3 --no-cache --record test/fixtures/replay/<site>/http
```

and list the same invocations in `test/fixtures/replay/<site>/cases.json`:

```json
[{ "argv": ["<site>", "<cmd>", "--limit", "3"], "minRows": 3, "columns": ["title", "url"] }]
```
