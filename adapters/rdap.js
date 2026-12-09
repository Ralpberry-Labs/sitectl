// Domain and IP registration data over RDAP (the modern WHOIS), via the rdap.org bootstrap redirector.

const vcardName = (who) => `{{ (data.entities ?? []).filter(e => contains(join(e.roles ?? []), "${who}")).map(e => e.vcardArray ? (e.vcardArray[1].find(f => f[0] == "fn") ?? [0, 0, 0, ""])[3] : e.handle).filter(x => x)[0] ?? "" }}`;
const event = (action) => `{{ slice(((data.events ?? []).find(e => e.eventAction == "${action}") ?? {}).eventDate ?? "", 0, 10) }}`;

export default {
  site: 'rdap',
  title: 'RDAP / WHOIS',
  domain: 'rdap.org',
  description: 'Who owns a domain or IP: registrar, dates, status, nameservers, network ranges (RDAP)',
  commands: {
    domain: {
      description: 'Registration details of a domain name',
      args: [{ name: 'domain', positional: true, required: true, help: 'Domain name, e.g. github.com' }],
      columns: ['domain', 'registrar', 'registered', 'expires', 'updated', 'status', 'nameservers', 'dnssec'],
      examples: ['github.com', 'wikipedia.org'],
      pipeline: [
        { fetch: { url: 'https://rdap.org/domain/{{ lower(replace_re(args.domain, "^https?://|/.*$", "")) }}', as: 'json', okStatus: [404], timeout: 40 } },
        { assert: { expr: 'data && data.ldhName', message: 'No RDAP record for {{ args.domain }} (unregistered, or its registry has no RDAP service)' } },
        {
          value: {
            domain: '{{ lower(data.ldhName) }}',
            registrar: vcardName('registrar'),
            registered: event('registration'),
            expires: event('expiration'),
            updated: event('last changed'),
            status: '{{ join(data.status ?? []) }}',
            nameservers: '{{ join((data.nameservers ?? []).map(n => lower(n.ldhName))) }}',
            dnssec: '{{ data.secureDNS ? data.secureDNS.delegationSigned == true : false }}',
            handle: '{{ data.handle }}',
          },
        },
      ],
    },
    ip: {
      description: 'Network that an IP address belongs to: owner, range, country',
      args: [{ name: 'ip', positional: true, required: true, help: 'IPv4 or IPv6 address' }],
      columns: ['ip', 'network', 'owner', 'range', 'cidr', 'country', 'type', 'registered'],
      examples: ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'],
      pipeline: [
        { fetch: { url: 'https://rdap.org/ip/{{ args.ip }}', as: 'json', timeout: 40 } },
        {
          value: {
            ip: '{{ args.ip }}',
            network: '{{ data.name }}',
            owner: vcardName('registrant'),
            range: '{{ data.startAddress + " - " + data.endAddress }}',
            cidr: '{{ join((data.cidr0_cidrs ?? []).map(c => (c.v4prefix ?? c.v6prefix) + "/" + c.length)) }}',
            country: '{{ data.country ?? "" }}',
            type: '{{ data.type ?? "" }}',
            registered: event('registration'),
            handle: '{{ data.handle }}',
          },
        },
      ],
    },
  },
};
