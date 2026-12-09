// Rocket launches from The Space Devs Launch Library 2 (no key; free tier allows ~15 calls/hour,
// so responses are cached for 10 minutes by default).

const COLUMNS = ['when', 'name', 'provider', 'status', 'location', 'mission', 'url'];
const row = {
  when: '{{ item.net }}',
  in: '{{ item.net | ago }}',
  name: '{{ item.name }}',
  provider: '{{ item.lsp_name ?? item.launch_service_provider.name }}',
  status: '{{ item.status.abbrev ?? item.status.name }}',
  location: '{{ item.location ?? item.pad.location.name }}',
  pad: '{{ item.pad.name ?? item.pad }}',
  mission: '{{ item.mission ?? item.mission.name }}',
  url: '{{ "https://www.spacelaunchschedule.com/launch/" + item.slug + "/" }}',
};
const args = [
  { name: 'limit', type: 'int', default: 10, min: 1, max: 100, help: 'Number of launches' },
  { name: 'search', type: 'string', help: 'Filter by rocket, provider or mission name, e.g. Falcon, SpaceX, Starlink' },
];

const list = (which, description) => ({
  description,
  args,
  columns: COLUMNS,
  examples: ['--limit 5', '--search SpaceX --limit 3'],
  pipeline: [
    { fetch: { url: `https://ll.thespacedevs.com/2.2.0/launch/${which}/`, query: { limit: '{{ args.limit }}', mode: 'list', search: '{{ args.search }}' }, cache: 600, timeout: 40 } },
    { select: 'results' },
    { map: row },
  ],
});

export default {
  site: 'launches',
  title: 'Rocket launches',
  domain: 'thespacedevs.com',
  description: 'Upcoming and past orbital rocket launches worldwide (Launch Library 2)',
  commands: {
    upcoming: list('upcoming', 'Next launches, soonest first'),
    previous: list('previous', 'Most recent launches, newest first'),
  },
};
