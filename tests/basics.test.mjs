import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, readActivities, prepareTracks, looksLikeRace, floorFor } from '../src/strava.js';
import { readGpx, readTcx } from '../src/tracks.js';
import { buildTimeline, totalsAt } from '../src/timeline.js';
import { TIMES, LENGTHS, FOCUS, recipe, factsOf, check } from '../src/rules.js';
import { dayStats, longestHop, peakFor, timesUp } from '../src/spotlight.js';
import { spread } from '../src/relief.js';
import { sampleData } from '../src/sample.js';
import { metres } from '../src/geo.js';
import { ridgeHeights } from '../src/ridge.js';
import { nameFor } from '../src/places.js';
import { THEMES } from '../src/themes.js';
import { RELEASES, VERSION } from '../src/changelog.js';
import { FLOORS, MOVES, onLoop, lightsAt, leaderAt } from '../src/arena.js';

const FILM = TIMES[30];
const sample = () => sampleData(2026).acts;
const raceIds = a => new Set(a.filter(x => x.race).map(x => x.id));

test('CSV copes with commas, quotes and line breaks inside a cell', () => {
  assert.deepEqual(parseCsv('a,"b, ""c""\nd",e\n1,2,3'), [['a', 'b, "c"\nd', 'e'], ['1', '2', '3']]);
});
test('Strava CSV uses the metres column, not the kilometres one', async () => {
  const csv = 'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Filename,Moving Time,Distance,Elevation Gain\n7,"Dec 6, 2026, 3:04:05 PM",CIM,Run,11000,42.2,activities/7.gpx,10900,42195.0,120';
  const [a] = await readActivities(new Map([['export_1/activities.csv', async () => new TextEncoder().encode(csv)]]));
  assert.equal(a.dist, 42195); assert.equal(a.file, 'export_1/activities/7.gpx'); assert.equal(a.date.toISOString(), '2026-12-06T15:04:05.000Z'); assert.ok(a.race);
});
test('race names', () => {
  for (const n of ['SoCal Beast', 'Berlin Marathon', 'HYROX Pro', 'Eugene Half', 'Spartan Ultra 50K', 'DEKA FIT Anaheim']) assert.ok(looksLikeRace(n), n);
  for (const n of ['Morning Run', 'Marathon pace workout', 'HYROX training', 'Half marathon prep', 'Easy 30k']) assert.ok(!looksLikeRace(n), n);
});
test('hybrid fitness races get a race floor, races with a route do not', () => {
  const a = (name, type = 'Workout', track = null, dist = 0) => ({ name, type, track, dist }), gps = [[0, 0], [1, 1]];
  assert.equal(floorFor(a('HYROX Dallas', 'Run', gps, 8000)), 'hyrox'); assert.equal(floorFor(a('Functional Strength Training', 'Functional Strength Training'), 'Hyrox Berlin'), 'hyrox');
  assert.equal(floorFor(a('Indoor Fitness Race'), 'City Marathon'), '', 'the bib has the last word');
  for (const x of [a('DEKA Strong'), a('Indoor Fitness Race'), a('Saturday throwdown', 'Crossfit')]) assert.equal(floorFor(x), 'hybrid', x.name);
  for (const x of [a('Berlin Marathon', 'Run', gps, 42195), a('Spartan Beast'), a('Indoor 5K race'), a('Track race', 'Run'), a('State championships', 'Weight Training')]) assert.equal(floorFor(x), '', x.name);
});
test('race floor: the loop is closed and even, and every station lights up in order before the shot ends', () => {
  let p = onLoop(0); for (let d = .1; d < 120; d += .1) { const q = onLoop(d); assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1]) < .11); p = q; }
  for (const len of [2, 2.5, 4, 6]) { const l = lightsAt(len); assert.equal(l.length, 8); assert.ok(l.every((v, i) => v > (l[i - 1] ?? 0) && v < len - .4)); let was = -99; for (let s = 0; s <= len; s += .02) { const d = leaderAt(s, len); assert.ok(d >= was); was = d; } }
});
test('race floor: every station has a move, and no athlete ever breaks', () => {
  for (const f of Object.values(FLOORS)) { assert.equal(f.stations.length, 8); for (const [, move] of f.stations) assert.ok(MOVES[move], move); }
  for (const [name, move] of Object.entries(MOVES)) for (let s = 0; s < 8; s += .03) { const { at, pose, things } = move(s); assert.ok(Math.abs(at) < 2.4, name); for (const v of [pose, things.map(t => t.slice(1))].flat(9)) if (typeof v !== 'string') assert.ok(Number.isFinite(v), name); assert.ok(pose[0][1] > .1 && pose[3].every(f => f[1] >= 0), name); }
});
test('GPX and TCX', () => {
  assert.deepEqual(readGpx('<trkpt lat="1.5" lon="2.5"><ele>3</ele></trkpt><trkpt lon="4" lat="3"/>'), [[2.5, 1.5], [4, 3]]);
  assert.deepEqual(readTcx('<LatitudeDegrees>1</LatitudeDegrees>\n<LongitudeDegrees>2</LongitudeDegrees>'), [[2, 1]]);
});
test('privacy: nothing is drawn near a frequent start, whatever the random offset', () => {
  const home = [-121.02, 39.26], acts = Array.from({ length: 12 }, (_, i) => ({ id: String(i), track: Array.from({ length: 400 }, (_, k) => [home[0] + Math.sin(k / 399 * Math.PI) * .03 * Math.cos(i), home[1] + Math.sin(k / 399 * Math.PI) * .03 * Math.sin(i)]) }));
  for (let run = 0; run < 25; run++) for (const a of prepareTracks(acts, new Set(['3']), true)) for (const p of a.track ?? []) assert.ok(metres(home, p) > 175);
});
test('timeline fills the film exactly, on half-second cuts, for any number of races', () => {
  for (let n = 0; n <= 6; n++) {
    const acts = sample(), pool = acts.filter(a => a.track), ids = new Set(Array.from({ length: n }, (_, i) => pool[Math.floor((i + .5) * pool.length / Math.max(n, 1))].id));
    const { beats } = buildTimeline(acts, ids); let t = FILM.intro;
    for (const b of beats) { assert.ok(Math.abs(b.t0 - t) < 1e-6); assert.ok(b.t1 - b.t0 >= .99); assert.equal(b.t1 * 2 % 1, 0); t = b.t1; }
    assert.equal(t, FILM.finale); assert.equal(beats.filter(b => b.kind === 'race').length, n);
  }
});
test('counters finish on the true totals', () => {
  const acts = sample(), tl = buildTimeline(acts, raceIds(acts)), q = totalsAt(tl.acts, FILM.finale);
  assert.equal(q.n, acts.length); assert.ok(Math.abs(q.dist - acts.reduce((s, a) => s + a.dist, 0)) < 1);
});
test('odd years: one activity, only indoor, only races', () => {
  const one = sample().slice(0, 1); assert.equal(buildTimeline(one, new Set()).beats.at(-1).t1, FILM.finale);
  const indoor = sample().filter(a => !a.track); assert.equal(buildTimeline(indoor, new Set()).home, null);
  const races = sample().filter(a => a.race); assert.equal(buildTimeline(races, raceIds(races)).beats.at(-1).t1, FILM.finale);
});

