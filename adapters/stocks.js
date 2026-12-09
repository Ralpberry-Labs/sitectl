// Stock, ETF, index, FX and crypto quotes from Yahoo Finance's public chart endpoint (no key).

const SYMBOLS = { name: 'symbols', positional: true, required: true, type: 'list', help: 'Ticker symbols, e.g. AAPL MSFT ^GSPC BTC-USD EURUSD=X' };

export default {
  site: 'stocks',
  title: 'Stocks',
  domain: 'finance.yahoo.com',
  description: 'Quotes and price history for stocks, ETFs, indices, currencies and crypto (Yahoo Finance)',
  commands: {
    quote: {
      description: 'Latest price, change and day range for one or more symbols',
      args: [SYMBOLS],
      columns: ['symbol', 'name', 'price', 'change', 'change_pct', 'day_range', 'year_range', 'volume', 'currency', 'exchange'],
      examples: ['AAPL', 'MSFT NVDA ^GSPC BTC-USD'],
      pipeline: [
        { value: '{{ args.symbols.map(s => upper(s)) }}' },
        { fetch: { url: 'https://query1.finance.yahoo.com/v8/finance/chart/{{ url_encode(item) }}', query: { range: '1d', interval: '1d' }, okStatus: [404] } },
        { filter: 'item.chart.result && item.chart.result.length' },
        { select: '*.chart.result.0.meta' },
        {
          map: {
            symbol: '{{ item.symbol }}',
            name: '{{ item.longName ?? item.shortName ?? "" }}',
            price: '{{ item.regularMarketPrice }}',
            change: '{{ round(item.regularMarketPrice - item.chartPreviousClose, 2) }}',
            change_pct: '{{ round((item.regularMarketPrice / item.chartPreviousClose - 1) * 100, 2) + "%" }}',
            day_range: '{{ item.regularMarketDayLow + " - " + item.regularMarketDayHigh }}',
            year_range: '{{ item.fiftyTwoWeekLow + " - " + item.fiftyTwoWeekHigh }}',
            volume: '{{ item.regularMarketVolume }}',
            currency: '{{ item.currency }}',
            exchange: '{{ item.fullExchangeName ?? item.exchangeName }}',
            time: '{{ date(item.regularMarketTime) }}',
          },
        },
        { assert: { expr: 'data.length > 0', message: 'No quotes found for {{ join(args.symbols) }}' } },
      ],
    },
    history: {
      description: 'Historical prices (OHLCV)',
      args: [
        { name: 'symbol', positional: true, required: true, help: 'Ticker symbol' },
        { name: 'range', choices: ['5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'ytd', 'max'], default: '1mo', help: 'How far back (ignored with --start)' },
        { name: 'interval', choices: ['1d', '1wk', '1mo', '1h', '30m', '15m', '5m'], default: '1d', help: 'Bar size' },
        { name: 'start', type: 'string', help: 'Start date YYYY-MM-DD (with --end) for a fixed window' },
        { name: 'end', type: 'string', help: 'End date YYYY-MM-DD' },
      ],
      columns: ['date', 'open', 'high', 'low', 'close', 'volume'],
      examples: ['AAPL --range 5d', 'TSLA --start 2024-01-01 --end 2024-01-10', '^GSPC --range 1y --interval 1mo'],
      pipeline: [
        {
          fetch: {
            url: 'https://query1.finance.yahoo.com/v8/finance/chart/{{ url_encode(upper(args.symbol)) }}',
            query: {
              range: '{{ args.start ? null : args.range }}',
              period1: '{{ args.start ? timestamp(args.start) : null }}',
              period2: '{{ args.start ? timestamp(args.end ?? now()) : null }}',
              interval: '{{ args.interval }}',
            },
           
            okStatus: [404],
          },
        },
        { assert: { expr: 'data.chart.result && data.chart.result.length', message: '{{ data.chart.error.description ?? "No data for " + args.symbol }}' } },
        { set: { q: '{{ data.chart.result[0].indicators.quote[0] }}', intraday: '{{ contains(args.interval, "m") || args.interval == "1h" }}' } },
        { value: '{{ data.chart.result[0].timestamp ?? [] }}' },
        {
          map: {
            date: '{{ vars.intraday ? date(item, "datetime") : date(item, "date") }}',
            open: '{{ round(vars.q.open[index], 2) }}',
            high: '{{ round(vars.q.high[index], 2) }}',
            low: '{{ round(vars.q.low[index], 2) }}',
            close: '{{ round(vars.q.close[index], 2) }}',
            volume: '{{ vars.q.volume[index] }}',
          },
        },
        { filter: 'item.close != null' },
      ],
    },
  },
};
