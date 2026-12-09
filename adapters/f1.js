// Formula 1 results, standings and calendars from the Jolpica (Ergast-compatible) API.

const SEASON = { name: 'season', type: 'string', default: 'current', help: 'Year, e.g. 2024 (default current)' };
const API = 'https://api.jolpi.ca/ergast/f1';

export default {
  site: 'f1',
  title: 'Formula 1',
  domain: 'jolpi.ca',
  description: 'Formula 1 standings, race results and calendars since 1950',
  commands: {
    standings: {
      description: 'Driver or constructor championship standings',
      args: [
        SEASON,
        { name: 'type', choices: ['drivers', 'constructors'], default: 'drivers', help: 'Which championship' },
        { name: 'limit', type: 'int', default: 30, min: 1, help: 'Number of rows' },
      ],
      columns: ['pos', 'name', 'team', 'points', 'wins'],
      examples: ['--season 2024 --limit 3', '--season 2023 --type constructors --limit 3'],
      pipeline: [
        { fetch: { url: `${API}/{{ args.season }}/{{ args.type == "drivers" ? "driverstandings" : "constructorstandings" }}.json`, query: { limit: 100 } } },
        { value: '{{ data.MRData.StandingsTable.StandingsLists[0][args.type == "drivers" ? "DriverStandings" : "ConstructorStandings"] ?? [] }}' },
        {
          map: {
            pos: '{{ int(item.position ?? item.positionText) }}',
            name: '{{ item.Driver ? item.Driver.givenName + " " + item.Driver.familyName : item.Constructor.name }}',
            team: '{{ item.Driver ? join(pluck(item.Constructors, "name"), "/") : item.Constructor.nationality }}',
            points: '{{ num(item.points) }}',
            wins: '{{ int(item.wins) }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
    results: {
      description: 'Results of one race',
      args: [
        { name: 'round', positional: true, default: 'last', help: 'Round number or "last"' },
        SEASON,
        { name: 'limit', type: 'int', default: 30, min: 1, help: 'Number of rows' },
      ],
      columns: ['pos', 'driver', 'team', 'grid', 'laps', 'time', 'points'],
      examples: ['5 --season 2024 --limit 3', '1 --season 1990 --limit 3'],
      pipeline: [
        { fetch: { url: `${API}/{{ args.season }}/{{ args.round }}/results.json`, query: { limit: 100 } } },
        { assert: { expr: 'len(data.MRData.RaceTable.Races) > 0', message: 'No results for round {{ args.round }} of {{ args.season }}' } },
        { set: { race: '{{ data.MRData.RaceTable.Races[0].raceName + " " + data.MRData.RaceTable.Races[0].season }}' } },
        { value: '{{ data.MRData.RaceTable.Races[0].Results }}' },
        {
          map: {
            pos: '{{ item.positionText }}',
            driver: '{{ item.Driver.givenName + " " + item.Driver.familyName }}',
            team: '{{ item.Constructor.name }}',
            grid: '{{ int(item.grid) }}',
            laps: '{{ int(item.laps) }}',
            time: '{{ item.Time?.time ?? item.status }}',
            points: '{{ num(item.points) }}',
            race: '{{ vars.race }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
    schedule: {
      description: 'Race calendar of a season',
      args: [SEASON],
      columns: ['round', 'race', 'circuit', 'country', 'date', 'time'],
      examples: ['--season 2024', '--season 1988'],
      pipeline: [
        { fetch: { url: `${API}/{{ args.season }}.json`, query: { limit: 100 } } },
        { select: 'MRData.RaceTable.Races' },
        {
          map: {
            round: '{{ int(item.round) }}',
            race: '{{ item.raceName }}',
            circuit: '{{ item.Circuit.circuitName }}',
            country: '{{ item.Circuit.Location.country }}',
            date: '{{ item.date }}',
            time: '{{ slice(item.time ?? "", 0, 5) }}',
          },
        },
      ],
    },
  },
};
