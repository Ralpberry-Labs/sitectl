// crates.io (Rust packages). The API requires a descriptive User-Agent, which sitectl sends.

export default {
  site: 'crates',
  title: 'crates.io',
  domain: 'crates.io',
  description: 'Rust crates on crates.io',
  commands: {
    search: {
      description: 'Search crates',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'order', choices: ['relevance', 'downloads', 'recent-downloads', 'recent-updates', 'new'], default: 'relevance', help: 'Ranking' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of results' },
      ],
      columns: ['rank', 'name', 'version', 'downloads', 'recent', 'updated', 'description'],
      examples: ['http --limit 5', 'async --order downloads --limit 3'],
      pipeline: [
        { fetch: { url: 'https://crates.io/api/v1/crates', query: { q: '{{ args.query }}', per_page: '{{ args.limit }}', sort: '{{ args.order == "relevance" ? "" : args.order }}' } } },
        { select: 'crates' },
        {
          map: {
            rank: '{{ index + 1 }}',
            name: '{{ item.name }}',
            version: '{{ item.max_stable_version ?? item.max_version }}',
            downloads: '{{ item.downloads }}',
            recent: '{{ item.recent_downloads }}',
            updated: '{{ item.updated_at | ago }}',
            description: '{{ squish(item.description) }}',
            url: '{{ "https://crates.io/crates/" + item.name }}',
          },
        },
      ],
    },
    info: {
      description: 'Crate metadata',
      args: [{ name: 'crate', positional: true, required: true, help: 'Crate name, e.g. serde' }],
      examples: ['serde'],
      pipeline: [
        { fetch: 'https://crates.io/api/v1/crates/{{ args.crate }}' },
        {
          value: {
            name: '{{ data.crate.name }}',
            version: '{{ data.crate.max_stable_version ?? data.crate.max_version }}',
            description: '{{ squish(data.crate.description) }}',
            downloads: '{{ data.crate.downloads }}',
            recent: '{{ data.crate.recent_downloads }}',
            license: '{{ first(data.versions)?.license }}',
            versions: '{{ len(data.versions) }}',
            repository: '{{ data.crate.repository }}',
            documentation: '{{ data.crate.documentation }}',
            created: '{{ date(data.crate.created_at, "date") }}',
            updated: '{{ date(data.crate.updated_at, "date") }}',
            keywords: '{{ join(data.crate.keywords, ", ") }}',
          },
        },
      ],
    },
  },
};
