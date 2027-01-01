// Reads the "Export All Health Data" zip from an iPhone.
// The main file can be several gigabytes and holds ALL of someone's health records, so it is
// streamed past in small pieces and only the workouts are kept. Nothing else is looked at.

const METRES = { km: 1000, m: 1, mi: 1609.344, yd: .9144, ft: .3048, cm: .01 };
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? m[1].replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : ''; };
const when = s => new Date(s.replace(/^(\S+) (\S+) ([+-]\d\d):?(\d\d)$/, '$1T$2$3:$4'));
const OPEN = /^<Workout (?:[^>"]|"[^"]*")*>/;

/** Finds Apple's main file. Its name is translated on non-English phones, so we can't rely on "export.xml". */
export function findHealthXml(files) {
  return [...files.keys()].find(k => /(^|\/)export\.xml$/i.test(k)) ??
    [...files.keys()].find(k => /(^|\/)apple_health_export\/[^/]+\.xml$/i.test(k) && !/_cda\.xml$/i.test(k));
}

export function parseWorkout(xml, root = '', i = 0) {
  const tag = OPEN.exec(xml)?.[0]; if (!tag) return null;
  const date = when(attr(tag, 'startDate')), end = when(attr(tag, 'endDate')); if (isNaN(date)) return null;
  const elapsed = isNaN(end) ? 0 : (end - date) / 1000;
  const moving = (parseFloat(attr(tag, 'duration')) || 0) * ({ min: 60, s: 1, sec: 1, hr: 3600 }[attr(tag, 'durationUnit')] ?? 60) || elapsed;
  let dist = (parseFloat(attr(tag, 'totalDistance')) || 0) * (METRES[attr(tag, 'totalDistanceUnit')] ?? 0), gain = 0, hr = 0, hrMax = 0, brand = '';
  for (const [s] of xml.matchAll(/<WorkoutStatistics\b[^>]*>/g)) if (/Distance/.test(attr(s, 'type'))) dist = Math.max(dist, (parseFloat(attr(s, 'sum')) || 0) * (METRES[attr(s, 'unit')] ?? 0));
    else if (/HeartRate$/.test(attr(s, 'type'))) { hr = parseFloat(attr(s, 'average')) || 0; hrMax = parseFloat(attr(s, 'maximum')) || 0; }
  for (const [s] of xml.matchAll(/<MetadataEntry\b[^>]*>/g)) {
    if (attr(s, 'key') === 'HKElevationAscended') { const [v, u] = attr(s, 'value').split(' '); gain = parseFloat(v) * (METRES[u] ?? .01) || 0; }
    if (attr(s, 'key') === 'HKWorkoutBrandName') brand = attr(s, 'value');
  }
  const routes = [...xml.matchAll(/<FileReference\b[^>]*>/g)].map(([s]) => root + attr(s, 'path').replace(/^\//, ''));
  const type = attr(tag, 'workoutActivityType').replace('HKWorkoutActivityType', '').replace(/([a-z])([A-Z])/g, '$1 $2') || 'Workout';
  return { id: 'h' + i, date, name: brand || type, type, elapsed: elapsed || moving, moving, dist, gain, hr, hrMax, race: false, marked: false, file: [...new Set(routes)], track: null, source: attr(tag, 'sourceName') };
}

/** A watch, its app and Strava can all save the same workout. Keep one of each, preferring the copy with a route. */
export function removeDuplicates(acts) {
  const out = [];
  for (const a of [...acts].sort((x, y) => x.date - y.date)) {
    const twin = out.slice(-12).find(b => {
      const shared = Math.min(+a.date + a.elapsed * 1000, +b.date + b.elapsed * 1000) - Math.max(a.date, b.date);
      return a.source !== b.source && shared > .5 * 1000 * Math.min(a.elapsed, b.elapsed) && shared > 0;
    });
    if (!twin) { out.push({ ...a }); continue; }
    const better = (a.file.length > 0) - (twin.file.length > 0) || a.dist - twin.dist;
    const [keep, spare] = better > 0 ? [a, { ...twin }] : [{ ...twin }, a];
    Object.assign(twin, keep, { dist: keep.dist || spare.dist, gain: keep.gain || spare.gain, hr: keep.hr || spare.hr, hrMax: keep.hr ? keep.hrMax : spare.hrMax });
  }
  return out;
}

export async function readHealth(files, xmlPath, onProgress = () => {}) {
  const root = xmlPath.slice(0, xmlPath.lastIndexOf('/') + 1), file = files.get(xmlPath), acts = [];
  const reader = (await file.stream(onProgress)).pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', last = performance.now();
  for (;;) {
    const { done, value } = await reader.read(); if (value) buf += value;
    for (;;) {
      const s = buf.indexOf('<Workout '); if (s < 0) { buf = buf.slice(-12); break; }
      if (s) buf = buf.slice(s);
      const open = OPEN.exec(buf)?.[0]; if (!open) break;
      const close = open.endsWith('/>') ? open.length : buf.indexOf('</Workout>') + 10;
      if (close < 11) break; // the rest of this workout is in the next piece
      const w = parseWorkout(buf.slice(0, close), root, acts.length); if (w) acts.push(w);
      buf = buf.slice(close);
    }
    if (done) break;
    if (performance.now() - last > 80) { await new Promise(r => setTimeout(r)); last = performance.now(); }
  }
  if (!acts.length) throw new Error('NO_ACTIVITIES');
  return removeDuplicates(acts);
}
