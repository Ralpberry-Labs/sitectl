// TV shows, episodes and schedules via the free TVmaze API.

const showRow = {
  name: '{{ item.name }}',
  year: '{{ slice(item.premiered ?? "", 0, 4) }}',
  status: '{{ item.status }}',
  network: '{{ item.network?.name ?? item.webChannel?.name ?? "" }}',
  rating: '{{ item.rating?.average ?? "" }}',
  genres: '{{ join(item.genres) }}',
  url: '{{ item.url }}',
};

export default {
  site: 'tvmaze',
  title: 'TVmaze',
  domain: 'tvmaze.com',
  description: 'TV show search, details, next episodes and daily schedules',
  commands: {
    search: {
      description: 'Search TV shows by name',
      args: [
        { name: 'query', positional: true, required: true, help: 'Show name' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 10, help: 'Number of shows (TVmaze returns at most 10)' },
      ],
      columns: ['name', 'year', 'status', 'network', 'rating', 'genres', 'url'],
      examples: ['severance --limit 3', '"the office" --limit 5'],
      pipeline: [
        { fetch: { url: 'https://api.tvmaze.com/search/shows', query: { q: '{{ args.query }}' } } },
        { map: '{{ item.show }}' },
        { map: showRow },
        { limit: '{{ args.limit }}' },
      ],
    },
    show: {
      description: 'Show details with episode count and the next episode',
      args: [{ name: 'name', positional: true, required: true, help: 'Show name (best match is used)' }],
      columns: ['name', 'status', 'network', 'rating', 'seasons', 'episodes', 'next_episode', 'next_airdate', 'url'],
      examples: ['severance', '"the bear"'],
      pipeline: [
        { fetch: { url: 'https://api.tvmaze.com/singlesearch/shows', query: { q: '{{ args.name }}', 'embed[]': ['episodes', 'nextepisode'] }, okStatus: [404] } },
        { assert: { expr: 'data && data.id', message: 'No show matches "{{ args.name }}"' } },
        {
          value: {
            name: '{{ data.name }}',
            status: '{{ data.status }}',
            premiered: '{{ data.premiered }}',
            ended: '{{ data.ended ?? "" }}',
            network: '{{ data.network?.name ?? data.webChannel?.name ?? "" }}',
            rating: '{{ data.rating?.average ?? "" }}',
            genres: '{{ join(data.genres) }}',
            seasons: '{{ max(pluck(data._embedded?.episodes, "season")) ?? 0 }}',
            episodes: '{{ len(data._embedded?.episodes) }}',
            next_episode: '{{ data._embedded?.nextepisode ? "S" + pad(data._embedded.nextepisode.season, 2, "0") + "E" + pad(data._embedded.nextepisode.number, 2, "0") + " " + data._embedded.nextepisode.name : "" }}',
            next_airdate: '{{ data._embedded?.nextepisode?.airdate ?? "" }}',
            summary: '{{ strip_html(data.summary) }}',
            url: '{{ data.url }}',
          },
        },
      ],
    },
    episodes: {
      description: 'Episode list of a show',
      args: [
        { name: 'name', positional: true, required: true, help: 'Show name' },
        { name: 'season', type: 'int', help: 'Only this season' },
        { name: 'limit', type: 'int', default: 100, min: 1, help: 'Number of episodes' },
      ],
      columns: ['season', 'number', 'name', 'airdate', 'runtime', 'rating'],
      examples: ['severance --season 1 --limit 3'],
      pipeline: [
        { fetch: { url: 'https://api.tvmaze.com/singlesearch/shows', query: { q: '{{ args.name }}', 'embed[]': 'episodes' }, okStatus: [404] } },
        { assert: { expr: 'data && data.id', message: 'No show matches "{{ args.name }}"' } },
        { value: '{{ data._embedded.episodes }}' },
        { filter: '!args.season || item.season == args.season' },
        { map: { season: '{{ item.season }}', number: '{{ item.number }}', name: '{{ item.name }}', airdate: '{{ item.airdate }}', runtime: '{{ item.runtime }}', rating: '{{ item.rating?.average ?? "" }}' } },
        { limit: '{{ args.limit }}' },
      ],
    },
    schedule: {
      description: 'What airs on a given day (broadcast TV, or streaming with --web)',
      args: [
        { name: 'country', type: 'string', default: 'US', help: 'ISO country code' },
        { name: 'date', type: 'string', help: 'YYYY-MM-DD (default today, UTC)' },
        { name: 'web', type: 'bool', default: false, help: 'Streaming releases instead of broadcast' },
        { name: 'limit', type: 'int', default: 50, min: 1, help: 'Number of rows' },
      ],
      columns: ['time', 'show', 'episode', 'name', 'network'],
      examples: ['--date 2025-01-06 --limit 3', '--country GB --date 2025-01-06 --limit 3'],
      pipeline: [
        { fetch: { url: 'https://api.tvmaze.com/schedule{{ args.web ? "/web" : "" }}', query: { country: '{{ args.country }}', date: '{{ args.date || date(now(), "date") }}' } } },
        {
          map: {
            time: '{{ item.airtime }}',
            show: '{{ item.show?.name ?? item._embedded?.show?.name }}',
            episode: '{{ "S" + pad(item.season, 2, "0") + "E" + pad(item.number ?? 0, 2, "0") }}',
            name: '{{ item.name }}',
            network: '{{ item.show?.network?.name ?? item.show?.webChannel?.name ?? item._embedded?.show?.webChannel?.name ?? "" }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
