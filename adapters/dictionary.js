// English definitions from dictionaryapi.dev.

export default {
  site: 'dictionary',
  title: 'Dictionary',
  domain: 'dictionaryapi.dev',
  description: 'English word definitions, phonetics, examples and synonyms',
  commands: {
    define: {
      description: 'Definitions of a word',
      args: [
        { name: 'word', positional: true, required: true, help: 'Word to define' },
        { name: 'limit', type: 'int', default: 10, min: 1, help: 'Number of definitions' },
      ],
      columns: ['word', 'phonetic', 'part', 'definition', 'example'],
      examples: ['serendipity', 'ephemeral --limit 3'],
      pipeline: [
        { fetch: { url: 'https://api.dictionaryapi.dev/api/v2/entries/en/{{ url_encode(lower(args.word)) }}', okStatus: [404] } },
        { assert: { expr: 'type(data) == "array"', message: 'No definitions found for "{{ args.word }}"' } },
        { value: '{{ data.flatMap(e => e.meanings.flatMap(m => m.definitions.map(d => ({word: e.word, phonetic: e.phonetic ?? first(compact(pluck(e.phonetics, "text"))) ?? "", part: m.partOfSpeech, definition: d.definition, example: d.example ?? "", synonyms: join(slice([...d.synonyms, ...m.synonyms], 0, 5))})))) }}' },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
