// Air quality and pollen for any place from Open-Meteo's CAMS-based air-quality API (no key).

const PLACE = { name: 'place', positional: true, required: true, help: 'City or place name' };
const geocode = [
  { fetch: { url: 'https://geocoding-api.open-meteo.com/v1/search', query: { name: '{{ args.place }}', count: 1, language: 'en', format: 'json' }, cache: 86400 } },
  { assert: { expr: 'len(data.results) > 0', message: 'Place not found: {{ args.place }}' } },
  { set: { geo: '{{ data.results[0] }}', place: '{{ join(compact([data.results[0].name, data.results[0].admin1, data.results[0].country])) }}' } },
];
const VARS = 'us_aqi,european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,uv_index';
const level = (aqi) => `{{ ${aqi} == null ? "" : ${aqi} <= 50 ? "Good" : ${aqi} <= 100 ? "Moderate" : ${aqi} <= 150 ? "Unhealthy for sensitive groups" : ${aqi} <= 200 ? "Unhealthy" : ${aqi} <= 300 ? "Very unhealthy" : "Hazardous" }}`;

export default {
  site: 'airquality',
  title: 'Air quality',
  domain: 'open-meteo.com',
  description: 'Air quality index, particulates, ozone and UV for any place (Open-Meteo / CAMS)',
  commands: {
    now: {
      description: 'Current air quality with the US AQI category',
      args: [PLACE],
      columns: ['place', 'us_aqi', 'level', 'european_aqi', 'pm2_5', 'pm10', 'ozone', 'no2', 'uv_index', 'time'],
      examples: ['Delhi', '"Los Angeles"'],
      pipeline: [
        ...geocode,
        { fetch: { url: 'https://air-quality-api.open-meteo.com/v1/air-quality', query: { latitude: '{{ vars.geo.latitude }}', longitude: '{{ vars.geo.longitude }}', current: VARS, timezone: 'auto' } } },
        {
          value: {
            place: '{{ vars.place }}',
            us_aqi: '{{ data.current.us_aqi }}',
            level: level('data.current.us_aqi'),
            european_aqi: '{{ data.current.european_aqi }}',
            pm2_5: '{{ data.current.pm2_5 + " " + data.current_units.pm2_5 }}',
            pm10: '{{ data.current.pm10 + " " + data.current_units.pm10 }}',
            ozone: '{{ data.current.ozone + " " + data.current_units.ozone }}',
            no2: '{{ data.current.nitrogen_dioxide + " " + data.current_units.nitrogen_dioxide }}',
            so2: '{{ data.current.sulphur_dioxide + " " + data.current_units.sulphur_dioxide }}',
            co: '{{ data.current.carbon_monoxide + " " + data.current_units.carbon_monoxide }}',
            uv_index: '{{ data.current.uv_index }}',
            time: '{{ data.current.time + " " + data.timezone_abbreviation }}',
          },
        },
      ],
    },
    forecast: {
      description: 'Hourly AQI forecast (worst hour per day)',
      args: [PLACE, { name: 'days', type: 'int', default: 4, min: 1, max: 7, help: 'Days ahead' }],
      columns: ['date', 'max_us_aqi', 'level', 'max_pm2_5', 'max_ozone', 'max_uv'],
      examples: ['Beijing --days 3', 'Paris'],
      pipeline: [
        ...geocode,
        { fetch: { url: 'https://air-quality-api.open-meteo.com/v1/air-quality', query: { latitude: '{{ vars.geo.latitude }}', longitude: '{{ vars.geo.longitude }}', hourly: 'us_aqi,pm2_5,ozone,uv_index', forecast_days: '{{ args.days }}', timezone: 'auto' } } },
        { set: { h: '{{ data.hourly }}' } },
        { value: '{{ unique(data.hourly.time.map(t => slice(t, 0, 10))) }}' },
        {
          map: {
            date: '{{ item }}',
            max_us_aqi: '{{ max(vars.h.time.map((t, i) => slice(t, 0, 10) == item ? vars.h.us_aqi[i] : null).filter(x => x != null)) }}',
            level: level('max(vars.h.time.map((t, i) => slice(t, 0, 10) == item ? vars.h.us_aqi[i] : null).filter(x => x != null))'),
            max_pm2_5: '{{ max(vars.h.time.map((t, i) => slice(t, 0, 10) == item ? vars.h.pm2_5[i] : null).filter(x => x != null)) }}',
            max_ozone: '{{ max(vars.h.time.map((t, i) => slice(t, 0, 10) == item ? vars.h.ozone[i] : null).filter(x => x != null)) }}',
            max_uv: '{{ max(vars.h.time.map((t, i) => slice(t, 0, 10) == item ? vars.h.uv_index[i] : null).filter(x => x != null)) }}',
            place: '{{ vars.place }}',
          },
        },
        { filter: 'item.max_us_aqi != null' },
      ],
    },
  },
};
