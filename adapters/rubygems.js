// RubyGems.org: search gems and inspect one.

export default {
  site: 'rubygems',
  title: 'RubyGems',
  domain: 'rubygems.org',
  description: 'Search Ruby gems and inspect versions, downloads and dependencies',
  commands: {
    search: {
      description: 'Search gems',
      args: [{ name: 'query', positional: true, required: true, help: 'Search text' }, { name: 'limit', type: 'int', default: 20, min: 1, max: 30, help: 'Number of gems (one page of 30 at most)' }],
      columns: ['name', 'version', 'downloads', 'description'],
      examples: ['rails --limit 5', 'json --limit 3'],
      pipeline: [
        { fetch: { url: 'https://rubygems.org/api/v1/search.json', query: { query: '{{ args.query }}' } } },
        { limit: '{{ args.limit }}' },
        { map: { name: '{{ item.name }}', version: '{{ item.version }}', downloads: '{{ item.downloads }}', description: '{{ squish(item.info) | truncate(100) }}', url: '{{ item.project_uri }}' } },
      ],
    },
    info: {
      description: 'Details for one gem',
      args: [{ name: 'gem', positional: true, required: true, help: 'Gem name, e.g. rails' }],
      columns: ['name', 'version', 'downloads', 'license', 'description'],
      examples: ['rails', 'nokogiri'],
      pipeline: [
        { fetch: 'https://rubygems.org/api/v1/gems/{{ trim(args.gem) }}.json' },
        {
          value: {
            name: '{{ data.name }}',
            version: '{{ data.version }}',
            released: '{{ date(data.version_created_at, "date") }}',
            downloads: '{{ data.downloads }}',
            version_downloads: '{{ data.version_downloads }}',
            license: '{{ join(data.licenses ?? []) }}',
            authors: '{{ data.authors }}',
            description: '{{ squish(data.info) }}',
            dependencies: '{{ join(pluck(data.dependencies?.runtime ?? [], "name")) }}',
            homepage: '{{ data.homepage_uri ?? "" }}',
            source: '{{ data.source_code_uri ?? "" }}',
            install: '{{ "gem install " + data.name }}',
            url: '{{ data.project_uri }}',
          },
        },
      ],
    },
  },
};
