// Docker Hub public API.

export default {
  site: 'dockerhub',
  title: 'Docker Hub',
  domain: 'hub.docker.com',
  description: 'Search images and list tags on Docker Hub',
  commands: {
    search: {
      description: 'Search repositories',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of results' },
      ],
      columns: ['rank', 'name', 'stars', 'pulls', 'official', 'description'],
      examples: ['nginx --limit 5', 'postgres --limit 3'],
      pipeline: [
        { fetch: { url: 'https://hub.docker.com/v2/search/repositories/', query: { query: '{{ args.query }}', page_size: '{{ args.limit }}' } } },
        { select: 'results' },
        {
          map: {
            rank: '{{ index + 1 }}',
            name: '{{ item.repo_name }}',
            stars: '{{ item.star_count }}',
            pulls: '{{ item.pull_count }}',
            official: '{{ item.is_official }}',
            description: '{{ item.short_description }}',
            url: '{{ "https://hub.docker.com/" + (item.is_official ? "_/" + item.repo_name : "r/" + item.repo_name) }}',
          },
        },
      ],
    },
    tags: {
      description: 'Tags of an image, most recently pushed first',
      args: [
        { name: 'image', positional: true, required: true, help: 'Image, e.g. nginx or bitnami/redis' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of tags' },
      ],
      columns: ['tag', 'size', 'archs', 'pushed'],
      examples: ['nginx --limit 5', 'bitnami/redis --limit 3'],
      pipeline: [
        { fetch: { url: 'https://hub.docker.com/v2/repositories/{{ contains(args.image, "/") ? args.image : "library/" + args.image }}/tags', query: { page_size: 100, ordering: 'last_updated' } } },
        { select: 'results' },
        // Skip cosign signature/attestation pseudo-tags.
        { filter: '!starts_with(item.name, "sha256-")' },
        { limit: '{{ args.limit }}' },
        {
          map: {
            tag: '{{ item.name }}',
            size: '{{ bytes(item.full_size) }}',
            archs: '{{ join(unique(pluck(item.images, "architecture").filter(a => a && a != "unknown")), ", ") }}',
            pushed: '{{ (item.tag_last_pushed ?? item.last_updated) | ago }}',
            digest: '{{ truncate(item.digest, 20) }}',
          },
        },
      ],
    },
  },
};
