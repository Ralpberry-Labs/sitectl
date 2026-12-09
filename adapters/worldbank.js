// World Bank open data (no key): any indicator for any country, plus indicator search.

const POPULAR = 'NY.GDP.MKTP.CD (GDP), NY.GDP.PCAP.CD (GDP per capita), SP.POP.TOTL (population), FP.CPI.TOTL.ZG (inflation), SL.UEM.TOTL.ZS (unemployment), SP.DYN.LE00.IN (life expectancy), EN.GHG.CO2.PC.CE.AR5 (CO2 per capita)';

export default {
  site: 'worldbank',
  title: 'World Bank',
  domain: 'data.worldbank.org',
  description: 'Development indicators (GDP, population, inflation...) for every country',
  commands: {
    indicator: {
      description: 'Yearly values of an indicator for one or more countries',
      args: [
        { name: 'country', positional: true, required: true, help: 'ISO code(s) separated by ";" e.g. US, IN;CN, or "all"' },
        { name: 'indicator', positional: true, default: 'NY.GDP.MKTP.CD', help: `Indicator id. Popular: ${POPULAR}` },
        { name: 'from', type: 'int', help: 'First year' },
        { name: 'to', type: 'int', help: 'Last year' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 1000, help: 'Rows' },
      ],
      columns: ['country', 'year', 'value', 'pretty', 'indicator'],
      examples: ['US --limit 5', 'IN;CN SP.POP.TOTL --from 2020 --to 2023', 'JP FP.CPI.TOTL.ZG --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://api.worldbank.org/v2/country/{{ args.country }}/indicator/{{ args.indicator }}',
            query: { format: 'json', per_page: '{{ min(args.limit * 4, 1000) }}', date: '{{ args.from || args.to ? (args.from ?? 1960) + ":" + (args.to ?? 2100) : null }}' },
            timeout: 40,
          },
        },
        { assert: { expr: 'typeof data == "array" && data.length > 1', message: '{{ data[0].message[0].value ?? "Unknown country or indicator" }}' } },
        { select: '1' },
        { filter: 'item.value != null' },
        { limit: '{{ args.limit }}' },
        {
          map: {
            country: '{{ item.country.value }}',
            year: '{{ int(item.date) }}',
            value: '{{ item.value }}',
            pretty: '{{ compact_num(item.value, 2) }}',
            indicator: '{{ item.indicator.value }}',
          },
        },
      ],
    },
    search: {
      description: 'Find indicator ids by keyword',
      args: [
        { name: 'query', positional: true, required: true, help: 'Words to match in the indicator name' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 200, help: 'Rows' },
      ],
      columns: ['id', 'name', 'topic'],
      examples: ['"life expectancy" --limit 5', 'electricity --limit 3'],
      pipeline: [
        { fetch: { url: 'https://api.worldbank.org/v2/sources/2/indicators', query: { format: 'json', per_page: 2000 }, cache: 86400, timeout: 60 } },
        { select: '1' },
        { filter: 'args.query.toLowerCase().split(" ").every(w => contains(item.name, w))' },
        { limit: '{{ args.limit }}' },
        { map: { id: '{{ item.id }}', name: '{{ item.name }}', topic: '{{ join(pluck(item.topics, "value").map(t => trim(t))) }}' } },
      ],
    },
  },
};
