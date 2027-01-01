// Pulls GPS points out of the three file types Strava and Garmin hand back: GPX, TCX and FIT.
// Every reader returns a list of [longitude, latitude].
import { gunzipSync } from '../vendor/fflate.min.js';

export function readTrack(path, data) {
  let p = path.toLowerCase();
  if (p.endsWith('.gz')) { data = gunzipSync(data); p = p.slice(0, -3); }
  let pts = [];
  if (p.endsWith('.fit')) pts = readFit(data);
  else if (p.endsWith('.gpx')) pts = readGpx(new TextDecoder().decode(data));
  else if (p.endsWith('.tcx')) pts = readTcx(new TextDecoder().decode(data));
  return pts.filter(([x, y]) => real(x, y));
}
const real = (x, y) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(y) < 85 && Math.abs(x) <= 180 && (Math.abs(x) > 1e-4 || Math.abs(y) > 1e-4);

/**
 * Everything a film of one activity needs, as { lon, lat, ele, time, dist }: metres, milliseconds, metres.
 * What the file doesn't say is left undefined. A year of these would fill the memory, so only ask for one activity.
 */
export function readDetail(path, data) {
  let p = path.toLowerCase(), pts = [];
  if (p.endsWith('.gz')) { data = gunzipSync(data); p = p.slice(0, -3); }
  const num = (s, tag) => { const m = new RegExp(`<${tag}>\\s*([^<\\s]+)`).exec(s); return m ? +m[1] : undefined; }, time = s => { const m = /<time>\s*([^<\s]+)/i.exec(s), t = m ? +new Date(m[1]) : NaN; return isNaN(t) ? undefined : t; };
  if (p.endsWith('.fit')) pts = fitDetail(data);
  else {
    const s = new TextDecoder().decode(data);
    if (p.endsWith('.gpx')) for (const [, tag, body = ''] of s.matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g)) pts.push({ lon: +/\blon\s*=\s*["']([^"']+)/.exec(tag)?.[1], lat: +/\blat\s*=\s*["']([^"']+)/.exec(tag)?.[1], ele: num(body, 'ele'), time: time(body), dist: undefined });
    else if (p.endsWith('.tcx')) for (const [, b] of s.matchAll(/<Trackpoint>([\s\S]*?)<\/Trackpoint>/g)) pts.push({ lon: num(b, 'LongitudeDegrees') ?? NaN, lat: num(b, 'LatitudeDegrees') ?? NaN, ele: num(b, 'AltitudeMeters'), time: time(b), dist: num(b, 'DistanceMeters') });
  }
  return pts.filter(p => real(p.lon, p.lat));
}

/**
 * Heart rate through one activity, as { time, hr }: milliseconds, beats a minute. Empty if the file has none.
 * Kept apart from the route, because a watch goes on measuring indoors, where there are no positions.
 */
export function readPulse(path, data) {
  let p = path.toLowerCase(); const out = [], add = (time, hr) => { if (Number.isFinite(time) && hr > 0) out.push({ time, hr }); };
  if (p.endsWith('.gz')) { data = gunzipSync(data); p = p.slice(0, -3); }
  if (p.endsWith('.fit')) walkFit(data, (num, f, at, le, v, clock) => { const h = f.get(3), hr = num === 20 && h?.size === 1 ? data[at + h.at] : 255; if (hr !== 255 && clock) add(FIT_EPOCH + clock * 1000, hr); });
  else {
    const s = new TextDecoder().decode(data), gpx = p.endsWith('.gpx');
    for (const [, b] of s.matchAll(gpx ? /<trkpt\b[^>]*>([\s\S]*?)<\/trkpt>/g : /<Trackpoint>([\s\S]*?)<\/Trackpoint>/g)) add(+new Date(/<time>\s*([^<\s]+)/i.exec(b)?.[1] ?? NaN), +((gpx ? /<(?:\w+:)?hr>\s*(\d+)/ : /<HeartRateBpm\b[^>]*>\s*<Value>\s*(\d+)/).exec(b)?.[1] ?? 0));
  }
  return out;
}

export function readGpx(s) {
  const out = [];
  for (const [tag] of s.matchAll(/<trkpt\b[^>]*>/g)) {
    const la = /\blat\s*=\s*["']([^"']+)/.exec(tag), lo = /\blon\s*=\s*["']([^"']+)/.exec(tag);
    if (la && lo) out.push([+lo[1], +la[1]]);
  }
  return out;
}

export function readTcx(s) {
  const out = [];
  for (const m of s.matchAll(/<LatitudeDegrees>\s*([^<]+)<\/LatitudeDegrees>\s*<LongitudeDegrees>\s*([^<]+)</g)) out.push([+m[2], +m[1]]);
  return out;
}

/**
 * FIT is the binary format watches use: a list of numbered messages, each described before it first appears.
 * Calls see(number, fields, start, little-endian, view, time) for every message. fields maps an id to {at, size}.
 */
function walkFit(u, see) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let base = 0;
  while (base + 12 <= u.length) {
    const head = u[base]; if (head < 12) break;
    const end = Math.min(u.length, base + head + v.getUint32(base + 4, true));
    const defs = {}; let p = base + head, clock = 0;
    while (p < end) {
      const h = u[p++];
      const compressed = h & 0x80, local = compressed ? (h >> 5) & 3 : h & 15;
      if (!compressed && h & 0x40) {
        if (p + 5 > end) break;
        const le = u[p + 1] === 0, num = v.getUint16(p + 2, le), n = u[p + 4], fields = new Map(); p += 5;
        let size = 0;
        for (let i = 0; i < n; i++, p += 3) { fields.set(u[p], { at: size, size: u[p + 1] }); size += u[p + 1]; }
        if (h & 0x20) { const d = u[p++]; for (let i = 0; i < d; i++, p += 3) size += u[p + 1]; }
        defs[local] = { le, num, size, fields };
      } else {
        const d = defs[local]; if (!d) return;
        if (p + d.size > end) break;
        // The time is a field of its own, or squeezed into the header as the last five bits of the time before.
        const s = d.fields.get(253); if (s?.size === 4) clock = v.getUint32(p + s.at, d.le); else if (compressed && clock) clock += ((h & 31) - (clock & 31) + 32) % 32;
        if (see(d.num, d.fields, p, d.le, v, clock) === false) return;
        p += d.size;
      }
    }
    base = end + 2;
  }
}

const FIT_EPOCH = Date.UTC(1989, 11, 31); // FIT counts seconds from here

/** Positions are in the "record" messages (number 20). */
export function readFit(u) {
  const out = [];
  walkFit(u, (num, f, p, le, v) => {
    if (num !== 20) return;
    const a = f.get(0), o = f.get(1); if (a?.size !== 4 || o?.size !== 4) return;
    const la = v.getInt32(p + a.at, le), lo = v.getInt32(p + o.at, le);
    if (la !== 0x7fffffff && lo !== 0x7fffffff) out.push([lo * 180 / 2 ** 31, la * 180 / 2 ** 31]);
  });
  return out;
}

function fitDetail(u) {
  const out = [];
  walkFit(u, (num, f, p, le, v, clock) => {
    if (num !== 20) return;
    const get = (id, size, signed) => { const x = f.get(id); if (x?.size !== size) return; const n = signed ? v.getInt32(p + x.at, le) : size === 4 ? v.getUint32(p + x.at, le) : v.getUint16(p + x.at, le); return n === (signed ? 0x7fffffff : 2 ** (8 * size) - 1) ? undefined : n; };
    const la = get(0, 4, true), lo = get(1, 4, true), h = get(78, 4) ?? get(2, 2), d = get(5, 4); if (la == null || lo == null) return;
    out.push({ lon: lo * 180 / 2 ** 31, lat: la * 180 / 2 ** 31, ele: h == null ? undefined : h / 5 - 500, time: clock ? FIT_EPOCH + clock * 1000 : undefined, dist: d == null ? undefined : d / 100 });
  });
  return out;
}

const SPORTS = { 1: 'Run', 2: 'Ride', 4: 'Gym', 5: 'Swim', 10: 'Training', 11: 'Walk', 12: 'Cross Country Ski', 13: 'Ski', 14: 'Snowboard', 15: 'Row', 16: 'Mountaineering', 17: 'Hike', 19: 'Paddle', 21: 'E-Bike Ride', 31: 'Climb', 35: 'Snowshoe', 37: 'Stand Up Paddle', 38: 'Surf', 41: 'Kayak', 62: 'HIIT' };

/**
 * The totals a watch writes at the end of a FIT file ("session" messages, number 18).
 * Returns null for the other things watches save as FIT: sleep, heart rate, settings, courses.
 * A triathlon has one session per leg. They are added up. If the watch died before writing any, only the start is known.
 */
export function readFitSummary(u) {
  const legs = []; let activity = true, created = 0;
  walkFit(u, (num, f, p, le, v) => {
    const get = (id, size) => { const x = f.get(id); if (x?.size !== size) return 0; const n = size === 4 ? v.getUint32(p + x.at, le) : size === 2 ? v.getUint16(p + x.at, le) : u[p + x.at]; return n === 2 ** (8 * size) - 1 ? 0 : n; };
    if (num === 0) { created ||= get(4, 4); return activity = get(0, 1) === 4; }
    if (num !== 18 || !get(2, 4)) return;
    const n = f.get(110), name = n ? new TextDecoder().decode(u.subarray(p + n.at, p + n.at + n.size)).split('\0')[0].trim() : '';
    const elapsed = get(7, 4) / 1000, timer = get(8, 4) / 1000;
    legs.push({ start: FIT_EPOCH + get(2, 4) * 1000, elapsed: elapsed || timer, moving: timer || elapsed, dist: get(9, 4) / 100, gain: get(22, 2), loss: get(23, 2), hr: get(16, 1), hrMax: get(17, 1), race: get(28, 1) === 4, type: name || SPORTS[get(5, 1)] || 'Workout' });
  });
  if (!activity) return null;
  if (!legs.length) return created ? { date: new Date(FIT_EPOCH + created * 1000), elapsed: 0 } : null;
  const sum = k => legs.reduce((s, l) => s + l[k], 0), start = Math.min(...legs.map(l => l.start)), end = Math.max(...legs.map(l => l.start + l.elapsed * 1000));
  const beats = legs.filter(l => l.hr), timed = beats.reduce((s, l) => s + l.moving, 0), hr = timed ? beats.reduce((s, l) => s + l.hr * l.moving, 0) / timed : 0;
  return { date: new Date(start), elapsed: (end - start) / 1000, moving: sum('moving'), dist: sum('dist'), gain: sum('gain'), loss: sum('loss'), hr, hrMax: Math.max(...legs.map(l => l.hrMax)), race: legs.some(l => l.race), type: legs.length > 1 ? 'Multisport' : legs[0].type };
}
