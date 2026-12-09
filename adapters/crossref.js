// Crossref: metadata for 150M+ DOIs (journal articles, books, conference papers).

const dateOf = (p) => `{{ join((${p}?.["date-parts"]?.[0] ?? []).map(n => pad(str(n), 2, "0")), "-") }}`;
const ROW = {
  title: '{{ squish(strip_html(first(item.title) ?? "")) }}',
  authors: '{{ join((item.author ?? []).slice(0, 3).map(a => trim((a.given ?? "") + " " + (a.family ?? a.name ?? "")))) + (len(item.author) > 3 ? " et al." : "") }}',
  year: '{{ int(first(item.published?.["date-parts"]?.[0] ?? item.issued?.["date-parts"]?.[0] ?? [])) }}',
  journal: '{{ first(item["container-title"]) ?? "" }}',
  type: '{{ item.type }}',
  citations: '{{ item["is-referenced-by-count"] ?? 0 }}',
  doi: '{{ item.DOI }}',
  url: '{{ "https://doi.org/" + item.DOI }}',
};

export default {
  site: 'crossref',
  title: 'Crossref',
  domain: 'crossref.org',
  description: 'Look up DOIs and search scholarly works',
  commands: {
    doi: {
      description: 'Metadata for a DOI',
      args: [{ name: 'doi', positional: true, required: true, help: 'DOI or doi.org URL, e.g. 10.1038/nature14539' }],
      columns: ['title', 'authors', 'year', 'journal', 'citations', 'url'],
      examples: ['10.1038/nature14539', 'https://doi.org/10.1145/3065386'],
      pipeline: [
        { set: { doi: '{{ replace_re(trim(args.doi), "^(https?://(dx\\\\.)?doi\\\\.org/|doi:)", "", "i") }}' } },
        { fetch: { url: 'https://api.crossref.org/works/{{ vars.doi }}', ua: 'default' } },
        { value: '{{ [data.message] }}' },
        { map: { ...ROW, published: dateOf('item.published'), publisher: '{{ item.publisher }}', volume: '{{ item.volume ?? "" }}', issue: '{{ item.issue ?? "" }}', pages: '{{ item.page ?? "" }}', issn: '{{ join(item.ISSN ?? []) }}', references: '{{ item["references-count"] ?? 0 }}', abstract: '{{ strip_html(item.abstract ?? "") }}' } },
        { value: '{{ data[0] }}' },
      ],
    },
    search: {
      description: 'Search works by bibliographic text',
      args: [
        { name: 'query', positional: true, required: true, help: 'Title, authors, keywords...' },
        { name: 'author', help: 'Author name' },
        { name: 'type', help: 'journal-article, book-chapter, proceedings-article...' },
        { name: 'from', help: 'Published on or after (YYYY or YYYY-MM-DD)' },
        { name: 'order', choices: ['relevance', 'cited', 'newest'], default: 'relevance', help: 'Ranking' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 1000, help: 'Number of works' },
      ],
      columns: ['title', 'authors', 'year', 'journal', 'citations', 'url'],
      examples: ['"deep learning" --order cited --limit 5', 'crispr --type journal-article --from 2020 --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://api.crossref.org/works',
            query: {
              'query.bibliographic': '{{ args.query }}',
              'query.author': '{{ args.author }}',
              filter: '{{ join(compact([args.type ? "type:" + args.type : null, args.from ? "from-pub-date:" + args.from : null]), ",") }}',
              sort: '{{ {relevance: "relevance", cited: "is-referenced-by-count", newest: "published"}[args.order] }}',
              order: 'desc',
              rows: '{{ args.limit }}',
              select: 'DOI,title,author,published,issued,container-title,is-referenced-by-count,type',
            },
          },
        },
        { select: 'message.items' },
        { map: ROW },
      ],
    },
  },
};
