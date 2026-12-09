// Chess.com public data API: player profiles, ratings and recent games.

export default {
  site: 'chess',
  title: 'Chess.com',
  domain: 'chess.com',
  description: 'Chess.com player profiles, ratings and recent games',
  commands: {
    player: {
      description: 'Profile and ratings of a player',
      args: [{ name: 'username', positional: true, required: true, help: 'Chess.com username' }],
      columns: ['username', 'name', 'title', 'country', 'rapid', 'blitz', 'bullet', 'daily', 'followers'],
      examples: ['hikaru', 'magnuscarlsen'],
      run: async (args, { request }) => {
        const u = encodeURIComponent(String(args.username).toLowerCase());
        const [p, s] = await Promise.all([
          request({ url: `https://api.chess.com/pub/player/${u}` }),
          request({ url: `https://api.chess.com/pub/player/${u}/stats` }),
        ]);
        const pr = p.body, st = s.body ?? {};
        const r = (k) => st[k]?.last?.rating ?? null;
        const rec = (k) => (st[k]?.record ? `${st[k].record.win}/${st[k].record.loss}/${st[k].record.draw}` : null);
        return {
          username: pr.username,
          name: pr.name ?? '',
          title: pr.title ?? '',
          country: pr.country?.split('/').pop() ?? '',
          rapid: r('chess_rapid'),
          blitz: r('chess_blitz'),
          bullet: r('chess_bullet'),
          daily: r('chess_daily'),
          best_blitz: st.chess_blitz?.best?.rating ?? null,
          blitz_record: rec('chess_blitz'),
          puzzle_rush: st.puzzle_rush?.best?.score ?? null,
          followers: pr.followers,
          joined: new Date(pr.joined * 1000).toISOString().slice(0, 10),
          last_online: new Date(pr.last_online * 1000).toISOString().slice(0, 10),
          url: pr.url,
        };
      },
    },
    games: {
      description: "A player's most recent games",
      args: [
        { name: 'username', positional: true, required: true, help: 'Chess.com username' },
        { name: 'month', type: 'string', help: 'YYYY/MM (default: latest month with games)' },
        { name: 'limit', type: 'int', default: 20, min: 1, help: 'Number of games' },
      ],
      columns: ['date', 'time_class', 'white', 'white_rating', 'black', 'black_rating', 'result', 'url'],
      examples: ['hikaru --month 2024/01 --limit 3'],
      pipeline: [
        { set: { user: '{{ lower(args.username) | url_encode }}' } },
        { fetch: 'https://api.chess.com/pub/player/{{ vars.user }}/games/archives' },
        { set: { archive: '{{ args.month ? "https://api.chess.com/pub/player/" + vars.user + "/games/" + args.month : last(data.archives) }}' } },
        { assert: { expr: 'vars.archive', message: '{{ args.username }} has no games' } },
        { fetch: '{{ vars.archive }}' },
        { select: 'games' },
        { reverse: null },
        {
          map: {
            date: '{{ date(item.end_time, "date") }}',
            time_class: '{{ item.time_class }}',
            white: '{{ item.white.username }}',
            white_rating: '{{ item.white.rating }}',
            black: '{{ item.black.username }}',
            black_rating: '{{ item.black.rating }}',
            result: '{{ item.white.result == "win" ? "1-0" : item.black.result == "win" ? "0-1" : "½-½" }}',
            url: '{{ item.url }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
