// The part of the editor for a film of one activity: which one, what it's called, and where it was.
import { floorFor } from './strava.js';

/** A film needs a route to draw, a race that gets the race floor, or someone's own video or photo behind it. */
export const canFilm = (a, kind, title = '', own = false) => own || !!a.track || (kind === 'race' && !!floorFor(a, title));
const newest = acts => [...acts].sort((a, b) => b.date - a.date);
/** What to offer, newest first: the likely ones, then everything else. */
export const choices = (acts, kind) => { const fits = a => a.race === (kind === 'race'); return { likely: newest(acts.filter(fits)), rest: newest(acts.filter(a => !fits(a))) }; };
/** What to start with: the newest likely one with something to draw. Without a known race, the longest effort is the best guess. */
export function firstPick(acts, kind, name = '') {
  const { likely, rest } = choices(acts, kind), ok = a => canFilm(a, kind), other = rest.filter(ok);
  return likely.find(a => a.name === name && ok(a)) ?? likely.find(ok) ?? (kind === 'race' ? other.sort((a, b) => b.elapsed - a.elapsed)[0] : other[0]) ?? likely[0] ?? rest[0] ?? null;
}

/** Fills the menu of activities. Ones that can't be filmed stay in the list, with the reason. */
export function fillMenu(menu, acts, kind, id, describe, own = false) {
  const option = a => { const ok = canFilm(a, kind, '', own), o = new Option(`${describe(a)}${ok ? '' : ', no route, so it needs your own video or photo'}`, a.id, false, a.id === id); o.disabled = !ok && a.id !== id; return o; };
  const group = (label, list) => { if (!list.length) return []; const g = document.createElement('optgroup'); g.label = label; g.append(...list.map(option)); return [g]; };
  const { likely, rest } = choices(acts, kind);
  menu.replaceChildren(...group(kind === 'race' ? 'Races' : 'Workouts', likely), ...group(kind === 'race' ? 'Everything else' : 'Races', rest));
}

export const slug = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
