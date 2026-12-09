// Live scores, standings and headlines from ESPN's public site API.

const LEAGUES = {
  nba: 'basketball/nba', wnba: 'basketball/wnba', ncaab: 'basketball/mens-college-basketball',
  nfl: 'football/nfl', ncaaf: 'football/college-football',
  mlb: 'baseball/mlb', nhl: 'hockey/nhl',
  epl: 'soccer/eng.1', laliga: 'soccer/esp.1', seriea: 'soccer/ita.1', bundesliga: 'soccer/ger.1', ligue1: 'soccer/fra.1', mls: 'soccer/usa.1', ucl: 'soccer/uefa.champions',
};
const LEAGUE = { name: 'league', positional: true, required: true, choices: Object.keys(LEAGUES), help: 'League' };
const path = `{{ ${JSON.stringify(LEAGUES).replace(/"/g, "'")}[args.league] }}`.replace(/'/g, '"');
const team = (side, field) => `item.competitions[0].competitors.find(c => c.homeAway == "${side}")${field}`;

export default {
  site: 'espn',
  title: 'ESPN',
  domain: 'espn.com',
  description: 'Scores, standings and news for NBA, NFL, MLB, NHL, college sports and major soccer leagues',
  commands: {
    scoreboard: {
      description: 'Games and scores for a day (default today)',
      args: [LEAGUE, { name: 'date', type: 'string', help: 'YYYYMMDD or YYYY-MM-DD (default today)' }],
      columns: ['date', 'status', 'away', 'away_score', 'home', 'home_score', 'game'],
      examples: ['nba --date 20241225', 'epl --date 2024-12-26'],
      pipeline: [
        { fetch: { url: `https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard`, query: { dates: '{{ replace(args.date ?? "", "-", "") }}' } } },
        { select: 'events' },
        {
          map: {
            date: '{{ date(item.date, "datetime") }}',
            status: '{{ item.status.type.shortDetail }}',
            away: `{{ ${team('away', '?.team.abbreviation')} }}`,
            away_score: `{{ item.status.type.state == "pre" ? "" : int(${team('away', '?.score')}) }}`,
            home: `{{ ${team('home', '?.team.abbreviation')} }}`,
            home_score: `{{ item.status.type.state == "pre" ? "" : int(${team('home', '?.score')}) }}`,
            game: '{{ item.name }}',
          },
        },
      ],
    },
    standings: {
      description: 'League standings by conference / division / table',
      args: [LEAGUE, { name: 'season', type: 'int', help: 'Season year (default current)' }],
      columns: ['group', 'team', 'wins', 'losses', 'pct', 'gb', 'points', 'streak'],
      examples: ['nba --season 2024', 'epl --season 2023'],
      pipeline: [
        { fetch: { url: `https://site.api.espn.com/apis/v2/sports/${path}/standings`, query: { season: '{{ args.season }}' } } },
        { value: '{{ (data.children ?? [data]).flatMap(g => (g.standings?.entries ?? []).map(e => ({group: g.abbreviation ?? g.name, e}))) }}' },
        {
          map: {
            group: '{{ item.group }}',
            team: '{{ item.e.team.displayName }}',
            wins: '{{ item.e.stats.find(s => s.name == "wins")?.value }}',
            losses: '{{ item.e.stats.find(s => s.name == "losses")?.value }}',
            pct: '{{ item.e.stats.find(s => s.name == "winPercent")?.displayValue ?? "" }}',
            gb: '{{ item.e.stats.find(s => s.name == "gamesBehind")?.displayValue ?? "" }}',
            points: '{{ item.e.stats.find(s => s.name == "points")?.value ?? "" }}',
            streak: '{{ item.e.stats.find(s => s.name == "streak")?.displayValue ?? "" }}',
          },
        },
      ],
    },
    news: {
      description: 'Latest headlines for a league',
      args: [LEAGUE, { name: 'limit', type: 'int', default: 15, min: 1, max: 50, help: 'Number of stories' }],
      columns: ['published', 'headline', 'url'],
      examples: ['nfl --limit 3', 'nba --limit 5'],
      pipeline: [
        { fetch: { url: `https://site.api.espn.com/apis/site/v2/sports/${path}/news`, query: { limit: '{{ args.limit }}' } } },
        { select: 'articles' },
        { map: { published: '{{ ago(item.published) }}', headline: '{{ item.headline }}', description: '{{ item.description ?? "" }}', url: '{{ item.links?.web?.href ?? "" }}' } },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
