// Steam store search, game details, live player counts and featured lists.


export default {
  site: 'steam',
  title: 'Steam',
  domain: 'store.steampowered.com',
  description: 'Steam store search, game details, live player counts and charts',
  commands: {
    search: {
      description: 'Search the Steam store',
      args: [
        { name: 'term', positional: true, required: true, help: 'Game name' },
        { name: 'country', type: 'string', default: 'US', help: 'Store country (prices)' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 50, help: 'Number of results' },
      ],
      columns: ['id', 'name', 'price', 'metascore', 'platforms', 'url'],
      examples: ['portal --limit 3', '"elden ring" --limit 3'],
      pipeline: [
        { fetch: { url: 'https://store.steampowered.com/api/storesearch/', query: { term: '{{ args.term }}', cc: '{{ args.country }}', l: 'en' } } },
        { select: 'items' },
        {
          map: {
            id: '{{ item.id }}',
            name: '{{ item.name }}',
            price: '{{ item.price ? item.price.final / 100 + " " + item.price.currency : "free" }}',
            metascore: '{{ item.metascore || "" }}',
            platforms: '{{ join(keys(item.platforms ?? {}).filter(k => item.platforms[k]), "/") }}',
            url: 'https://store.steampowered.com/app/{{ item.id }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
    app: {
      description: 'Details of a Steam game or app',
      args: [
        { name: 'id', positional: true, required: true, help: 'App id or store URL' },
        { name: 'country', type: 'string', default: 'US', help: 'Store country (prices)' },
      ],
      columns: ['name', 'developer', 'released', 'price', 'metacritic', 'recommendations', 'genres'],
      examples: ['620', '1245620 --country GB'],
      pipeline: [
        { set: { id: '{{ match(args.id, "(\\\\d+)", 1) }}' } },
        { fetch: { url: 'https://store.steampowered.com/api/appdetails', query: { appids: '{{ vars.id }}', cc: '{{ args.country }}', l: 'en' } } },
        { assert: { expr: 'data[vars.id]?.success', message: 'No Steam app with id {{ vars.id }}' } },
        { value: '{{ data[vars.id].data }}' },
        {
          value: {
            id: '{{ data.steam_appid }}',
            name: '{{ data.name }}',
            type: '{{ data.type }}',
            developer: '{{ join(data.developers) }}',
            publisher: '{{ join(data.publishers) }}',
            released: '{{ data.release_date?.date ?? "" }}',
            price: '{{ data.is_free ? "free" : data.price_overview?.final_formatted ?? "" }}',
            discount: '{{ data.price_overview?.discount_percent ? data.price_overview.discount_percent + "%" : "" }}',
            metacritic: '{{ data.metacritic?.score ?? "" }}',
            recommendations: '{{ data.recommendations?.total ?? "" }}',
            genres: '{{ join(pluck(data.genres, "description")) }}',
            platforms: '{{ join(keys(data.platforms ?? {}).filter(k => data.platforms[k]), "/") }}',
            description: '{{ data.short_description | decode_entities }}',
            url: 'https://store.steampowered.com/app/{{ data.steam_appid }}',
          },
        },
      ],
    },
    players: {
      description: 'How many people are playing a game right now',
      args: [{ name: 'id', positional: true, required: true, help: 'App id or store URL' }],
      columns: ['id', 'players'],
      examples: ['730', '570'],
      pipeline: [
        { set: { id: '{{ match(args.id, "(\\\\d+)", 1) }}' } },
        { fetch: { url: 'https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/', query: { appid: '{{ vars.id }}' }, okStatus: [404] } },
        { assert: { expr: 'data.response?.result == 1', message: 'No player count for app {{ vars.id }}' } },
        { value: { id: '{{ int(vars.id) }}', players: '{{ data.response.player_count }}' } },
      ],
    },
    top: {
      description: 'Store charts: top sellers, specials, new releases or coming soon',
      args: [
        { name: 'list', choices: ['sellers', 'specials', 'new', 'coming'], default: 'sellers', help: 'Which chart' },
        { name: 'country', type: 'string', default: 'US', help: 'Store country' },
        { name: 'limit', type: 'int', default: 20, min: 1, help: 'Number of games' },
      ],
      columns: ['rank', 'id', 'name', 'price', 'discount', 'url'],
      examples: ['--limit 3', '--list specials --limit 3'],
      pipeline: [
        { fetch: { url: 'https://store.steampowered.com/api/featuredcategories', query: { cc: '{{ args.country }}', l: 'en' } } },
        { value: '{{ data[{sellers: "top_sellers", specials: "specials", new: "new_releases", coming: "coming_soon"}[args.list]].items }}' },
        { unique: 'id' },
        {
          map: {
            rank: '{{ index + 1 }}',
            id: '{{ item.id }}',
            name: '{{ item.name }}',
            price: '{{ item.final_price ? item.final_price / 100 + " " + item.currency : "free" }}',
            discount: '{{ item.discount_percent ? item.discount_percent + "%" : "" }}',
            url: 'https://store.steampowered.com/app/{{ item.id }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
