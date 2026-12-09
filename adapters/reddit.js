// Reddit via its public .json listings. Note: Reddit increasingly answers anonymous
// API-style requests with 403/429 from many networks; if that happens, retry later or
// from another network.

const UA = 'browser';
const LIMIT = { name: 'limit', type: 'int', default: 25, min: 1, max: 100, help: 'Number of posts' };
const POST = {
  rank: '{{ index + 1 }}',
  id: '{{ item.id }}',
  title: '{{ decode_entities(item.title) }}',
  subreddit: '{{ item.subreddit }}',
  score: '{{ item.score }}',
  author: '{{ item.author }}',
  comments: '{{ item.num_comments }}',
  age: '{{ item.created_utc | ago }}',
  url: '{{ "https://www.reddit.com" + item.permalink }}',
  link: '{{ item.is_self ? null : item.url }}',
};
const COLUMNS = ['rank', 'title', 'subreddit', 'score', 'author', 'comments', 'age', 'url'];
const SUB = '{{ replace_re(args.subreddit, "^/?r/", "") }}';

const listing = (kind, description, extra = []) => ({
  description,
  args: [{ name: 'subreddit', positional: true, required: true, help: 'Subreddit name, e.g. programming (or "all")' }, ...extra, LIMIT],
  columns: COLUMNS,
  examples: [`programming --limit 5`],
  pipeline: [
    { fetch: { url: `https://www.reddit.com/r/${SUB}/${kind}.json`, query: { limit: '{{ args.limit }}', t: '{{ args.period }}', raw_json: 1 }, ua: UA } },
    { select: 'data.children.*.data' },
    { filter: '!item.stickied' },
    { limit: '{{ args.limit }}' },
    { map: POST },
  ],
});

const PERIOD = { name: 'period', choices: ['hour', 'day', 'week', 'month', 'year', 'all'], default: 'day', help: 'Time window' };

export default {
  site: 'reddit',
  title: 'Reddit',
  domain: 'reddit.com',
  description: 'Subreddit listings, search and comment threads (public JSON; may be rate-limited)',
  commands: {
    hot: listing('hot', 'Hot posts in a subreddit'),
    new: listing('new', 'Newest posts in a subreddit'),
    top: { ...listing('top', 'Top posts in a subreddit', [PERIOD]), examples: ['programming --period week --limit 5'] },
    search: {
      description: 'Search posts across Reddit or inside one subreddit',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'subreddit', type: 'string', help: 'Restrict to this subreddit' },
        { name: 'order', choices: ['relevance', 'hot', 'top', 'new', 'comments'], default: 'relevance', help: 'Ranking' },
        { ...PERIOD, default: 'all' },
        LIMIT,
      ],
      columns: COLUMNS,
      examples: ['"rust async" --limit 5', 'sqlite --subreddit programming --order top --limit 3'],
      pipeline: [
        {
          fetch: {
            url: '{{ args.subreddit ? "https://www.reddit.com/r/" + replace_re(args.subreddit, "^/?r/", "") + "/search.json" : "https://www.reddit.com/search.json" }}',
            query: { q: '{{ args.query }}', sort: '{{ args.order }}', t: '{{ args.period }}', limit: '{{ args.limit }}', restrict_sr: '{{ args.subreddit ? 1 : "" }}', raw_json: 1 },
            ua: UA,
          },
        },
        { select: 'data.children.*.data' },
        { map: POST },
      ],
    },
    comments: {
      description: 'A post and its comments, flattened with depth',
      args: [
        { name: 'post', positional: true, required: true, help: 'Post URL or id (e.g. 1abcde)' },
        { name: 'order', choices: ['confidence', 'top', 'new', 'controversial', 'old', 'qa'], default: 'confidence', help: 'Comment order' },
        { name: 'depth', type: 'int', default: 3, min: 0, help: 'Max reply depth' },
        { name: 'limit', type: 'int', default: 50, min: 1, max: 500, help: 'Max comments' },
      ],
      columns: ['depth', 'author', 'score', 'age', 'text'],
      examples: ['https://www.reddit.com/r/programming/comments/1abcde/ --limit 10'],
      run: async (args, { request }) => {
        const id = String(args.post).match(/comments\/([a-z0-9]+)/i)?.[1] ?? String(args.post).replace(/^t3_/, '');
        const { body } = await request({ url: `https://www.reddit.com/comments/${id}.json`, query: { sort: args.order, limit: args.limit, depth: args.depth + 1, raw_json: 1 }, ua: UA });
        const { HELPERS } = await import('../src/core/helpers.js');
        const post = body?.[0]?.data?.children?.[0]?.data;
        if (!post) return [];
        const rows = [{ depth: 0, author: post.author, score: post.score, age: HELPERS.ago(post.created_utc), text: post.title + (post.selftext ? `\n\n${post.selftext}` : ''), url: `https://www.reddit.com${post.permalink}` }];
        const walk = (children, depth) => {
          for (const c of children ?? []) {
            if (rows.length > args.limit || c.kind !== 't1') continue;
            const d = c.data;
            rows.push({ depth, author: d.author, score: d.score, age: HELPERS.ago(d.created_utc), text: d.body });
            if (depth < args.depth && d.replies?.data) walk(d.replies.data.children, depth + 1);
          }
        };
        walk(body?.[1]?.data?.children, 1);
        return rows.slice(0, args.limit + 1);
      },
    },
  },
};
