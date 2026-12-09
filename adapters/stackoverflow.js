// Stack Overflow via the Stack Exchange API (anonymous quota: 300 requests/day per IP).

const ROW = {
  rank: '{{ index + 1 }}',
  id: '{{ item.question_id }}',
  title: '{{ decode_entities(item.title) }}',
  score: '{{ item.score }}',
  answers: '{{ item.answer_count }}',
  answered: '{{ item.is_answered }}',
  views: '{{ item.view_count }}',
  tags: '{{ join(item.tags, ", ") }}',
  age: '{{ item.creation_date | ago }}',
  url: '{{ item.link }}',
};
const COLUMNS = ['rank', 'id', 'title', 'score', 'answers', 'views', 'tags', 'age', 'url'];

export default {
  site: 'stackoverflow',
  title: 'Stack Overflow',
  domain: 'stackoverflow.com',
  description: 'Search and browse questions on Stack Overflow',
  commands: {
    search: {
      description: 'Search questions',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'tagged', type: 'string', help: 'Semicolon-separated tags, e.g. python;pandas' },
        { name: 'order', choices: ['relevance', 'votes', 'activity', 'creation'], default: 'relevance', help: 'Ranking' },
        { name: 'answered', type: 'bool', default: false, help: 'Only questions with an accepted-looking answer' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of questions' },
      ],
      columns: COLUMNS,
      examples: ['"merge dataframes" --tagged pandas --limit 5', '"async await" --order votes --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://api.stackexchange.com/2.3/search/advanced',
            query: { site: 'stackoverflow', q: '{{ args.query }}', tagged: '{{ args.tagged }}', sort: '{{ args.order }}', order: 'desc', accepted: '{{ args.answered ? "True" : "" }}', pagesize: '{{ args.limit }}' },
          },
        },
        { select: 'items' },
        { map: ROW },
      ],
    },
    hot: {
      description: 'Hot questions right now',
      args: [
        { name: 'tagged', type: 'string', help: 'Semicolon-separated tags' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of questions' },
      ],
      columns: COLUMNS,
      examples: ['--limit 5', '--tagged rust --limit 3'],
      pipeline: [
        { fetch: { url: 'https://api.stackexchange.com/2.3/questions', query: { site: 'stackoverflow', sort: 'hot', order: 'desc', tagged: '{{ args.tagged }}', pagesize: '{{ args.limit }}' } } },
        { select: 'items' },
        { map: ROW },
      ],
    },
  },
};
