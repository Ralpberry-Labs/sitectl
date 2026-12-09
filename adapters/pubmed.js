// PubMed via NCBI E-utilities (esearch for ids, esummary for metadata).

export default {
  site: 'pubmed',
  title: 'PubMed',
  domain: 'pubmed.ncbi.nlm.nih.gov',
  description: 'Search 36M+ biomedical citations',
  commands: {
    search: {
      description: 'Search articles (PubMed query syntax works, e.g. crispr[ti] AND 2023[dp])',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search terms' },
        { name: 'order', choices: ['relevance', 'date'], default: 'relevance', help: 'Ranking' },
        { name: 'years', help: 'Publication years, e.g. 2020 or 2018:2022' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 200, help: 'Number of articles' },
      ],
      columns: ['pmid', 'title', 'authors', 'journal', 'date', 'url'],
      examples: ['crispr --limit 5', '"long covid" --order date --years 2023:2024 --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi',
            query: { db: 'pubmed', term: '{{ args.query + (args.years ? " AND (" + args.years + "[dp])" : "") }}', retmode: 'json', retmax: '{{ args.limit }}', sort: '{{ args.order == "date" ? "pub_date" : "relevance" }}' },
            retries: 4,
          },
        },
        { select: 'esearchresult.idlist' },
        { assert: { expr: 'len(data) > 0', message: 'No PubMed results for "{{ args.query }}"' } },
        { set: { ids: '{{ join(data, ",") }}' } },
        { fetch: { url: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi', query: { db: 'pubmed', id: '{{ vars.ids }}', retmode: 'json' }, retries: 4 } },
        { value: '{{ data.result.uids.map(id => data.result[id]) }}' },
        {
          map: {
            pmid: '{{ item.uid }}',
            title: '{{ decode_entities(item.title) }}',
            authors: '{{ join(pluck(item.authors, "name").slice(0, 3)) + (len(item.authors) > 3 ? " et al." : "") }}',
            journal: '{{ item.source }}',
            date: '{{ item.pubdate }}',
            doi: '{{ get(first((item.articleids ?? []).filter(a => a.idtype == "doi")), "value") ?? "" }}',
            pmc: '{{ get(first((item.articleids ?? []).filter(a => a.idtype == "pmc")), "value") ?? "" }}',
            type: '{{ join(item.pubtype ?? []) }}',
            url: '{{ "https://pubmed.ncbi.nlm.nih.gov/" + item.uid + "/" }}',
          },
        },
      ],
    },
  },
};
