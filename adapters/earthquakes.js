// Earthquakes from the USGS (no key): live summary feeds and the FDSN event search.

const COLUMNS = ['time', 'magnitude', 'place', 'depth_km', 'tsunami', 'alert', 'url'];
const row = {
  time: '{{ date(item.properties.time) }}',
  ago: '{{ item.properties.time | ago }}',
  magnitude: '{{ round(item.properties.mag, 1) }}',
  place: '{{ item.properties.place ?? item.properties.title }}',
  depth_km: '{{ round(item.geometry.coordinates[2], 1) }}',
  latitude: '{{ item.geometry.coordinates[1] }}',
  longitude: '{{ item.geometry.coordinates[0] }}',
  tsunami: '{{ item.properties.tsunami == 1 }}',
  alert: '{{ item.properties.alert ?? "" }}',
  felt: '{{ item.properties.felt ?? 0 }}',
  url: '{{ item.properties.url }}',
};

export default {
  site: 'earthquakes',
  title: 'USGS Earthquakes',
  domain: 'earthquake.usgs.gov',
  description: 'Recent and historical earthquakes worldwide (USGS)',
  commands: {
    recent: {
      description: 'Latest earthquakes from the live USGS feed, biggest first',
      args: [
        { name: 'min-magnitude', choices: ['all', '1.0', '2.5', '4.5', 'significant'], default: '2.5', help: 'Feed threshold' },
        { name: 'period', choices: ['hour', 'day', 'week', 'month'], default: 'day', help: 'Time window' },
        { name: 'order', choices: ['magnitude', 'time'], default: 'magnitude', help: 'Sort order' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 1000, help: 'Number of events' },
      ],
      columns: COLUMNS,
      examples: ['--limit 5', '--min-magnitude 4.5 --period week --limit 5', '--min-magnitude significant --period month'],
      pipeline: [
        { fetch: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/{{ args["min-magnitude"] == "1.0" ? "1.0" : args["min-magnitude"] }}_{{ args.period }}.geojson' },
        { select: 'features' },
        { sort: '{{ args.order == "time" ? "-properties.time" : "-properties.mag" }}' },
        { limit: '{{ args.limit }}' },
        { map: row },
      ],
    },
    search: {
      description: 'Search the USGS catalogue by date range, magnitude and location',
      args: [
        { name: 'start', type: 'string', required: true, help: 'Start date, e.g. 2011-03-01' },
        { name: 'end', type: 'string', help: 'End date (default: now)' },
        { name: 'min-magnitude', type: 'number', default: 5, help: 'Minimum magnitude' },
        { name: 'lat', type: 'number', help: 'Centre latitude (with --lon and --radius-km)' },
        { name: 'lon', type: 'number', help: 'Centre longitude' },
        { name: 'radius-km', type: 'number', default: 500, help: 'Search radius around lat/lon' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 2000, help: 'Number of events' },
      ],
      columns: COLUMNS,
      examples: ['--start 2011-03-01 --end 2011-03-31 --min-magnitude 7 --limit 3', '--start 2024-01-01 --end 2024-12-31 --lat 35.7 --lon 139.7 --radius-km 300 --min-magnitude 5.5 --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://earthquake.usgs.gov/fdsnws/event/1/query',
            query: {
              format: 'geojson', starttime: '{{ args.start }}', endtime: '{{ args.end }}', minmagnitude: '{{ args["min-magnitude"] }}',
              latitude: '{{ args.lat }}', longitude: '{{ args.lon }}', maxradiuskm: '{{ args.lat != null ? args["radius-km"] : null }}',
              orderby: 'magnitude', limit: '{{ args.limit }}',
            },
            timeout: 40,
          },
        },
        { select: 'features' },
        { map: row },
      ],
    },
  },
};
