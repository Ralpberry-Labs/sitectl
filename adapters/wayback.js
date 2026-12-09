// Internet Archive Wayback Machine: CDX index and availability API.

export default {
  site: 'wayback',
  title: 'Wayback Machine',
  domain: 'web.archive.org',
  description: 'Archived snapshots of web pages from the Internet Archive',
  commands: {
    snapshots: {
      description: 'List archived captures of a URL (CDX index)',
      args: [
        { name: 'url', positional: true, required: true, help: 'Page URL, e.g. example.com' },
        { name: 'from', type: 'string', help: 'Earliest date: YYYY, YYYYMM or YYYYMMDD' },
        { name: 'to', type: 'string', help: 'Latest date: YYYY, YYYYMM or YYYYMMDD' },
        { name: 'collapse', choices: ['none', 'day', 'month', 'year', 'digest'], default: 'digest', help: 'Merge captures per period or identical content' },
        { name: 'newest', type: 'bool', default: false, help: 'Newest first' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 10000, help: 'Number of captures' },
      ],
      columns: ['date', 'status', 'type', 'size', 'archive_url'],
      examples: ['example.com --limit 3', 'nasa.gov --from 1997 --to 1999 --collapse year'],
      pipeline: [
        {
          fetch: {
            url: 'https://web.archive.org/cdx/search/cdx',
            query: {
              url: '{{ args.url }}',
              output: 'json',
              from: '{{ args.from }}',
              to: '{{ args.to }}',
              collapse: '{{ {none: "", day: "timestamp:8", month: "timestamp:6", year: "timestamp:4", digest: "digest"}[args.collapse] }}',
              limit: '{{ args.newest ? -args.limit : args.limit }}',
              fl: 'timestamp,original,statuscode,mimetype,length',
            },
          },
        },
        { value: '{{ slice(data ?? [], 1) }}' },
        {
          map: {
            date: '{{ slice(item[0], 0, 4) + "-" + slice(item[0], 4, 6) + "-" + slice(item[0], 6, 8) + " " + slice(item[0], 8, 10) + ":" + slice(item[0], 10, 12) }}',
            status: '{{ item[2] }}',
            type: '{{ item[3] }}',
            size: '{{ bytes(item[4]) }}',
            timestamp: '{{ item[0] }}',
            archive_url: '{{ "https://web.archive.org/web/" + item[0] + "/" + item[1] }}',
          },
        },
        { value: '{{ args.newest ? data.reverse() : data }}' },
      ],
    },
    latest: {
      description: 'Closest archived capture of a URL (optionally near a date)',
      args: [
        { name: 'url', positional: true, required: true, help: 'Page URL' },
        { name: 'near', type: 'string', help: 'Target date YYYYMMDD (default: most recent)' },
      ],
      examples: ['example.com', 'google.com --near 19990101'],
      pipeline: [
        { fetch: { url: 'https://archive.org/wayback/available', query: { url: '{{ args.url }}', timestamp: '{{ args.near }}' } } },
        { assert: { expr: 'data.archived_snapshots.closest', message: 'No archived copy of {{ args.url }}' } },
        {
          value: {
            url: '{{ args.url }}',
            date: '{{ date(slice(data.archived_snapshots.closest.timestamp, 0, 4) + "-" + slice(data.archived_snapshots.closest.timestamp, 4, 6) + "-" + slice(data.archived_snapshots.closest.timestamp, 6, 8) + "T" + slice(data.archived_snapshots.closest.timestamp, 8, 10) + ":" + slice(data.archived_snapshots.closest.timestamp, 10, 12) + ":00Z") }}',
            status: '{{ data.archived_snapshots.closest.status }}',
            archive_url: '{{ data.archived_snapshots.closest.url }}',
          },
        },
      ],
    },
  },
};
