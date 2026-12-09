// Local time anywhere: resolve a place (Open-Meteo geocoding) or an IANA zone, then compute with Intl.

import { SitectlError, UsageError, EXIT } from '../src/core/errors.js';

const fmt = (tz, d, opts) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }).format(d);
function offsetOf(tz, d) {
  const name = fmt(tz, d, { timeZoneName: 'longOffset' }).split(' ').pop(); // "GMT+05:30" / "GMT"
  return name === 'GMT' ? '+00:00' : name.replace('GMT', '');
}
function minutes(off) {
  const [h, m] = off.slice(1).split(':').map(Number);
  return (off[0] === '-' ? -1 : 1) * (h * 60 + m);
}
function validZone(tz) {
  try { fmt(tz, new Date(), {}); return true; } catch { return false; }
}
function describe(tz, place, at) {
  const d = at ?? new Date();
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((p) => [p.type, p.value]));
  const jan = offsetOf(tz, new Date(Date.UTC(d.getUTCFullYear(), 0, 1)));
  const jul = offsetOf(tz, new Date(Date.UTC(d.getUTCFullYear(), 6, 1)));
  const offset = offsetOf(tz, d);
  return {
    place,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: fmt(tz, d, { weekday: 'long' }),
    timezone: tz,
    abbreviation: fmt(tz, d, { timeZoneName: 'short' }).split(' ').pop(),
    utc_offset: offset,
    dst: jan !== jul && minutes(offset) === Math.max(minutes(jan), minutes(jul)),
  };
}

async function resolve(where, ctx) {
  if (/^(utc|gmt)$/i.test(where)) return { tz: 'UTC', place: 'UTC' };
  if (where.includes('/') && validZone(where)) return { tz: where, place: where.split('/').pop().replace(/_/g, ' ') };
  const geo = await ctx.steps([
    { fetch: { url: 'https://geocoding-api.open-meteo.com/v1/search', query: { name: where, count: 1, language: 'en', format: 'json' }, cache: 86400 } },
  ]);
  const r = geo?.results?.[0];
  if (!r?.timezone) {
    throw new SitectlError(`Place or time zone not found: ${where}`, { code: 'NOT_FOUND', exit: EXIT.EMPTY, hint: 'Try a bigger nearby city or an IANA zone like Europe/Berlin' });
  }
  return { tz: r.timezone, place: [r.name, r.admin1, r.country].filter(Boolean).join(', ') };
}

const COLUMNS = ['place', 'time', 'date', 'weekday', 'timezone', 'abbreviation', 'utc_offset', 'dst'];

export default {
  site: 'timezone',
  title: 'Time zones',
  domain: 'open-meteo.com',
  description: 'Current local time, UTC offset and DST for any city or IANA time zone',
  commands: {
    now: {
      description: 'Local time in one or more places or time zones',
      args: [{ name: 'places', positional: true, required: true, type: 'list', help: 'City names or IANA zones, e.g. Tokyo "New York" Europe/Paris UTC' }],
      columns: COLUMNS,
      examples: ['Tokyo', 'London "New York" Asia/Kolkata UTC'],
      async run(args, ctx) {
        const out = [];
        for (const p of args.places) {
          const { tz, place } = await resolve(p, ctx);
          out.push(describe(tz, place));
        }
        return out;
      },
    },
    convert: {
      description: 'Convert a time from one place or zone to others',
      args: [
        { name: 'time', positional: true, required: true, help: 'Time like 14:30 or 2025-06-01T09:00 (in the --from zone)' },
        { name: 'from', type: 'string', default: 'UTC', help: 'Place or zone the time is in' },
        { name: 'to', type: 'list', required: true, help: 'Places or zones to convert to (comma-separated)' },
      ],
      columns: COLUMNS,
      examples: ['09:00 --from London --to "Tokyo,New York"', '2025-06-01T18:00 --from America/Los_Angeles --to Asia/Kolkata,UTC'],
      async run(args, ctx) {
        const src = await resolve(args.from, ctx);
        const m = /^(?:(\d{4}-\d{2}-\d{2})[T ])?(\d{1,2}):(\d{2})$/.exec(args.time.trim());
        if (!m) throw new UsageError('Time must look like 14:30 or 2025-06-01T14:30');
        const day = m[1] ?? describe(src.tz, '').date;
        const [y, mo, d] = day.split('-').map(Number);
        // Treat the wall-clock time as UTC, then shift by the source zone's offset at that moment (twice, for DST edges).
        let ms = Date.UTC(y, mo - 1, d, Number(m[2]), Number(m[3]));
        for (let i = 0; i < 2; i++) {
          ms = Date.UTC(y, mo - 1, d, Number(m[2]), Number(m[3])) - minutes(offsetOf(src.tz, new Date(ms))) * 60000;
        }
        const at = new Date(ms);
        const out = [describe(src.tz, src.place, at)];
        for (const p of args.to) {
          const { tz, place } = await resolve(p, ctx);
          out.push(describe(tz, place, at));
        }
        return out;
      },
    },
  },
};
