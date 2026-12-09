// Generic RSS 2.0 / Atom / RDF feed reader.

export const FEED_COLUMNS = ['title', 'date', 'author', 'url'];

/** Steps that turn feed XML (in data) into rows. Handles RSS 2.0, RSS 1.0/RDF and Atom. */
export const parseFeed = [
  {
    xml: {
      select: 'item, entry',
      fields: {
        title: 'title | strip_html | squish',
        date: 'pubDate, published, updated, dc\\:date | date',
        author: 'author name, dc\\:creator, author | squish',
        url: 'link | trim',
        atom_link: 'link:not([rel]):not([rel=self]), link[rel=alternate]@href',
        guid: 'guid, id',
        summary: 'description, summary, content | strip_html | squish | truncate(300)',
        source: 'source',
      },
    },
  },
  {
    map: {
      title: '{{ item.title }}',
      date: '{{ item.date }}',
      author: '{{ item.author ?? "" }}',
      url: '{{ item.url || item.atom_link || (starts_with(item.guid, "http") ? item.guid : "") }}',
      summary: '{{ item.summary ?? "" }}',
      source: '{{ item.source ?? "" }}',
    },
  },
];

export default {
  site: 'rss',
  title: 'RSS / Atom',
  domain: 'any feed',
  description: 'Read any RSS 2.0, RSS 1.0 or Atom feed',
  commands: {
    read: {
      description: 'Items of a feed, newest first',
      args: [
        { name: 'url', positional: true, required: true, help: 'Feed URL' },
        { name: 'limit', type: 'int', default: 20, min: 1, help: 'Number of items' },
        { name: 'match', type: 'string', help: 'Only items whose title or summary contains this text' },
      ],
      columns: FEED_COLUMNS,
      examples: ['https://hnrss.org/frontpage --limit 3', 'https://github.blog/feed/ --limit 3'],
      pipeline: [
        { fetch: { url: '{{ starts_with(args.url, "http") ? args.url : "https://" + args.url }}', as: 'text', ua: 'browser' } },
        ...parseFeed,
        { filter: '!args.match || contains(item.title, args.match) || contains(item.summary, args.match)' },
        { sort: '-date' },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
