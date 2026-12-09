// MDN Web Docs site search.

export default {
  site: 'mdn',
  title: 'MDN Web Docs',
  domain: 'developer.mozilla.org',
  description: 'Search MDN for web platform docs (HTML, CSS, JavaScript, Web APIs)',
  commands: {
    search: {
      description: 'Search MDN',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'locale', default: 'en-US', help: 'Docs language, e.g. en-US, fr, ja, zh-CN' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 50, help: 'Number of pages' },
      ],
      columns: ['title', 'summary', 'url'],
      examples: ['flexbox --limit 5', '"array map" --limit 3'],
      pipeline: [
        { fetch: { url: 'https://developer.mozilla.org/api/v1/search', query: { q: '{{ args.query }}', locale: '{{ args.locale }}', size: '{{ min([args.limit, 50]) }}' } } },
        { select: 'documents' },
        { limit: '{{ args.limit }}' },
        {
          map: {
            title: '{{ item.title }}',
            summary: '{{ squish(item.summary) | truncate(160) }}',
            section: '{{ replace(join(split(match(item.mdn_url, "/docs/(.+)/[^/]+$", 1) ?? "", "/"), " › "), "_", " ") }}',
            url: '{{ "https://developer.mozilla.org" + item.mdn_url }}',
          },
        },
      ],
    },
  },
};
