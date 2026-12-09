// Lichess public API: users and leaderboards.

const PERFS = ['bullet', 'blitz', 'rapid', 'classical', 'ultraBullet', 'chess960', 'crazyhouse', 'antichess', 'atomic', 'horde', 'kingOfTheHill', 'racingKings', 'threeCheck'];

export default {
  site: 'lichess',
  title: 'Lichess',
  domain: 'lichess.org',
  description: 'Lichess players and leaderboards',
  commands: {
    user: {
      description: 'Profile and ratings of a player',
      args: [{ name: 'username', positional: true, required: true, help: 'Lichess username' }],
      columns: ['username', 'title', 'bullet', 'blitz', 'rapid', 'classical', 'games', 'created'],
      examples: ['DrNykterstein', 'penguingim1'],
      pipeline: [
        { fetch: { url: 'https://lichess.org/api/user/{{ url_encode(args.username) }}', headers: { accept: 'application/json' }, okStatus: [404] } },
        { assert: { expr: 'data && data.id', message: 'No Lichess user {{ args.username }}' } },
        {
          value: {
            username: '{{ data.username }}',
            title: '{{ data.title ?? "" }}',
            bullet: '{{ data.perfs?.bullet?.rating ?? "" }}',
            blitz: '{{ data.perfs?.blitz?.rating ?? "" }}',
            rapid: '{{ data.perfs?.rapid?.rating ?? "" }}',
            classical: '{{ data.perfs?.classical?.rating ?? "" }}',
            puzzle: '{{ data.perfs?.puzzle?.rating ?? "" }}',
            games: '{{ data.count?.all ?? 0 }}',
            wins: '{{ data.count?.win ?? 0 }}',
            losses: '{{ data.count?.loss ?? 0 }}',
            country: '{{ data.profile?.flag ?? data.profile?.country ?? "" }}',
            created: '{{ date(data.createdAt, "date") }}',
            seen: '{{ ago(data.seenAt) }}',
            disabled: '{{ !!data.disabled }}',
            url: '{{ data.url }}',
          },
        },
      ],
    },
    top: {
      description: 'Leaderboard for a variant / time control',
      args: [
        { name: 'perf', positional: true, choices: PERFS, default: 'blitz', help: 'Time control or variant' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 200, help: 'Number of players' },
      ],
      columns: ['rank', 'username', 'title', 'rating', 'progress'],
      examples: ['blitz --limit 3', 'chess960 --limit 3'],
      pipeline: [
        { fetch: { url: 'https://lichess.org/api/player/top/{{ args.limit }}/{{ args.perf }}', headers: { accept: 'application/vnd.lichess.v3+json' } } },
        { select: 'users' },
        {
          map: {
            rank: '{{ index + 1 }}',
            username: '{{ item.username }}',
            title: '{{ item.title ?? "" }}',
            rating: '{{ item.perfs[args.perf].rating }}',
            progress: '{{ item.perfs[args.perf].progress }}',
            url: 'https://lichess.org/@/{{ item.username }}',
          },
        },
      ],
    },
  },
};
