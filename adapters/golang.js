// Go modules: versions from the module proxy, search from pkg.go.dev.

const modPath = '{{ replace_re(trim(args.module), "^(https?://)?(pkg\\\\.go\\\\.dev/)?", "") | replace_re("@.*$", "") }}';
// The proxy escapes capital letters as "!" + lowercase.
const escaped = '{{ join(split(vars.mod, "").map(c => test(c, "^[A-Z]$") ? "!" + lower(c) : c), "") }}';

export default {
  site: 'golang',
  title: 'Go packages',
  domain: 'pkg.go.dev',
  description: 'Search Go packages and look up module versions',
  commands: {
    search: {
      description: 'Search packages on pkg.go.dev',
      args: [{ name: 'query', positional: true, required: true, help: 'Search text' }, { name: 'limit', type: 'int', default: 10, min: 1, max: 100, help: 'Number of packages' }],
      columns: ['path', 'version', 'imported_by', 'license', 'synopsis'],
      examples: ['cli --limit 5', 'yaml --limit 3'],
      pipeline: [
        { fetch: { url: 'https://pkg.go.dev/search', query: { q: '{{ args.query }}', m: 'package', limit: '{{ args.limit }}' }, as: 'html', timeout: 60 } },
        {
          html: {
            select: '.SearchSnippet',
            fields: {
              path: '.SearchSnippet-header-path',
              synopsis: '.SearchSnippet-synopsis',
              imported_by: '.SearchSnippet-infoLabel a[aria-label="Go to Imported By"] strong',
              version: '.SearchSnippet-infoLabel > span.go-textSubtle > strong',
              published: '[data-test-id="snippet-published"]',
              license: '[data-test-id="snippet-license"]',
            },
          },
        },
        {
          map: {
            path: '{{ replace_re(item.path, "^\\\\(|\\\\)$", "") }}',
            version: '{{ item.version ?? "" }}',
            imported_by: '{{ int(replace(item.imported_by ?? "0", ",", "")) }}',
            license: '{{ squish(item.license ?? "") }}',
            published: '{{ item.published ?? "" }}',
            synopsis: '{{ squish(item.synopsis ?? "") }}',
            url: '{{ "https://pkg.go.dev/" + replace_re(item.path, "^\\\\(|\\\\)$", "") }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
    info: {
      description: 'Latest version of a module (from the Go module proxy)',
      args: [{ name: 'module', positional: true, required: true, help: 'Module path, e.g. github.com/spf13/cobra' }],
      columns: ['module', 'version', 'released', 'repository'],
      examples: ['github.com/spf13/cobra', 'golang.org/x/net'],
      pipeline: [
        { set: { mod: modPath } },
        { set: { esc: escaped } },
        { fetch: { url: 'https://proxy.golang.org/{{ vars.esc }}/@latest', as: 'json' } },
        {
          value: {
            module: '{{ vars.mod }}',
            version: '{{ data.Version }}',
            released: '{{ date(data.Time, "date") }}',
            age: '{{ data.Time | ago }}',
            repository: '{{ data.Origin?.URL ?? "" }}',
            commit: '{{ data.Origin?.Hash ?? "" }}',
            install: '{{ "go get " + vars.mod + "@" + data.Version }}',
            url: '{{ "https://pkg.go.dev/" + vars.mod }}',
          },
        },
      ],
    },
    versions: {
      description: 'All tagged versions of a module, newest first',
      args: [{ name: 'module', positional: true, required: true, help: 'Module path' }, { name: 'limit', type: 'int', default: 20, min: 1, max: 1000, help: 'Number of versions' }],
      columns: ['version', 'major', 'prerelease'],
      examples: ['github.com/spf13/cobra --limit 5', 'golang.org/x/net --limit 3'],
      pipeline: [
        { set: { mod: modPath } },
        { set: { esc: escaped } },
        { fetch: { url: 'https://proxy.golang.org/{{ vars.esc }}/@v/list', as: 'text' } },
        { value: '{{ split(trim(data), "\\n").filter(v => v) }}' },
        {
          map: {
            version: '{{ item }}',
            key: '{{ split(replace_re(item, "^v|[-+].*$", ""), ".").map(n => pad(n, 6, "0")).join(".") + (test(item, "-") ? "0" + item : "1") }}',
            major: '{{ int(match(item, "^v(\\\\d+)", 1)) }}',
            prerelease: '{{ test(item, "-") }}',
          },
        },
        { sort: '-key' },
        { map: { version: '{{ item.version }}', major: '{{ item.major }}', prerelease: '{{ item.prerelease }}', url: '{{ "https://pkg.go.dev/" + vars.mod + "@" + item.version }}' } },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
