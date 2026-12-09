// Country facts from the open mledoze/countries dataset (no API key).

const DATA = 'https://raw.githubusercontent.com/mledoze/countries/master/countries.json';

const row = {
  name: '{{ item.name.common }}',
  official: '{{ item.name.official }}',
  code: '{{ item.cca2 }}',
  capital: '{{ join(item.capital) }}',
  region: '{{ item.region }}',
  subregion: '{{ item.subregion ?? "" }}',
  area_km2: '{{ item.area }}',
  languages: '{{ join(values(item.languages)) }}',
  currencies: '{{ join(keys(item.currencies)) }}',
  calling_code: '{{ item.idd?.root ? item.idd.root + (len(item.idd.suffixes) == 1 ? item.idd.suffixes[0] : "") : "" }}',
  borders: '{{ join(item.borders) }}',
  landlocked: '{{ item.landlocked }}',
  un_member: '{{ item.unMember }}',
  flag: '{{ item.flag }}',
  map: '{{ "https://www.openstreetmap.org/#map=5/" + item.latlng[0] + "/" + item.latlng[1] }}',
};

export default {
  site: 'countries',
  title: 'Countries',
  domain: 'github.com/mledoze/countries',
  description: 'Facts about every country: capital, region, languages, currencies, calling codes',
  commands: {
    info: {
      description: 'Look up a country by name, alternative spelling or ISO code',
      args: [{ name: 'name', positional: true, required: true, help: 'Country name or 2/3-letter code' }],
      columns: ['flag', 'name', 'code', 'capital', 'region', 'languages', 'currencies', 'calling_code'],
      examples: ['japan', 'DE', '"united states"'],
      pipeline: [
        { fetch: { url: DATA, cache: 86400 } },
        { set: { q: '{{ lower(trim(args.name)) }}' } },
        {
          filter: 'lower(item.cca2) == vars.q || lower(item.cca3) == vars.q || lower(item.name.common) == vars.q || lower(item.name.official) == vars.q || item.altSpellings.some(s => lower(s) == vars.q)',
        },
        { value: '{{ len(data) ? data : [] }}' },
        { map: row },
        { assert: { expr: 'len(data) > 0', message: 'No country matches "{{ args.name }}"' } },
      ],
    },
    search: {
      description: 'Countries whose name contains some text',
      args: [{ name: 'query', positional: true, required: true, help: 'Part of a country name' }],
      columns: ['flag', 'name', 'code', 'capital', 'region'],
      examples: ['guinea', 'land'],
      pipeline: [
        { fetch: { url: DATA, cache: 86400 } },
        { filter: 'contains(item.name.common, args.query) || contains(item.name.official, args.query)' },
        { map: row },
      ],
    },
    list: {
      description: 'All countries, optionally in one region',
      args: [
        { name: 'region', choices: ['all', 'africa', 'americas', 'asia', 'europe', 'oceania', 'antarctic'], default: 'all', help: 'Region filter' },
        { name: 'limit', type: 'int', default: 300, min: 1, help: 'Number of countries' },
      ],
      columns: ['flag', 'name', 'code', 'capital', 'subregion', 'area_km2'],
      examples: ['--region oceania --limit 5', '--limit 10'],
      pipeline: [
        { fetch: { url: DATA, cache: 86400 } },
        { filter: 'args.region == "all" || lower(item.region) == args.region' },
        { sort: 'name.common' },
        { map: row },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
