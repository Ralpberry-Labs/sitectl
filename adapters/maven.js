// Maven Central (search.maven.org Solr API).

export default {
  site: 'maven',
  title: 'Maven Central',
  domain: 'search.maven.org',
  description: 'Search Java/JVM artifacts on Maven Central and list their versions',
  commands: {
    search: {
      description: 'Search artifacts (plain text, or g:group a:artifact)',
      args: [{ name: 'query', positional: true, required: true, help: 'e.g. guava, or g:com.google.guava' }, { name: 'limit', type: 'int', default: 20, min: 1, max: 200, help: 'Number of artifacts' }],
      columns: ['coordinate', 'latest', 'versions', 'updated'],
      examples: ['guava --limit 5', 'g:org.apache.commons --limit 3'],
      pipeline: [
        { fetch: { url: 'https://search.maven.org/solrsearch/select', query: { q: '{{ args.query }}', rows: '{{ args.limit }}', wt: 'json' }, timeout: 30, retries: 3 } },
        { select: 'response.docs' },
        {
          map: {
            coordinate: '{{ item.id }}',
            group: '{{ item.g }}',
            artifact: '{{ item.a }}',
            latest: '{{ item.latestVersion }}',
            versions: '{{ item.versionCount }}',
            packaging: '{{ item.p }}',
            updated: '{{ date(item.timestamp, "date") }}',
            url: '{{ "https://central.sonatype.com/artifact/" + item.g + "/" + item.a }}',
          },
        },
      ],
    },
    versions: {
      description: 'Versions of one artifact, newest first',
      args: [{ name: 'artifact', positional: true, required: true, help: 'group:artifact, e.g. com.google.guava:guava' }, { name: 'limit', type: 'int', default: 20, min: 1, max: 200, help: 'Number of versions' }],
      columns: ['version', 'released', 'gradle'],
      examples: ['com.google.guava:guava --limit 5', 'org.slf4j:slf4j-api --limit 3'],
      pipeline: [
        { assert: { expr: 'test(args.artifact, "^[^:]+:[^:]+$")', message: 'Give the artifact as group:artifact, e.g. com.google.guava:guava' } },
        { set: { g: '{{ split(args.artifact, ":")[0] }}', a: '{{ split(args.artifact, ":")[1] }}' } },
        { fetch: { url: 'https://search.maven.org/solrsearch/select', query: { q: '{{ "g:" + vars.g + " AND a:" + vars.a }}', core: 'gav', rows: '{{ args.limit }}', wt: 'json' }, timeout: 30, retries: 3 } },
        { select: 'response.docs' },
        { map: { version: '{{ item.v }}', released: '{{ date(item.timestamp, "date") }}', gradle: '{{ item.g + ":" + item.a + ":" + item.v }}', maven: '{{ "<dependency><groupId>" + item.g + "</groupId><artifactId>" + item.a + "</artifactId><version>" + item.v + "</version></dependency>" }}' } },
      ],
    },
  },
};
