import { clamp } from './geo.js';

// A made-up athlete, so people can see the film before sending for their own data.
// Nobody real: the routes are random loops around Innsbruck, Austria.
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function loop(r, [lon, lat], km) {
  const n = 220, c = Math.cos(lat * Math.PI / 180), R = km / 7.5 / 111, dir = r() * 6.28, w = Array.from({ length: 5 }, (_, i) => [(r() - .5) * .9 / (i + 1), r() * 6.28]);
  const cx = Math.cos(dir) * R, cy = Math.sin(dir) * R;
  return Array.from({ length: n }, (_, i) => {
    const a = dir + Math.PI + i / (n - 1) * 6.28, k = R * (1 + w.reduce((s, [m, p], j) => s + m * (Math.sin(a * (j + 2) + p) - Math.sin((dir + Math.PI) * (j + 2) + p)), 0));
    return [lon + (cx + Math.cos(a) * k) / c, lat + cy + Math.sin(a) * k];
  });
}

export function sampleData(year) {
  const r = rng(11), acts = [], home = [11.395, 47.262];
  const add = (d, name, type, at, km, gain, pace, race = false) => {
    const moving = km * pace * 60 || 3600;
    acts.push({ id: 's' + acts.length, date: d, name, type, dist: km * 1000, gain, moving, elapsed: moving * (race ? 1.01 : 1.1), race, marked: race, track: at ? loop(r, at, km) : null });
  };
  const away = d => (d.getMonth() === 1 && d.getDate() > 4 && d.getDate() < 13) || (d.getMonth() === 6 && d.getDate() > 16 && d.getDate() < 26) || (d.getMonth() === 8 && d.getDate() > 3 && d.getDate() < 7);
  for (let day = 2; day < 362; day++) {
    if (r() > .56) continue;
    const d = new Date(year, 0, day, 7); if (away(d)) continue;
    const x = r(), at = [home[0] + (r() - .5) * .05, home[1] + (r() - .5) * .02];
    if (x < .6) add(d, 'Morning Run', 'Run', at, 6 + r() * 14, 120 + r() * 700, 5.6);
    else if (x < .8) add(d, 'Ride', 'Ride', at, 25 + r() * 45, 300 + r() * 1200, 2.4);
    else add(d, 'Strength', 'Weight Training', null, 0, 0, 0);
  }
  // Two trips and a race abroad, so the film has somewhere to fly.
  for (const [m, d, days, lon, lat] of [[1, 6, 6, 18.42, -33.97], [6, 18, 7, -105.31, 39.99]]) for (let i = 0; i < days; i++) add(new Date(year, m, d + i, 8), 'Trail Run', 'Run', [lon + (r() - .5) * .04, lat + (r() - .5) * .04], 9 + r() * 14, 300 + r() * 700, 6.2);
  add(new Date(year, 2, 14, 9), 'Spring Valley Half', 'Run', [11.51, 47.28], 21.1, 240, 4.6, true);
  add(new Date(year, 5, 20, 6), 'High Ridge Ultra', 'Run', [11.33, 47.38], 50, 3100, 7.4, true);
  add(new Date(year, 8, 5, 8), 'Island 30K', 'Run', [-16.95, 32.74], 30, 1650, 6.3, true);
  add(new Date(year, 10, 14, 10), 'Indoor Fitness Race', 'Workout', null, 0, 0, 0, true);
  return {
    acts: acts.sort((a, b) => a.date - b.date), name: 'Sample Athlete',
    pick: { race: 'High Ridge Ultra', workout: 'Trail Run' }, // which ones the race and workout films show first
    details: { 'High Ridge Ultra': { place: '3rd overall' }, 'Indoor Fitness Race': { result: '1:04:12' } },
    next: 'Feb  Winter Trail 25K\nMay  City Marathon\nJul  High Ridge Ultra\nOct  Coast to Coast 100K',
  };
}

/** Made-up heights and times along a made-up route, in the shape readDetail() gives. They add up to the activity's own totals. */
export function sampleDetail(a) {
  const t = a.track ?? [], n = t.length, r = rng(+a.id.slice(1) + 5), w = [1, 2, 3, 5, 9].map(k => [k, r() * 6.28, (.5 + r()) / k]);
  const shape = i => w.reduce((s, [k, p, h]) => s + h * Math.sin(i / (n - 1) * 6.283 * k + p), 0), raw = t.map((_, i) => shape(i)), rise = raw.reduce((s, v, i) => s + Math.max(0, v - (raw[i - 1] ?? v)), 0) || 1, k = a.gain / rise, low = Math.min(...raw);
  const ele = raw.map(v => 620 + (v - low) * k), cost = ele.map((e, i) => i ? 1 + clamp((e - ele[i - 1]) / (a.dist / n) * 6, -.35, 2) + (r() - .5) * .1 : 0), sum = cost.reduce((s, c) => s + c, 0); let at = +a.date;
  return t.map(([lon, lat], i) => ({ lon, lat, ele: ele[i], time: at += cost[i] / sum * a.elapsed * 1000, dist: a.dist * i / (n - 1) }));
}

/** Made-up heart rate to go with it, in the shape readPulse() gives, every 10 seconds: higher uphill, and creeping up as the day goes on. */
export function samplePulse(a) {
  const pts = sampleDetail(a), r = rng(+a.id.slice(1) + 9), n = Math.floor(a.elapsed / 10), last = pts.length - 1; let hr = 105, at = 0;
  return Array.from({ length: n }, (_, i) => {
    const time = +a.date + i * 10000; while (at < last - 1 && pts[at + 1].time < time) at++;
    const up = last > 0 ? clamp((pts[at + 1].ele - pts[at].ele) / (pts[at + 1].dist - pts[at].dist) * 60, -16, 24) : Math.sin(i / 9) * 22;
    hr += ((a.race ? 152 : 140) + up + i / n * 8 - hr) * .1 + (r() - .5) * 3; return { time, hr: Math.round(hr) };
  });
}
