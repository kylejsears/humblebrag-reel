// Reads the "Export Your Data" zip from Garmin, or activities saved one at a time from Garmin Connect.
// The recordings are FIT files, packed in zips inside the zip. Their names and totals are in separate
// "summarizedActivities" files. Garmin documents none of this and folder names have changed over the
// years, so files are found by what they are, not by where they are.
// It also takes activities saved one at a time, from Garmin, Strava or anywhere else: FIT, GPX or TCX.
// The export also holds sleep, daily heart rate and other health records. Those are skipped. Only what was recorded during an activity is read.
import { gunzipSync } from '../vendor/fflate.min.js';
import { openZip } from './files.js';
import { readFitSummary, readDetail } from './tracks.js';
import { measure } from './effort.js';
import { looksLikeRace } from './strava.js';

const SUMMARY = /summarizedActivities[^/]*\.json$/i, RECORDING = /\.(fit|gpx|tcx)(\.gz)?$/i, ZIP = /\.zip$/i;
const RACE = 1; // Garmin Connect's number for the event type "Race"
const NEAR = 5 * 60000; // how far apart the two start times of one activity can be

/** Strava and Apple Health exports are recognised first, so this only has to spot what is left. */
export const isGarmin = files => [...files.keys()].some(k => SUMMARY.test(k) || RECORDING.test(k) || ZIP.test(k) || /(^|\/)DI_CONNECT\//i.test(k));

/** Adds what is in the inner zips to the list, as "outer.zip/inner.fit". */
async function unpack(files, depth = 0) {
  const out = new Map();
  for (const [name, read] of files) {
    if (!ZIP.test(name)) { out.set(name, read); continue; }
    if (depth > 2) continue;
    let inner; try { inner = await openZip(await read.blob()); } catch { continue; } // one damaged part shouldn't lose the rest
    for (const [k, r] of await unpack(inner, depth + 1)) out.set(`${name}/${k}`, r);
  }
  return out;
}

const num = v => Number.isFinite(+v) && +v > 0 ? +v : 0;
const words = s => String(s ?? '').replace(/_v\d+$/, '').split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

/** One entry of a summary file. These count in centimetres and milliseconds, climbing included. */
export function parseSummary(o) {
  const date = new Date(num(o.startTimeGmt) || num(o.beginTimestamp)); if (!+date) return null;
  const kind = typeof o.activityType === 'object' ? o.activityType?.typeKey : o.activityType;
  const timer = num(o.duration) / 1000, elapsed = num(o.elapsedDuration) / 1000 || timer, type = words(kind) || 'Workout', name = String(o.name ?? o.activityName ?? '').trim() || type;
  const marked = +o.eventTypeId === RACE;
  return {
    id: `g${o.activityId ?? +date}`, date, name, type, elapsed, moving: num(o.movingDuration) / 1000 || timer || elapsed,
    dist: num(o.distance) / 100, gain: num(o.elevationGain) / 100, loss: num(o.elevationLoss) / 100, hr: num(o.avgHr), hrMax: num(o.maxHr), race: marked || looksLikeRace(name), marked, file: '', track: null,
  };
}

/** Finds the activities however deep they are wrapped. */
function entries(json) {
  if (Array.isArray(json)) return json.flatMap(entries);
  if (!json || typeof json !== 'object') return [];
  return json.activityId != null ? [json] : Object.values(json).filter(v => v && typeof v === 'object').flatMap(entries);
}

/** Garmin lists a triathlon and also each leg of it. Keep the whole, or its distance counts twice. */
export function foldLegs(acts) {
  const end = a => +a.date + a.elapsed * 1000, gone = new Set();
  for (const whole of acts.filter(a => /^multi ?sport/i.test(a.type))) {
    const legs = acts.filter(a => a !== whole && !/^multi ?sport/i.test(a.type) && +a.date >= +whole.date - 2000 && end(a) <= end(whole) + 2000);
    for (const k of ['dist', 'gain', 'loss']) whole[k] ||= legs.reduce((s, l) => s + l[k], 0);
    if (legs.some(l => l.marked)) whole.marked = whole.race = true;
    for (const l of legs) gone.add(l);
  }
  return acts.filter(a => !gone.has(a));
}

/** Gives each activity its recording: the one that starts at the same time and lasts about as long. */
export function matchRecordings(acts, recordings) {
  const sorted = [...recordings].sort((a, b) => a.date - b.date), pairs = [], used = new Set();
  let from = 0;
  for (const a of [...acts].sort((x, y) => x.date - y.date)) {
    while (from < sorted.length && sorted[from].date < a.date - NEAR) from++;
    for (let i = from; i < sorted.length && sorted[i].date - a.date <= NEAR; i++) pairs.push([Math.abs(sorted[i].date - a.date) + Math.abs(sorted[i].elapsed - a.elapsed) * 1000, a, sorted[i]]);
  }
  for (const [, a, r] of pairs.sort((x, y) => x[0] - y[0])) if (!a.file && !used.has(r)) { a.file = r.file; used.add(r); }
}

const TYPES = { running: 'Run', cycling: 'Ride', biking: 'Ride', walking: 'Walk', hiking: 'Hike', swimming: 'Swim', 1: 'Ride', 4: 'Hike', 9: 'Run', 10: 'Walk', 16: 'Swim' }; // Strava sometimes writes a number
const plain = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&').trim();
/** The totals of a GPX or TCX file, added up from its points. null if it has no times, as with a planned route. */
export function textSummary(path, data) {
  const pts = readDetail(path, data), m = measure(pts, {}, false); if (!m.hasTime) return null;
  const s = new TextDecoder().decode(/\.gz$/i.test(path) ? gunzipSync(data) : data), kind = plain(/<trk>[\s\S]*?<type>([^<]*)</.exec(s)?.[1] ?? /<Activity\s+Sport="([^"]*)"/.exec(s)?.[1] ?? '');
  return { date: new Date(pts[0].time), elapsed: (pts.at(-1).time - pts[0].time) / 1000, moving: m.totals.secs, dist: m.totals.dist, gain: m.totals.gain, race: false, type: TYPES[kind.toLowerCase()] ?? (words(kind) || 'Workout'), name: plain(/<trk>\s*<name>([\s\S]*?)<\/name>/.exec(s)?.[1] ?? '') };
}

