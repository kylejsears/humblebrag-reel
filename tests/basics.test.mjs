import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, readActivities, prepareTracks, looksLikeRace } from '../src/strava.js';
import { readGpx, readTcx } from '../src/tracks.js';
import { buildTimeline, totalsAt, FILM } from '../src/timeline.js';
import { sampleData } from '../src/sample.js';
import { metres } from '../src/geo.js';
import { ridgeHeights } from '../src/ridge.js';
import { THEMES } from '../src/themes.js';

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
  for (const n of ['SoCal Beast', 'Berlin Marathon', 'HYROX Pro', 'Eugene Half', 'Spartan Ultra 50K']) assert.ok(looksLikeRace(n), n);
  for (const n of ['Morning Run', 'Marathon pace workout', 'HYROX training', 'Half marathon prep', 'Easy 30k']) assert.ok(!looksLikeRace(n), n);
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
