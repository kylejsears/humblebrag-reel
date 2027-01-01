// The sums for a film of one activity: how far, how high and how long at any point along the way,
// plus the two things worth stopping for, the fastest split and the biggest climb.
// Nothing here is guessed. Without times there is no clock, and without heights there is no profile.
import { clamp, lerp, metres } from './geo.js';

const MILE = 1609.344, SMOOTH = 40, RESTING = .3; // metres each side to average heights over; metres a second that counts as standing still

/**
 * points: from readDetail(). race: count every second, as a finish clock does. Otherwise standing still doesn't count.
 * total: { dist, gain } from the activity's summary, which wins over sums made from the points.
 */
export function measure(points, { dist = 0, gain = 0 } = {}, race = true) {
  const n = points.length, far = new Float64Array(n), clock = new Float64Array(n), ele = new Float64Array(n), up = new Float64Array(n);
  const known = points.every((p, i) => Number.isFinite(p.dist) && (!i || p.dist >= points[i - 1].dist)) && points.at(-1)?.dist > 0;
  for (let i = 1; i < n; i++) far[i] = known ? points[i].dist - points[0].dist : far[i - 1] + metres([points[i - 1].lon, points[i - 1].lat], [points[i].lon, points[i].lat]);
  const rawDist = far[n - 1] || 0, hasTime = n > 1 && points.every((p, i) => Number.isFinite(p.time) && (!i || p.time >= points[i - 1].time)) && points[n - 1].time > points[0].time;
  const hasEle = n > 1 && points.filter(p => Number.isFinite(p.ele)).length > n * .9;
  if (hasTime) for (let i = 1; i < n; i++) { const dt = (points[i].time - points[i - 1].time) / 1000; clock[i] = clock[i - 1] + (race || (far[i] - far[i - 1]) / (dt || 1) >= RESTING ? dt : 0); }
  if (hasEle) {
    // Fill small gaps, smooth out the jitter, then add up every rise of more than 2 m.
    const sum = new Float64Array(n + 1); let last = points.find(p => Number.isFinite(p.ele)).ele;
    points.forEach((p, i) => { if (Number.isFinite(p.ele)) last = p.ele; sum[i + 1] = sum[i] + last; });
    for (let i = 0, a = 0, b = 0; i < n; i++) { while (far[i] - far[a] > SMOOTH) a++; while (b < n - 1 && far[b + 1] - far[i] <= SMOOTH) b++; ele[i] = (sum[b + 1] - sum[a]) / (b + 1 - a); }
    for (let i = 1, ref = ele[0]; i < n; i++) { const d = ele[i] - ref; up[i] = up[i - 1] + (d > 2 ? d : 0); if (Math.abs(d) > 2) ref = ele[i]; }
  }
  const rawGain = up[n - 1] || 0, scale = rawDist && dist ? dist / rawDist : 1, totals = { dist: dist || rawDist, gain: gain || rawGain, secs: clock[n - 1] || 0 };
  const index = d => { let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; far[m] <= d ? a = m : b = m; } return a; };
  const read = (list, d) => { if (n < 2) return 0; const i = index(d), w = far[i + 1] - far[i]; return lerp(list[i], list[i + 1], w > 0 ? clamp((d - far[i]) / w) : 1); };
  const low = hasEle ? Math.min(...sample(ele, 2000)) : 0, high = hasEle ? Math.max(...sample(ele, 2000)) : 0;

  return {
    totals, hasTime, hasEle, low, high,
    /** How far along each point is, from 0 to 1. */
    along: Array.from(far, d => rawDist ? d / rawDist : 0),
    /** At f (0 to 1) of the distance: metres covered and climbed, height, and the share of the time gone. */
    at: f => { const d = clamp(f) * rawDist; return { dist: clamp(f) * totals.dist, ele: read(ele, d), gain: rawGain ? read(up, d) / rawGain * totals.gain : 0, timeShare: totals.secs ? read(clock, d) / totals.secs : 0 }; },
    /** count heights from 0 to 1, evenly spaced along the route. */
    profile: count => hasEle ? Array.from({ length: count }, (_, i) => (read(ele, i / (count - 1) * rawDist) - low) / Math.max(30, high - low)) : null,
    /** Every full mile or kilometre with its time. Long ones are counted in fives or tens. */
    splits(metric) {
      const unit = metric ? 1000 : MILE, count = totals.dist / unit, step = count > 200 ? 10 : count > 40 ? 5 : 1, all = []; if (!hasTime) return null;
      for (let k = 1; k * step * unit <= totals.dist + .5; k++) { const secs = read(clock, k * step * unit / scale) - read(clock, (k - 1) * step * unit / scale); all.push({ secs, from: (k - 1) * step, to: k * step }); }
      if (all.length < 2 || all.some(s => !(s.secs > 0))) return null;
      return { step, all, best: all.reduce((m, s) => s.secs < m.secs ? s : m) };
    },
    /** The longest pull upwards, forgiving short dips. from and to are 0 to 1 along the route. */
    climb() {
      if (!hasEle) return null; let best = null, a = 0, b = 0;
      // A climb starts where the ground really starts to rise, not at the far end of the flat before it.
      const close = () => { const rise = ele[b] - ele[a]; if (best && rise <= best.gain) return; let c = a; for (let i = a; i < b; i++) if (ele[i] - ele[a] <= rise * .03) c = i; best = { gain: ele[b] - ele[c], from: far[c] / rawDist, to: far[b] / rawDist }; };
      for (let i = 1; i < n; i++) { if (ele[i] > ele[b]) b = i; else if (ele[b] - ele[i] > Math.max(10, .2 * (ele[b] - ele[a]))) { close(); a = b = i; } if (ele[i] < ele[a] && b <= a) a = b = i; else if (ele[i] < ele[a]) { close(); a = b = i; } }
      close(); return best && best.gain >= 50 && best.to > best.from ? { ...best, dist: (best.to - best.from) * totals.dist } : null;
    },
  };
}
const sample = (a, max) => a.length <= max ? a : Array.from({ length: max }, (_, i) => a[Math.round(i * (a.length - 1) / (max - 1))]);

/** What to stop for: the climb on a hilly day, otherwise the fastest split. null if the file can't say. */
export function highlightOf(m, metric, type = '') {
  const climb = m.climb(), splits = /swim/i.test(type) ? null : m.splits(metric);
  if (climb && (!splits || m.totals.gain / m.totals.dist > .02)) return { kind: 'climb', climb };
  return splits ? { kind: 'split', splits } : null;
}

/** "1:04:12" or "42:10" in seconds. 0 if it isn't a time. */
export function seconds(s) { const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.\d+)?\s*$/.exec(s ?? ''); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] : 0; }
/** People on foot talk in minutes a mile. Everyone else talks in miles an hour. Swimmers use neither. */
export const paceKind = type => /run|walk|hik|jog/i.test(type) ? 'pace' : /swim/i.test(type) ? '' : 'speed';
