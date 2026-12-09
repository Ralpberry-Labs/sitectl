// Hugging Face Hub: models, datasets, spaces and daily papers (public API, no token needed).

const ORDER = { name: 'order', choices: ['downloads', 'likes', 'trending', 'updated', 'created'], default: 'downloads', help: 'Ranking' };
const SORT_KEY = '{{ {downloads: "downloads", likes: "likes", trending: "trendingScore", updated: "lastModified", created: "createdAt"}[args.order] }}';
const LIMIT = { name: 'limit', type: 'int', default: 20, min: 1, max: 1000, help: 'Number of results' };
const SEARCH = { name: 'query', positional: true, help: 'Search text (optional)' };

export default {
  site: 'huggingface',
  title: 'Hugging Face',
  domain: 'huggingface.co',
  description: 'Models, datasets, spaces and daily papers on the Hugging Face Hub',
  commands: {
    models: {
      description: 'Search models',
      args: [SEARCH, ORDER, { name: 'task', help: 'Pipeline tag, e.g. text-generation, text-to-image' }, { name: 'author', help: 'Owner, e.g. meta-llama' }, { name: 'library', help: 'e.g. transformers, diffusers, gguf' }, LIMIT],
      columns: ['id', 'task', 'downloads', 'likes', 'updated', 'url'],
      examples: ['llama --limit 5', '--task text-to-image --order trending --limit 5', '--author Qwen --order likes --limit 3'],
      pipeline: [
        { fetch: { url: 'https://huggingface.co/api/models', query: { search: '{{ args.query }}', sort: SORT_KEY, direction: -1, limit: '{{ args.limit }}', pipeline_tag: '{{ args.task }}', author: '{{ args.author }}', library: '{{ args.library }}', 'expand[]': ['downloads', 'likes', 'pipeline_tag', 'lastModified', 'library_name'] } } },
        {
          map: {
            id: '{{ item.id }}',
            task: '{{ item.pipeline_tag ?? "" }}',
            library: '{{ item.library_name ?? "" }}',
            downloads: '{{ item.downloads ?? 0 }}',
            likes: '{{ item.likes ?? 0 }}',
            updated: '{{ item.lastModified | ago }}',
            url: '{{ "https://huggingface.co/" + item.id }}',
          },
        },
      ],
    },
    model: {
      description: 'Details for one model',
      args: [{ name: 'id', positional: true, required: true, help: 'Model id, e.g. openai-community/gpt2, or a huggingface.co URL' }],
      columns: ['id', 'task', 'library', 'downloads', 'likes', 'license', 'parameters'],
      examples: ['openai-community/gpt2', 'https://huggingface.co/google-bert/bert-base-uncased'],
      pipeline: [
        { set: { id: '{{ replace_re(args.id, "^https?://huggingface\\\\.co/", "") | replace_re("/(tree|blob)/.*$", "") }}' } },
        { fetch: 'https://huggingface.co/api/models/{{ vars.id }}' },
        {
          value: {
            id: '{{ data.id }}',
            author: '{{ data.author }}',
            task: '{{ data.pipeline_tag ?? "" }}',
            library: '{{ data.library_name ?? "" }}',
            downloads: '{{ data.downloads }}',
            likes: '{{ data.likes }}',
            license: '{{ data.cardData?.license ?? first(data.tags.filter(t => starts_with(t, "license:")).map(t => slice(t, 8))) ?? "" }}',
            parameters: '{{ data.safetensors?.total ? compact_num(data.safetensors.total) : "" }}',
            gated: '{{ data.gated ?? false }}',
            base_model: '{{ data.cardData?.base_model ?? "" }}',
            languages: '{{ join(data.cardData?.language ?? []) }}',
            files: '{{ len(data.siblings) }}',
            created: '{{ date(data.createdAt, "date") }}',
            updated: '{{ date(data.lastModified, "date") }}',
            url: '{{ "https://huggingface.co/" + data.id }}',
          },
        },
      ],
    },
    datasets: {
      description: 'Search datasets',
      args: [SEARCH, ORDER, { name: 'author', help: 'Owner' }, LIMIT],
      columns: ['id', 'downloads', 'likes', 'updated', 'url'],
      examples: ['wiki --limit 5', '--order trending --limit 5'],
      pipeline: [
        { fetch: { url: 'https://huggingface.co/api/datasets', query: { search: '{{ args.query }}', sort: SORT_KEY, direction: -1, limit: '{{ args.limit }}', author: '{{ args.author }}' } } },
        { map: { id: '{{ item.id }}', downloads: '{{ item.downloads ?? 0 }}', likes: '{{ item.likes ?? 0 }}', updated: '{{ item.lastModified | ago }}', description: '{{ squish(item.description) | truncate(100) }}', url: '{{ "https://huggingface.co/datasets/" + item.id }}' } },
      ],
    },
    spaces: {
      description: 'Search Spaces (hosted demos/apps)',
      args: [SEARCH, { ...ORDER, choices: ['likes', 'trending', 'updated', 'created'], default: 'likes' }, LIMIT],
      columns: ['id', 'sdk', 'likes', 'created', 'url'],
      examples: ['chat --limit 5', '--order trending --limit 5'],
      pipeline: [
        { fetch: { url: 'https://huggingface.co/api/spaces', query: { search: '{{ args.query }}', sort: SORT_KEY, direction: -1, limit: '{{ args.limit }}' } } },
        { map: { id: '{{ item.id }}', sdk: '{{ item.sdk ?? "" }}', likes: '{{ item.likes ?? 0 }}', created: '{{ item.createdAt | ago }}', url: '{{ "https://huggingface.co/spaces/" + item.id }}' } },
      ],
    },
    papers: {
      description: 'Daily papers curated on Hugging Face',
      args: [{ name: 'date', help: 'Day as YYYY-MM-DD (default: latest)' }, LIMIT],
      columns: ['title', 'upvotes', 'comments', 'published', 'arxiv', 'url'],
      examples: ['--limit 5', '--date 2026-12-01 --limit 3'],
      pipeline: [
        { fetch: { url: 'https://huggingface.co/api/daily_papers', query: { date: '{{ args.date }}', limit: '{{ max(args.limit, 50) }}' } } },
        { sort: '-paper.upvotes' },
        { limit: '{{ args.limit }}' },
        {
          map: {
            title: '{{ squish(item.paper.title) }}',
            upvotes: '{{ item.paper.upvotes ?? 0 }}',
            comments: '{{ item.numComments ?? 0 }}',
            published: '{{ date(item.paper.publishedAt, "date") }}',
            authors: '{{ join(pluck(item.paper.authors, "name").slice(0, 4)) + (len(item.paper.authors) > 4 ? " et al." : "") }}',
            github: '{{ item.paper.githubRepo ?? "" }}',
            arxiv: '{{ "https://arxiv.org/abs/" + item.paper.id }}',
            url: '{{ "https://huggingface.co/papers/" + item.paper.id }}',
          },
        },
      ],
    },
  },
};
