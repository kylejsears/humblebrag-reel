import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { openZip, openFileList } from '../src/files.js';
import { readGarmin, isGarmin } from '../src/garmin.js';
import { readFitSummary, readTrack } from '../src/tracks.js';
import { loadTracks, hasActivitiesCsv } from '../src/strava.js';

const SEMI = 2 ** 31 / 180, T0 = Date.UTC(2026, 3, 20, 14), fitTime = ms => (ms - Date.UTC(1989, 11, 31)) / 1000;
const strToU8 = s => new TextEncoder().encode(s);
/** A minimal zip. The reader ignores checksums, so they are left at zero. */
function zipSync(files, { level = 6 } = {}) {
  const parts = [], dir = []; let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name), body = level ? deflateRawSync(data) : Buffer.from(data), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(level ? 8 : 0, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, body); dir.push(c, n); at += 30 + n.length + body.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22), k = Object.keys(files).length;
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(k, 8); e.writeUInt16LE(k, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, d, e]));
}
/** A small FIT file. fields: [id, size, value]. */
function fit(messages) {
  const out = [], put = (n, size) => { for (let i = 0; i < size; i++) out.push(Math.floor(n / 256 ** i) & 255); };
  for (const [num, fields] of messages) {
    out.push(0x40, 0, 0); put(num, 2); out.push(fields.length); for (const [id, size] of fields) out.push(id, size, 0);
    out.push(0); for (const [, size, v] of fields) if (typeof v === 'string') out.push(...strToU8(v.padEnd(size, '\0'))); else put(v < 0 ? v + 2 ** 32 : v, size);
  }
  const head = [14, 32, 0, 0, 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0];
  for (let i = 0; i < 4; i++) head[4 + i] = Math.floor(out.length / 256 ** i) & 255;
  return Uint8Array.from([...head, ...out, 0, 0]);
}
const point = (lon, lat) => [20, [[0, 4, Math.round(lat * SEMI)], [1, 4, Math.round(lon * SEMI)]]];
const session = (ms, secs, km, sport = 1, name = '') => [18, [[2, 4, fitTime(ms)], [5, 1, sport], [7, 4, secs * 1000], [8, 4, secs * 1000 - 5000], [9, 4, km * 1e5], [22, 2, 77], ...name ? [[110, 16, name]] : []]];
const activity = (ms, secs, km, lon, ...rest) => fit([[0, [[0, 1, 4], [4, 4, fitTime(ms)]]], point(lon, 42), point(lon + .01, 42.01), point(lon + .02, 42), session(ms, secs, km, ...rest)]);
const sleep = fit([[0, [[0, 1, 49], [4, 4, fitTime(T0)]]], session(T0, 100, 1)]);

const entry = (activityId, name, activityType, ms, secs, km, more = {}) => ({ activityId, name, activityType, startTimeGmt: ms, duration: secs * 1000, elapsedDuration: secs * 1000, distance: km * 1e5, elevationGain: 24800, elevationLoss: 24500, avgHr: 151, maxHr: 176, eventTypeId: 9, ...more });
const list = [
  entry(1, 'Hopkinton Running', 'running', T0, 11000, 42.2, { eventTypeId: 1 }),
  entry(2, 'Lunch Yoga', 'yoga', T0 + 864e5, 3600, 0),
  entry(3, 'City Tri', 'multi_sport', T0 + 2 * 864e5, 4000, 0), entry(4, 'Swim', 'open_water_swimming', T0 + 2 * 864e5, 900, 1), entry(5, 'Bike', 'cycling', T0 + 2 * 864e5 + 1000e3, 3000, 20),
];
const parts = { 'me@example.com_900.fit': activity(T0 + 1000, 11000, 42.2, -71.5), 'me@example.com_901.fit': sleep, 'me@example.com_902.fit': activity(T0 + 2 * 864e5, 4000, 21, 5), 'broken.fit': new Uint8Array([14, 1, 2]) };
const full = (level, folder = 'DI-Connect-Uploaded-Files') => new Blob([zipSync({
  'DI_CONNECT/DI-Connect-Fitness/me@example.com_0_summarizedActivities.json': strToU8(JSON.stringify([{ summarizedActivitiesExport: list }])),
  'DI_CONNECT/DI-Connect-Wellness/2026_sleepData.json': strToU8('[{"activityId":99}]'),
  [`DI_CONNECT/${folder}/UploadedFiles_0-_Part1.zip`]: zipSync(parts), [`DI_CONNECT/${folder}/UploadedFiles_0-_Part2.zip`]: strToU8('not a zip'),
}, { level })]);

