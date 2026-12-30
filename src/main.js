// The web page: takes the export, asks a few questions, plays and saves the film.
import { openZip, openFileList, filesFromDrop } from './files.js';
import { readActivities, loadTracks, prepareTracks } from './strava.js';
import { findHealthXml, readHealth } from './apple.js';
import { createFilm, hms } from './film.js';
import { saveVideo } from './export.js';
import { sampleData } from './sample.js';
import { THEMES } from './themes.js';
import { FILM } from './timeline.js';

const $ = id => document.getElementById(id);
const REPO = 'https://github.com/kylejsears/humblebrag-reel';
const S = { all: [], files: null, year: 0, film: null, t: 0, playing: false, saving: null, preset: {}, lastError: '' };

const MESSAGES = {
  NOT_A_ZIP: 'That file isn\'t a complete zip. Get a fresh copy from Strava\'s email or your iPhone, then drop it here without opening it.',
  NO_ACTIVITIES: 'There are no workouts in there. It needs to be the whole export from Strava\'s email, or the whole export.zip from the iPhone Health app.',
  BAD_DATES: 'The dates in this export couldn\'t be read, probably because Strava is set to another language. Switch Strava to English (bottom of strava.com), then request a new export.',
  NO_ENCODER: 'This browser can\'t save video. Open this page in an up-to-date Chrome, Edge or Safari on a computer. Your export will work there too.',
  NO_3D: 'This browser couldn\'t start 3D graphics. Close other tabs and reload, or open this page in Chrome on a computer.',
};
function fail(e) {
  if (e?.message === 'CANCELLED') return;
  console.error(e); S.lastError = e?.message ?? String(e);
  const key = /webgl/i.test(S.lastError) ? 'NO_3D' : S.lastError;
  $('errorText').textContent = MESSAGES[key] ?? 'Something went wrong. Reload the page and try once more. If it happens again, the button below copies a message you can paste to an AI assistant.';
  $('error').hidden = false; $('error').scrollIntoView({ block: 'nearest' });
}
const busy = (msg, p = 0) => { $('status').hidden = !msg; $('statusText').textContent = msg || ''; $('bar').value = p; };
const clearError = () => { $('error').hidden = true; };

// ---- Step 1: the export ----
async function load(files) {
  clearError(); busy('Opening your export…');
  try {
    const src = files.length === 1 && !files[0].webkitRelativePath && !files[0].relPath ? await openZip(files[0]) : openFileList(files);
    const health = findHealthXml(src); S.preset = {}; S.apple = !!health;
    await ready(health ? await readHealth(src, health, p => busy('Finding your workouts. A big Health export can take a few minutes…', p)) : await readActivities(src), src);
  } catch (e) { busy(''); fail(e); }
}
const drop = $('drop');
$('zip').onchange = e => { if (e.target.files.length) load([...e.target.files]); e.target.value = ''; };
$('folder').onchange = e => { if (e.target.files.length) load([...e.target.files]); e.target.value = ''; };
$('pickFolder').onclick = () => $('folder').click();
for (const n of ['dragenter', 'dragover']) addEventListener(n, e => { e.preventDefault(); drop.classList.add('over'); });
for (const n of ['dragleave', 'drop']) addEventListener(n, e => { e.preventDefault(); drop.classList.remove('over'); });
addEventListener('drop', async e => { const f = await filesFromDrop(e.dataTransfer); if (f.length) load(f); });
$('sample').onclick = async () => {
  clearError(); const y = new Date().getFullYear() - (new Date().getMonth() < 6 ? 1 : 0), s = sampleData(y);
  S.preset = s; S.apple = false; await ready(s.acts, null);
};

async function ready(acts, files) {
  S.all = acts; S.files = files;
  const count = {}; for (const a of acts) count[a.date.getFullYear()] = (count[a.date.getFullYear()] ?? 0) + 1;
  const years = Object.keys(count).map(Number).sort((a, b) => b - a);
  // In January the newest year has hardly begun, so offer the last full one.
  const pick = years.length > 1 && count[years[0]] < 15 && count[years[1]] > count[years[0]] ? years[1] : years[0];
  $('year').replaceChildren(...years.map(y => new Option(`${y} (${count[y]} activities)`, y, false, y === pick)));
  if (S.preset.name) $('name').value = S.preset.name; else restore();
  if (S.preset.next) $('next').value = S.preset.next;
  $('step2').hidden = false; await useYear(); $('step2').scrollIntoView({ behavior: 'smooth' });
}

