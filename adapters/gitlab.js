// GitLab.com public REST API (no token needed for public projects).

const PROJECT = {
  path: '{{ item.path_with_namespace }}',
  name: '{{ item.name }}',
  stars: '{{ item.star_count }}',
  forks: '{{ item.forks_count }}',
  description: '{{ squish(item.description ?? "") | truncate(120) }}',
  topics: '{{ join(item.topics ?? []) }}',
  branch: '{{ item.default_branch ?? "" }}',
  created: '{{ date(item.created_at, "date") }}',
  active: '{{ item.last_activity_at | ago }}',
  url: '{{ item.web_url }}',
};

export default {
  site: 'gitlab',
  title: 'GitLab',
  domain: 'gitlab.com',
  description: 'Search and inspect public GitLab.com projects',
  commands: {
    search: {
      description: 'Search public projects',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'order', choices: ['stars', 'activity', 'created', 'name'], default: 'stars', help: 'Ranking' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of projects' },
      ],
      columns: ['path', 'stars', 'forks', 'active', 'description'],
      examples: ['inkscape --limit 5', 'gitlab-runner --order activity --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://gitlab.com/api/v4/projects',
            query: { search: '{{ args.query }}', order_by: '{{ {stars: "star_count", activity: "last_activity_at", created: "created_at", name: "name"}[args.order] }}', sort: '{{ args.order == "name" ? "asc" : "desc" }}', per_page: '{{ args.limit }}', visibility: 'public', simple: true },
          },
        },
        { map: PROJECT },
      ],
    },
    project: {
      description: 'Details for one project',
      args: [{ name: 'project', positional: true, required: true, help: 'group/project path or gitlab.com URL, e.g. inkscape/inkscape' }],
      columns: ['path', 'stars', 'forks', 'open_issues', 'description'],
      examples: ['inkscape/inkscape', 'https://gitlab.com/gitlab-org/gitlab-runner'],
      pipeline: [
        { set: { path: '{{ replace_re(trim(args.project), "^https?://gitlab\\\\.com/", "") | replace_re("(/-/.*|\\\\.git|/)$", "") }}' } },
        { fetch: { url: 'https://gitlab.com/api/v4/projects/{{ url_encode(vars.path) }}', query: { license: true } } },
        { value: '{{ [data] }}' },
        { map: { ...PROJECT, description: '{{ squish(item.description ?? "") }}', open_issues: '{{ item.open_issues_count ?? "" }}', license: '{{ item.license?.name ?? "" }}', visibility: '{{ item.visibility }}', archived: '{{ item.archived }}', clone: '{{ item.http_url_to_repo }}' } },
        { value: '{{ data[0] }}' },
      ],
    },
  },
};
