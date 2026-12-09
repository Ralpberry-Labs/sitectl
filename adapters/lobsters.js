// Lobsters (lobste.rs) JSON endpoints.

const STORY = {
  rank: '{{ index + 1 }}',
  id: '{{ item.short_id }}',
  title: '{{ item.title }}',
  score: '{{ item.score }}',
  author: '{{ item.submitter_user?.username ?? item.submitter_user }}',
  comments: '{{ item.comment_count }}',
  tags: '{{ join(item.tags, ", ") }}',
  age: '{{ item.created_at | ago }}',
  url: '{{ item.url || item.short_id_url }}',
};
const COLUMNS = ['rank', 'title', 'score', 'author', 'comments', 'tags', 'age', 'url'];
const LIMIT = { name: 'limit', type: 'int', default: 25, min: 1, max: 100, help: 'Number of stories' };
const PAGES = '{{ ceil(args.limit / 25) }}';

const listing = (path, description, extraArgs = [], examples = ['--limit 5']) => ({
  description,
  args: [...extraArgs, LIMIT],
  columns: COLUMNS,
  examples,
  pipeline: [
    { paginate: { pages: PAGES, limit: '{{ args.limit }}', steps: [{ fetch: `https://lobste.rs/${path}/page/{{ vars.page }}.json` }] } },
    { map: STORY },
  ],
});

export default {
  site: 'lobsters',
  title: 'Lobsters',
  domain: 'lobste.rs',
  description: 'Computing-focused link aggregator',
  commands: {
    hot: { ...listing('hottest', 'Hottest stories'), pipeline: [{ paginate: { pages: PAGES, limit: '{{ args.limit }}', steps: [{ fetch: 'https://lobste.rs/page/{{ vars.page }}.json' }] } }, { map: STORY }] },
    newest: listing('newest', 'Newest stories'),
    tag: listing('t/{{ args.tag }}', 'Stories with a tag', [{ name: 'tag', positional: true, required: true, help: 'Tag, e.g. rust, security' }], ['rust --limit 5']),
  },
};
