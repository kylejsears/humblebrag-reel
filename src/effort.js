// The sums for a film of one activity: how far, how high and how long at any point along the way,
// plus the things worth stopping for: the fastest split, the biggest climb, the average pace, all the climbing and the heart rate.
// Nothing here is guessed. Without times there is no clock, and without heights there is no profile.
import { clamp, lerp, metres } from './geo.js';

const MILE = 1609.344, SMOOTH = 40, RESTING = .3; // metres each side to average heights over; metres a second that counts as standing still

/**
 * points: from readDetail(). race: count every second, as a finish clock does. Otherwise standing still doesn't count.
 * total: { dist, gain, loss } from the activity's summary, which wins over sums made from the points.
 */
export function measure(points, { dist = 0, gain = 0, loss = 0 } = {}, race = true) {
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
  totals.loss = loss || (hasEle ? Math.max(0, totals.gain - (ele[n - 1] - ele[0])) : 0); // what went up and isn't still up came down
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
      return { step, all, metric, best: all.reduce((m, s) => s.secs < m.secs ? s : m) };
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

/**
 * Everything this activity has to show off, by its key in HIGHLIGHTS (rules.js). What the file can't say isn't there.
 * The keys don't depend on the units: an activity too short for two miles is counted in kilometres, and the other way round.
 */
export function shotsOf(m, metric, type = '', heart = null) {
  const out = {}, climb = m.climb(), splits = /swim/i.test(type) ? null : m.splits(metric) ?? m.splits(!metric);
  if (m.hasEle && m.totals.gain >= 30) out.gain = { kind: 'gain' };
  if (climb) out.climb = { kind: 'climb', climb };
  if (splits && paceKind(type)) out.pace = { kind: 'pace', splits };
  if (splits) out.split = { kind: 'split', splits };
  if (heart) out.hr = { kind: 'hr', heart };
  return out;
}

/** What to stop for if nobody has chosen: the climb on a hilly day, otherwise the fastest split. null if the file can't say. Never heart rate, which is for its owner to share. */
export function highlightOf(m, metric, type = '') {
  const { climb, split } = shotsOf(m, metric, type);
  return climb && (!split || m.totals.gain / m.totals.dist > .02) ? climb : split ?? null;
}

const LULL = 60000, beating = v => v >= 30 && v <= 240; // milliseconds without a reading before the line breaks; a believable heart rate
/**
 * pulse: from readPulse(). The activity's own average and maximum win over sums from the readings.
 * Returns { avg, max, curve }, or null. curve is heights in beats a minute, evenly spaced in time, with null where there is a gap. It is null if there are too few readings.
 */
export function heartOf(pulse = [], { hr = 0, hrMax = 0 } = {}) {
  const p = pulse.filter(q => beating(q.hr)).sort((a, b) => a.time - b.time); let beats = 0, span = 0, top = 0;
  p.forEach((q, i) => { top = Math.max(top, q.hr); const dt = i ? q.time - p[i - 1].time : 0; if (dt <= LULL) { beats += dt * (q.hr + p[i - 1]?.hr || 0) / 2; span += dt; } });
  const avg = beating(hr) ? hr : span >= LULL ? beats / span : 0; if (!avg) return null;
  const count = Math.min(160, p.length >> 1), from = p[0]?.time, whole = p.at(-1)?.time - from; let curve = null;
  if (count >= 10 && whole > 0) {
    const sum = Array(count).fill(0), n = Array(count).fill(0), wide = whole / count; for (const q of p) { const i = Math.min(count - 1, Math.floor((q.time - from) / wide)); sum[i] += q.hr; n[i]++; }
    curve = sum.map((v, i) => n[i] ? v / n[i] : null);
    for (let i = 1, last = 0; i < count; i++) if (n[i]) { if ((i - last - 1) * wide <= LULL) for (let k = last + 1; k < i; k++) curve[k] = lerp(curve[last], curve[i], (k - last) / (i - last)); last = i; }
  }
  return { avg, max: Math.max(avg, beating(hrMax) ? hrMax : top), curve };
}

/** "1:04:12" or "42:10" in seconds. 0 if it isn't a time. */
export function seconds(s) { const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.\d+)?\s*$/.exec(s ?? ''); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] : 0; }
/** People on foot talk in minutes a mile. Everyone else talks in miles an hour. Swimmers use neither. */
export const paceKind = type => /run|walk|hik|jog/i.test(type) ? 'pace' : /swim/i.test(type) ? '' : 'speed';
