// The rulebook: what each length and emphasis allows. The editor and the film both read it, so
// they always agree. Times are in seconds, on half-seconds, to stay on the beat at 120 BPM.

/** intro = opening globe, finale = totals begin, teaser = next year begins. need = activities it takes to fill it. */
export const TIMES = {
  20: { length: 20, intro: 2, finale: 15, teaser: 17.5, need: 0 },
  30: { length: 30, intro: 3, finale: 24, teaser: 27, need: 0 },
  45: { length: 45, intro: 3, finale: 37.5, teaser: 41, need: 20 },
  60: { length: 60, intro: 3, finale: 52, teaser: 56, need: 40 },
};
export const LENGTHS = [20, 30, 45, 60];
export const lengthName = n => n === 60 ? '1 minute' : `${n} seconds`;

/**
 * A film of one activity. intro = the globe, stop = the things being shown off, one after the other for the same time each,
 * finish = the bib or the totals. With nothing to stop for, the route gets that time.
 */
const half = x => Math.round(x * 2) / 2, within = (x, lo, hi) => Math.min(hi, Math.max(lo, half(x)));
export const RECAP_LENGTHS = [15, 20, 30];
/** Over someone's own video, length can be any half-second from 6, because a clip may run out early. */
export function recapTimes(length = 20, stops = 1) {
  if (!(length >= 6 && length <= 30)) length = 20;
  const finish = length - within(length * .2, 2.5, 5), n = Math.min(stops, recapMax(length)), each = within(length * [0, .18, .126, .1][n], 2.5, 5);
  return { length, intro: within(length * .12, 1, 3), stop: finish - n * each, finish };
}
/** How many things a film of one activity has time to stop for. */
export const recapMax = length => length >= 25 ? 3 : length >= 18 ? 2 : length >= 12 ? 1 : 0;

/** What a film of one race or workout can show off, in the order it appears. why explains a no. */
export const HIGHLIGHTS = {
  gain: { label: () => 'Total climbing', why: 'needs heights and at least 30 m of climbing' },
  climb: { label: () => 'Biggest climb', why: 'needs a climb of at least 50 m' },
  pace: { label: (metric, wheels) => wheels ? 'Average speed' : 'Average pace', why: 'needs times and a route of at least 2 km, and isn\'t for swims' },
  split: { label: metric => metric ? 'Fastest kilometre' : 'Fastest mile', why: 'needs times and a route of at least 2 km, and isn\'t for swims' },
  hr: { label: () => 'Heart rate', why: 'wasn\'t recorded, or isn\'t in this file' },
};
/** The same as check(), for one activity. has(key) says whether the activity has it. */
export function checkRecap(has, length, wish = []) {
  const max = recapMax(length), fits = [...new Set(wish)].filter(k => HIGHLIGHTS[k] && has(k)).slice(0, max), keys = Object.keys(HIGHLIGHTS), focus = keys.filter(k => fits.includes(k));
  return { max, focus, focuses: keys.map(key => ({ key, why: !has(key) ? HIGHLIGHTS[key].why : !max || max > 1 && focus.length >= max && !focus.includes(key) ? 'full' : '' })) };
}

/** has(facts) says whether the year has enough of it to be worth showing off; why explains a no. */
export const FOCUS = {
  races: { label: 'Races', has: f => f.races > 0, why: 'Add a race below first' },
  travel: { label: 'Travel', has: f => f.away > 0, why: 'Needs a trip 100 km or more from home' },
  distance: { label: 'Distance', has: f => f.dist >= 50000, why: 'Needs at least 50 km in the year' },
  climb: { label: 'Climbing', has: f => f.gain >= 500, why: 'Needs at least 500 m of climbing' },
  time: { label: 'Time', has: f => f.moving >= 36000, why: 'Needs at least 10 hours in the year' },
  days: { label: 'Showing up', has: f => f.days >= 12, why: 'Needs at least 12 active days' },
};
export const STATS = ['distance', 'climb', 'time', 'days']; // these get a shot of their own

/** Without next year at the end, the year gets most of that time and the totals hold half a second longer. */
const withoutNext = T => ({ ...T, finale: T.finale + T.length - T.teaser - .5, teaser: T.length });

/** What a film of this length, with this emphasis, is made of. next: whether it ends on next year. */
export function recipe(length = 30, focus = [], next = true) {
  const at = (...v) => v[LENGTHS.indexOf(length)], races = focus.includes('races'), travel = focus.includes('travel'), only = focus.length > 0;
  return {
    time: next ? TIMES[length] : withoutNext(TIMES[length]),
    maxFocus: at(1, 2, 3, 4),
    // Emphasise something and it gets more and longer shots. Everything else makes room.
    maxRaces: races ? at(4, 6, 10, 12) : only ? at(2, 4, 6, 8) : at(3, 6, 8, 12),
    maxTrips: travel ? at(3, 5, 8, 12) : only ? at(0, 2, 4, 5) : at(1, 5, 6, 8),
    race: races ? { want: at(2.5, 3, 3.5, 4), min: at(2, focus.length > 1 ? 2 : 2.5, focus.length > 2 ? 2 : 2.5, 2.5) } : { want: at(2, 2.5, 3, 3), min: 2 },
    arrive: travel ? { want: at(1.5, 2, 2, 2.5), min: 1.5 } : { want: at(1.5, 1.5, 2, 2), min: 1.5 },
    map: travel ? { want: at(2, 3, 3, 3.5), min: 2 } : length === 20 ? null : { want: at(0, 2, 2.5, 3), min: 2 },
    stat: at(2, 2.5, 3, 3.5),
    stats: STATS.filter(k => focus.includes(k)),
    away: { min: at(1, 1.5, 1.5, 2), weight: travel ? 4 : length > 30 ? 2 : 1 }, // share of the time spent where you travelled
    home: { keep: travel || length === 20 ? 1 : 2, share: only ? .15 : .3 },
    lead: focus.find(k => k === 'distance' || k === 'climb' || k === 'time') ?? null, // the biggest number on screen
  };
}

/** Numbers the rules need. away = places travelled to. */
export function factsOf(acts, races, away) {
  const sum = k => acts.reduce((s, a) => s + a[k], 0);
  return { acts: acts.length, races, away, dist: sum('dist'), gain: sum('gain'), moving: sum('moving'), days: new Set(acts.map(a => a.date.toDateString())).size };
}

/**
 * Turns a wish into something that works, and explains what isn't available.
 * Returns { length, focus, lengths: [{value, why}], focuses: [{key, label, why}] }; an empty why means it can be chosen.
 */
export function check(facts, length, focus) {
  const short = n => facts.acts < TIMES[n].need ? `Needs ${TIMES[n].need} activities. This year has ${facts.acts}` : '';
  if (!TIMES[length]) length = 30;
  while (short(length)) length = LENGTHS[LENGTHS.indexOf(length) - 1];
  const max = recipe(length).maxFocus;
  focus = [...new Set(focus)].filter(k => FOCUS[k]?.has(facts)).slice(0, max);
  return {
    length, focus, max,
    lengths: LENGTHS.map(value => ({ value, why: short(value) })),
    focuses: Object.entries(FOCUS).map(([key, f]) => ({ key, label: f.label, why: !f.has(facts) ? f.why : max > 1 && focus.length >= max && !focus.includes(key) ? 'full' : '' })),
  };
}
