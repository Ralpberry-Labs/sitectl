// NASA Astronomy Picture of the Day, read from the public APOD pages (no API key or rate limit).

const COLUMNS = ['date', 'title', 'image', 'explanation', 'url'];
const scrape = [
  {
    html: {
      first: true,
      select: 'html',
      fields: {
        title: 'h1',
        published: 'meta[property="article:published_time"]@content',
        image: 'meta[property="og:image"]@content | replace_re("\\\\?.*$", "")',
        explanation: '.media-detail-hero__description | replace("Explanation:", "") | squish',
        url: 'link[rel=canonical]@href',
      },
    },
  },
  { assert: { expr: 'data && data.title && data.title != "Astronomy Picture of the Day"', message: 'No APOD page for that date (yet)' } },
  { value: { date: '{{ slice(data.published, 0, 10) }}', title: '{{ data.title }}', image: '{{ data.image }}', explanation: '{{ data.explanation }}', url: '{{ data.url }}' } },
];

export default {
  site: 'apod',
  title: 'NASA APOD',
  domain: 'apod.nasa.gov',
  description: "NASA's Astronomy Picture of the Day",
  commands: {
    latest: {
      description: 'The newest picture published on the APOD site, with its explanation',
      columns: COLUMNS,
      examples: [''],
      pipeline: [
        { fetch: { url: 'https://science.nasa.gov/apod/', as: 'text', timeout: 40 } },
        { regex: { pattern: 'https://science\\.nasa\\.gov/image-article/apod-(\\d{4})-([a-z]+)-(\\d{1,2})-[a-z0-9-]+/', fields: { url: 0, y: 1, m: 2, d: 3 } } },
        { map: { url: '{{ item.url }}', key: '{{ int(item.y) * 10000 + (["january","february","march","april","may","june","july","august","september","october","november","december"].indexOf(item.m) + 1) * 100 + int(item.d) }}' } },
        { sort: '-key' },
        { assert: { expr: 'data.length > 0', message: 'Could not find any APOD links' } },
        { fetch: { url: '{{ data[0].url }}', as: 'html', timeout: 40 } },
        ...scrape,
      ],
    },
    day: {
      description: 'The picture for a given date (1995-06-16 or later)',
      args: [{ name: 'date', positional: true, required: true, help: 'Date as YYYY-MM-DD' }],
      columns: COLUMNS,
      examples: ['2024-01-01', '1999-12-31'],
      pipeline: [
        { assert: { expr: 'test(args.date, "^\\\\d{4}-\\\\d{2}-\\\\d{2}$")', message: 'Date must look like 2024-01-01' } },
        { fetch: { url: 'https://apod.nasa.gov/apod/ap{{ slice(args.date, 2, 4) + slice(args.date, 5, 7) + slice(args.date, 8, 10) }}.html', as: 'html', timeout: 40 } },
        ...scrape,
      ],
    },
  },
};