test('Garmin: names and totals meet their recordings, stored or squeezed, whatever the folder', async () => {
  for (const [level, folder] of [[0], [6], [6, 'DI-Connect-Fitness-Uploaded-Files']]) {
    const zip = await openZip(full(level, folder)); assert.ok(isGarmin(zip)); assert.ok(!hasActivitiesCsv(zip));
    const { acts, files } = await readGarmin(zip); assert.deepEqual(acts.map(a => a.name), ['Hopkinton Running', 'Lunch Yoga', 'City Tri']);
    const [run, yoga, tri] = acts;
    assert.equal(+run.date, T0); assert.equal(run.dist, 42200); assert.equal(run.elapsed, 11000); assert.deepEqual([run.gain, run.loss, run.hr, run.hrMax], [248, 245, 151, 176]); assert.ok(run.race && run.marked);
    assert.equal(yoga.file, ''); assert.equal(tri.dist, 21000);
    assert.equal(await loadTracks(acts, files), 0);
    assert.equal(run.track.length, 3); assert.ok(Math.abs(run.track[0][0] + 71.5) < 1e-6); assert.ok(Math.abs(tri.track[0][0] - 5) < 1e-6); assert.equal(yoga.track, null);
  }
});
test('Garmin: activities saved one at a time work without the summary, and repeats count once', async () => {
  const one = zipSync({ '123_ACTIVITY.fit': activity(T0, 1800, 5, 7, 1, 'Trail Run') });
  const src = openFileList([new File([one], '123.zip'), new File([one], '123 (1).zip'), new File([activity(T0 + 864e5, 3600, 30, 8, 2)], '124.fit'), new File([sleep], 'sleep.fit')]);
  assert.ok(isGarmin(src)); const { acts, files } = await readGarmin(src);
  assert.deepEqual(acts.map(a => [a.name, a.dist, a.gain, a.elapsed, a.moving]), [['Trail Run', 5000, 77, 1800, 1795], ['Ride', 30000, 77, 3600, 3595]]);
  await loadTracks(acts, files); assert.ok(acts.every(a => a.track.length === 3));
});
test('Garmin: two devices on one ride each keep their own recording', async () => {
  const src = openFileList([new File([JSON.stringify([{ summarizedActivitiesExport: [entry(1, 'Watch', 'cycling', T0, 3600, 30), entry(2, 'Bike', 'cycling', T0 + 20e3, 3000, 25)] }])], 'x_summarizedActivities.json'),
    new File([activity(T0 + 20e3, 3000, 25, 2)], 'b.fit'), new File([activity(T0, 3600, 30, 1)], 'a.fit')]);
  const { acts } = await readGarmin(src); assert.deepEqual(acts.map(a => a.file), ['a.fit', 'b.fit']);
});
test('Garmin: nothing useful inside says so', async () => {
  await assert.rejects(readGarmin(openFileList([new File([sleep], 'sleep.fit')])), /NO_ACTIVITIES/);
});
test('FIT: a recording cut short still gives its route and start', () => {
  const cut = fit([[0, [[0, 1, 4], [4, 4, fitTime(T0)]]], point(1, 2), point(1.1, 2)]);
  assert.deepEqual(readFitSummary(cut), { date: new Date(T0), elapsed: 0 }); assert.equal(readTrack('a.fit', cut).length, 2);
});
