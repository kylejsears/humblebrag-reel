// Turns a Strava export into a tidy list of activities.
import { readTrack, readDetail, readPulse } from './tracks.js';
import { metres } from './geo.js';

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Exports in other languages have translated headings, so we fall back to the usual column order.
const COLUMNS = {
  id: ['Activity ID', 0, 0], date: ['Activity Date', 0, 1], name: ['Activity Name', 0, 2], type: ['Activity Type', 0, 3],
  elapsed: ['Elapsed Time', 0, 5], distKm: ['Distance', 0, 6], file: ['Filename', 0, 12],
  moving: ['Moving Time', 0, 16], distM: ['Distance', 1, 17], gain: ['Elevation Gain', 0, 20], race: ['Competition', 0, -1],
  loss: ['Elevation Loss', 0, -1], hr: ['Average Heart Rate', 0, -1], hrMax: ['Max Heart Rate', 0, -1],
};

function parseDate(s) {
  // Strava writes dates in UTC, like "Dec 6, 2026, 3:04:05 PM".
  const d = new Date(s.replace(/\u202f/g, ' ') + ' UTC');
  return isNaN(d) ? new Date(s) : d;
}

const number = s => { const n = parseFloat(String(s ?? '').replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

const RACE_WORDS = /\b(race|marathon|half marathon|ultra|spartan|hyrox|deka|athx|turf games|triathlon|ironman|70\.3|10k race|5k race|parkrun|championships?|gran fondo|fondo|tough mudder|trifecta|beast|cim|half|(?:25|30|50|100)\s?km?|(?:50|100)\s?mi(?:ler?)?)\b/i;
const NOT_RACE = /\b(training|train|prep|recovery|shake ?out|warm ?up|cool ?down|pace|workout|simulation|practice|recon|week|block|easy|long run)\b/i;
export const looksLikeRace = name => RACE_WORDS.test(name) && !NOT_RACE.test(name);

const CSV = /(^|\/)activities\.csv$/i;
export const hasActivitiesCsv = files => [...files.keys()].some(k => CSV.test(k));

// Hybrid fitness races happen on a race floor, not a route.
const HYBRID = /\b(deka|athx|turf games|hybrid (?:race|games|fitness)|(?:indoor |functional )?fitness (?:race|games|competition)|crossfit)\b/i;
const HYBRID_TYPE = /^(workout|crossfit|hiit|high[ -]intensity interval training|functional strength training|cross training|mixed cardio)$/i;
const OTHER_SPORT = /\b(spartan|mudder|obstacle|ocr|ninja|marathon|half|triathlon|duathlon|ironman|70\.3|swim\w*|row\w*|climb\w*|stairs?|ski\w*|ride|cycl\w*|\d+\s?(?:km?|mi|miles?))\b/i;
/**
 * Which floor in arena.js suits this race: 'hyrox', 'hybrid', or '' for a race with a route. title is what's typed
 * on the bib, so naming a race HYROX there is enough. A gym workout with no route, featured as a race, counts as hybrid.
 */
export function floorFor(a, title = '') {
  for (const n of [title, a.name]) { if (/\bhyrox\b/i.test(n)) return 'hyrox'; if (HYBRID.test(n)) return 'hybrid'; if (OTHER_SPORT.test(n)) return ''; }
  return !a.track && a.dist < 12000 && HYBRID_TYPE.test(a.type) ? 'hybrid' : '';
}

/** Reads activities.csv only. Fast; no GPS yet. */
export async function readActivities(files) {
  const csvPath = [...files.keys()].filter(k => CSV.test(k)).sort((a, b) => a.length - b.length)[0];
  if (!csvPath) throw new Error('NO_ACTIVITIES');
  const root = csvPath.slice(0, -'activities.csv'.length);
  const rows = parseCsv(new TextDecoder().decode(await files.get(csvPath)()).replace(/^\ufeff/, ''));
  const head = rows.shift().map(h => h.trim()), english = head.includes('Activity Date');
  const at = {};
  for (const [k, [title, nth, fallback]] of Object.entries(COLUMNS)) {
    const hits = head.flatMap((h, i) => h === title ? [i] : []);
    at[k] = english ? hits[nth] ?? -1 : fallback;
  }
  const out = [];
  for (const r of rows) {
    if (r.length < 5) continue;
    const get = k => at[k] >= 0 ? r[at[k]] ?? '' : '';
    const date = parseDate(get('date'));
    if (isNaN(date)) continue;
    const elapsed = number(get('elapsed')), type = get('type') || 'Workout', name = get('name').trim() || type;
    const marked = number(get('race')) === 1 || /^true$/i.test(get('race'));
    out.push({
      id: get('id'), date, name, type, elapsed, moving: number(get('moving')) || elapsed,
      dist: number(get('distM')) || number(get('distKm')) * 1000, gain: number(get('gain')),
      loss: number(get('loss')), hr: number(get('hr')), hrMax: number(get('hrMax')),
      race: marked || looksLikeRace(name), marked, file: get('file') ? root + get('file') : '', track: null,
    });
  }
  if (!out.length) throw new Error(rows.length ? 'BAD_DATES' : 'NO_ACTIVITIES');
  return out.sort((a, b) => a.date - b.date);
}

/** Loads the GPS for one year's activities. onProgress gets 0..1. */
export async function loadTracks(acts, files, onProgress = () => {}) {
  let bad = 0, last = 0;
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i], paths = [a.file].flat().filter(p => files.has(p));
    if (paths.length && !a.track) try {
      const t = []; for (const p of paths) t.push(...readTrack(p, await files.get(p)()));
      a.track = t.length > 1 ? t : null;
    } catch { bad++; }
    if (performance.now() - last > 60) { last = performance.now(); onProgress((i + 1) / acts.length); await new Promise(r => setTimeout(r)); }
  }
  onProgress(1);
  return bad;
}

