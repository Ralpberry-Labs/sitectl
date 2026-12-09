// Certificate Transparency search via crt.sh (no key): find subdomains and certificates of a domain.

const fetchCerts = { fetch: { url: 'https://crt.sh/', query: { q: '{{ args.domain }}', output: 'json', exclude: '{{ args.expired ? null : "expired" }}' }, as: 'json', timeout: 90, retries: 3, cache: 3600 } };
const DOMAIN = { name: 'domain', positional: true, required: true, help: 'Domain, e.g. example.com (use %.example.com to force a wildcard search)' };
const EXPIRED = { name: 'expired', type: 'bool', default: false, help: 'Include expired certificates' };

export default {
  site: 'crtsh',
  title: 'crt.sh',
  domain: 'crt.sh',
  description: 'Certificate Transparency logs: subdomain discovery and certificate history',
  commands: {
    subdomains: {
      description: 'Unique host names seen in certificates for a domain',
      args: [DOMAIN, EXPIRED, { name: 'limit', type: 'int', default: 100, min: 1, max: 10000, help: 'Number of names' }],
      columns: ['name', 'certs', 'first_seen', 'last_seen'],
      examples: ['example.com', 'example.org --expired --limit 20'],
      pipeline: [
        fetchCerts,
        { value: '{{ flatten((data ?? []).map(c => split(c.name_value, "\\n").map(n => ({name: lower(replace_re(trim(n), "^\\\\*\\\\.", "")), from: c.not_before})))) }}' },
        { set: { base: '{{ lower(replace_re(args.domain, "^%\\\\.", "")) }}' } },
        { filter: 'item.name && !contains(item.name, "@") && (item.name == vars.base || item.name.endsWith("." + vars.base))' },
        { set: { all: '{{ data }}' } },
        { value: '{{ unique(pluck(data, "name")) }}' },
        {
          map: {
            name: '{{ item }}',
            certs: '{{ count(vars.all.filter(c => c.name == item)) }}',
            first_seen: '{{ slice(vars.all.filter(c => c.name == item).map(c => c.from).sort()[0] ?? "", 0, 10) }}',
            last_seen: '{{ slice(vars.all.filter(c => c.name == item).map(c => c.from).sort().reverse()[0] ?? "", 0, 10) }}',
          },
        },
        { sort: 'name' },
        { limit: '{{ args.limit }}' },
      ],
    },
    certs: {
      description: 'Certificates issued for a domain, newest first',
      args: [DOMAIN, EXPIRED, { name: 'limit', type: 'int', default: 20, min: 1, max: 10000, help: 'Number of certificates' }],
      columns: ['issued', 'expires', 'common_name', 'names', 'issuer', 'url'],
      examples: ['example.com --limit 5', 'example.org --expired --limit 10'],
      pipeline: [
        fetchCerts,
        { value: '{{ data ?? [] }}' },
        { unique: '{{ item.serial_number }}' },
        { sort: '-not_before' },
        { limit: '{{ args.limit }}' },
        {
          map: {
            issued: '{{ slice(item.not_before, 0, 10) }}',
            expires: '{{ slice(item.not_after, 0, 10) }}',
            common_name: '{{ item.common_name }}',
            names: '{{ join(unique(split(item.name_value, "\\n"))) }}',
            issuer: '{{ match(item.issuer_name, "O=([^,]+)", 1) ?? item.issuer_name }}',
            id: '{{ item.id }}',
            url: '{{ "https://crt.sh/?id=" + item.id }}',
          },
        },
      ],
    },
  },
};
