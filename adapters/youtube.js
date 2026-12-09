// YouTube without an API key: search results come from the data embedded in the results page,
// channel uploads from the public RSS feed, video details from oEmbed.

const LIMIT = { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of videos' };
const HEADERS = { 'accept-language': 'en-US,en;q=0.9', cookie: 'CONSENT=YES+1; SOCS=CAI' };

export default {
  site: 'youtube',
  title: 'YouTube',
  domain: 'youtube.com',
  description: 'Search videos, list a channel\'s latest uploads, look up a video',
  commands: {
    search: {
      description: 'Search videos',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'type', choices: ['video', 'any'], default: 'video', help: '"video" drops clips of 60 s or less; "any" keeps everything' },
        LIMIT,
      ],
      columns: ['title', 'channel', 'views', 'duration', 'published', 'url'],
      examples: ['"rust in 100 seconds" --limit 5', 'lofi --limit 3'],
      pipeline: [
        { fetch: { url: 'https://www.youtube.com/results', query: { search_query: '{{ args.query }}', hl: 'en', gl: 'US' }, headers: HEADERS, ua: 'browser', as: 'text' } },
        { json: { between: ['var ytInitialData = ', ';</script>'] } },
        { select: 'contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents.*.itemSectionRenderer.contents' },
        { flatten: 1 },
        { filter: 'item.videoRenderer' },
        { map: '{{ item.videoRenderer }}' },
        {
          map: {
            title: '{{ item.title.runs[0].text }}',
            channel: '{{ item.ownerText.runs[0].text }}',
            views: '{{ int(match(item.viewCountText?.simpleText ?? "", "[\\\\d,]+")) ?? 0 }}',
            duration: '{{ item.lengthText?.simpleText ?? "live" }}',
            seconds: '{{ split(item.lengthText?.simpleText ?? "0", ":").map(x => int(x)).reduce((a, b) => a * 60 + b, 0) }}',
            published: '{{ item.publishedTimeText?.simpleText ?? "" }}',
            id: '{{ item.videoId }}',
            url: '{{ "https://www.youtube.com/watch?v=" + item.videoId }}',
            channel_url: '{{ "https://www.youtube.com" + item.ownerText.runs[0].navigationEndpoint.browseEndpoint.canonicalBaseUrl }}',
          },
        },
        { filter: 'args.type == "any" || item.seconds == 0 || item.seconds > 60' },
        { limit: '{{ args.limit }}' },
      ],
    },
    channel: {
      description: 'Latest uploads of a channel (by @handle, channel id or URL)',
      args: [{ name: 'channel', positional: true, required: true, help: '@handle, UC... channel id, or a youtube.com channel URL' }, { ...LIMIT, default: 15, max: 15, help: 'Number of videos (the feed has at most 15)' }],
      columns: ['title', 'published', 'views', 'url'],
      examples: ['@Fireship --limit 5', 'UCsBjURrPoezykLs9EqgamOA --limit 3'],
      run: async (args, { request, steps }) => {
        let id = String(args.channel).trim().match(/(UC[\w-]{22})/)?.[1];
        if (!id) {
          const handle = String(args.channel).replace(/^https?:\/\/(www\.)?youtube\.com\//, '').replace(/^@?/, '@').split(/[/?#]/)[0];
          const { text } = await request({ url: `https://www.youtube.com/${handle}`, ua: 'browser', headers: HEADERS, as: 'text' });
          id = text.match(/rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1] ?? text.match(/"externalId":"(UC[\w-]{22})"/)?.[1];
          if (!id) throw new Error(`Could not find the channel id for ${handle}`);
        }
        const { text } = await request({ url: `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, as: 'text' });
        return steps([
          { value: text },
          { xml: { select: 'entry', fields: { title: 'title', published: 'published', id: 'yt\\:videoId', views: 'media\\:statistics@views | int', channel: 'author > name', url: 'link@href' } } },
          { map: { title: '{{ item.title }}', published: '{{ date(item.published, "date") }}', age: '{{ item.published | ago }}', views: '{{ item.views }}', channel: '{{ item.channel }}', id: '{{ item.id }}', url: '{{ item.url }}' } },
          { limit: args.limit },
        ]);
      },
    },
    video: {
      description: 'Title, channel and thumbnail of a video (oEmbed)',
      args: [{ name: 'video', positional: true, required: true, help: 'Video URL or 11-character id' }],
      columns: ['title', 'channel', 'url'],
      examples: ['5C_HPTJg5ek', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
      pipeline: [
        { set: { id: '{{ match(args.video, "(?:v=|youtu\\\\.be/|shorts/|embed/|^)([\\\\w-]{11})(?:[?&#/]|$)", 1) ?? args.video }}' } },
        { fetch: { url: 'https://www.youtube.com/oembed', query: { url: '{{ "https://www.youtube.com/watch?v=" + vars.id }}', format: 'json' } } },
        {
          value: {
            id: '{{ vars.id }}',
            title: '{{ data.title }}',
            channel: '{{ data.author_name }}',
            channel_url: '{{ data.author_url }}',
            thumbnail: '{{ "https://i.ytimg.com/vi/" + vars.id + "/maxresdefault.jpg" }}',
            url: '{{ "https://www.youtube.com/watch?v=" + vars.id }}',
          },
        },
      ],
    },
  },
};