/** Heights, times and heart rate as well as the route, for one activity. */
export async function loadDetail(a, files) {
  const points = [], pulse = [];
  for (const p of [a.file].flat().filter(p => files.has(p))) { const data = await files.get(p)(); for (const q of readDetail(p, data)) points.push(q); for (const q of readPulse(p, data)) pulse.push(q); }
  return { points, pulse };
}

const thin = (t, max) => { if (t.length <= max) return t; const s = (t.length - 1) / (max - 1); return Array.from({ length: max }, (_, i) => t[Math.round(i * s)]); };

/**
 * PRIVACY. Without this, a route map points straight at your front door.
 *  1. Any spot you start from often (4+ times) gets a 400 m blank circle. The circle is
 *     deliberately off-centre by a random amount, so its middle is not the address.
 *  2. Everything except races also loses its first and last 200 m.
 * Returns simplified copies. The originals stay in memory and are never drawn when privacy is on.
 */
export function prepareTracks(acts, chosenRaceIds, privacy = true) {
  const zones = privacy ? homeZones(acts) : [];
  return acts.map(a => {
    const race = chosenRaceIds.has(a.id);
    let t = a.track;
    if (t && privacy) {
      if (!race) {
        let i = 0, j = t.length - 1;
        while (i < j && metres(t[0], t[i]) < 200) i++;
        while (j > i && metres(t.at(-1), t[j]) < 200) j--;
        t = t.slice(i, j + 1);
      }
      t = t.filter(p => !zones.some(z => metres(z, p) < BLANK));
    }
    return { ...a, track: t && t.length > 2 ? thin(t, race ? 900 : 260) : null };
  });
}

const BLANK = 400; // metres
/** The middle of a blank circle: near the spot, but off by a random amount. */
function offCentre(at) {
  const [r1, r2] = crypto.getRandomValues(new Uint32Array(2)), ang = r1 / 2 ** 32 * 2 * Math.PI, d = 60 + r2 / 2 ** 32 * 160;
  return [at[0] + Math.cos(ang) * d / (111320 * Math.cos(at[1] * Math.PI / 180)), at[1] + Math.sin(ang) * d / 111320];
}
/** A blank circle for every spot where activities often start or finish. */
function homeZones(acts) {
  const starts = [];
  for (const a of acts) if (a.track) for (const p of [a.track[0], a.track.at(-1)]) {
    const s = starts.find(s => metres(s.at, p) < 250);
    if (s) s.n++; else starts.push({ at: p, n: 1 });
  }
  return starts.filter(s => s.n >= 4).map(s => offCentre(s.at));
}

/** Whether there's enough history to tell where home is. */
export const knowsHome = acts => homeZones(acts).length > 0;

/**
 * PRIVACY, for a film of one activity. Says which of its points may be drawn, as a list of true and false.
 * The rules are the same as above. If there is too little history to tell where home is, such as a single file,
 * the start and the finish each get a blank circle, races included.
 */
export function mayShow(points, acts, race, privacy = true) {
  if (!privacy || !points.length) return points.map(() => true);
  const at = points.map(p => [p.lon, p.lat]), home = homeZones(acts), zones = home.length ? home : [offCentre(at[0]), offCentre(at.at(-1))];
  let i = 0, j = at.length - 1;
  if (!race) { while (i < j && metres(at[0], at[i]) < 200) i++; while (j > i && metres(at.at(-1), at[j]) < 200) j--; }
  return at.map((p, k) => k >= i && k <= j && !zones.some(z => metres(z, p) < BLANK));
}
