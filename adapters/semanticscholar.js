// Semantic Scholar Academic Graph API (no key; the shared pool is rate-limited, so requests retry).

const FIELDS = 'title,year,authors,venue,citationCount,influentialCitationCount,externalIds,url,openAccessPdf,publicationDate,fieldsOfStudy';
const ROW = {
  title: '{{ item.title }}',
  year: '{{ item.year }}',
  authors: '{{ join(pluck(item.authors, "name").slice(0, 3)) + (len(item.authors) > 3 ? " et al." : "") }}',
  venue: '{{ item.venue ?? "" }}',
  citations: '{{ item.citationCount ?? 0 }}',
  influential: '{{ item.influentialCitationCount ?? 0 }}',
  doi: '{{ item.externalIds?.DOI ?? "" }}',
  arxiv: '{{ item.externalIds?.ArXiv ?? "" }}',
  pdf: '{{ item.openAccessPdf?.url ?? "" }}',
  url: '{{ item.url }}',
};

export default {
  site: 'semanticscholar',
  rateLimit: 1,
  title: 'Semantic Scholar',
  domain: 'semanticscholar.org',
  description: 'Search 200M+ papers with citation counts; look up papers by DOI, arXiv id or Semantic Scholar id',
  commands: {
    search: {
      description: 'Search papers by relevance',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'year', help: 'Year or range, e.g. 2020 or 2018-2022' },
        { name: 'field', help: 'Field of study, e.g. Computer Science, Medicine' },
        { name: 'open', type: 'bool', default: false, help: 'Only papers with a free PDF' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 100, help: 'Number of papers' },
      ],
      columns: ['title', 'year', 'authors', 'citations', 'venue', 'url'],
      examples: ['"attention is all you need" --limit 3', '"protein folding" --year 2020-2024 --open --limit 5'],
      pipeline: [
        { fetch: { url: 'https://api.semanticscholar.org/graph/v1/paper/search', query: { query: '{{ args.query }}', limit: '{{ args.limit }}', year: '{{ args.year }}', fieldsOfStudy: '{{ args.field }}', openAccessPdf: '{{ args.open ? "" : null }}', fields: FIELDS }, retries: 8 } },
        { select: 'data' },
        { map: ROW },
      ],
    },
    paper: {
      description: 'One paper by DOI, arXiv id, PubMed id, URL or Semantic Scholar id',
      args: [{ name: 'id', positional: true, required: true, help: 'e.g. 10.1038/nature14539, arXiv:1706.03762, PMID:19872477, or a paper id/URL' }],
      columns: ['title', 'year', 'authors', 'citations', 'venue', 'url'],
      examples: ['arXiv:1706.03762', '10.1038/nature14539'],
      pipeline: [
        {
          set: {
            id: '{{ test(args.id, "^10\\\\.\\\\d{4,}/") ? "DOI:" + args.id : test(args.id, "^\\\\d{4}\\\\.\\\\d{4,5}(v\\\\d+)?$") ? "arXiv:" + args.id : test(args.id, "arxiv\\\\.org/(abs|pdf)/") ? "arXiv:" + match(args.id, "(\\\\d{4}\\\\.\\\\d{4,5})", 1) : test(args.id, "semanticscholar\\\\.org/paper/") ? match(args.id, "([0-9a-f]{40})", 1) : args.id }}',
          },
        },
        { fetch: { url: 'https://api.semanticscholar.org/graph/v1/paper/{{ url_encode(vars.id) }}', query: { fields: `${FIELDS},abstract,tldr,referenceCount` }, retries: 8 } },
        { value: '{{ {...data} }}' },
        { map: { ...ROW, references: '{{ item.referenceCount ?? 0 }}', published: '{{ item.publicationDate ?? "" }}', fields: '{{ join(item.fieldsOfStudy ?? []) }}', tldr: '{{ item.tldr?.text ?? "" }}', abstract: '{{ item.abstract ?? "" }}' } },
        { value: '{{ data[0] }}' },
      ],
    },
  },
};
