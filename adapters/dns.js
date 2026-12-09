// DNS lookups over HTTPS (Cloudflare 1.1.1.1 or Google), no key and no local resolver needed.

const TYPES = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 43: 'DS', 46: 'RRSIG', 48: 'DNSKEY', 65: 'HTTPS', 257: 'CAA' };
const TYPEMAP = JSON.stringify(TYPES);
const RESOLVER = { name: 'resolver', choices: ['cloudflare', 'google'], default: 'cloudflare', help: 'DNS-over-HTTPS provider' };
const STATUS = '{0: "NOERROR", 1: "FORMERR", 2: "SERVFAIL", 3: "NXDOMAIN", 4: "NOTIMP", 5: "REFUSED"}';

const query = (name, type) => ({
  fetch: {
    url: '{{ args.resolver == "google" ? "https://dns.google/resolve" : "https://cloudflare-dns.com/dns-query" }}',
    query: { name, type },
    headers: { accept: 'application/dns-json' },
    as: 'json',
  },
});
const rows = [
  { assert: { expr: 'data.Status == 0 || data.Status == 3', message: `{{ "DNS error " + (${STATUS}[data.Status] ?? data.Status) }}` } },
  { value: '{{ data.Answer ?? [] }}' },
  { map: { name: '{{ replace_re(item.name, "\\\\.$", "") }}', type: `{{ ${TYPEMAP}[item.type] ?? str(item.type) }}`, ttl: '{{ item.TTL }}', value: '{{ replace_re(replace_re(item.data, "^\\"|\\"$", ""), "\\\\.$", "") }}' } },
];

export default {
  site: 'dns',
  title: 'DNS',
  domain: 'cloudflare-dns.com',
  description: 'DNS records over HTTPS: A, AAAA, MX, TXT, NS, CNAME, CAA... and reverse lookups',
  commands: {
    lookup: {
      description: 'Records of one type for a domain',
      args: [
        { name: 'domain', positional: true, required: true, help: 'Domain name, e.g. example.com' },
        { name: 'type', choices: ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME', 'SOA', 'CAA', 'SRV', 'PTR', 'HTTPS', 'DS', 'DNSKEY'], default: 'A', alias: 't', help: 'Record type' },
        RESOLVER,
      ],
      columns: ['name', 'type', 'ttl', 'value'],
      examples: ['example.com', 'gmail.com --type MX', 'github.com -t TXT --resolver google'],
      pipeline: [query('{{ args.domain }}', '{{ args.type }}'), ...rows],
    },
    all: {
      description: 'The common record types for a domain in one go',
      args: [{ name: 'domain', positional: true, required: true, help: 'Domain name' }, RESOLVER],
      columns: ['name', 'type', 'ttl', 'value'],
      examples: ['example.com', 'cloudflare.com --resolver google'],
      pipeline: [
        { value: '{{ ["A", "AAAA", "CNAME", "MX", "NS", "TXT", "CAA", "SOA"] }}' },
        { fetch: { url: '{{ args.resolver == "google" ? "https://dns.google/resolve" : "https://cloudflare-dns.com/dns-query" }}', query: { name: '{{ args.domain }}', type: '{{ item }}' }, headers: { accept: 'application/dns-json' }, as: 'json' } },
        { value: '{{ flatten(data.map(r => r.Answer ?? [])) }}' },
        { map: rows[2].map },
        { unique: '{{ item.type + item.value }}' },
      ],
    },
    reverse: {
      description: 'Reverse (PTR) lookup for an IPv4 address',
      args: [{ name: 'ip', positional: true, required: true, help: 'IPv4 address, e.g. 8.8.8.8' }, RESOLVER],
      columns: ['name', 'type', 'ttl', 'value'],
      examples: ['8.8.8.8', '1.1.1.1'],
      pipeline: [
        { assert: { expr: 'test(args.ip, "^\\\\d+\\\\.\\\\d+\\\\.\\\\d+\\\\.\\\\d+$")', message: 'Only IPv4 addresses are supported' } },
        query('{{ join(split(args.ip, ".").reverse(), ".") + ".in-addr.arpa" }}', 'PTR'),
        ...rows,
      ],
    },
  },
};