// ---- Step 2: the details ----
async function useYear() {
  S.year = +$('year').value; stop(); $('step3').hidden = true; $('make').disabled = true;
  S.acts = S.all.filter(a => a.date.getFullYear() === S.year);
  if (S.files) { busy('Reading your routes…'); S.badFiles = await loadTracks(S.acts, S.files, p => busy('Reading your routes…', p)); }
  busy(''); $('make').disabled = false;
  const gps = S.acts.filter(a => a.track).length;
  $('summary').textContent = `${S.acts.length} activities in ${S.year}, ${gps} with a route to draw.` + (S.badFiles ? ` ${S.badFiles} route files couldn't be read and were skipped.` : '');
  const maybe = S.acts.filter(a => a.race), top = [...maybe].sort((a, b) => b.marked - a.marked || b.elapsed - a.elapsed).slice(0, 6);
  $('races').replaceChildren(...maybe.map(a => raceRow(a, top.includes(a))));
  if (S.apple) {
    if (!gps) $('summary').textContent += ' The app or watch that recorded these doesn\'t share its maps with Apple Health, so there is nothing to draw. Use a Strava export instead.';
    // Apple Health keeps no race names, so offer the year's biggest efforts to choose from.
    const big = S.acts.filter(a => !a.race).sort((a, b) => b.moving - a.moving).slice(0, 8).sort((a, b) => a.date - b.date);
    $('races').append(Object.assign(document.createElement('p'), { className: 'note', textContent: 'Apple Health doesn\'t keep race names. These are your longest workouts. Tick your races and type in their names.' }), ...big.map(a => raceRow(a, false)));
  } else if (!maybe.length) $('races').append(Object.assign(document.createElement('p'), { className: 'note empty', textContent: 'No races found by name. Pick any from the list below, or leave this empty.' }));
  fillAdd();
}
const day = a => a.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const far = a => a.dist > 300 ? ($('units').value === 'km' ? `${(a.dist / 1000).toFixed(1)} km` : `${(a.dist / 1609.344).toFixed(1)} mi`) : hms(a.moving);
function raceRow(a, on) {
  const d = document.createElement('div'), p = S.preset.details?.[a.name] ?? {}; d.className = 'race'; d.dataset.id = a.id;
  const input = (cls, value, label, extra = {}) => Object.assign(document.createElement('input'), { className: cls, value, ariaLabel: label, ...extra });
  d.append(input('ron', '', `Feature ${a.name}`, { type: 'checkbox', checked: on }), input('rname', a.name, 'Race name', { maxLength: 34 }),
    input('rtime', p.result ?? hms(a.elapsed), 'Time', { maxLength: 12 }), input('rplace', p.place ?? '', 'Placing', { placeholder: 'Placing', maxLength: 26 }));
  const s = document.createElement('small'); s.textContent = `${day(a)}, ${far(a)}${a.track ? '' : ', no route (shown as a card)'}`; d.append(s); return d;
}
function fillAdd() {
  const have = new Set([...document.querySelectorAll('.race')].map(d => d.dataset.id));
  $('addRace').replaceChildren(new Option('Choose…', ''), ...S.acts.filter(a => !have.has(a.id)).map(a => new Option(`${day(a)}  ${a.name}  (${far(a)})`, a.id)));
}
$('addRace').onchange = e => {
  const a = S.acts.find(a => a.id === e.target.value); if (!a) return;
  document.querySelector('.empty')?.remove(); $('races').append(raceRow(a, true)); fillAdd(); limit();
};
function limit() { const on = document.querySelectorAll('.ron:checked').length; for (const c of document.querySelectorAll('.ron')) c.disabled = on >= 6 && !c.checked; }
$('races').addEventListener('change', limit);
$('year').onchange = () => useYear().catch(fail);

$('theme').replaceChildren(...Object.entries(THEMES).map(([k, t]) => new Option(t.label, k)));
if (!/^en-US|^en$/.test(navigator.language)) $('units').value = 'km';
const KEEP = ['name', 'units', 'theme', 'next'];
function restore() { try { const o = JSON.parse(localStorage.getItem('humblebrag') ?? '{}'); for (const k of KEEP) $(k).value = o[k] ?? (k === 'name' || k === 'next' ? '' : $(k).value); } catch { /* storage is optional */ } }
function remember() { if (S.preset.name) return; try { localStorage.setItem('humblebrag', JSON.stringify(Object.fromEntries(KEEP.map(k => [k, $(k).value])))); } catch { /* storage is optional */ } }

