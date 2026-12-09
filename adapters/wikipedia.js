// Wikipedia via the MediaWiki Action API and the REST v1 API.

const LANG = { name: 'lang', type: 'string', default: 'en', help: 'Language edition, e.g. en, de, fr' };

export default {
  site: 'wikipedia',
  title: 'Wikipedia',
  domain: 'wikipedia.org',
  description: 'Search, summaries, random articles and "on this day" from Wikipedia',
  commands: {
    search: {
      description: 'Full-text article search',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        LANG,
        { name: 'limit', type: 'int', default: 10, min: 1, max: 100, help: 'Number of results' },
      ],
      columns: ['rank', 'title', 'words', 'snippet', 'url'],
      examples: ['"alan turing" --limit 3', 'unix --lang de --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://{{ args.lang }}.wikipedia.org/w/api.php',
            query: { action: 'query', list: 'search', srsearch: '{{ args.query }}', srlimit: '{{ args.limit }}', format: 'json', utf8: 1 },
          },
        },
        { select: 'query.search' },
        {
          map: {
            rank: '{{ index + 1 }}',
            title: '{{ item.title }}',
            words: '{{ item.wordcount }}',
            snippet: '{{ item.snippet | strip_html | squish }}',
            url: '{{ "https://" + args.lang + ".wikipedia.org/wiki/" + url_encode(replace(item.title, " ", "_")) }}',
          },
        },
      ],
    },
    summary: {
      description: 'Lead summary of an article',
      args: [{ name: 'title', positional: true, required: true, help: 'Article title' }, LANG],
      examples: ['"Alan Turing"', 'Unix --lang fr'],
      pipeline: [
        { fetch: 'https://{{ args.lang }}.wikipedia.org/api/rest_v1/page/summary/{{ url_encode(replace(args.title, " ", "_")) }}?redirect=true' },
        {
          value: {
            title: '{{ data.title }}',
            description: '{{ data.description ?? "" }}',
            extract: '{{ data.extract }}',
            type: '{{ data.type }}',
            updated: '{{ date(data.timestamp, "date") }}',
            image: '{{ data.thumbnail?.source ?? null }}',
            url: '{{ data.content_urls?.desktop?.page }}',
          },
        },
      ],
    },
    random: {
      description: 'A random article summary',
      args: [LANG],
      examples: ['', '--lang es'],
      pipeline: [
        { fetch: { url: 'https://{{ args.lang }}.wikipedia.org/api/rest_v1/page/random/summary', cache: 0 } },
        {
          value: {
            title: '{{ data.title }}',
            description: '{{ data.description ?? "" }}',
            extract: '{{ data.extract }}',
            url: '{{ data.content_urls?.desktop?.page }}',
          },
        },
      ],
    },
    onthisday: {
      description: 'Historical events, births or deaths on a date',
      args: [
        { name: 'type', choices: ['selected', 'events', 'births', 'deaths', 'holidays'], default: 'selected', help: 'Kind of entries' },
        { name: 'date', type: 'string', help: 'MM-DD (default: today)' },
        LANG,
        { name: 'limit', type: 'int', default: 20, min: 1, help: 'Number of entries' },
      ],
      columns: ['year', 'text', 'url'],
      examples: ['--date 07-20 --limit 5', '--type births --date 12-25 --limit 5'],
      pipeline: [
        { set: { md: '{{ args.date ? replace(args.date, "/", "-") : slice(date(now(), "date"), 5) }}' } },
        { fetch: 'https://api.wikimedia.org/feed/v1/wikipedia/{{ args.lang }}/onthisday/{{ args.type }}/{{ replace(vars.md, "-", "/") }}' },
        { value: '{{ data[args.type] ?? [] }}' },
        {
          map: {
            year: '{{ item.year ?? "" }}',
            text: '{{ item.text | squish }}',
            url: '{{ item.pages?.[0]?.content_urls?.desktop?.page ?? "" }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
