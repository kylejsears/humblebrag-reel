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
  return pts.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(y) < 85 && Math.abs(x) <= 180 && (Math.abs(x) > 1e-4 || Math.abs(y) > 1e-4));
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
 * Calls see(number, field) for every message. field(id) gives {at, size} for a field, or undefined.
 */
function walkFit(u, see) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let base = 0;
  while (base + 12 <= u.length) {
    const head = u[base]; if (head < 12) break;
    const end = Math.min(u.length, base + head + v.getUint32(base + 4, true));
    const defs = {}; let p = base + head;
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
        if (see(d.num, d.fields, p, d.le, v) === false) return;
        p += d.size;
      }
    }
    base = end + 2;
  }
}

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

const FIT_EPOCH = Date.UTC(1989, 11, 31); // FIT counts seconds from here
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
    legs.push({ start: FIT_EPOCH + get(2, 4) * 1000, elapsed: elapsed || timer, moving: timer || elapsed, dist: get(9, 4) / 100, gain: get(22, 2), race: get(28, 1) === 4, type: name || SPORTS[get(5, 1)] || 'Workout' });
  });
  if (!activity) return null;
  if (!legs.length) return created ? { date: new Date(FIT_EPOCH + created * 1000), elapsed: 0 } : null;
  const sum = k => legs.reduce((s, l) => s + l[k], 0), start = Math.min(...legs.map(l => l.start)), end = Math.max(...legs.map(l => l.start + l.elapsed * 1000));
  return { date: new Date(start), elapsed: (end - start) / 1000, moving: sum('moving'), dist: sum('dist'), gain: sum('gain'), race: legs.some(l => l.race), type: legs.length > 1 ? 'Multisport' : legs[0].type };
}
