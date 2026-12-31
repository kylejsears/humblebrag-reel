// The shots that show off one number: distance, climbing, time, or simply showing up.
// Each draws its picture in the upper part of the frame. film.js puts the words underneath.
import { clamp, easeOut, easeInOut, metres } from './geo.js';

// Famous hops, as [from, lon, lat, to, lon, lat]. Lengths are worked out, as the crow flies.
const HOPS = [
  ['London', -.13, 51.51, 'Paris', 2.35, 48.86], ['New York', -74.01, 40.71, 'Chicago', -87.63, 41.88], ['London', -.13, 51.51, 'Rome', 12.5, 41.9],
  ['New York', -74.01, 40.71, 'Miami', -80.19, 25.76], ['Lisbon', -9.14, 38.72, 'Berlin', 13.4, 52.52], ['London', -.13, 51.51, 'Cairo', 31.24, 30.04],
  ['New York', -74.01, 40.71, 'Los Angeles', -118.24, 34.05], ['New York', -74.01, 40.71, 'London', -.13, 51.51], ['London', -.13, 51.51, 'Mumbai', 72.88, 19.08],
  ['San Francisco', -122.42, 37.77, 'Tokyo', 139.69, 35.69], ['London', -.13, 51.51, 'Cape Town', 18.42, -33.92], ['New York', -74.01, 40.71, 'Tokyo', 139.69, 35.69],
  ['London', -.13, 51.51, 'Sydney', 151.21, -33.87],
].map(([a, ax, ay, b, bx, by]) => ({ a, b, from: [ax, ay], to: [bx, by], m: metres([ax, ay], [bx, by]) })).sort((p, q) => p.m - q.m);
export const longestHop = dist => HOPS.filter(h => h.m <= dist).at(-1) ?? null;

const PEAKS = [['Everest', 8849], ['Mont Blanc', 4806], ['Ben Nevis', 1345], ['the Eiffel Tower', 330]];
/** The grandest thing climbed at least twice, or the smallest one on the list. */
/** Rounds down, so it's never a boast too far. */
export const timesUp = (gain, [name, h] = peakFor(gain)) => { const n = gain / h; return `${n >= 2 ? Math.floor(n) : (Math.floor(n * 10) / 10).toFixed(1).replace(/\.0$/, '')} times up ${name}`; };
export const peakFor = gain => PEAKS.find(([, h]) => gain >= h * 2) ?? PEAKS.at(-1);

const key = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
export function dayStats(acts) {
  const days = [...new Set(acts.map(a => key(a.date)))].sort((a, b) => a - b); let streak = 0, run = 0;
  days.forEach((d, i) => { run = i && d === days[i - 1] + 1 ? run + 1 : 1; streak = Math.max(streak, run); });
  return { active: days.length, streak };
}
export function monthHours(acts) { const m = Array(12).fill(0); for (const a of acts) m[a.date.getMonth()] += a.moving / 3600; return m; }

const TOP = 440, BOTTOM = 1040, MONTHS = 'JFMAMJJASOND';

