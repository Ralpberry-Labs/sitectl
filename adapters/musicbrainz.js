// Artists and their albums from the open MusicBrainz database.
// MusicBrainz asks for an identifying User-Agent (sitectl sends one) and ~1 request/second.

export default {
  site: 'musicbrainz',
  title: 'MusicBrainz',
  domain: 'musicbrainz.org',
  description: 'Open music encyclopedia: artists and their discographies',
  commands: {
    artist: {
      description: 'Search artists',
      args: [
        { name: 'query', positional: true, required: true, help: 'Artist name' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 100, help: 'Number of artists' },
      ],
      columns: ['name', 'type', 'country', 'active', 'disambiguation', 'score', 'id'],
      examples: ['radiohead --limit 3', '"daft punk" --limit 3'],
      pipeline: [
        { fetch: { url: 'https://musicbrainz.org/ws/2/artist', query: { query: '{{ args.query }}', fmt: 'json', limit: '{{ args.limit }}' }, retries: 4 } },
        { select: 'artists' },
        {
          map: {
            name: '{{ item.name }}',
            type: '{{ item.type ?? "" }}',
            country: '{{ item.country ?? item.area?.name ?? "" }}',
            active: '{{ slice(item["life-span"]?.begin ?? "", 0, 4) + (item["life-span"]?.ended ? "–" + slice(item["life-span"]?.end ?? "", 0, 4) : (item["life-span"]?.begin ? "–" : "")) }}',
            disambiguation: '{{ item.disambiguation ?? "" }}',
            score: '{{ item.score }}',
            id: '{{ item.id }}',
          },
        },
      ],
    },
    releases: {
      description: "An artist's albums, EPs and singles, oldest first",
      args: [
        { name: 'artist', positional: true, required: true, help: 'Artist name or MusicBrainz id' },
        { name: 'type', choices: ['album', 'ep', 'single', 'all'], default: 'album', help: 'Release type' },
        { name: 'extras', type: 'bool', default: false, help: 'Include live albums, compilations, remixes and other secondary releases' },
        { name: 'limit', type: 'int', default: 50, min: 1, max: 100, help: 'Number of releases' },
      ],
      columns: ['year', 'title', 'type', 'secondary', 'id'],
      examples: ['radiohead --limit 3', '"daft punk" --type all --extras --limit 5'],
      pipeline: [
        { set: { mbid: '{{ test(args.artist, "^[0-9a-f-]{36}$") ? args.artist : null }}' } },
        { fetch: { url: 'https://musicbrainz.org/ws/2/artist', query: { query: '{{ vars.mbid ? "arid:" + vars.mbid : args.artist }}', fmt: 'json', limit: 1 }, retries: 4 } },
        { assert: { expr: 'len(data.artists) > 0', message: 'No artist matches "{{ args.artist }}"' } },
        { set: { mbid: '{{ data.artists[0].id }}' } },
        { fetch: { url: 'https://musicbrainz.org/ws/2/release-group', query: { artist: '{{ vars.mbid }}', type: '{{ args.type == "all" ? "" : args.type }}', fmt: 'json', limit: 100 }, retries: 4 } },
        { select: 'release-groups' },
        { filter: 'args.extras || len(item["secondary-types"]) == 0' },
        {
          map: {
            year: '{{ slice(item["first-release-date"] ?? "", 0, 4) }}',
            title: '{{ item.title }}',
            type: '{{ item["primary-type"] ?? "" }}',
            secondary: '{{ join(item["secondary-types"]) }}',
            id: '{{ item.id }}',
          },
        },
        { sort: ['year', 'title'] },
        { value: '{{ [...data.filter(r => r.year), ...data.filter(r => !r.year)] }}' },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
