// Google News via its public RSS feeds.

import { parseFeed } from './rss.js';

const LOCALE = [
  { name: 'lang', type: 'string', default: 'en', help: 'Language, e.g. en, de, fr, hi' },
  { name: 'country', type: 'string', default: 'US', help: 'Edition country code, e.g. US, GB, IN, DE' },
];
const LIMIT = { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of stories' };
const COLUMNS = ['title', 'source', 'date', 'url'];
const locale = { hl: '{{ args.lang + "-" + upper(args.country) }}', gl: '{{ upper(args.country) }}', ceid: '{{ upper(args.country) + ":" + args.lang }}' };

const finish = [
  ...parseFeed,
  // Google appends " - Source" to titles; drop it when the source is known.
  { extend: { title: '{{ item.source && ends_with(item.title, " - " + item.source) ? slice(item.title, 0, -(len(item.source) + 3)) : item.title }}' } },
  { limit: '{{ args.limit }}' },
];

export default {
  site: 'news',
  title: 'Google News',
  domain: 'news.google.com',
  description: 'Headlines and news search from Google News',
  commands: {
    top: {
      description: 'Top headlines, optionally for a topic',
      args: [
        { name: 'topic', choices: ['top', 'world', 'nation', 'business', 'technology', 'entertainment', 'sports', 'science', 'health'], default: 'top', help: 'Section' },
        ...LOCALE,
        LIMIT,
      ],
      columns: COLUMNS,
      examples: ['--limit 5', '--topic technology --limit 3', '--country GB --limit 3'],
      pipeline: [
        { fetch: { url: '{{ args.topic == "top" ? "https://news.google.com/rss" : "https://news.google.com/rss/headlines/section/topic/" + upper(args.topic) }}', query: locale, as: 'text' } },
        ...finish,
      ],
    },
    search: {
      description: 'Search news stories',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text; supports when:7d, site:example.com' },
        { name: 'since', type: 'string', help: 'Recency like 1h, 1d, 7d' },
        ...LOCALE,
        LIMIT,
      ],
      columns: COLUMNS,
      examples: ['"open source" --limit 3', 'nasa --since 7d --limit 3'],
      pipeline: [
        { fetch: { url: 'https://news.google.com/rss/search', query: { q: '{{ args.since ? args.query + " when:" + args.since : args.query }}', ...locale }, as: 'text' } },
        ...finish,
      ],
    },
  },
};
