// DEV Community (dev.to) public API.

const ARTICLE = {
  rank: '{{ index + 1 }}',
  id: '{{ item.id }}',
  title: '{{ item.title }}',
  author: '{{ item.user?.username }}',
  reactions: '{{ item.public_reactions_count }}',
  comments: '{{ item.comments_count }}',
  minutes: '{{ item.reading_time_minutes }}',
  tags: '{{ join(item.tag_list, ", ") }}',
  published: '{{ item.published_at | ago }}',
  url: '{{ item.url }}',
};
const COLUMNS = ['rank', 'title', 'author', 'reactions', 'comments', 'minutes', 'published', 'url'];

export default {
  site: 'devto',
  title: 'DEV Community',
  domain: 'dev.to',
  description: 'Articles from the DEV Community',
  commands: {
    top: {
      description: 'Top articles, optionally by tag and time window',
      args: [
        { name: 'tag', type: 'string', help: 'Tag, e.g. javascript' },
        { name: 'top', type: 'int', default: 7, min: 1, help: 'Most popular over the last N days' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 1000, help: 'Number of articles' },
      ],
      columns: COLUMNS,
      examples: ['--limit 5', '--tag rust --top 30 --limit 3'],
      pipeline: [
        { fetch: { url: 'https://dev.to/api/articles', query: { tag: '{{ args.tag }}', top: '{{ args.top }}', per_page: '{{ args.limit }}' } } },
        { map: ARTICLE },
      ],
    },
    latest: {
      description: 'Newest articles',
      args: [
        { name: 'tag', type: 'string', help: 'Tag, e.g. python' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 1000, help: 'Number of articles' },
      ],
      columns: COLUMNS,
      examples: ['--limit 5', '--tag webdev --limit 3'],
      pipeline: [
        { fetch: { url: 'https://dev.to/api/articles/latest', query: { tag: '{{ args.tag }}', per_page: '{{ args.limit }}' } } },
        { map: ARTICLE },
      ],
    },
    user: {
      description: "A user's articles",
      args: [
        { name: 'username', positional: true, required: true, help: 'DEV username' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 1000, help: 'Number of articles' },
      ],
      columns: COLUMNS,
      examples: ['ben --limit 5'],
      pipeline: [
        { fetch: { url: 'https://dev.to/api/articles', query: { username: '{{ args.username }}', per_page: '{{ args.limit }}' } } },
        { map: ARTICLE },
      ],
    },
  },
};