/** "Apr  City Marathon" -> {when:'Apr', name:'City Marathon'}. Lines without a month still work. */
export function parseNext(s) {
  return s.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 7).map(l => {
    const m = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|spring|summer|fall|autumn|winter)[a-z]*\.?(?:\s+\d{1,2}(?:\s*[-–]\s*\d{1,2})?(?=\s|,|:))?[\s,:–-]+(.+)$/i.exec(l);
    return m ? { when: /^(spring|summer|fall|autumn|winter)$/i.test(m[1]) ? m[1] : m[1].slice(0, 3), name: m[2] } : { when: '', name: l };
  });
}

$('form').onsubmit = async e => {
  e.preventDefault(); clearError(); stop(); remember(); $('make').disabled = true;
  const races = {};
  for (const d of document.querySelectorAll(".race")) if (d.querySelector('.ron').checked) races[d.dataset.id] = { name: d.querySelector('.rname').value.trim(), result: d.querySelector('.rtime').value.trim(), place: d.querySelector('.rplace').value.trim() };
  try {
    S.film?.dispose(); S.film = null; busy('Building your mountains…');
    const fresh = document.createElement('canvas'); fresh.id = 'film'; fresh.setAttribute('aria-label', 'Film preview'); $('film').replaceWith(fresh);
    const acts = prepareTracks(S.acts, new Set(Object.keys(races)), $('privacy').checked);
    S.film = await createFilm(fresh, acts, { name: $('name').value.trim(), year: S.year, units: $('units').value, theme: $('theme').value, races, next: parseNext($('next').value) }, p => busy('Building your mountains…', p));
    busy(''); $('step3').hidden = false; $('download').hidden = true;
    $('flat').hidden = !S.film.flat; $('flat').textContent = 'Some mountain data didn\'t download, so part of the film is flat. Check your connection, turn off any ad blocker for this page, and choose "Make my film" again.';
    S.t = 0; start(); $('step3').scrollIntoView({ behavior: 'smooth' });
  } catch (err) { busy(''); fail(err); } finally { $('make').disabled = false; }
};

// ---- Step 3: play and save ----
let raf = 0, last = 0;
function tick(now) {
  if (!S.playing) return;
  S.t += Math.min(.1, (now - last) / 1000); last = now; if (S.t >= FILM.length) S.t = 0;
  S.film.draw(S.t); $('scrub').value = S.t; raf = requestAnimationFrame(tick);
}
function start() { cancelAnimationFrame(raf); S.playing = true; last = performance.now(); $('play').textContent = 'Pause'; raf = requestAnimationFrame(tick); }
function stop() { S.playing = false; cancelAnimationFrame(raf); $('play').textContent = 'Play'; S.saving?.abort(); }
$('play').onclick = () => S.playing ? stop() : start();
$('scrub').oninput = e => { stop(); S.t = +e.target.value; S.film.draw(S.t); };

let blob = null, url = '';
const fileName = () => `humblebrag-${S.year}.mp4`;
$('save').onclick = async () => {
  clearError(); stop(); const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  S.saving = new AbortController(); $('save').disabled = $('play').disabled = $('scrub').disabled = $('make').disabled = true; $('cancel').hidden = false;
  try {
    blob = await saveVideo($('film'), S.film, { signal: S.saving.signal, onProgress: p => busy(`Saving your video, ${Math.round(p * 100)}%. Keep this tab open and in front.`, p) });
    URL.revokeObjectURL(url); url = URL.createObjectURL(blob);
    Object.assign($('download'), { href: url, download: fileName(), hidden: false });
    const file = new File([blob], fileName(), { type: 'video/mp4' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      // Phones: the share sheet is how a video gets into Photos. It needs a fresh tap.
      $('download').textContent = 'Save to Photos or share'; $('download').onclick = e => { e.preventDefault(); navigator.share({ files: [file] }).catch(() => {}); };
      $('saveNote').textContent = 'Your video is ready. Tap the button, then choose Save Video.';
    } else { $('download').click(); $('saveNote').textContent = 'Saved to your Downloads folder.'; }
  } catch (e) { fail(e); } finally {
    lock?.release(); S.saving = null; busy(''); $('save').disabled = $('play').disabled = $('scrub').disabled = $('make').disabled = false; $('cancel').hidden = true;
  }
};
$('cancel').onclick = () => S.saving?.abort();

$('askAi').onclick = async () => {
  const msg = `I'm using a free web page called Humblebrag that turns a Strava or Apple Health export into a video. I'm not technical, so please give me one simple step at a time.\n\nWhat I saw: ${$('errorText').textContent}\nTechnical detail: ${S.lastError}\nBrowser: ${navigator.userAgent}\n\nThe instructions for AI assistants are here: ${REPO}/blob/main/AGENTS.md`;
  try { await navigator.clipboard.writeText(msg); $('askAi').textContent = 'Copied. Paste it into your AI chat.'; } catch { prompt('Copy this message:', msg); }
};
