// Urban Dictionary definitions.

const row = {
  word: '{{ item.word }}',
  definition: '{{ replace_re(item.definition, "[\\\\[\\\\]]", "") | squish }}',
  example: '{{ replace_re(item.example, "[\\\\[\\\\]]", "") | squish }}',
  up: '{{ item.thumbs_up }}',
  down: '{{ item.thumbs_down }}',
  author: '{{ trim(item.author) }}',
  date: '{{ date(item.written_on, "date") }}',
  url: '{{ item.permalink }}',
};

export default {
  site: 'urban',
  title: 'Urban Dictionary',
  domain: 'urbandictionary.com',
  description: 'Slang definitions, ranked by votes',
  commands: {
    define: {
      description: 'Definitions of a word or phrase, most upvoted first',
      args: [
        { name: 'term', positional: true, required: true, help: 'Word or phrase' },
        { name: 'limit', type: 'int', default: 5, min: 1, max: 10, help: 'Number of definitions' },
      ],
      columns: ['word', 'definition', 'up', 'down'],
      examples: ['yeet --limit 3', '"touch grass" --limit 3'],
      pipeline: [
        { fetch: { url: 'https://api.urbandictionary.com/v0/define', query: { term: '{{ args.term }}' } } },
        { select: 'list' },
        { assert: { expr: 'len(data) > 0', message: 'No definitions for "{{ args.term }}"' } },
        { sort: '-thumbs_up' },
        { map: row },
        { limit: '{{ args.limit }}' },
      ],
    },
    random: {
      description: 'Random definitions',
      args: [{ name: 'limit', type: 'int', default: 5, min: 1, max: 10, help: 'Number of definitions' }],
      columns: ['word', 'definition', 'up'],
      examples: ['--limit 3'],
      pipeline: [
        { fetch: { url: 'https://api.urbandictionary.com/v0/random', cache: 0 } },
        { select: 'list' },
        { map: row },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
