// Sunrise, sunset, twilight and day length for any place (sunrise-sunset.org + Open-Meteo geocoding, no key).

const PLACE = { name: 'place', positional: true, required: true, help: 'City or place name, e.g. Reykjavik' };
// With tzid set, the API returns ISO times carrying the place's own UTC offset; "1970-..." means the event doesn't happen.
const hhmm = (f) => `{{ data.${f} && !data.${f}.startsWith("1970") ? slice(data.${f}, 11, 16) : "none" }}`;

export default {
  site: 'sun',
  title: 'Sun times',
  domain: 'sunrise-sunset.org',
  description: 'Sunrise, sunset, twilight and day length anywhere on Earth',
  commands: {
    times: {
      description: 'Sun times for one day, in the local time of the place',
      args: [PLACE, { name: 'date', type: 'string', default: 'today', help: 'YYYY-MM-DD or "today"' }],
      columns: ['date', 'sunrise', 'sunset', 'day_length', 'dawn', 'dusk', 'solar_noon', 'place'],
      examples: ['London', 'Tromso --date 2025-06-21', '"Cape Town" --date 2025-12-21'],
      pipeline: [
        { fetch: { url: 'https://geocoding-api.open-meteo.com/v1/search', query: { name: '{{ args.place }}', count: 1, language: 'en', format: 'json' }, cache: 86400 } },
        { assert: { expr: 'len(data.results) > 0', message: 'Place not found: {{ args.place }}' } },
        { set: { geo: '{{ data.results[0] }}', place: '{{ join(compact([data.results[0].name, data.results[0].admin1, data.results[0].country])) }}' } },
        { fetch: { url: 'https://api.sunrise-sunset.org/json', query: { lat: '{{ vars.geo.latitude }}', lng: '{{ vars.geo.longitude }}', date: '{{ args.date }}', formatted: 0, tzid: '{{ vars.geo.timezone }}' } } },
        { assert: { expr: 'data.status == "OK"', message: 'sunrise-sunset.org: {{ data.status }}' } },
        { value: '{{ data.results }}' },
        {
          value: {
            date: '{{ slice(data.solar_noon, 0, 10) }}',
            sunrise: hhmm('sunrise'),
            sunset: hhmm('sunset'),
            day_length: '{{ data.sunrise.startsWith("1970") ? "polar day/night" : floor(data.day_length / 3600) + "h " + floor(data.day_length % 3600 / 60) + "m" }}',
            dawn: hhmm('civil_twilight_begin'),
            dusk: hhmm('civil_twilight_end'),
            solar_noon: hhmm('solar_noon'),
            astronomical_dawn: hhmm('astronomical_twilight_begin'),
            astronomical_dusk: hhmm('astronomical_twilight_end'),
            place: '{{ vars.place }}',
            timezone: '{{ vars.geo.timezone }}',
          },
        },
      ],
    },
  },
};
