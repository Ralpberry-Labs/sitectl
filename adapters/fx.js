// Currency exchange rates from the European Central Bank via Frankfurter (no key).

export default {
  site: 'fx',
  title: 'Exchange rates',
  domain: 'frankfurter.app',
  description: 'ECB reference exchange rates and currency conversion',
  commands: {
    rates: {
      description: 'Latest (or historical) exchange rates',
      args: [
        { name: 'base', type: 'string', default: 'USD', help: 'Base currency' },
        { name: 'symbols', type: 'list', help: 'Only these currencies, e.g. EUR,GBP,JPY' },
        { name: 'date', type: 'string', help: 'Historical date YYYY-MM-DD (default: latest)' },
      ],
      columns: ['currency', 'rate', 'base', 'date'],
      examples: ['--base EUR --symbols USD,GBP,JPY', '--date 2024-01-02 --symbols EUR'],
      pipeline: [
        { fetch: { url: 'https://api.frankfurter.app/{{ args.date ?? "latest" }}', query: { base: '{{ upper(args.base) }}', symbols: '{{ args.symbols ? upper(join(args.symbols, ",")) : "" }}' } } },
        { set: { base: '{{ data.base }}', date: '{{ data.date }}' } },
        { value: '{{ entries(data.rates) }}' },
        { map: { currency: '{{ item.key }}', rate: '{{ item.value }}', base: '{{ vars.base }}', date: '{{ vars.date }}' } },
      ],
    },
    convert: {
      description: 'Convert an amount between currencies',
      args: [
        { name: 'amount', positional: true, required: true, type: 'number', help: 'Amount' },
        { name: 'from', positional: true, required: true, help: 'Source currency, e.g. USD' },
        { name: 'to', positional: true, required: true, type: 'list', help: 'Target currencies, e.g. EUR INR' },
      ],
      columns: ['amount', 'from', 'result', 'to', 'rate', 'date'],
      examples: ['100 USD EUR', '2500 EUR USD GBP JPY'],
      pipeline: [
        { fetch: { url: 'https://api.frankfurter.app/latest', query: { amount: '{{ args.amount }}', from: '{{ upper(args.from) }}', to: '{{ upper(join(args.to, ",")) }}' } } },
        { set: { date: '{{ data.date }}', base: '{{ data.base }}' } },
        { value: '{{ entries(data.rates) }}' },
        {
          map: {
            amount: '{{ args.amount }}',
            from: '{{ vars.base }}',
            result: '{{ round(item.value, 4) }}',
            to: '{{ item.key }}',
            rate: '{{ round(item.value / args.amount, 6) }}',
            date: '{{ vars.date }}',
          },
        },
      ],
    },
  },
};