test('The playback ridge covers the year and is flat before and after it', () => {
  const a = sample(), h = ridgeHeights(buildTimeline(a, raceIds(a))), at = t => h[Math.round(t / FILM.length * (h.length - 1))];
  assert.ok(Math.max(...h) > .9); assert.ok(h.every(v => v >= 0 && v <= 1));
  assert.ok(at(1) < .02); assert.ok(at(28) < .02); assert.ok(at(12) > 0);
  assert.ok(ridgeHeights(buildTimeline([], new Set())).every(v => v === 0));
});

test('Every theme is complete and its words are readable', () => {
  const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  for (const [key, t] of Object.entries(THEMES)) {
    for (const k of ['ink', 'paper', 'low', 'mid', 'high', 'snow', 'sun', 'sea', 'fresh', 'settled', 'race']) assert.match(t[k] ?? '', /^#[0-9a-f]{6}$/i, `${key}.${k}`);
    assert.equal(t.sky.length, 3); assert.equal(t.dawn.length, 4); for (const c of [...t.sky, ...t.dawn]) assert.match(c, /^#[0-9a-f]{6}$/i, key);
    assert.ok(contrast(t.paper, t.ink) >= 7, `${key}: paper on ink`); assert.ok(contrast(t.fresh, t.ink) >= 4.5, `${key}: fresh on ink`);
    assert.equal(lum(t.ink) > lum(t.paper), !!t.light, `${key}: light should be set only when ink is paler than paper`);
  }
});

const cuts = (beats, FILM = TIMES[30]) => { let t = FILM.intro; for (const b of beats) { assert.ok(Math.abs(b.t0 - t) < 1e-6); assert.ok(b.t1 - b.t0 >= .99); assert.equal(b.t1 * 2 % 1, 0); t = b.t1; } assert.equal(t, FILM.finale); };
const loop = ([x, y]) => [[x, y], [x + .02, y + .01], [x + .01, y + .03]];

test('travel: each trip gets a flight, then its own shot, and the map closes the year', () => {
  const a = sample(), tl = buildTimeline(a, raceIds(a)), fly = tl.beats.filter(b => b.kind === 'arrive'); cuts(tl.beats);
  assert.deepEqual(fly.map(b => b.place.name), ['Cape Town', 'Boulder', 'Funchal']);
  for (const b of fly) assert.equal(tl.beats[tl.beats.indexOf(b) + 1].place, b.place);
  assert.equal(tl.beats.at(-1).kind, 'map');
  assert.ok(tl.acts.every((x, i) => !i || x.t0 >= tl.acts[i - 1].t0 - 1e-9), 'activities appear in date order');
});
test('travel: a place left out is never drawn or named, but still counts', () => {
  const a = sample(), tl = buildTimeline(a, raceIds(a), new Set(['Boulder'])); cuts(tl.beats);
  assert.ok(!tl.places.some(p => p.name === 'Boulder')); assert.equal(totalsAt(tl.acts, FILM.finale).n, a.length);
});
test('travel: a year at home has no flights and no map', () => {
  const a = sample().filter(x => !x.track || metres(x.track[0], [11.395, 47.262]) < 1e5), tl = buildTimeline(a, raceIds(a));
  assert.ok(tl.beats.every(b => b.kind === 'build' || b.kind === 'race')); assert.equal(tl.away.length, 0);
});
test('travel: any mix of trips and races still fills the film exactly', () => {
  let seed = 7; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let run = 0; run < 400; run++) {
    const spots = Array.from({ length: Math.floor(r() * 9) }, () => [r() * 340 - 170, r() * 130 - 60]), days = 3 + Math.floor(r() * 200), acts = []; let at = [11.4, 47.3], left = 0;
    for (let d = 0; d < days; d++) {
      if (left-- <= 0) { at = spots.length && r() < .15 ? spots[Math.floor(r() * spots.length)] : [11.4, 47.3]; left = r() * 6; }
      acts.push({ id: String(d), date: new Date(2026, 0, 1 + d), dist: 1000, moving: 600, gain: 10, track: r() < .15 ? null : loop(at) });
    }
    const ids = new Set(Array.from({ length: Math.floor(r() * 7) }, () => String(Math.floor(r() * days)))), tl = buildTimeline(acts, ids);
    cuts(tl.beats); assert.equal(tl.beats.filter(b => b.kind === 'race').length, ids.size); assert.equal(totalsAt(tl.acts, FILM.finale).n, days);
  }
});
test('places are named after a town people know', () => {
  assert.equal(nameFor([18.42, -33.97]), 'Cape Town'); assert.equal(nameFor([-105.31, 39.99]), 'Boulder'); assert.equal(nameFor([-140, -45]), 'Off the map');
});

test('every length and emphasis, with any year, fills the film exactly and keeps to its rules', () => {
  let seed = 11; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647, keys = Object.keys(FOCUS);
  const mixes = LENGTHS.flatMap(n => Array.from({ length: 64 }, (_, m) => keys.filter((_, i) => m >> i & 1)).filter(f => f.length <= recipe(n).maxFocus).map(f => [n, f]));
  for (const [length, focus] of mixes) for (let run = 0; run < 4; run++) {
    const next = run % 2 === 0, rule = recipe(length, focus, next), spots = Array.from({ length: Math.floor(r() * 14) }, () => [r() * 340 - 170, r() * 130 - 60]), count = Math.max(1, TIMES[length].need) + Math.floor(r() * 250), acts = []; let at = [11.4, 47.3], left = 0;
    for (let d = 0; d < count; d++) {
      if (left-- <= 0) { at = spots.length && r() < .2 ? spots[Math.floor(r() * spots.length)] : [11.4, 47.3]; left = r() * 5; }
      acts.push({ id: String(d), date: new Date(2026, 0, 1 + d), dist: 1000, moving: 600, gain: 10, track: r() < .15 ? null : loop(at) });
    }
    const ids = new Set(Array.from({ length: Math.floor(r() * (rule.maxRaces + 1)) }, () => String(Math.floor(r() * count)))), tl = buildTimeline(acts, ids, new Set(), { length, focus, next }), n = k => tl.beats.filter(b => b.kind === k).length;
    cuts(tl.beats, rule.time); assert.equal(n('race'), ids.size); assert.ok(n('arrive') <= rule.maxTrips); assert.equal(n('stat'), rule.stats.length); assert.equal(totalsAt(tl.acts, rule.time.finale).n, count); assert.equal(tl.wipes.includes(rule.time.teaser), next);
    assert.ok(tl.acts.every((x, i) => !i || x.t0 >= tl.acts[i - 1].t0 - 1e-9), 'date order');
  }
});
test('emphasis does what it says', () => {
  const cut = (length, focus) => { const a = sample(); return buildTimeline(a, raceIds(a), new Set(), { length, focus }).beats; }, secs = (b, k) => b.filter(x => x.kind === k).reduce((s, x) => s + x.t1 - x.t0, 0);
  for (const n of [30, 45, 60]) { assert.ok(secs(cut(n, ['races']), 'race') > secs(cut(n, []), 'race'), `${n} races`); assert.ok(secs(cut(n, ['travel']), 'arrive') + secs(cut(n, ['travel']), 'map') > secs(cut(n, []), 'arrive') + secs(cut(n, []), 'map'), `${n} travel`); }
});
test('the rules refuse what a year cannot fill', () => {
  const year = { acts: 25, races: 0, away: 0, dist: 1e5, gain: 100, moving: 40000, days: 20 }, c = check(year, 60, ['travel', 'climb', 'distance', 'time', 'days']);
  assert.equal(c.length, 45); assert.deepEqual(c.focus, ['distance', 'time', 'days']);
  assert.ok(c.lengths.find(l => l.value === 60).why); for (const k of ['races', 'travel', 'climb']) assert.ok(c.focuses.find(f => f.key === k).why);
  assert.deepEqual(check(year, 20, ['time', 'distance']).focus, ['time']);
  assert.equal(check(year, 20, ['time']).focuses.find(f => f.key === 'days').why, '', 'with one pick, choosing another swaps'); assert.equal(check(year, 99, []).length, 30);
  const a = sample(), f = factsOf(a, 4, 3); assert.equal(f.acts, a.length); assert.ok(f.days <= f.acts);
});
test('comparisons are true', () => {
  const h = longestHop(4e6); assert.ok(h.m <= 4e6); assert.equal(longestHop(1000), null); assert.equal(peakFor(20000)[0], 'Everest'); assert.equal(peakFor(5000)[0], 'Ben Nevis');
  const on = (...d) => d.map(x => ({ date: new Date(2026, 2, x) })); assert.deepEqual(dayStats(on(1, 2, 2, 3, 7, 8)), { active: 5, streak: 3 });
});
test('climbing comparisons round down', () => {
  assert.equal(timesUp(8849 * 11.9), '11 times up Everest'); assert.equal(timesUp(8849 * 2), '2 times up Everest'); assert.equal(timesUp(17000), '3 times up Mont Blanc');
});
test('the contour wipe is only for somewhere new', () => {
  const a = sample(), tl = buildTimeline(a, raceIds(a), new Set(), { length: 30, focus: [] }), trips = tl.beats.filter(b => b.kind === 'arrive');
  assert.ok(trips.length); assert.ok(trips.every(b => tl.wipes.includes(b.t0))); assert.ok(tl.wipes.length <= trips.length + 2); assert.ok(tl.beats.some(b => !tl.wipes.includes(b.t0)));
});
test('leaving out next year keeps the length, and gives the time to the year', () => {
  for (const n of LENGTHS) {
    const a = recipe(n).time, b = recipe(n, [], false).time; assert.equal(b.length, n); assert.equal(b.teaser, n); assert.equal(b.intro, a.intro);
    assert.ok(b.finale > a.finale); assert.equal(b.finale * 2 % 1, 0); assert.equal(b.length - b.finale, a.teaser - a.finale + .5);
  }
});
test('the list of changes is in order, newest first', () => {
  assert.equal(VERSION, RELEASES[0].version); const rank = v => v.split('.').reduce((s, n) => s * 1000 + +n, 0);
  for (const [i, r] of RELEASES.entries()) { assert.match(r.version, /^\d+\.\d+$/); assert.ok(!isNaN(new Date(r.date))); assert.ok(r.title && r.items.length); if (i) { assert.ok(rank(r.version) < rank(RELEASES[i - 1].version)); assert.ok(r.date <= RELEASES[i - 1].date); } }
});
test('narrow stripes in the sea are filled, real land is not', () => {
  const n = 40, sea = new Uint8Array(n * n).fill(1), at = (x, y) => y * n + x;
  for (let y = 0; y < n; y++) { sea[at(6, y)] = sea[at(7, y)] = 0; for (let x = 20; x < 40; x++) sea[at(x, y)] = 0; }
  const full = spread(spread(sea, 4, 1, n), 4, 0, n);
  assert.equal(full[at(6, 20)], 1); assert.equal(full[at(19, 20)], 1); assert.equal(full[at(21, 20)], 0); assert.equal(full[at(35, 20)], 0);
});
