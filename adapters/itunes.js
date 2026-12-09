// Apple's iTunes Search API: songs, albums, podcasts, apps, movies, books.

export default {
  site: 'itunes',
  title: 'Apple iTunes / App Store',
  domain: 'apple.com',
  description: 'Search Apple Music, Podcasts, the App Store, movies and books',
  commands: {
    search: {
      description: 'Search the iTunes catalogue',
      args: [
        { name: 'term', positional: true, required: true, help: 'Search text' },
        { name: 'media', choices: ['music', 'album', 'podcast', 'software', 'movie', 'ebook', 'audiobook', 'tvShow', 'all'], default: 'music', help: 'What to search (album = albums only)' },
        { name: 'country', type: 'string', default: 'US', help: 'Store country code' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 200, help: 'Number of results' },
      ],
      columns: ['name', 'artist', 'kind', 'collection', 'genre', 'price', 'released', 'url'],
      examples: ['"bohemian rhapsody" --limit 3', '"lex fridman" --media podcast --limit 3', 'notion --media software --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://itunes.apple.com/search',
            query: {
              term: '{{ args.term }}',
              media: '{{ args.media == "album" ? "music" : args.media }}',
              entity: '{{ args.media == "album" ? "album" : "" }}',
              country: '{{ args.country }}',
              limit: '{{ args.limit }}',
            },
            as: 'json',
          },
        },
        { select: 'results' },
        {
          map: {
            name: '{{ item.trackName ?? item.collectionName }}',
            artist: '{{ item.artistName ?? item.sellerName ?? "" }}',
            kind: '{{ item.kind ?? item.wrapperType ?? item.collectionType ?? "" }}',
            collection: '{{ item.trackName ? (item.collectionName ?? "") : "" }}',
            genre: '{{ item.primaryGenreName ?? "" }}',
            price: '{{ (item.trackPrice ?? item.collectionPrice ?? item.price) === 0 ? "free" : (item.formattedPrice ?? item.trackPrice ?? item.collectionPrice ?? item.price ?? "") }}',
            released: '{{ date(item.releaseDate, "date") }}',
            url: '{{ item.trackViewUrl ?? item.collectionViewUrl ?? "" }}',
          },
        },
      ],
    },
    app: {
      description: 'App Store details for an app id (the number in apps.apple.com/.../id<NUMBER>)',
      args: [
        { name: 'id', positional: true, required: true, help: 'App id or App Store URL' },
        { name: 'country', type: 'string', default: 'US', help: 'Store country code' },
      ],
      columns: ['name', 'seller', 'version', 'rating', 'ratings', 'price', 'size', 'updated'],
      examples: ['284882215', '1232780281 --country GB'],
      pipeline: [
        { fetch: { url: 'https://itunes.apple.com/lookup', query: { id: '{{ match(args.id, "(\\\\d{6,})", 1) ?? args.id }}', country: '{{ args.country }}' }, as: 'json' } },
        { assert: { expr: 'data.resultCount > 0', message: 'No app with id {{ args.id }}' } },
        {
          value: {
            name: '{{ data.results[0].trackName }}',
            seller: '{{ data.results[0].sellerName }}',
            version: '{{ data.results[0].version }}',
            rating: '{{ round(data.results[0].averageUserRating, 2) }}',
            ratings: '{{ data.results[0].userRatingCount }}',
            price: '{{ data.results[0].formattedPrice }}',
            size: '{{ bytes(data.results[0].fileSizeBytes) }}',
            genre: '{{ data.results[0].primaryGenreName }}',
            age_rating: '{{ data.results[0].contentAdvisoryRating }}',
            released: '{{ date(data.results[0].releaseDate, "date") }}',
            updated: '{{ date(data.results[0].currentVersionReleaseDate, "date") }}',
            min_os: '{{ data.results[0].minimumOsVersion }}',
            description: '{{ truncate(squish(data.results[0].description), 400) }}',
            url: '{{ data.results[0].trackViewUrl }}',
          },
        },
      ],
    },
  },
};
