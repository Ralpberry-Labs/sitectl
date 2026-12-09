// PyPI JSON API.

export default {
  site: 'pypi',
  title: 'PyPI',
  domain: 'pypi.org',
  description: 'Python packages on the Python Package Index',
  commands: {
    info: {
      description: 'Package metadata (latest or a given version)',
      args: [
        { name: 'package', positional: true, required: true, help: 'Package name, e.g. requests' },
        { name: 'release', type: 'string', help: 'Specific version, e.g. 5.0' },
      ],
      examples: ['requests', 'django --release 5.0'],
      pipeline: [
        { fetch: 'https://pypi.org/pypi/{{ args.package }}{{ args.release ? "/" + args.release : "" }}/json' },
        {
          value: {
            name: '{{ data.info.name }}',
            version: '{{ data.info.version }}',
            summary: '{{ data.info.summary }}',
            license: '{{ truncate(data.info.license_expression ?? data.info.license, 60) }}',
            author: '{{ data.info.author || data.info.author_email }}',
            requires_python: '{{ data.info.requires_python }}',
            dependencies: '{{ len(data.info.requires_dist) }}',
            homepage: '{{ data.info.home_page || data.info.project_urls?.Homepage }}',
            released: '{{ date(first(data.urls)?.upload_time_iso_8601, "date") }}',
            url: '{{ data.info.package_url }}',
          },
        },
      ],
    },
    releases: {
      description: 'Release history, newest first',
      args: [
        { name: 'package', positional: true, required: true, help: 'Package name' },
        { name: 'limit', type: 'int', default: 20, min: 1, help: 'Number of releases' },
      ],
      columns: ['version', 'released', 'files', 'yanked'],
      examples: ['requests --limit 5'],
      pipeline: [
        { fetch: 'https://pypi.org/pypi/{{ args.package }}/json' },
        { value: '{{ entries(data.releases) }}' },
        { filter: 'len(item.value) > 0' },
        { map: { version: '{{ item.key }}', released: '{{ date(min(item.value.map(f => timestamp(f.upload_time_iso_8601))), "date") }}', files: '{{ len(item.value) }}', yanked: '{{ item.value.every(f => f.yanked) }}' } },
        { sort: 'released desc' },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
