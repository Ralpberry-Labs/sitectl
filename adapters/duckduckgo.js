// DuckDuckGo Instant Answers: the summary box (abstract, facts, related topics), no key needed.

const FETCH = { fetch: { url: 'https://api.duckduckgo.com/', query: { q: '{{ args.query }}', format: 'json', no_html: 1, skip_disambig: '{{ args.disambig ? 0 : 1 }}', t: 'sitectl' }, as: 'json' } };
const QUERY = { name: 'query', positional: true, required: true, help: 'A topic, e.g. "rust programming language"' };

export default {
  site: 'duckduckgo',
  title: 'DuckDuckGo',
  domain: 'duckduckgo.com',
  description: 'Instant answers: topic summaries, quick facts and related topics',
  commands: {
    answer: {
      description: 'Instant answer for a topic (summary, source and key facts)',
      args: [QUERY, { name: 'disambig', type: 'bool', default: false, help: 'Allow a disambiguation page instead of the best match' }],
      columns: ['heading', 'abstract', 'source', 'url'],
      examples: ['"rust programming language"', '"alan turing"'],
      pipeline: [
        FETCH,
        { assert: { expr: 'data.Heading || data.Answer || data.Definition', message: 'DuckDuckGo has no instant answer for "{{ args.query }}"' } },
        {
          value: {
            heading: '{{ data.Heading }}',
            type: '{{ {A: "article", D: "disambiguation", C: "category", N: "name", E: "exclusive"}[data.Type] ?? data.Type }}',
            abstract: '{{ data.AbstractText || data.Definition || data.Answer }}',
            source: '{{ data.AbstractSource || data.DefinitionSource }}',
            url: '{{ data.AbstractURL || data.DefinitionURL }}',
            image: '{{ data.Image ? url_join("https://duckduckgo.com", data.Image) : "" }}',
            facts: '{{ join((data.Infobox?.content ?? []).filter(f => f.data_type == "string").map(f => f.label + ": " + f.value), "; ") }}',
            website: '{{ get(first((data.Results ?? []).filter(r => r.FirstURL)), "FirstURL") ?? "" }}',
          },
        },
      ],
    },
    related: {
      description: 'Related topics for a query (also lists the meanings of ambiguous words)',
      args: [QUERY, { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of topics' }],
      columns: ['topic', 'group', 'text', 'url'],
      examples: ['python --limit 5', 'mercury --limit 8'],
      pipeline: [
        { ...FETCH, fetch: { ...FETCH.fetch, query: { ...FETCH.fetch.query, skip_disambig: 0 } } },
        { value: '{{ data.RelatedTopics.flatMap(t => t.Topics ? t.Topics.map(x => ({...x, group: t.Name})) : [{...t, group: ""}]) }}' },
        { filter: 'item.FirstURL' },
        {
          map: {
            topic: '{{ decode_entities(match(item.Result, ">([^<]+)</a>", 1) ?? item.Text) }}',
            group: '{{ item.group }}',
            text: '{{ trim(replace_re(trim(starts_with(item.Text, match(item.Result, ">([^<]+)</a>", 1) ?? "<none>") ? slice(item.Text, len(match(item.Result, ">([^<]+)</a>", 1))) : item.Text), "^-", "")) }}',
            url: '{{ item.FirstURL }}',
          },
        },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
