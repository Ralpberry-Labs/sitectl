// Release support dates from endoflife.date.

export default {
  site: 'endoflife',
  title: 'endoflife.date',
  domain: 'endoflife.date',
  description: 'Support and end-of-life dates for languages, frameworks, OSes and databases',
  commands: {
    product: {
      description: 'Release cycles of a product with support/EOL dates',
      args: [
        { name: 'name', positional: true, required: true, help: 'Product slug, e.g. nodejs, python, ubuntu, postgresql' },
        { name: 'active', type: 'bool', default: false, help: 'Only cycles that are not end-of-life yet' },
        { name: 'limit', type: 'int', default: 20, min: 1, help: 'Number of cycles' },
      ],
      columns: ['cycle', 'released', 'latest', 'support', 'eol', 'lts', 'status'],
      examples: ['nodejs --limit 5', 'python --active'],
      pipeline: [
        { fetch: 'https://endoflife.date/api/{{ lower(args.name) }}.json' },
        {
          map: {
            cycle: '{{ item.cycle }}',
            released: '{{ item.releaseDate ?? "" }}',
            latest: '{{ item.latest ?? "" }}',
            support: '{{ type(item.support) == "boolean" ? (item.support ? "yes" : "no") : item.support ?? "" }}',
            eol: '{{ type(item.eol) == "boolean" ? (item.eol ? "yes" : "no") : item.eol }}',
            lts: '{{ item.lts === true || type(item.lts) == "string" }}',
            status: '{{ (type(item.eol) == "boolean" ? item.eol : item.eol <= date(now(), "date")) ? "end-of-life" : "supported" }}',
          },
        },
        { filter: '!args.active || item.status == "supported"' },
        { limit: '{{ args.limit }}' },
      ],
    },
    list: {
      description: 'All tracked products',
      args: [{ name: 'match', type: 'string', help: 'Only products containing this text' }],
      columns: ['product'],
      examples: ['', '--match sql'],
      pipeline: [
        { fetch: 'https://endoflife.date/api/all.json' },
        { filter: '!args.match || contains(item, args.match)' },
        { map: { product: '{{ item }}' } },
      ],
    },
  },
};
