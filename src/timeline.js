// Decides what happens when. Everything is in seconds from the start of the film.
// All cuts land on half-seconds, i.e. on the beat of any 120 BPM song.
import { clamp, metres } from './geo.js';
import { recipe } from './rules.js';
import { AWAY, findPlaces, findVisits } from './places.js';

export const FPS = 30;

/**
 * Beats, in order:
 *   build   routes draw in one place while the counters run
 *   arrive  the globe turns from the last place to a new one, and its name lands
 *   race    a featured race with its bib
 *   stat    a number worth showing off, with a picture of its own
 *   map     everywhere the year went (only if there was travel)
 * How many of each, and how long, comes from recipe() in rules.js.
 */
export function buildTimeline(acts, raceIds, skip, { length = 30, focus = [], next = true } = {}) {
  const rule = recipe(length, focus, next), { time } = rule, total = time.finale - time.intro;
  acts = [...acts].sort((a, b) => a.date - b.date);
  const places = findPlaces(acts, skip), home = places[0] ?? null;
  const races = acts.filter(a => raceIds.has(a.id)).slice(0, rule.maxRaces), isRace = new Set(races), ids = new Set(races.map(a => a.id));

  // Add trips, best first, for as long as they fit with every shot at its shortest...
  let trips = [];
  for (const v of findVisits(acts, places, ids)) {
    if (trips.length >= rule.maxTrips) break;
    if (trips.some(o => metres(o.place.at, v.place.at) < AWAY)) continue;
    if (layOut([...trips, v], 9)) trips = [...trips, v];
  }
  // ...then give the shots back as much of their full length as there's room for.
  let plan = null;
  for (let trim = 0; trim < 9 && !plan; trim += .5) { const p = layOut(trips, trim); if (p && p.spare >= (p.list.some(b => b.kind === 'build') ? rule.home.share * total : 0)) plan = p; }
  plan ??= layOut(trips, 9) ?? layOut([], 9, 1);

  function layOut(chosen, trim, atLeast = rule.home.keep) {
    const len = ({ want, min }) => Math.max(min, want - trim), start = new Map(chosen.map(v => [v.acts[0], v])), inside = new Map(chosen.flatMap(v => v.acts.map(a => [a, v])));
    let list = [], cur = null;
    const group = (a, v) => { if (!cur || cur.visit !== v) list.push(cur = { kind: 'build', acts: [], visit: v, min: v ? rule.away.min : 1 }); cur.acts.push(a); };
    for (const a of acts) {
      const v = inside.get(a) ?? null;
      if (start.has(a)) { list.push({ kind: 'arrive', len: len(rule.arrive), visit: v, place: v.place, from: v.from, date: a.date, acts: [] }); cur = null; }
      if (isRace.has(a)) { list.push({ kind: 'race', len: len(rule.race), race: a, acts: [] }); cur = null; } else group(a, v);
    }
    for (const stat of rule.stats) list.push({ kind: 'stat', len: rule.stat, stat, acts: [] });
    if (rule.map && places.some(p => p.away >= AWAY)) list.push({ kind: 'map', len: len(rule.map), acts: [] });
    const spare = total - list.reduce((s, b) => s + (b.len ?? 0), 0); if (spare < 0) return null;
    // Fold short stretches into the shot that follows, until the rest fit. Their activities still count.
    const next = b => list[list.indexOf(b) + 1], fold = b => { const n = next(b); n.acts = [...b.acts, ...n.acts]; list = list.filter(x => x !== b); };
    const raced = new Set(list.filter(b => b.race).map(b => inside.get(b.race)));
    for (const b of list.filter(b => b.kind === 'build' && b.visit && raced.has(b.visit) && b.acts.length < 3 && next(b))) fold(b);
    const builds = () => list.filter(b => b.kind === 'build'), atHome = () => builds().filter(b => !b.visit), keep = Math.min(atLeast, atHome().length);
    while (builds().reduce((s, b) => s + b.min, 0) > spare) {
      const small = atHome().filter(next).sort((a, b) => a.acts.length - b.acts.length)[0];
      if (!small || atHome().length <= keep) return null;
      fold(small);
    }
    return { list, spare };
  }

  // Share the spare time by number of activities, in half-second steps.
  const { list, spare } = plan, builds = list.filter(b => b.kind === 'build'), weight = b => b.acts.length * (b.visit ? rule.away.weight : 1), n = builds.reduce((s, b) => s + weight(b), 0) || 1;
  for (const b of builds) b.len = Math.max(b.min, Math.round(2 * spare * weight(b) / n) / 2);
  for (let guard = 0; builds.length && guard < 400; guard++) {
    const diff = spare - builds.reduce((s, b) => s + b.len, 0); if (Math.abs(diff) < .01) break;
    builds.reduce((m, b) => b.len - b.min > m.len - m.min ? b : m).len += Math.sign(diff) * .5;
  }
  // A year of nothing but races: they share the rest, in half-second steps.
  if (!builds.length) { const r = list.filter(b => b.race); for (let k = 0; r.length && k < spare * 2 - .01; k++) r[k % r.length].len += .5; }
  // No shot of the same hills should outstay its welcome, so cut long stretches into parts.
  const parts = b => {
    if (b.kind !== 'build' || b.len <= 7 || b.acts.length < 2) return [b];
    const k = Math.min(b.acts.length, Math.ceil(b.len / 5.5)), cut = i => Math.round(i * b.len * 2 / k) / 2;
    return Array.from({ length: k }, (_, i) => ({ ...b, len: cut(i + 1) - cut(i), acts: b.acts.slice(Math.round(i * b.acts.length / k), Math.round((i + 1) * b.acts.length / k)) }));
  };

  const beats = []; let t = time.intro;
  for (const { kind, len, acts: c, race, place, from, date, stat } of list.flatMap(parts)) {
    const beat = { kind, t0: t, t1: t + len, acts: c };
    // Activities folded into a race are counted just before it starts.
    const span = race ? .1 : len - .55, end = race ? .04 : .45;
    c.forEach((a, k) => { a.t0 = t + (race ? 0 : .1) + span * (k / Math.max(1, c.length)); a.t1 = a.t0 + end; });
    if (kind === 'build') {
      const votes = new Map(); for (const a of c) if (a.place) votes.set(a.place, (votes.get(a.place) ?? 0) + 1);
      beat.place = [...votes].sort((x, y) => y[1] - x[1])[0]?.[0] ?? home;
    } else if (race) {
      race.t0 = t + .15; race.t1 = t + 1.25; Object.assign(beat, { race, place: race.place ?? home, slam: t + .5 });
    } else Object.assign(beat, { place, from, date, stat });
    beats.push(beat); t += len;
  }
  // The contour wipe means "somewhere new": the first landing, each flight, and next year. Every other cut is straight.
  const wipes = [...new Set([time.intro, ...beats.filter(b => b.kind === 'arrive').map(b => b.t0), ...next ? [time.teaser] : []])];
  return { acts, places, home, races, beats, time, rule, wipes, away: places.filter(p => p.away >= AWAY) };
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
