// Weather from Open-Meteo (no API key): geocode a place name, then fetch the forecast.

const WMO = '{0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Rime fog", 51: "Light drizzle", 53: "Drizzle", 55: "Dense drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Light showers", 81: "Showers", 82: "Violent showers", 85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Thunderstorm with heavy hail"}';

const PLACE = { name: 'place', positional: true, required: true, help: 'City or place name, e.g. "New York"' };
const UNITS = { name: 'units', choices: ['metric', 'imperial'], default: 'metric', help: 'Celsius + km/h, or Fahrenheit + mph' };

const geocode = [
  { fetch: { url: 'https://geocoding-api.open-meteo.com/v1/search', query: { name: '{{ args.place }}', count: 1, language: 'en', format: 'json' } } },
  { assert: { expr: 'len(data.results) > 0', message: 'Place not found: {{ args.place }}' } },
  { set: { geo: '{{ data.results[0] }}', place: '{{ join(compact([data.results[0].name, data.results[0].admin1, data.results[0].country])) }}' } },
];

const unitQuery = {
  temperature_unit: '{{ args.units == "imperial" ? "fahrenheit" : "celsius" }}',
  wind_speed_unit: '{{ args.units == "imperial" ? "mph" : "kmh" }}',
  precipitation_unit: '{{ args.units == "imperial" ? "inch" : "mm" }}',
  timezone: 'auto',
};

export default {
  site: 'weather',
  title: 'Weather',
  domain: 'open-meteo.com',
  description: 'Current weather and daily forecasts for any place (Open-Meteo)',
  commands: {
    now: {
      description: 'Current conditions',
      args: [PLACE, UNITS],
      examples: ['London', '"New York" --units imperial'],
      pipeline: [
        ...geocode,
        {
          fetch: {
            url: 'https://api.open-meteo.com/v1/forecast',
            query: { latitude: '{{ vars.geo.latitude }}', longitude: '{{ vars.geo.longitude }}', current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,precipitation,is_day', ...unitQuery },
          },
        },
        {
          value: {
            place: '{{ vars.place }}',
            time: '{{ data.current.time }}',
            condition: `{{ ${WMO}[data.current.weather_code] ?? "Code " + data.current.weather_code }}`,
            temperature: '{{ data.current.temperature_2m + data.current_units.temperature_2m }}',
            feels_like: '{{ data.current.apparent_temperature + data.current_units.apparent_temperature }}',
            humidity: '{{ data.current.relative_humidity_2m + "%" }}',
            wind: '{{ data.current.wind_speed_10m + " " + data.current_units.wind_speed_10m }}',
            precipitation: '{{ data.current.precipitation + " " + data.current_units.precipitation }}',
            daylight: '{{ data.current.is_day == 1 }}',
            timezone: '{{ data.timezone }}',
          },
        },
      ],
    },
    forecast: {
      description: 'Daily forecast',
      args: [PLACE, { name: 'days', type: 'int', default: 7, min: 1, max: 16, help: 'Number of days' }, UNITS],
      columns: ['date', 'condition', 'min', 'max', 'rain_chance', 'precipitation', 'wind'],
      examples: ['Tokyo --days 3', 'Paris --days 5 --units imperial'],
      pipeline: [
        ...geocode,
        {
          fetch: {
            url: 'https://api.open-meteo.com/v1/forecast',
            query: { latitude: '{{ vars.geo.latitude }}', longitude: '{{ vars.geo.longitude }}', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max', forecast_days: '{{ args.days }}', ...unitQuery },
          },
        },
        { set: { d: '{{ data.daily }}', u: '{{ data.daily_units }}' } },
        { value: '{{ data.daily.time }}' },
        {
          map: {
            date: '{{ item }}',
            condition: `{{ ${WMO}[vars.d.weather_code[index]] ?? "Code " + vars.d.weather_code[index] }}`,
            min: '{{ vars.d.temperature_2m_min[index] + vars.u.temperature_2m_min }}',
            max: '{{ vars.d.temperature_2m_max[index] + vars.u.temperature_2m_max }}',
            rain_chance: '{{ (vars.d.precipitation_probability_max[index] ?? 0) + "%" }}',
            precipitation: '{{ vars.d.precipitation_sum[index] + " " + vars.u.precipitation_sum }}',
            wind: '{{ vars.d.wind_speed_10m_max[index] + " " + vars.u.wind_speed_10m_max }}',
            place: '{{ vars.place }}',
          },
        },
      ],
    },
  },
};
