// Product Hunt launches from the public Atom feed (no API token needed).
import { parseFeed } from './rss.js';

export default {
  site: 'producthunt',
  title: 'Product Hunt',
  domain: 'producthunt.com',
  description: 'The newest products launched on Product Hunt',
  commands: {
    today: {
      description: "Today's newest launches with their taglines",
      args: [
        { name: 'limit', type: 'int', default: 20, min: 1, max: 50, help: 'Number of products' },
        { name: 'match', type: 'string', help: 'Only products whose name or tagline contains this text' },
      ],
      columns: ['name', 'tagline', 'hunter', 'posted', 'url'],
      examples: ['--limit 3', '--match ai --limit 5'],
      pipeline: [
        { fetch: { url: 'https://www.producthunt.com/feed', as: 'text', ua: 'browser' } },
        ...parseFeed,
        {
          map: {
            name: '{{ item.title }}',
            tagline: '{{ trim(replace(item.summary, "Discussion | Link", "")) }}',
            hunter: '{{ item.author }}',
            posted: '{{ ago(item.date) }}',
            url: '{{ item.url }}',
          },
        },
        { filter: '!args.match || contains(item.name, args.match) || contains(item.tagline, args.match)' },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