/** Returns the activities, and the list of files with the inner zips opened. onProgress gets 0..1. */
export async function readGarmin(source, onProgress = () => {}) {
  const files = await unpack(source), names = [...files.keys()], found = new Map();
  for (const k of names.filter(k => SUMMARY.test(k))) {
    let json; try { json = JSON.parse(new TextDecoder().decode(await files.get(k)()).replace(/^\ufeff/, '')); } catch { continue; }
    for (const o of entries(json)) { const a = parseSummary(o); if (a) found.set(a.id, a); }
  }
  const listed = found.size > 0, recordings = [], paths = names.filter(k => RECORDING.test(k));
  for (let i = 0; i < paths.length; i += 24) {
    await Promise.all(paths.slice(i, i + 24).map(async file => {
      try {
        const data = await files.get(file)(), r = /\.fit(\.gz)?$/i.test(file) ? readFitSummary(/\.gz$/i.test(file) ? gunzipSync(data) : data) : textSummary(file, data);
        if (r) recordings.push({ ...r, file });
      } catch { /* not a recording we can use */ }
    }));
    onProgress(Math.min(1, (i + 24) / paths.length)); await new Promise(r => setTimeout(r));
  }
  let acts;
  if (listed) { acts = foldLegs([...found.values()]); matchRecordings(acts, recordings); }
  else {
    // No summary: single activities, or only part of the export. The files hold enough by themselves.
    const once = new Map(recordings.filter(r => r.type).map(r => [`${+r.date}/${Math.round(r.elapsed)}`, r]));
    acts = [...once.values()].map(r => ({ ...r, id: `g${+r.date}-${Math.round(r.elapsed)}`, name: r.name || r.type, race: r.race || looksLikeRace(r.name ?? ''), marked: r.race, track: null }));
  }
  if (!acts.length) throw new Error('NO_ACTIVITIES');
  return { acts: acts.sort((a, b) => a.date - b.date), files };
}
