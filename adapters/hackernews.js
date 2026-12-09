// Hacker News via the official Firebase API and the Algolia search API.

const LIMIT = { name: 'limit', type: 'int', default: 20, min: 1, max: 500, help: 'Number of stories' };
const STORY_COLUMNS = ['rank', 'id', 'title', 'score', 'author', 'comments', 'age', 'url'];

const feed = (name, description) => ({
  description,
  args: [LIMIT],
  columns: STORY_COLUMNS,
  examples: ['--limit 5'],
  pipeline: [
    { fetch: `https://hacker-news.firebaseio.com/v0/${name}.json` },
    // Over-fetch a little: deleted/dead items get filtered out below.
    { limit: '{{ args.limit + 5 }}' },
    { fetch: { url: 'https://hacker-news.firebaseio.com/v0/item/{{ item }}.json', concurrency: 24 } },
    { filter: 'item && item.title && !item.deleted && !item.dead' },
    { limit: '{{ args.limit }}' },
    {
      map: {
        rank: '{{ index + 1 }}',
        id: '{{ item.id }}',
        title: '{{ item.title }}',
        score: '{{ item.score }}',
        author: '{{ item.by }}',
        comments: '{{ item.descendants ?? 0 }}',
        age: '{{ item.time | ago }}',
        url: '{{ item.url ?? "https://news.ycombinator.com/item?id=" + item.id }}',
      },
    },
  ],
});

export default {
  site: 'hackernews',
  title: 'Hacker News',
  domain: 'news.ycombinator.com',
  description: 'Stories, comments, users and full-text search on Hacker News',
  commands: {
    top: feed('topstories', 'Front page stories'),
    new: feed('newstories', 'Newest stories'),
    best: feed('beststories', 'Best stories'),
    ask: feed('askstories', 'Ask HN'),
    show: feed('showstories', 'Show HN'),
    jobs: { ...feed('jobstories', 'Job postings'), columns: ['rank', 'id', 'title', 'age', 'url'] },
    search: {
      description: 'Full-text search over stories or comments (Algolia)',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'type', choices: ['story', 'comment', 'all'], default: 'story', help: 'What to search' },
        { name: 'order', choices: ['relevance', 'date'], default: 'relevance', help: 'Ranking' },
        { name: 'since', type: 'string', help: 'Only newer than e.g. 7d, 24h, 2024-01-01' },
        { name: 'min-points', type: 'int', default: 0, help: 'Minimum points' },
        LIMIT,
      ],
      columns: ['id', 'title', 'points', 'author', 'comments', 'age', 'url'],
      examples: ['"rust compiler" --limit 5', 'sqlite --order date --limit 3'],
      pipeline: [
        {
          set: {
            since: '{{ args.since ? (test(args.since, "^\\\\d+[dhm]$") ? timestamp(now() - int(match(args.since, "^\\\\d+")) * {d: 86400000, h: 3600000, m: 60000}[slice(args.since, -1)]) : timestamp(args.since)) : null }}',
          },
        },
        {
          fetch: {
            url: 'https://hn.algolia.com/api/v1/{{ args.order == "date" ? "search_by_date" : "search" }}',
            query: {
              query: '{{ args.query }}',
              tags: '{{ args.type == "all" ? "" : args.type }}',
              hitsPerPage: '{{ min(args.limit, 1000) }}',
              numericFilters: '{{ join(compact([vars.since ? "created_at_i>" + vars.since : null, args["min-points"] ? "points>=" + args["min-points"] : null]), ",") }}',
            },
          },
        },
        { select: 'hits' },
        {
          map: {
            id: '{{ item.objectID }}',
            title: '{{ item.title ?? truncate(strip_html(item.comment_text), 100) }}',
            points: '{{ item.points ?? 0 }}',
            author: '{{ item.author }}',
            comments: '{{ item.num_comments ?? 0 }}',
            age: '{{ item.created_at | ago }}',
            url: '{{ item.url ?? "https://news.ycombinator.com/item?id=" + (item.story_id ?? item.objectID) }}',
          },
        },
      ],
    },
    item: {
      description: 'A story with its comment tree flattened (Algolia items API)',
      args: [
        { name: 'id', positional: true, required: true, help: 'Item id or news.ycombinator.com URL' },
        { name: 'depth', type: 'int', default: 3, help: 'Max comment depth' },
        { name: 'limit', type: 'int', default: 50, help: 'Max comments' },
      ],
      columns: ['depth', 'author', 'age', 'text'],
      examples: ['1 --limit 5'],
      run: async (args, { request }) => {
        const id = String(args.id).match(/(\d+)/)?.[1];
        const { body } = await request({ url: `https://hn.algolia.com/api/v1/items/${id}` });
        const { stripHtml, ago } = await import('../src/core/helpers.js').then((m) => ({ stripHtml: m.HELPERS.strip_html, ago: m.HELPERS.ago }));
        const rows = [{ depth: 0, author: body.author, age: ago(body.created_at), points: body.points, text: body.title ?? stripHtml(body.text), url: body.url ?? null }];
        const walk = (node, depth) => {
          for (const c of node.children ?? []) {
            if (rows.length > args.limit) return;
            if (c.text) rows.push({ depth, author: c.author, age: ago(c.created_at), text: stripHtml(c.text) });
            if (depth < args.depth) walk(c, depth + 1);
          }
        };
        walk(body, 1);
        return rows.slice(0, args.limit + 1);
      },
    },
    user: {
      description: 'User profile',
      args: [{ name: 'username', positional: true, required: true }],
      examples: ['pg'],
      pipeline: [
        { fetch: 'https://hacker-news.firebaseio.com/v0/user/{{ args.username }}.json' },
        { assert: { expr: 'data', message: 'No such user: {{ args.username }}' } },
        { value: { id: '{{ data.id }}', karma: '{{ data.karma }}', created: '{{ date(data.created, "date") }}', submissions: '{{ len(data.submitted) }}', about: '{{ strip_html(data.about) }}' } },
      ],
    },
  },
};
