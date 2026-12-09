// International Space Station position (wheretheiss.at, no key).

export default {
  site: 'iss',
  title: 'ISS tracker',
  domain: 'wheretheiss.at',
  description: 'Where the International Space Station is right now',
  commands: {
    now: {
      description: 'Current ISS position, altitude and speed',
      args: [{ name: 'units', choices: ['kilometers', 'miles'], default: 'kilometers', help: 'Distance units' }],
      columns: ['time', 'latitude', 'longitude', 'altitude', 'velocity', 'visibility', 'map'],
      examples: ['', '--units miles'],
      pipeline: [
        { fetch: { url: 'https://api.wheretheiss.at/v1/satellites/25544', query: { units: '{{ args.units }}' } } },
        {
          value: {
            time: '{{ date(data.timestamp) }}',
            latitude: '{{ round(data.latitude, 4) }}',
            longitude: '{{ round(data.longitude, 4) }}',
            altitude: '{{ round(data.altitude, 1) + (args.units == "miles" ? " mi" : " km") }}',
            velocity: '{{ number(round(data.velocity)) + (args.units == "miles" ? " mph" : " km/h") }}',
            visibility: '{{ data.visibility }}',
            map: '{{ "https://www.openstreetmap.org/?mlat=" + round(data.latitude, 4) + "&mlon=" + round(data.longitude, 4) + "#map=4/" + round(data.latitude, 2) + "/" + round(data.longitude, 2) }}',
          },
        },
      ],
    },
    passes: {
      description: 'Nearby positions of the ISS over the next N minutes (ground track)',
      args: [
        { name: 'minutes', type: 'int', default: 30, min: 1, max: 90, help: 'How far ahead' },
        { name: 'step', type: 'int', default: 5, min: 1, max: 30, help: 'Minutes between points' },
        { name: 'from', type: 'int', help: 'Unix start time (default: now)' },
      ],
      columns: ['time', 'latitude', 'longitude', 'altitude_km'],
      examples: ['--minutes 20 --step 10', '--from 1735689600 --minutes 10 --step 5'],
      pipeline: [
        { set: { t0: '{{ args.from ?? timestamp(now()) }}' } },
        { fetch: { url: 'https://api.wheretheiss.at/v1/satellites/25544/positions', query: { timestamps: '{{ join(range(0, args.minutes + 1, args.step).map(m => vars.t0 + m * 60).slice(0, 10), ",") }}' } } },
        { map: { time: '{{ date(item.timestamp) }}', latitude: '{{ round(item.latitude, 3) }}', longitude: '{{ round(item.longitude, 3) }}', altitude_km: '{{ round(item.altitude, 1) }}' } },
      ],
    },
  },
};
