// Public holidays for 100+ countries from Nager.Date (no key).

const COUNTRY = { name: 'country', positional: true, required: true, help: 'ISO 3166 two-letter code, e.g. US, GB, DE, IN' };
// Weekday from the epoch day number (1970-01-01 was a Thursday).
const row = {
  date: '{{ item.date }}',
  weekday: '{{ ["Thursday","Friday","Saturday","Sunday","Monday","Tuesday","Wednesday"][floor(timestamp(item.date) / 86400) % 7] }}',
  name: '{{ item.name }}',
  local_name: '{{ item.localName }}',
  types: '{{ join(item.types ?? []) }}',
  regions: '{{ item.global ? "nationwide" : join(item.counties ?? []) }}',
};

export default {
  site: 'holidays',
  title: 'Public holidays',
  domain: 'date.nager.at',
  description: 'Public and bank holidays by country and year',
  commands: {
    list: {
      description: 'All public holidays of a country in a year',
      args: [COUNTRY, { name: 'year', type: 'int', min: 1975, max: 2075, help: 'Year (default: this year)' }, { name: 'national', type: 'bool', default: false, help: 'Only nationwide holidays' }],
      columns: ['date', 'weekday', 'name', 'local_name', 'types', 'regions'],
      examples: ['US --year 2025', 'DE --year 2026 --national', 'JP'],
      pipeline: [
        { fetch: { url: 'https://date.nager.at/api/v3/PublicHolidays/{{ args.year ?? int(slice(date(now(), "date"), 0, 4)) }}/{{ upper(args.country) }}', as: 'json', okStatus: [404], cache: 86400 } },
        { assert: { expr: 'typeof data == "array"', message: 'Unknown country code: {{ args.country }}' } },
        { filter: '!args.national || item.global' },
        { map: row },
      ],
    },
    next: {
      description: 'Upcoming public holidays of a country (next 365 days)',
      args: [COUNTRY, { name: 'limit', type: 'int', default: 10, min: 1, max: 50, help: 'Number of holidays' }],
      columns: ['date', 'weekday', 'in_days', 'name', 'local_name', 'regions'],
      examples: ['US --limit 3', 'GB'],
      pipeline: [
        { fetch: { url: 'https://date.nager.at/api/v3/NextPublicHolidays/{{ upper(args.country) }}', as: 'json', okStatus: [404], cache: 3600 } },
        { assert: { expr: 'typeof data == "array"', message: 'Unknown country code: {{ args.country }}' } },
        { limit: '{{ args.limit }}' },
        { map: { ...row, in_days: '{{ ceil((timestamp(item.date) - timestamp(date(now(), "date"))) / 86400) }}' } },
      ],
    },
    countries: {
      description: 'Countries with holiday data',
      columns: ['code', 'name'],
      examples: [''],
      pipeline: [
        { fetch: { url: 'https://date.nager.at/api/v3/AvailableCountries', cache: 86400 } },
        { map: { code: '{{ item.countryCode }}', name: '{{ item.name }}' } },
      ],
    },
  },
};
