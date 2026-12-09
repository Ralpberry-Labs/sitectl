// Bluesky via the public AppView XRPC API (no login).

const API = 'https://api.bsky.app/xrpc';

const postRow = {
  author: '{{ item.author.handle }}',
  text: '{{ item.record.text | squish }}',
  likes: '{{ item.likeCount ?? 0 }}',
  reposts: '{{ item.repostCount ?? 0 }}',
  replies: '{{ item.replyCount ?? 0 }}',
  age: '{{ item.record.createdAt | ago }}',
  url: '{{ "https://bsky.app/profile/" + item.author.handle + "/post/" + last(split(item.uri, "/")) }}',
};
const POST_COLUMNS = ['author', 'text', 'likes', 'reposts', 'replies', 'age', 'url'];
const handle = (help) => ({ name: 'handle', positional: true, required: true, help });

export default {
  site: 'bluesky',
  title: 'Bluesky',
  domain: 'bsky.app',
  description: 'Profiles, posts and search on Bluesky',
  commands: {
    profile: {
      description: 'A user profile',
      args: [handle('Handle, e.g. bsky.app or jay.bsky.team')],
      examples: ['bsky.app'],
      pipeline: [
        { fetch: { url: `${API}/app.bsky.actor.getProfile`, query: { actor: '{{ replace(args.handle, "@", "") }}' } } },
        {
          value: {
            handle: '{{ data.handle }}',
            name: '{{ data.displayName ?? "" }}',
            followers: '{{ data.followersCount }}',
            following: '{{ data.followsCount }}',
            posts: '{{ data.postsCount }}',
            joined: '{{ date(data.createdAt, "date") }}',
            bio: '{{ squish(data.description) }}',
            did: '{{ data.did }}',
            url: '{{ "https://bsky.app/profile/" + data.handle }}',
          },
        },
      ],
    },
    posts: {
      description: "A user's recent posts",
      args: [
        handle('Handle'),
        { name: 'replies', type: 'bool', default: false, help: 'Include replies' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of posts' },
      ],
      columns: POST_COLUMNS,
      examples: ['bsky.app --limit 3'],
      pipeline: [
        { fetch: { url: `${API}/app.bsky.feed.getAuthorFeed`, query: { actor: '{{ replace(args.handle, "@", "") }}', limit: '{{ min(args.limit * 2, 100) }}', filter: '{{ args.replies ? "posts_with_replies" : "posts_no_replies" }}' } } },
        { select: 'feed' },
        // Reposts carry a "reason"; keep only the user's own posts.
        { filter: '!item.reason' },
        { select: '*.post' },
        { limit: '{{ args.limit }}' },
        { map: postRow },
      ],
    },
    search: {
      description: 'Search posts',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text (supports from:handle, #tag)' },
        { name: 'order', choices: ['top', 'latest'], default: 'top', help: 'Ranking' },
        { name: 'limit', type: 'int', default: 25, min: 1, max: 100, help: 'Number of posts' },
      ],
      columns: POST_COLUMNS,
      examples: ['"rust lang" --limit 3', 'bluesky --order latest --limit 3'],
      pipeline: [
        { fetch: { url: `${API}/app.bsky.feed.searchPosts`, query: { q: '{{ args.query }}', sort: '{{ args.order }}', limit: '{{ args.limit }}' } } },
        { select: 'posts' },
        { map: postRow },
      ],
    },
    users: {
      description: 'Search users by name or handle',
      args: [
        { name: 'query', positional: true, required: true, help: 'Name or handle text' },
        { name: 'limit', type: 'int', default: 25, min: 1, max: 100, help: 'Number of users' },
      ],
      columns: ['handle', 'name', 'bio', 'url'],
      examples: ['science --limit 3'],
      pipeline: [
        { fetch: { url: `${API}/app.bsky.actor.searchActors`, query: { q: '{{ args.query }}', limit: '{{ args.limit }}' } } },
        { select: 'actors' },
        { map: { handle: '{{ item.handle }}', name: '{{ item.displayName ?? "" }}', bio: '{{ truncate(squish(item.description), 120) }}', url: '{{ "https://bsky.app/profile/" + item.handle }}' } },
      ],
    },
  },
};
