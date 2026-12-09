// Anime and manga via AniList's public GraphQL API (no key needed).

const MEDIA_FIELDS = 'id title { romaji english } format type status seasonYear startDate { year } episodes chapters averageScore popularity genres siteUrl';
const query = (args, filters) => `query (${args}) { Page(page: 1, perPage: $perPage) { media(${filters}) { ${MEDIA_FIELDS} } } }`;

const rows = [
  { select: 'data.Page.media' },
  {
    map: {
      rank: '{{ index + 1 }}',
      title: '{{ item.title.english ?? item.title.romaji }}',
      format: '{{ item.format ?? "" }}',
      year: '{{ item.seasonYear ?? item.startDate?.year ?? "" }}',
      length: '{{ item.type == "MANGA" ? (item.chapters ? item.chapters + " ch" : "") : (item.episodes ? item.episodes + " ep" : "") }}',
      score: '{{ item.averageScore ?? "" }}',
      popularity: '{{ item.popularity }}',
      genres: '{{ join(item.genres) }}',
      url: '{{ item.siteUrl }}',
    },
  },
];
const COLUMNS = ['rank', 'title', 'format', 'year', 'length', 'score', 'popularity', 'genres', 'url'];
const gql = (q, variables) => ({ fetch: { url: 'https://graphql.anilist.co', method: 'POST', json: { query: q, variables }, headers: { accept: 'application/json' } } });

export default {
  site: 'anime',
  title: 'Anime & manga (AniList)',
  domain: 'anilist.co',
  description: 'Search, top lists and seasonal anime from AniList',
  commands: {
    search: {
      description: 'Search anime or manga by title',
      args: [
        { name: 'query', positional: true, required: true, help: 'Title text' },
        { name: 'type', choices: ['anime', 'manga'], default: 'anime', help: 'Anime or manga' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 50, help: 'Number of results' },
      ],
      columns: COLUMNS,
      examples: ['"cowboy bebop" --limit 3', 'berserk --type manga --limit 3'],
      pipeline: [
        gql(query('$search: String, $type: MediaType, $perPage: Int', 'search: $search, type: $type, sort: SEARCH_MATCH'), { search: '{{ args.query }}', type: '{{ upper(args.type) }}', perPage: '{{ args.limit }}' }),
        ...rows,
      ],
    },
    top: {
      description: 'Top anime or manga by score, popularity or what is trending now',
      args: [
        { name: 'type', choices: ['anime', 'manga'], default: 'anime', help: 'Anime or manga' },
        { name: 'order', choices: ['score', 'popularity', 'trending'], default: 'score', help: 'Ranking' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 50, help: 'Number of results' },
      ],
      columns: COLUMNS,
      examples: ['--limit 3', '--type manga --order popularity --limit 3'],
      pipeline: [
        gql(query('$type: MediaType, $sort: [MediaSort], $perPage: Int', 'type: $type, sort: $sort, isAdult: false'), { type: '{{ upper(args.type) }}', sort: '{{ [{score: "SCORE_DESC", popularity: "POPULARITY_DESC", trending: "TRENDING_DESC"}[args.order]] }}', perPage: '{{ args.limit }}' }),
        ...rows,
      ],
    },
    season: {
      description: 'Anime of a season, most popular first',
      args: [
        { name: 'year', positional: true, required: true, type: 'int', help: 'Year, e.g. 2024' },
        { name: 'season', positional: true, required: true, choices: ['winter', 'spring', 'summer', 'fall'], help: 'Season' },
        { name: 'limit', type: 'int', default: 25, min: 1, max: 50, help: 'Number of results' },
      ],
      columns: COLUMNS,
      examples: ['2024 fall --limit 3', '2023 spring --limit 5'],
      pipeline: [
        gql(query('$year: Int, $season: MediaSeason, $perPage: Int', 'seasonYear: $year, season: $season, type: ANIME, sort: POPULARITY_DESC, isAdult: false'), { year: '{{ args.year }}', season: '{{ upper(args.season) }}', perPage: '{{ args.limit }}' }),
        ...rows,
      ],
    },
  },
};
