// Polymarket prediction markets via the public Gamma API (no key).

const COLUMNS = ['question', 'yes', 'volume_24h', 'volume', 'liquidity', 'ends', 'url'];
const row = {
  question: '{{ item.question }}',
  yes: '{{ item.outcomePrices ? percent(num(parse_json(item.outcomePrices)[0]), 1) : "" }}',
  outcomes: '{{ item.outcomes ? join(parse_json(item.outcomes).map((o, i) => o + " " + percent(num(parse_json(item.outcomePrices)[i]), 1)), " / ") : "" }}',
  volume_24h: '{{ "$" + compact_num(num(item.volume24hr ?? 0), 1) }}',
  volume: '{{ "$" + compact_num(num(item.volume ?? 0), 1) }}',
  liquidity: '{{ "$" + compact_num(num(item.liquidity ?? 0), 1) }}',
  ends: '{{ slice(item.endDate ?? "", 0, 10) }}',
  url: '{{ "https://polymarket.com/event/" + (item.events && item.events[0] ? item.events[0].slug : item.slug) }}',
};

export default {
  site: 'polymarket',
  title: 'Polymarket',
  domain: 'polymarket.com',
  description: 'Prediction-market odds: trending markets, search and event breakdowns',
  commands: {
    top: {
      description: 'Most-traded open markets right now',
      args: [
        { name: 'by', choices: ['volume24hr', 'volume', 'liquidity', 'endDate'], default: 'volume24hr', help: 'Ranking' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of markets' },
      ],
      columns: COLUMNS,
      examples: ['--limit 5', '--by liquidity --limit 10'],
      pipeline: [
        { fetch: { url: 'https://gamma-api.polymarket.com/markets', query: { limit: '{{ args.limit }}', active: true, closed: false, order: '{{ args.by }}', ascending: '{{ args.by == "endDate" }}' } } },
        { map: row },
      ],
    },
    search: {
      description: 'Search events and show their markets with current odds',
      args: [
        { name: 'query', positional: true, required: true, help: 'Words to search for, e.g. bitcoin, election, fed' },
        { name: 'closed', type: 'bool', default: false, help: 'Include resolved markets' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of markets' },
      ],
      columns: ['event', ...COLUMNS],
      examples: ['bitcoin --limit 5', '"world cup" --limit 3'],
      pipeline: [
        { fetch: { url: 'https://gamma-api.polymarket.com/public-search', query: { q: '{{ args.query }}', limit_per_type: 10, events_status: '{{ args.closed ? null : "active" }}' } } },
        { value: '{{ flatten((data.events ?? []).map(e => (e.markets ?? []).map(m => ({...m, events: [e], _event: e.title})))) }}' },
        { filter: 'args.closed || !item.closed' },
        { limit: '{{ args.limit }}' },
        { map: { event: '{{ item._event }}', ...row } },
      ],
    },
    event: {
      description: 'All markets of one event (slug from a polymarket.com/event/... URL)',
      args: [{ name: 'slug', positional: true, required: true, help: 'Event slug or full polymarket.com URL' }],
      columns: COLUMNS,
      examples: ['fed-decision-in-january', 'https://polymarket.com/event/presidential-election-winner-2028'],
      pipeline: [
        { fetch: { url: 'https://gamma-api.polymarket.com/events', query: { slug: '{{ replace_re(args.slug, "^.*/event/|[/?#].*$", "") }}' } } },
        { assert: { expr: 'data.length > 0', message: 'No event with slug {{ args.slug }}' } },
        { set: { e: '{{ data[0] }}' } },
        { value: '{{ sort_by(data[0].markets.map(m => ({...m, events: [vars.e], _vol: num(m.volume ?? 0)})), "_vol", "desc") }}' },
        { map: row },
      ],
    },
  },
};
