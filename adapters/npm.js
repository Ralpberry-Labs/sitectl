// npm registry: search, package metadata and download counts.

export default {
  site: 'npm',
  title: 'npm',
  domain: 'npmjs.com',
  description: 'Search the npm registry, inspect packages and download counts',
  commands: {
    search: {
      description: 'Search packages',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text (npm search qualifiers allowed)' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 250, help: 'Number of results' },
      ],
      columns: ['rank', 'name', 'version', 'downloads', 'score', 'updated', 'description'],
      examples: ['"cli framework" --limit 5', 'react --limit 3'],
      pipeline: [
        { fetch: { url: 'https://registry.npmjs.org/-/v1/search', query: { text: '{{ args.query }}', size: '{{ args.limit }}' } } },
        { select: 'objects' },
        {
          map: {
            rank: '{{ index + 1 }}',
            name: '{{ item.package.name }}',
            version: '{{ item.package.version }}',
            downloads: '{{ item.downloads?.weekly ?? null }}',
            score: '{{ round(item.score?.final ?? item.searchScore, 3) }}',
            updated: '{{ item.package.date | ago }}',
            description: '{{ item.package.description }}',
            url: '{{ item.package.links?.npm ?? "https://www.npmjs.com/package/" + item.package.name }}',
          },
        },
      ],
    },
    info: {
      description: 'Package metadata for the latest (or a given) version',
      args: [
        { name: 'package', positional: true, required: true, help: 'Package name, e.g. express or @types/node' },
        { name: 'tag', type: 'string', default: 'latest', help: 'Version or dist-tag (latest, next, 4.18.2...)' },
      ],
      examples: ['express', 'react --tag next'],
      pipeline: [
        { fetch: 'https://registry.npmjs.org/{{ replace(args.package, "/", "%2F") }}' },
        { set: { v: '{{ data["dist-tags"][args.tag] ?? args.tag }}' } },
        { assert: { expr: 'data.versions[vars.v]', message: 'No version {{ args.tag }} of {{ args.package }}' } },
        {
          value: {
            name: '{{ data.name }}',
            version: '{{ vars.v }}',
            description: '{{ data.description }}',
            license: '{{ data.versions[vars.v].license ?? data.license }}',
            homepage: '{{ data.homepage }}',
            repository: '{{ data.repository?.url | replace("git+", "") }}',
            author: '{{ data.author?.name ?? data.versions[vars.v].author?.name }}',
            dependencies: '{{ len(data.versions[vars.v].dependencies) }}',
            versions: '{{ len(data.versions) }}',
            unpacked: '{{ bytes(data.versions[vars.v].dist?.unpackedSize) }}',
            published: '{{ date(data.time[vars.v], "date") }}',
            created: '{{ date(data.time.created, "date") }}',
            keywords: '{{ join(data.keywords, ", ") }}',
          },
        },
      ],
    },
    downloads: {
      description: 'Download counts per day for a period',
      args: [
        { name: 'package', positional: true, required: true, help: 'Package name' },
        { name: 'period', choices: ['last-day', 'last-week', 'last-month', 'last-year'], default: 'last-week', help: 'Time window' },
      ],
      columns: ['day', 'downloads'],
      examples: ['express', 'react --period last-month'],
      pipeline: [
        { fetch: 'https://api.npmjs.org/downloads/range/{{ args.period }}/{{ args.package }}' },
        { select: 'downloads' },
        { map: { day: '{{ item.day }}', downloads: '{{ item.downloads }}' } },
      ],
    },
  },
};
