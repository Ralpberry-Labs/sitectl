// Homebrew formulae and casks (formulae.brew.sh JSON API).

export default {
  site: 'homebrew',
  title: 'Homebrew',
  domain: 'brew.sh',
  description: 'Look up Homebrew formulae and casks: versions, dependencies, install counts',
  commands: {
    info: {
      description: 'Details for a formula (command-line package)',
      args: [{ name: 'formula', positional: true, required: true, help: 'Formula name, e.g. wget' }],
      columns: ['name', 'version', 'description', 'license', 'installs_30d'],
      examples: ['wget', 'ffmpeg'],
      pipeline: [
        { fetch: 'https://formulae.brew.sh/api/formula/{{ lower(trim(args.formula)) }}.json' },
        {
          value: {
            name: '{{ data.name }}',
            version: '{{ data.versions.stable }}',
            description: '{{ data.desc }}',
            license: '{{ data.license ?? "" }}',
            homepage: '{{ data.homepage }}',
            dependencies: '{{ join(data.dependencies) }}',
            build_dependencies: '{{ join(data.build_dependencies) }}',
            installs_30d: '{{ sum(values(data.analytics?.install?.["30d"] ?? {})) }}',
            installs_365d: '{{ sum(values(data.analytics?.install?.["365d"] ?? {})) }}',
            bottle: '{{ data.versions.bottle }}',
            deprecated: '{{ data.deprecated }}',
            install: '{{ "brew install " + data.name }}',
            url: '{{ "https://formulae.brew.sh/formula/" + data.name }}',
          },
        },
      ],
    },
    cask: {
      description: 'Details for a cask (macOS app)',
      args: [{ name: 'cask', positional: true, required: true, help: 'Cask token, e.g. firefox' }],
      columns: ['token', 'name', 'version', 'description', 'installs_30d'],
      examples: ['firefox', 'visual-studio-code'],
      pipeline: [
        { fetch: 'https://formulae.brew.sh/api/cask/{{ lower(trim(args.cask)) }}.json' },
        {
          value: {
            token: '{{ data.token }}',
            name: '{{ join(data.name) }}',
            version: '{{ data.version }}',
            description: '{{ data.desc ?? "" }}',
            homepage: '{{ data.homepage }}',
            auto_updates: '{{ data.auto_updates ?? false }}',
            installs_30d: '{{ sum(values(data.analytics?.install?.["30d"] ?? {})) }}',
            installs_365d: '{{ sum(values(data.analytics?.install?.["365d"] ?? {})) }}',
            deprecated: '{{ data.deprecated }}',
            install: '{{ "brew install --cask " + data.token }}',
            url: '{{ "https://formulae.brew.sh/cask/" + data.token }}',
          },
        },
      ],
    },
  },
};
