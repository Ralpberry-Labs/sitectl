// NuGet: the .NET package registry (search service).

const ROW = {
  id: '{{ item.id }}',
  version: '{{ item.version }}',
  downloads: '{{ item.totalDownloads }}',
  verified: '{{ item.verified }}',
  authors: '{{ join(item.authors ?? []) }}',
  description: '{{ squish(item.description) | truncate(120) }}',
  url: '{{ "https://www.nuget.org/packages/" + item.id }}',
};

export default {
  site: 'nuget',
  title: 'NuGet',
  domain: 'nuget.org',
  description: 'Search .NET packages and inspect one',
  commands: {
    search: {
      description: 'Search packages',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'prerelease', type: 'bool', default: false, help: 'Include prerelease versions' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 1000, help: 'Number of packages' },
      ],
      columns: ['id', 'version', 'downloads', 'verified', 'description'],
      examples: ['json --limit 5', 'logging --limit 3'],
      pipeline: [
        { fetch: { url: 'https://azuresearch-usnc.nuget.org/query', query: { q: '{{ args.query }}', take: '{{ args.limit }}', prerelease: '{{ args.prerelease }}', semVerLevel: '2.0.0' } } },
        { select: 'data' },
        { map: ROW },
      ],
    },
    info: {
      description: 'Details for one package',
      args: [{ name: 'package', positional: true, required: true, help: 'Package id, e.g. Newtonsoft.Json' }],
      columns: ['id', 'version', 'downloads', 'versions', 'description'],
      examples: ['Newtonsoft.Json', 'Serilog'],
      pipeline: [
        { fetch: { url: 'https://azuresearch-usnc.nuget.org/query', query: { q: '{{ "packageid:" + trim(args.package) }}', take: 1, prerelease: false, semVerLevel: '2.0.0' } } },
        { select: 'data' },
        { assert: { expr: 'len(data) > 0', message: 'No NuGet package named {{ args.package }}' } },
        { map: { ...ROW, description: '{{ squish(item.description) }}', title: '{{ item.title ?? "" }}', versions: '{{ len(item.versions) }}', tags: '{{ join(item.tags ?? []) }}', owners: '{{ join(item.owners ?? []) }}', project: '{{ item.projectUrl ?? "" }}', install: '{{ "dotnet add package " + item.id }}' } },
        { value: '{{ data[0] }}' },
      ],
    },
  },
};
