// arXiv via the export.arxiv.org Atom API.

const COLUMNS = ['id', 'title', 'authors', 'category', 'published', 'url'];

const parseEntries = [
  {
    xml: {
      select: 'entry',
      fields: {
        id: 'id | match("abs/(.+)$", 1)',
        title: 'title | squish',
        authors: 'author name[] | join(", ")',
        category: 'arxiv\\:primary_category@term',
        published: 'published | date("date")',
        summary: 'summary | squish',
        url: 'id',
      },
    },
  },
];

export default {
  site: 'arxiv',
  title: 'arXiv',
  domain: 'arxiv.org',
  description: 'Search and browse arXiv preprints',
  commands: {
    search: {
      description: 'Search papers by title, abstract, author or all fields',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'category', type: 'string', help: 'Restrict to a category, e.g. cs.LG, math.CO' },
        { name: 'in', choices: ['all', 'title', 'abstract', 'author'], default: 'all', help: 'Field to search' },
        { name: 'order', choices: ['relevance', 'submitted', 'updated'], default: 'relevance', help: 'Ranking' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 200, help: 'Number of papers' },
      ],
      columns: COLUMNS,
      examples: ['"diffusion models" --limit 3', 'transformer --category cs.CL --order submitted --limit 3'],
      pipeline: [
        {
          set: {
            q: '{{ join(compact([{all: "all", title: "ti", abstract: "abs", author: "au"}[args.in] + ":" + json(args.query), args.category ? "cat:" + args.category : null]), " AND ") }}',
          },
        },
        {
          fetch: {
            url: 'https://export.arxiv.org/api/query',
            query: { search_query: '{{ vars.q }}', start: 0, max_results: '{{ args.limit }}', sortBy: '{{ args.order == "submitted" ? "submittedDate" : args.order == "updated" ? "lastUpdatedDate" : "relevance" }}', sortOrder: 'descending' },
            as: 'text',
            timeout: 60,
          },
        },
        ...parseEntries,
      ],
    },
    recent: {
      description: 'Newest submissions in a category',
      args: [
        { name: 'category', positional: true, required: true, help: 'Category, e.g. cs.AI, hep-th' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 200, help: 'Number of papers' },
      ],
      columns: COLUMNS,
      examples: ['cs.AI --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://export.arxiv.org/api/query',
            query: { search_query: 'cat:{{ args.category }}', start: 0, max_results: '{{ args.limit }}', sortBy: 'submittedDate', sortOrder: 'descending' },
            as: 'text',
            timeout: 60,
          },
        },
        ...parseEntries,
      ],
    },
  },
};
