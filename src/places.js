// Where the year happened: groups activities into places and names each one after a nearby town.
import towns from '../data/places.js';
import { metres } from './geo.js';

export const AWAY = 100000; // metres from home before somewhere counts as travel

/** A well-known town close by beats a hamlet that is slightly closer. */
export function nameFor(at) {
  let best = null, low = Infinity, near = null, gap = Infinity;
  for (const [name, la, lo, rank] of towns) {
    if (Math.abs(la - at[1]) > 3) continue;
    const km = metres(at, [lo, la]) / 1000;
    if (km < gap) { gap = km; near = name; }
    if (km < 60 && km + rank * 3 < low) { low = km + rank * 3; best = name; }
  }
  return best ?? (gap < 250 ? `Near ${near}` : 'Off the map');
}

/**
 * Groups activities into places, 45 km apart or more. The biggest group is "home".
 * skip: keys of places the person left out. Their activities still count, but aren't drawn or named.
 */
export function findPlaces(acts, skip = new Set()) {
  const places = [];
  for (const a of acts) {
    a.place = null; if (!a.track) continue;
    const p = a.track[0];
    let c = places.find(c => metres(c.at, p) < 45000);
    if (!c) places.push(c = { at: p, acts: [] });
    c.acts.push(a); a.place = c;
  }
  places.sort((a, b) => b.acts.length - a.acts.length);
  const used = new Map();
  for (const p of places) {
    p.name = nameFor(p.at); p.away = metres(places[0].at, p.at);
    const n = used.get(p.name) ?? 0; used.set(p.name, n + 1); p.key = n ? `${p.name} ${n + 1}` : p.name;
  }
  return places.filter((p, i) => { if (!i || !skip.has(p.key)) return true; for (const a of p.acts) a.place = null; return false; });
}

/** Each place's most telling stay, best first: races, then distance, then how much was done there. */
export function findVisits(acts, places, raceIds) {
  const visits = []; let cur = null, from = places[0];
  for (const a of acts) {
    if (!a.place) { cur?.acts.push(a); continue; } // indoors: same place as the day before
    if (a.place.away < AWAY) cur = null;
    else if (cur?.place !== a.place) visits.push(cur = { place: a.place, from, acts: [] });
    cur?.acts.push(a); from = a.place;
  }
  const best = new Map();
  for (const v of visits) {
    while (!v.acts.at(-1).place) v.acts.pop();
    v.score = 2 * v.acts.some(a => raceIds.has(a.id)) + Math.log10(v.place.away / 1000) + .4 * Math.log2(1 + v.acts.length);
    if (!(best.get(v.place)?.score >= v.score)) best.set(v.place, v);
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}
