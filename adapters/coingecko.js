// Crypto market data from the CoinGecko public API (no key).

const CURRENCY = { name: 'currency', type: 'string', default: 'usd', help: 'Quote currency, e.g. usd, eur, btc' };

export default {
  site: 'coingecko',
  title: 'CoinGecko',
  domain: 'coingecko.com',
  description: 'Cryptocurrency prices, market-cap rankings and trending coins',
  commands: {
    price: {
      description: 'Current price and 24h change for coins by id',
      args: [
        { name: 'ids', positional: true, required: true, type: 'list', help: 'Coin ids, e.g. bitcoin ethereum solana' },
        CURRENCY,
      ],
      columns: ['coin', 'price', 'change_24h', 'market_cap', 'volume_24h'],
      examples: ['bitcoin ethereum', 'solana --currency eur'],
      pipeline: [
        {
          fetch: {
            url: 'https://api.coingecko.com/api/v3/simple/price',
            query: { ids: '{{ join(args.ids, ",") }}', vs_currencies: '{{ lower(args.currency) }}', include_24hr_change: 'true', include_market_cap: 'true', include_24hr_vol: 'true' },
          },
        },
        { set: { cur: '{{ lower(args.currency) }}', prices: '{{ data }}' } },
        { value: '{{ args.ids.filter(id => vars.prices[id]) }}' },
        {
          map: {
            coin: '{{ item }}',
            price: '{{ vars.prices[item][vars.cur] }}',
            change_24h: '{{ round(vars.prices[item][vars.cur + "_24h_change"], 2) + "%" }}',
            market_cap: '{{ compact_num(vars.prices[item][vars.cur + "_market_cap"]) }}',
            volume_24h: '{{ compact_num(vars.prices[item][vars.cur + "_24h_vol"]) }}',
          },
        },
      ],
    },
    top: {
      description: 'Top coins by market cap',
      args: [CURRENCY, { name: 'limit', type: 'int', default: 20, min: 1, max: 250, help: 'Number of coins' }],
      columns: ['rank', 'symbol', 'name', 'price', 'change_24h', 'market_cap'],
      examples: ['--limit 5', '--currency eur --limit 3'],
      pipeline: [
        { fetch: { url: 'https://api.coingecko.com/api/v3/coins/markets', query: { vs_currency: '{{ lower(args.currency) }}', order: 'market_cap_desc', per_page: '{{ args.limit }}', page: 1 } } },
        {
          map: {
            rank: '{{ item.market_cap_rank }}',
            symbol: '{{ upper(item.symbol) }}',
            name: '{{ item.name }}',
            price: '{{ item.current_price }}',
            change_24h: '{{ round(item.price_change_percentage_24h, 2) + "%" }}',
            market_cap: '{{ compact_num(item.market_cap) }}',
            id: '{{ item.id }}',
          },
        },
      ],
    },
    trending: {
      description: 'Coins trending on CoinGecko in the last 24h',
      args: [{ name: 'limit', type: 'int', default: 15, min: 1, help: 'Number of coins' }],
      columns: ['rank', 'symbol', 'name', 'market_cap_rank', 'price_usd', 'change_24h'],
      examples: ['--limit 5'],
      pipeline: [
        { fetch: 'https://api.coingecko.com/api/v3/search/trending' },
        { select: 'coins.*.item' },
        {
          map: {
            rank: '{{ index + 1 }}',
            symbol: '{{ upper(item.symbol) }}',
            name: '{{ item.name }}',
            market_cap_rank: '{{ item.market_cap_rank ?? "" }}',
            price_usd: '{{ round(item.data?.price, 6) }}',
            change_24h: '{{ round(item.data?.price_change_percentage_24h?.usd, 2) + "%" }}',
            id: '{{ item.id }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
