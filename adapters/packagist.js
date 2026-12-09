// Packagist: the PHP / Composer package registry.

export default {
  site: 'packagist',
  title: 'Packagist',
  domain: 'packagist.org',
  description: 'Search PHP Composer packages and inspect downloads, stars and versions',
  commands: {
    search: {
      description: 'Search packages',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'type', help: 'Package type, e.g. library, symfony-bundle, wordpress-plugin' },
        { name: 'limit', type: 'int', default: 15, min: 1, max: 100, help: 'Number of packages' },
      ],
      columns: ['name', 'downloads', 'stars', 'description'],
      examples: ['laravel --limit 5', '"http client" --limit 3'],
      pipeline: [
        { fetch: { url: 'https://packagist.org/search.json', query: { q: '{{ args.query }}', type: '{{ args.type }}', per_page: '{{ args.limit }}' } } },
        { select: 'results' },
        { map: { name: '{{ item.name }}', downloads: '{{ item.downloads }}', stars: '{{ item.favers }}', description: '{{ item.description ?? "" }}', repository: '{{ item.repository ?? "" }}', url: '{{ item.url }}' } },
      ],
    },
    info: {
      description: 'Details for one package (vendor/name)',
      args: [{ name: 'package', positional: true, required: true, help: 'e.g. laravel/framework' }],
      columns: ['name', 'version', 'downloads', 'monthly', 'stars', 'license'],
      examples: ['laravel/framework', 'guzzlehttp/guzzle'],
      pipeline: [
        { set: { name: '{{ lower(trim(args.package)) }}' } },
        {
          parallel: [
            [{ fetch: 'https://packagist.org/packages/{{ vars.name }}.json' }, { select: 'package' }],
            [{ fetch: 'https://repo.packagist.org/p2/{{ vars.name }}.json' }, { value: '{{ first(data.packages[vars.name]) }}' }],
          ],
        },
        { value: '{{ {pkg: data[0], meta: data[1]} }}' },
        {
          value: {
            name: '{{ data.pkg.name }}',
            version: '{{ data.meta.version }}',
            released: '{{ date(data.meta.time, "date") }}',
            description: '{{ data.pkg.description }}',
            downloads: '{{ data.pkg.downloads.total }}',
            monthly: '{{ data.pkg.downloads.monthly }}',
            stars: '{{ data.pkg.favers }}',
            dependents: '{{ data.pkg.dependents }}',
            license: '{{ join(data.meta.license ?? []) }}',
            php: '{{ data.meta.require?.php ?? "" }}',
            type: '{{ data.pkg.type }}',
            repository: '{{ data.pkg.repository }}',
            install: '{{ "composer require " + data.pkg.name }}',
            url: '{{ "https://packagist.org/packages/" + data.pkg.name }}',
          },
        },
      ],
    },
  },
};
