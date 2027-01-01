import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, highlightOf, shotsOf, heartOf, seconds, paceKind } from '../src/effort.js';
import { readDetail, readPulse, readFitSummary } from '../src/tracks.js';
import { mayShow, knowsHome, readActivities, loadDetail } from '../src/strava.js';
import { readGarmin, isGarmin, textSummary } from '../src/garmin.js';
import { openFileList } from '../src/files.js';
import { RECAP_LENGTHS, HIGHLIGHTS, recapTimes, recapMax, checkRecap } from '../src/rules.js';
import { firstPick, choices, canFilm, slug } from '../src/recap-editor.js';
import { clipLength, SHORTEST } from '../src/footage.js';
import { sampleData, sampleDetail, samplePulse } from '../src/sample.js';
import { metres } from '../src/geo.js';
import { ridgeHeights } from '../src/ridge.js';

const T0 = Date.UTC(2026, 3, 20, 14), DEG = 111195; // metres in a degree of latitude
/** A straight run north, one point every 10 m. pace(metres) gives metres a second, height(metres) metres. */
function line(dist, pace = () => 3, height) { const out = []; let t = T0; for (let d = 0; d <= dist; d += 10) { out.push({ lon: 7, lat: 46 + d / DEG, ele: height?.(d), time: t, dist: undefined }); t += 10 / pace(d) * 1000; } return out; }
const gpx = (pts, name = 'Town 10K', type = 'running') => `<?xml version="1.0"?><gpx><metadata><time>2001-01-01T00:00:00Z</time></metadata><trk><name>${name}</name><type>${type}</type><trkseg>${pts.map(p => `<trkpt lat="${p.lat}" lon="${p.lon}">${p.ele == null ? '' : `<ele>${p.ele}</ele>`}${p.time ? `<time>${new Date(p.time).toISOString()}</time>` : ''}<extensions><hr>150</hr></extensions></trkpt>`).join('')}</trkseg></trk></gpx>`;
const bytes = s => new TextEncoder().encode(s), near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} is not ${b}`);

test('recap: counters start at nothing, never go back and end on the true totals', () => {
  for (const a of sampleData(2026).acts.filter(a => a.track).slice(0, 40)) {
    const m = measure(sampleDetail(a), a); let last = m.at(0); assert.deepEqual([last.dist, last.gain, last.timeShare], [0, 0, 0]);
    for (let i = 1; i <= 100; i++) { const q = m.at(i / 100); for (const k of ['dist', 'gain', 'timeShare']) assert.ok(q[k] >= last[k] - 1e-9, k); last = q; }
    near(last.dist, a.dist, 1e-6); near(last.gain, a.gain, 1e-6); near(last.timeShare, 1, 1e-9);
  }
});
test('recap: a race clock counts a stop, a workout clock does not', () => {
  const pts = line(3000); for (let i = 150; i < pts.length; i++) pts[i].time += 600e3;
  near(measure(pts, {}, true).totals.secs, 1600, 2); near(measure(pts, {}, false).totals.secs, 1000, 5);
});
test('recap: the fastest split is the fastest one, in miles or kilometres', () => {
  const m = measure(line(5200, d => d >= 2000 && d < 3000 ? 5 : 3)), { best, all, step } = m.splits(true);
  assert.deepEqual([best.from, best.to, all.length, step], [2, 3, 5, 1]); near(best.secs, 200, 4);
  assert.equal(m.splits(false).all.length, 3); assert.equal(measure(line(1500)).splits(true), null); assert.ok(measure(line(60000)).splits(true).step > 1);
});
test('recap: the biggest climb forgives a dip, and a flat run has none', () => {
  const up = d => d < 2000 ? 100 : d < 3000 ? 100 + (d - 2000) * .1 : d < 3050 ? 200 - (d - 3000) * .1 : d < 4000 ? 195 + (d - 3050) * .1 : 290, m = measure(line(6000, undefined, up)), c = m.climb();
  near(c.gain, 190, 8); near(c.from * 6000, 2000, 60); near(c.to * 6000, 4000, 60); near(m.totals.gain, 195, 10);
  assert.equal(measure(line(5000, undefined, d => 100 + Math.sin(d / 40))).climb(), null); near(measure(line(5000, undefined, d => 100 + Math.sin(d / 40))).totals.gain, 0, 1);
  assert.equal(highlightOf(m, true, 'Run').kind, 'climb'); assert.equal(highlightOf(measure(line(5000)), true, 'Run').kind, 'split');
});
test('recap: what a file does not say is left out, never guessed', () => {
  const m = measure(line(4000).map(p => ({ ...p, time: undefined }))); assert.deepEqual([m.hasTime, m.hasEle, m.profile(10), m.splits(true), m.climb()], [false, false, null, null, null]); assert.equal(highlightOf(m, true), null);
  for (const few of [[], line(0), line(10)]) { const q = measure(few).at(.5); for (const v of Object.values(q)) assert.ok(Number.isFinite(v)); }
  const back = line(3000); back[9].time = T0 - 5000; assert.equal(measure(back).hasTime, false);
});
test('recap: typed times and kinds of pace', () => {
  assert.deepEqual(['1:04:12', '42:10', '3:05.4', 'DNF', '', undefined].map(seconds), [3852, 2530, 185, 0, 0, 0]);
  assert.deepEqual(['Trail Run', 'Ride', 'Open Water Swimming'].map(paceKind), ['pace', 'speed', '']);
});
test('recap: every length is filled, with cuts on half-seconds', () => {
  for (const n of RECAP_LENGTHS) for (const stop of [true, false]) { const t = recapTimes(n, stop), all = [0, t.intro, t.stop, t.finish, t.length]; assert.equal(t.length, n); for (const x of all) assert.equal(x * 2 % 1, 0); assert.ok(all.every((x, i) => !i || x >= all[i - 1]) && t.length - t.finish >= 3); }
  assert.equal(recapTimes(99).length, 20);
});
test('details: GPX and TCX give height and time', () => {
  assert.deepEqual(readDetail('a.GPX', bytes(gpx(line(20, () => 5, () => 12.5)))).map(p => [p.ele, p.time]), [[12.5, T0], [12.5, T0 + 2000], [12.5, T0 + 4000]]);
  const t = readDetail('a.tcx', bytes('<Trackpoint><Time>2026-04-20T14:00:00Z</Time><Position><LatitudeDegrees>46</LatitudeDegrees><LongitudeDegrees>7</LongitudeDegrees></Position><AltitudeMeters>9</AltitudeMeters><DistanceMeters>4</DistanceMeters></Trackpoint><Trackpoint><Time>2026-04-20T14:00:01Z</Time></Trackpoint>'));
  assert.deepEqual(t, [{ lon: 7, lat: 46, ele: 9, time: T0, dist: 4 }]);
});
test('details: FIT gives height, distance and time, squeezed into the header or not', () => {
  const S = 2 ** 31 / 180, fitTime = (T0 - Date.UTC(1989, 11, 31)) / 1000, le = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / 256 ** i) & 255), spot = lat => [...le(Math.round(lat * S), 4), ...le(Math.round(7 * S), 4)];
  const body = [0x40, 0, 0, ...le(20, 2), 5, 253, 4, 0, 0, 4, 0, 1, 4, 0, 2, 2, 0, 5, 4, 0, 0, ...le(fitTime, 4), ...spot(46), ...le((100 + 500) * 5, 2), ...le(0, 4),
    0x41, 0, 0, ...le(20, 2), 4, 0, 4, 0, 1, 4, 0, 2, 2, 0, 5, 4, 0, ...[3, 40].flatMap((later, i) => [0x80 | 1 << 5 | (fitTime + later) % 32, ...spot(46.001 + i / 1e3), ...le(i ? 65535 : (110 + 500) * 5, 2), ...le(1e4 * (i + 1), 4)])];
  const out = readDetail('a.fit', Uint8Array.from([14, 32, 0, 0, ...le(body.length, 4), 0x2e, 0x46, 0x49, 0x54, 0, 0, ...body, 0, 0]));
  assert.deepEqual(out.map(p => p.ele), [100, 110, undefined]); assert.deepEqual(out.map(p => p.dist), [0, 100, 200]); assert.deepEqual(out.map(p => (p.time - T0) / 1000), [0, 3, 8]); // only the last five bits are there, so 40 s later reads as 8
});
test('one GPX file is enough, and a planned route is not', async () => {
  const src = openFileList([new File([gpx(line(10000, () => 4, d => 50 + d / 100), 'Town Half &amp; Fun Run')], 'x.gpx')]); assert.ok(isGarmin(src));
  const { acts: [a] } = await readGarmin(src); assert.deepEqual([a.name, a.type, a.race, +a.date], ['Town Half & Fun Run', 'Run', true, T0]); near(a.dist, 10000, 60); near(a.elapsed, 2500, 3); near(a.gain, 100, 6);
  assert.equal(textSummary('p.gpx', bytes(gpx(line(1000).map(p => ({ ...p, time: undefined }))))), null);
  await assert.rejects(readGarmin(openFileList([new File([gpx(line(1000).map(p => ({ ...p, time: undefined })))], 'plan.gpx')])), /NO_ACTIVITIES/);
});
test('privacy: one file alone hides its start and finish, races too', () => {
  const pts = line(6000), one = [{ id: 'a', track: pts.map(p => [p.lon, p.lat]) }]; assert.equal(knowsHome(one), false);
  for (let run = 0; run < 40; run++) for (const race of [true, false]) { const show = mayShow(pts, one, race); assert.ok(show.includes(true)); pts.forEach((p, i) => { if (show[i]) for (const end of [pts[0], pts.at(-1)]) assert.ok(metres([p.lon, p.lat], [end.lon, end.lat]) > 175); }); }
  assert.ok(!mayShow(line(500), one, true).includes(true)); assert.ok(!mayShow(pts, one, true, false).includes(false)); assert.deepEqual(mayShow([], one, true), []);
});
test('privacy: with a known home, one activity follows the same rules as the year', () => {
  const pts = line(6000), acts = Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, track: pts.map(p => [p.lon, p.lat]) })); assert.ok(knowsHome(acts));
  for (let run = 0; run < 40; run++) for (const race of [true, false]) { const show = mayShow(pts, acts, race); pts.forEach((p, i) => { if (show[i]) assert.ok(metres([p.lon, p.lat], [7, 46]) > 175); }); }
});
test('recap: a sensible first choice, and nothing without a route', () => {
  const { acts, preset } = sampleData(2026); for (const kind of ['race', 'workout']) { const a = firstPick(acts, kind, preset?.pick?.[kind]); assert.ok(canFilm(a, kind)); assert.equal(a.race, kind === 'race'); const c = choices(acts, kind); assert.equal(c.likely.length + c.rest.length, acts.length); }
  const a = (o) => ({ id: '1', name: 'Gym', date: new Date(T0), elapsed: 1, dist: 0, race: false, track: null, type: 'Gym', ...o });
  assert.equal(firstPick([], 'workout'), null); assert.equal(canFilm(a(), 'workout'), false); assert.equal(canFilm(a(), 'workout', '', true), true); assert.equal(firstPick([a(), a({ id: '2', track: [[1, 1]], date: new Date(T0 - 1e9) })], 'workout').id, '2'); assert.equal(firstPick([a()], 'workout').id, '1'); assert.equal(canFilm(a({ name: 'HYROX Chicago', race: true }), 'race'), true); assert.equal(firstPick([a({ track: [[1, 1]] })], 'race').id, '1');
  assert.equal(slug('Élan  Ultra / 50K!'), 'elan-ultra-50k'); assert.equal(slug('東京'), '');
});
test('the playback bar takes a film\'s own heights', () => { const heights = [0, 1, 0]; assert.equal(ridgeHeights({ heights }), heights); });
test('own video: any clip length gives a film that fits it, with time for every shot', () => {
  for (let d = SHORTEST; d < 40; d += .37) for (const start of [0, 1.3, d - SHORTEST]) if (d - start >= SHORTEST) for (const want of RECAP_LENGTHS) {
    const n = clipLength(want, d, start); assert.ok(n >= SHORTEST && n <= want && start + n <= d + 1e-3 && n * 2 % 1 === 0, `${d} ${start} ${n}`);
    const t = recapTimes(n); assert.ok(t.length === n && t.intro >= 1 && t.stop - t.intro >= 2 && t.finish >= t.stop && n - t.finish >= 2.5); for (const x of Object.values(t)) assert.equal(x * 2 % 1, 0);
  }
  assert.deepEqual(RECAP_LENGTHS.map(n => Object.values(recapTimes(n))), [[15, 2, 9.5, 12], [20, 2.5, 12.5, 16], [30, 3, 20, 25]]);
});

test('recap: several things to show off each get the same time, on the beat', () => {
  for (let n = SHORTEST; n <= 30; n += .5) for (let k = 0; k <= 4; k++) { const t = recapTimes(n, k), shown = Math.min(k, recapMax(n)), each = shown ? (t.finish - t.stop) / shown : 2.5; assert.ok(each >= 2.5 && each * 2 % 1 === 0 && t.stop - t.intro >= 4.5 || !shown && t.stop === t.finish, `${n} ${k} ${each}`); }
  assert.deepEqual(RECAP_LENGTHS.map(recapMax), [1, 2, 3]);
});
test('recap: only what the activity has can be shown off, in a set order', () => {
  const all = () => true, c = checkRecap(all, 20, ['hr', 'gain', 'split', 'nonsense']); assert.deepEqual([c.focus, c.max], [['gain', 'hr'], 2]); assert.equal(c.focuses.find(f => f.key === 'split').why, 'full');
  assert.deepEqual(checkRecap(k => k !== 'hr', 15, ['hr', 'pace']).focus, ['pace']); assert.deepEqual(checkRecap(all, 8, ['pace']).focus, []);
  const keys = (pts, type, heart) => Object.keys(shotsOf(measure(pts), false, type, heart)), hills = line(8000, undefined, d => 100 + d / 20);
  assert.deepEqual(keys(hills, 'Run', { avg: 150 }), Object.keys(HIGHLIGHTS)); assert.deepEqual(keys(line(8000), 'Run'), ['pace', 'split']); assert.deepEqual(keys(hills, 'Swim'), ['gain', 'climb']); assert.deepEqual(keys([], 'Gym', { avg: 120 }), ['hr']);
  const short = measure(line(2500)); for (const metric of [true, false]) assert.equal(shotsOf(short, metric, 'Run').split.splits.metric, true); // too short for two miles
  assert.notEqual(highlightOf(measure(hills), true, 'Run').kind, 'hr');
});
test('recap: descent is the file\'s own, or whatever went up and did not stay up', () => {
  const m = h => measure(line(6000, undefined, h)).totals; near(m(d => 100 + Math.min(d, 6000 - d) / 10).loss, 300, 12); near(m(d => 100 + d / 20).loss, 0, 6); assert.equal(measure(line(6000, undefined, d => d / 20), { loss: 42 }).totals.loss, 42); assert.equal(measure(line(6000)).totals.loss, 0);
});
test('heart rate: read from GPX, TCX and FIT, with or without a position', () => {
  assert.deepEqual(readPulse('a.gpx', bytes(gpx(line(20, () => 5)))), [0, 2, 4].map(s => ({ time: T0 + s * 1000, hr: 150 })));
  assert.deepEqual(readPulse('a.gpx', bytes(gpx(line(10, () => 5)).replaceAll('hr>', 'gpxtpx:hr>'))).map(p => p.hr), [150, 150]);
  assert.deepEqual(readPulse('a.tcx', bytes('<Trackpoint><Time>2026-04-20T14:00:00Z</Time><HeartRateBpm xsi:type="x"><Value>141</Value></HeartRateBpm></Trackpoint><Trackpoint><Time>2026-04-20T14:00:01Z</Time></Trackpoint>')), [{ time: T0, hr: 141 }]);
  const le = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / 256 ** i) & 255), at = (T0 - Date.UTC(1989, 11, 31)) / 1000, file = body => Uint8Array.from([14, 32, 0, 0, ...le(body.length, 4), 0x2e, 0x46, 0x49, 0x54, 0, 0, ...body, 0, 0]);
  assert.deepEqual(readPulse('a.fit', file([0x40, 0, 0, ...le(20, 2), 2, 253, 4, 0, 3, 1, 0, 0, ...le(at, 4), 133, 0, ...le(at + 5, 4), 255, 0, ...le(at + 9, 4), 135])), [{ time: T0, hr: 133 }, { time: T0 + 9000, hr: 135 }]);
  const s = readFitSummary(file([0x40, 0, 0, ...le(18, 2), 6, 2, 4, 0, 7, 4, 0, 16, 1, 0, 17, 1, 0, 22, 2, 0, 23, 2, 0, 0, ...le(at, 4), ...le(6e5, 4), 148, 181, ...le(300, 2), ...le(280, 2)])); assert.deepEqual([s.hr, s.hrMax, s.gain, s.loss], [148, 181, 300, 280]);
});
test('heart rate: averaged over time, never across a gap, and left out when there is none', () => {
  const run = (from, secs, hr) => Array.from({ length: secs + 1 }, (_, i) => ({ time: T0 + (from + i) * 1000, hr })), two = heartOf([...run(0, 300, 120), ...run(900, 300, 160)]);
  near(two.avg, 140, .5); assert.equal(two.max, 160); assert.ok(two.curve.includes(null) && two.curve[0] === 120 && two.curve.at(-1) === 160);
  assert.equal(heartOf([]), null); assert.equal(heartOf(run(0, 300, 255)), null); assert.equal(heartOf(run(0, 20, 120)), null); assert.deepEqual(heartOf([], { hr: 151, hrMax: 178 }), { avg: 151, max: 178, curve: null }); assert.equal(heartOf(run(0, 300, 120), { hr: 125 }).avg, 125);
  for (const a of sampleData(2026).acts.slice(0, 40)) { const h = heartOf(samplePulse(a), a); assert.ok(h.avg > 100 && h.avg < 185 && h.max < 200 && h.curve.every(Number.isFinite), `${a.name} ${h.avg} ${h.max}`); }
});
test('heart rate and descent come through a Strava export', async () => {
  const csv = 'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Max Heart Rate,Filename,Moving Time,Distance,Elevation Gain,Elevation Loss,Max Heart Rate,Average Heart Rate\n1,"Apr 20, 2026, 2:00:00 PM",Town Run,Run,100,0.3,170,activities/1.gpx,100,300,10,12,170,149.5\n';
  const files = openFileList([new File([csv], 'activities.csv'), Object.defineProperty(new File([gpx(line(300))], '1.gpx'), 'relPath', { value: 'activities/1.gpx' })]), [a] = await readActivities(files);
  assert.deepEqual([a.hr, a.hrMax, a.loss], [149.5, 170, 12]); const d = await loadDetail(a, files); assert.ok(d.points.length === 31 && d.pulse.length === 31);
});
