// Decides what happens when. Everything is in seconds from the start of the film.
// All cuts land on half-seconds, i.e. on the beat of any 120 BPM song.
import { clamp, metres } from './geo.js';

export const FILM = { length: 30, fps: 30, intro: 3, finale: 24, teaser: 27 };

/** Groups activities into places, 45 km apart or more. The biggest group is "home". */
export function findPlaces(acts) {
  const places = [];
  for (const a of acts) {
    a.place = null; if (!a.track) continue;
    const p = a.track[0];
    let c = places.find(c => metres(c.at, p) < 45000);
    if (!c) places.push(c = { at: p, acts: [] });
    c.acts.push(a); a.place = c;
  }
  return places.sort((a, b) => b.acts.length - a.acts.length);
}

export function buildTimeline(acts, raceIds) {
  acts = [...acts].sort((a, b) => a.date - b.date);
  const places = findPlaces(acts), home = places[0] ?? null;
  const races = acts.filter(a => raceIds.has(a.id)).slice(0, 6);
  const raceLen = races.length > 4 ? 2 : 2.5;

  // Split the year at each race. With no races, split it into four even parts.
  const chunks = []; let cur = [];
  if (races.length) {
    for (const a of acts) { if (races.includes(a)) { chunks.push(cur, a); cur = []; } else cur.push(a); }
    chunks.push(cur);
  } else for (let i = 0; i < 4; i++) chunks.push(acts.slice(Math.round(i * acts.length / 4), Math.round((i + 1) * acts.length / 4)));

  const builds = chunks.filter(c => Array.isArray(c) && c.length);
  const total = FILM.finale - FILM.intro, spare = total - raceLen * races.length;
  // Share the spare time by number of activities, at least 1 s each, in half-second steps.
  const n = builds.reduce((s, c) => s + c.length, 0) || 1;
  const lens = builds.map(c => Math.max(1, Math.round(2 * spare * c.length / n) / 2));
  for (let guard = 0; builds.length && guard < 200; guard++) {
    const diff = spare - lens.reduce((s, x) => s + x, 0); if (Math.abs(diff) < .01) break;
    const i = lens.indexOf(Math.max(...lens));
    lens[i] += Math.sign(diff) * .5;
  }
  const stretch = builds.length ? 0 : spare / Math.max(1, races.length); // a year of nothing but races

  const beats = []; let t = FILM.intro, b = 0;
  for (const c of chunks) {
    if (Array.isArray(c)) {
      if (!c.length) continue;
      const len = lens[b++], votes = new Map();
      for (const a of c) if (a.place) votes.set(a.place, (votes.get(a.place) ?? 0) + 1);
      const place = [...votes].sort((x, y) => y[1] - x[1])[0]?.[0] ?? home;
      c.forEach((a, k) => { a.t0 = t + .1 + (len - .55) * (k / Math.max(1, c.length)); a.t1 = a.t0 + .45; });
      beats.push({ kind: 'build', t0: t, t1: t + len, place, acts: c }); t += len;
    } else {
      const len = raceLen + stretch;
      c.t0 = t + .15; c.t1 = t + 1.25;
      beats.push({ kind: 'race', t0: t, t1: t + len, race: c, place: c.place ?? home, slam: t + .5 }); t += len;
    }
  }
  return { acts, places, home, races, beats };
}

export function totalsAt(acts, t) {
  const s = { n: 0, dist: 0, moving: 0, gain: 0 };
  for (const a of acts) {
    const k = clamp((t - a.t0) / (a.t1 - a.t0)); if (!k) continue;
    if (k > .5) s.n++;
    s.dist += a.dist * k; s.moving += a.moving * k; s.gain += a.gain * k;
  }
  return s;
}

/** The calendar date the film has reached at time t. */
export function dateAt(acts, t) {
  let d = acts[0]?.date;
  for (const a of acts) { if (a.t0 <= t) d = a.date; else break; }
  return d;
}
