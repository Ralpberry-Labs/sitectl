// Medium posts from public RSS feeds: users, tags and publications.
import { parseFeed } from './rss.js';

const LIMIT = { name: 'limit', type: 'int', default: 10, min: 1, help: 'Number of posts' };
const COLUMNS = ['title', 'author', 'date', 'url'];
const feed = (url) => [
  { fetch: { url, as: 'text', ua: 'browser', okStatus: [404] } },
  { assert: { expr: 'starts_with(trim(data), "<?xml") || contains(data, "<rss")', message: 'No Medium feed found' } },
  ...parseFeed,
  { map: { title: '{{ item.title }}', author: '{{ item.author }}', date: '{{ date(item.date, "date") }}', url: '{{ replace_re(item.url, "\\\\?source=.*$", "") }}', summary: '{{ item.summary }}' } },
  { limit: '{{ args.limit }}' },
];

export default {
  site: 'medium',
  title: 'Medium',
  domain: 'medium.com',
  description: 'Latest posts by a Medium writer, tag or publication',
  commands: {
    user: {
      description: "A writer's latest posts",
      args: [{ name: 'username', positional: true, required: true, help: 'Medium username, with or without @' }, LIMIT],
      columns: COLUMNS,
      examples: ['@medium --limit 3'],
      pipeline: feed('https://medium.com/feed/@{{ replace(args.username, "@", "") | url_encode }}'),
    },
    tag: {
      description: 'Latest posts with a tag',
      args: [{ name: 'tag', positional: true, required: true, help: 'Tag, e.g. programming or machine-learning' }, LIMIT],
      columns: COLUMNS,
      examples: ['programming --limit 3'],
      pipeline: feed('https://medium.com/feed/tag/{{ slug(args.tag) }}'),
    },
    publication: {
      description: 'Latest posts of a publication',
      args: [{ name: 'name', positional: true, required: true, help: 'Publication slug, e.g. better-programming' }, LIMIT],
      columns: COLUMNS,
      examples: ['airbnb-engineering --limit 3'],
      pipeline: feed('https://medium.com/feed/{{ args.name | url_encode }}'),
    },
  },
};