/** One mountain for every time up it. They fill from the bottom, and the last stops where the year did. */
export function drawClimb({ ctx, T, L, R, hexA }, gain, u) {
  const n = gain / peakFor(gain)[1], count = Math.min(60, Math.max(1, Math.ceil(n))), each = Math.max(1, n / 60), cols = count === 1 ? 1 : count <= 4 ? 2 : count <= 12 ? 3 : count <= 20 ? 4 : count <= 35 ? 5 : 6;
  const rows = Math.ceil(count / cols), w = (R - L) / cols, h = Math.min((BOTTOM - TOP) / rows, w * .85), filled = n / each * easeInOut(u / .62), y0 = BOTTOM - (BOTTOM - TOP - h * rows) / 2;
  for (let i = 0; i < count; i++) {
    const x = L + (i % cols) * w, top = y0 - h * (Math.floor(i / cols) + 1), k = clamp(filled - i), P = (a, b) => [x + w * (.04 + .92 * a), top + h * (.1 + .86 * b)];
    const trace = pts => { ctx.beginPath(); pts.forEach(p => ctx.lineTo(...P(...p))); ctx.closePath(); };
    const body = [[0, 1], [.16, .74], [.24, .78], [.4, .3], [.46, .34], [.55, 0], [.64, .2], [.69, .18], [.82, .6], [.87, .57], [1, 1]];
    trace(body); ctx.fillStyle = hexA(T.paper, .1); ctx.fill();
    if (k <= 0) continue;
    ctx.save(); ctx.beginPath(); ctx.rect(x, top + h * (.1 + .86 * (1 - k)), w, h); ctx.clip();
    trace(body); ctx.fillStyle = T.fresh; ctx.fill();
    trace([[.55, 0], [.64, .2], [.69, .18], [.82, .6], [.87, .57], [1, 1], [.66, 1], [.72, .7], [.6, .5], [.62, .3]]); ctx.fillStyle = hexA(T.light ? '#ffffff' : T.ink, .28); ctx.fill(); // the shaded side
    trace([[.55, 0], [.64, .2], [.6, .27], [.56, .2], [.52, .3], [.47, .24], [.46, .34], [.44, .33]]); ctx.fillStyle = T.light ? '#ffffff' : T.paper; ctx.fill(); // snow
    ctx.restore();
  }
}

/** For a shorter year: one bar for every marathon's worth of distance. */
export function drawMarathons({ ctx, text, T, L, R, hexA }, dist, u) {
  const n = dist / 42195, rows = Math.ceil(n), h = Math.min(96, (BOTTOM - TOP) / rows), filled = n * easeInOut(u / .6), y0 = BOTTOM - h * rows;
  for (let i = 0; i < rows; i++) {
    const y = y0 + i * h, k = clamp(filled - i), bar = (w, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(L + 64, y + h * .2, w, h * .6, h * .16); ctx.fill(); };
    text(String(i + 1), L, y + h * .5 + 15, 42, { a: .75 }); bar(R - L - 64, hexA(T.paper, .12)); if (k > 0) bar((R - L - 64) * k, T.fresh);
  }
}

/** Hours in each month. The biggest month stands out. */
export function drawTime({ ctx, text, T, L, R, hexA }, acts, u) {
  const m = monthHours(acts), top = Math.max(...m, 1), w = (R - L) / 12, best = m.indexOf(top);
  m.forEach((v, i) => {
    const k = easeOut((u - .04 - i * .03) / .22), x = L + i * w, h = (BOTTOM - TOP - 110) * v / top * k;
    ctx.fillStyle = i === best ? T.fresh : hexA(T.settled, .55); ctx.beginPath(); ctx.roundRect(x + 6, BOTTOM - 56 - h, w - 12, Math.max(h, 4), [8, 8, 0, 0]); ctx.fill();
    text(MONTHS[i], x + w / 2, BOTTOM, 40, { align: 'center', a: i === best ? 1 : .7 });
    if (i === best && k > .9) text(`${Math.round(v)} h`, x + w / 2, BOTTOM - 72 - h, 46, { align: 'center', color: T.fresh });
  });
}

/** Every day of the year as a dot, a row for each month. Active days light up in order. */
export function drawDays({ ctx, text, T, L, R, hexA }, acts, year, races, u) {
  const on = new Set(acts.map(a => key(a.date))), raced = new Set(races.map(a => key(a.date))), reach = easeInOut(u / .6) * 366, row = (BOTTOM - TOP) / 12, x0 = L + 58, col = (R - x0) / 31; let n = 0;
  for (let m = 0; m < 12; m++) {
    const y = TOP + row * (m + .5); text(MONTHS[m], L, y + 14, 40, { a: .75 });
    for (let d = 1, last = new Date(year, m + 1, 0).getDate(); d <= last; d++, n++) {
      const k = key(new Date(year, m, d)), lit = on.has(k) && n <= reach, pop = lit ? 1 + .7 * Math.exp(-(reach - n) / 9) : 1;
      ctx.fillStyle = !lit ? hexA(T.paper, .16) : raced.has(k) ? T.race : T.fresh; ctx.beginPath(); ctx.arc(x0 + col * (d - .5), y, (lit ? 10.5 : 5) * clamp(pop, 1, 1.6), 0, 7); ctx.fill();
    }
  }
}
