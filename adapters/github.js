// GitHub via the public REST API (api.github.com) plus a scrape of github.com/trending.

const LIMIT = (d = 20) => ({ name: 'limit', type: 'int', default: d, min: 1, max: 100, help: 'Number of rows' });
const REPO = { name: 'repo', positional: true, required: true, help: 'owner/name or a github.com URL' };
// Accept "owner/name", "https://github.com/owner/name(.git)/..." alike.
const SLUG = '{{ match(args.repo, "^(?:https?://github\\\\.com/)?([\\\\w.-]+/[\\\\w.-]+?)(?:\\\\.git)?(?:/.*)?$", 1) ?? args.repo }}';
const API = 'https://api.github.com';
const HEADERS = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };

export default {
  site: 'github',
  title: 'GitHub',
  domain: 'github.com',
  description: 'Repositories, issues, releases, users and trending on GitHub (public API, no token)',
  commands: {
    repo: {
      description: 'Repository overview',
      args: [REPO],
      examples: ['nodejs/node'],
      pipeline: [
        { fetch: { url: `${API}/repos/${SLUG}`, headers: HEADERS } },
        {
          value: {
            name: '{{ data.full_name }}',
            description: '{{ data.description }}',
            stars: '{{ data.stargazers_count }}',
            forks: '{{ data.forks_count }}',
            watchers: '{{ data.subscribers_count }}',
            issues: '{{ data.open_issues_count }}',
            language: '{{ data.language }}',
            license: '{{ data.license?.spdx_id }}',
            topics: '{{ join(data.topics, ", ") }}',
            homepage: '{{ data.homepage }}',
            branch: '{{ data.default_branch }}',
            created: '{{ date(data.created_at, "date") }}',
            pushed: '{{ data.pushed_at | ago }}',
            archived: '{{ data.archived }}',
            url: '{{ data.html_url }}',
          },
        },
      ],
    },
    search: {
      description: 'Search repositories',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text (GitHub search syntax allowed)' },
        { name: 'order', choices: ['best-match', 'stars', 'forks', 'updated', 'help-wanted-issues'], default: 'best-match', help: 'Ranking' },
        { name: 'language', type: 'string', help: 'Filter by language, e.g. rust' },
        LIMIT(),
      ],
      columns: ['rank', 'name', 'stars', 'forks', 'language', 'updated', 'description'],
      examples: ['"terminal emulator" --order stars --limit 5', 'cli --language go --limit 3'],
      pipeline: [
        {
          fetch: {
            url: `${API}/search/repositories`,
            headers: HEADERS,
            query: {
              q: '{{ args.query + (args.language ? " language:" + args.language : "") }}',
              sort: '{{ args.order == "best-match" ? "" : args.order }}',
              per_page: '{{ args.limit }}',
            },
          },
        },
        { select: 'items' },
        {
          map: {
            rank: '{{ index + 1 }}',
            name: '{{ item.full_name }}',
            stars: '{{ item.stargazers_count }}',
            forks: '{{ item.forks_count }}',
            language: '{{ item.language }}',
            updated: '{{ item.pushed_at | ago }}',
            description: '{{ item.description }}',
            url: '{{ item.html_url }}',
          },
        },
      ],
    },
    issues: {
      description: 'Issues of a repository (pull requests excluded)',
      args: [
        REPO,
        { name: 'state', choices: ['open', 'closed', 'all'], default: 'open', help: 'Issue state' },
        { name: 'labels', type: 'string', help: 'Comma-separated label names' },
        LIMIT(),
      ],
      columns: ['number', 'title', 'author', 'comments', 'labels', 'updated', 'url'],
      examples: ['nodejs/node --limit 5', 'microsoft/vscode --state closed --limit 3'],
      pipeline: [
        // Over-fetch: the issues endpoint also returns pull requests, which we drop.
        { fetch: { url: `${API}/repos/${SLUG}/issues`, headers: HEADERS, query: { state: '{{ args.state }}', labels: '{{ args.labels }}', per_page: 100 } } },
        { filter: '!item.pull_request' },
        { limit: '{{ args.limit }}' },
        {
          map: {
            number: '{{ item.number }}',
            title: '{{ item.title }}',
            state: '{{ item.state }}',
            author: '{{ item.user?.login }}',
            comments: '{{ item.comments }}',
            labels: '{{ join(pluck(item.labels, "name"), ", ") }}',
            updated: '{{ item.updated_at | ago }}',
            url: '{{ item.html_url }}',
          },
        },
      ],
    },
    releases: {
      description: 'Releases of a repository',
      args: [REPO, LIMIT(10)],
      columns: ['tag', 'name', 'published', 'prerelease', 'assets', 'url'],
      examples: ['nodejs/node --limit 5'],
      pipeline: [
        { fetch: { url: `${API}/repos/${SLUG}/releases`, headers: HEADERS, query: { per_page: '{{ args.limit }}' } } },
        {
          map: {
            tag: '{{ item.tag_name }}',
            name: '{{ item.name || item.tag_name }}',
            published: '{{ date(item.published_at, "date") }}',
            prerelease: '{{ item.prerelease }}',
            assets: '{{ len(item.assets) }}',
            downloads: '{{ sum(pluck(item.assets, "download_count")) }}',
            url: '{{ item.html_url }}',
          },
        },
      ],
    },
    user: {
      description: 'User or organization profile',
      args: [{ name: 'login', positional: true, required: true, help: 'GitHub login' }],
      examples: ['torvalds'],
      pipeline: [
        { fetch: { url: `${API}/users/{{ args.login }}`, headers: HEADERS } },
        {
          value: {
            login: '{{ data.login }}',
            name: '{{ data.name }}',
            type: '{{ data.type }}',
            bio: '{{ data.bio }}',
            company: '{{ data.company }}',
            location: '{{ data.location }}',
            blog: '{{ data.blog }}',
            followers: '{{ data.followers }}',
            following: '{{ data.following }}',
            repos: '{{ data.public_repos }}',
            created: '{{ date(data.created_at, "date") }}',
            url: '{{ data.html_url }}',
          },
        },
      ],
    },
    contributors: {
      description: 'Top contributors of a repository',
      args: [REPO, LIMIT()],
      columns: ['rank', 'login', 'contributions', 'url'],
      examples: ['nodejs/node --limit 5'],
      pipeline: [
        { fetch: { url: `${API}/repos/${SLUG}/contributors`, headers: HEADERS, query: { per_page: '{{ args.limit }}' } } },
        { map: { rank: '{{ index + 1 }}', login: '{{ item.login }}', contributions: '{{ item.contributions }}', url: '{{ item.html_url }}' } },
      ],
    },
    trending: {
      description: 'Trending repositories (scraped from github.com/trending)',
      args: [
        { name: 'language', type: 'string', help: 'Language slug, e.g. python, rust, typescript' },
        { name: 'since', choices: ['daily', 'weekly', 'monthly'], default: 'daily', help: 'Time window' },
        LIMIT(25),
      ],
      columns: ['rank', 'name', 'stars', 'gained', 'language', 'description'],
      examples: ['--limit 5', '--language rust --since weekly --limit 3'],
      pipeline: [
        { fetch: { url: 'https://github.com/trending/{{ args.language ? url_encode(lower(args.language)) : "" }}', query: { since: '{{ args.since }}' }, as: 'html', ua: 'browser' } },
        {
          html: {
            select: 'article.Box-row',
            fields: {
              name: 'h2 a | squish | replace(" / ", "/")',
              url: 'h2 a@href',
              description: 'p | squish',
              language: '[itemprop=programmingLanguage]',
              stars: 'a[href$="/stargazers"] | int',
              forks: 'a[href$="/forks"] | int',
              gained: 'span.float-sm-right | match("[\\\\d,]+") | int',
            },
          },
        },
        { limit: '{{ args.limit }}' },
        { map: { rank: '{{ index + 1 }}', name: '{{ item.name }}', stars: '{{ item.stars }}', gained: '{{ item.gained }}', forks: '{{ item.forks }}', language: '{{ item.language }}', description: '{{ item.description }}', url: '{{ item.url }}' } },
      ],
    },
  },
};
