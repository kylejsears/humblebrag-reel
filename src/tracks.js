// Pulls GPS points out of the three file types Strava hands back: GPX, TCX and FIT.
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

/** FIT is the binary format watches use. We only need position from the "record" messages (number 20). */
export function readFit(u) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength), out = [];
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
        const le = u[p + 1] === 0, num = v.getUint16(p + 2, le), n = u[p + 4], f = []; p += 5;
        let size = 0;
        for (let i = 0; i < n; i++, p += 3) { f.push([u[p], size]); size += u[p + 1]; }
        if (h & 0x20) { const d = u[p++]; for (let i = 0; i < d; i++, p += 3) size += u[p + 1]; }
        defs[local] = { le, num, size, lat: f.find(x => x[0] === 0)?.[1], lon: f.find(x => x[0] === 1)?.[1] };
      } else {
        const d = defs[local]; if (!d) return out;
        if (p + d.size > end) break;
        if (d.num === 20 && d.lat !== undefined && d.lon !== undefined) {
          const la = v.getInt32(p + d.lat, d.le), lo = v.getInt32(p + d.lon, d.le);
          if (la !== 0x7fffffff && lo !== 0x7fffffff) out.push([lo * 180 / 2 ** 31, la * 180 / 2 ** 31]);
        }
        p += d.size;
      }
    }
    base = end + 2;
  }
  return out;
}
