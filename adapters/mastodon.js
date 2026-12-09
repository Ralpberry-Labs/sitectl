// Mastodon (any instance) via its public REST API.

const INSTANCE = { name: 'instance', type: 'string', default: 'mastodon.social', help: 'Instance host' };
const LIMIT = { name: 'limit', type: 'int', default: 20, min: 1, max: 40, help: 'Number of posts' };
const status = {
  author: '{{ item.account.acct }}',
  text: '{{ item.content | strip_html | squish }}',
  boosts: '{{ item.reblogs_count }}',
  favs: '{{ item.favourites_count }}',
  replies: '{{ item.replies_count }}',
  age: '{{ item.created_at | ago }}',
  url: '{{ item.url ?? item.uri }}',
};
const COLUMNS = ['author', 'text', 'boosts', 'favs', 'replies', 'age', 'url'];

export default {
  site: 'mastodon',
  title: 'Mastodon',
  domain: 'joinmastodon.org',
  description: 'Trending posts, tags and user timelines on any Mastodon instance',
  commands: {
    trending: {
      description: 'Trending posts on an instance',
      args: [INSTANCE, LIMIT],
      columns: COLUMNS,
      examples: ['--limit 3', '--instance fosstodon.org --limit 3'],
      pipeline: [
        { fetch: { url: 'https://{{ args.instance }}/api/v1/trends/statuses', query: { limit: '{{ args.limit }}' } } },
        { map: status },
      ],
    },
    tags: {
      description: 'Trending hashtags on an instance',
      args: [INSTANCE, { name: 'limit', type: 'int', default: 10, min: 1, max: 20, help: 'Number of tags' }],
      columns: ['tag', 'uses_today', 'accounts_today', 'url'],
      examples: ['--limit 5'],
      pipeline: [
        { fetch: { url: 'https://{{ args.instance }}/api/v1/trends/tags', query: { limit: '{{ args.limit }}' } } },
        { map: { tag: '{{ "#" + item.name }}', uses_today: '{{ int(item.history[0].uses) }}', accounts_today: '{{ int(item.history[0].accounts) }}', url: '{{ item.url }}' } },
      ],
    },
    user: {
      description: 'Recent posts by a user (user@instance)',
      args: [
        { name: 'account', positional: true, required: true, help: 'Account as user@instance, e.g. Gargron@mastodon.social' },
        { name: 'replies', type: 'bool', default: false, help: 'Include replies' },
        LIMIT,
      ],
      columns: COLUMNS,
      examples: ['Gargron@mastodon.social --limit 3'],
      pipeline: [
        { set: { user: '{{ first(split(replace_re(args.account, "^@", ""), "@")) }}', host: '{{ split(replace_re(args.account, "^@", ""), "@")[1] ?? "mastodon.social" }}' } },
        { fetch: { url: 'https://{{ vars.host }}/api/v1/accounts/lookup', query: { acct: '{{ vars.user }}' } } },
        { fetch: { url: 'https://{{ vars.host }}/api/v1/accounts/{{ data.id }}/statuses', query: { limit: '{{ args.limit }}', exclude_replies: '{{ !args.replies }}', exclude_reblogs: 'true' } } },
        { map: status },
      ],
    },
    tag: {
      description: 'Latest public posts with a hashtag',
      args: [{ name: 'hashtag', positional: true, required: true, help: 'Hashtag, with or without #' }, INSTANCE, LIMIT],
      columns: COLUMNS,
      examples: ['rust --limit 3'],
      pipeline: [
        { fetch: { url: 'https://{{ args.instance }}/api/v1/timelines/tag/{{ url_encode(replace(args.hashtag, "#", "")) }}', query: { limit: '{{ args.limit }}' } } },
        { map: status },
      ],
    },
  },
};
