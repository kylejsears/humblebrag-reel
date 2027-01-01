// The web page: takes the export, builds the film straight away, then lets you edit beside it.
// body[data-view] says which panel is showing: landing, loading, edit or saved.
import { openZip, openFileList, filesFromDrop } from './files.js';
import { hasActivitiesCsv, readActivities, loadTracks, loadDetail, prepareTracks, mayShow, knowsHome, looksLikeRace, floorFor } from './strava.js';
import { findHealthXml, readHealth } from './apple.js';
import { isGarmin, readGarmin } from './garmin.js';
import { createFilm } from './film.js';
import { createRecap } from './recap.js';
import { canFilm, firstPick, fillMenu, slug } from './recap-editor.js';
import { openFootage, clipLength, SHORTEST } from './footage.js';
import { hms } from './studio.js';
import { paceKind } from './effort.js';
import { saveVideo } from './export.js';
import { sampleData, sampleDetail, samplePulse } from './sample.js';
import { THEMES } from './themes.js';
import { LENGTHS, RECAP_LENGTHS, FOCUS, HIGHLIGHTS, lengthName, recipe, factsOf, check, checkRecap } from './rules.js';
import { AWAY, findPlaces } from './places.js';
import { drawRidge, moveRidge } from './ridge.js';
import { RELEASES, VERSION } from './changelog.js';
import { enter, appear, say, glide, dissolve } from './motion.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const REPO = 'https://github.com/kylejsears/humblebrag-reel';
const MAX_NEXT = 7;
const S = {
  all: [], acts: [], files: null, year: 0, from: '', preset: {}, lastError: '',
  on: new Set(), edits: new Map(), suggest: [], // featured race ids, the words on their bibs, and ones to offer
  length: 30, focus: [], added: new Set(), // the cut, and races picked by hand (they go first)
  home: '', places: new Map(), // the words for home, and {name, when, away, skip} for each place travelled to
  kind: 'year', pick: { race: '', workout: '' }, where: new Map(), recap: 20, show: [], detail: null, // the kind of film; for one activity: which, where it was, how long, what to show off, and its heights, times and heart rate
  sound: true, bg: 'land', clip: null, // what's behind it: the landscape, or their own video
  film: null, cfg: null, t: 0, playing: false, saving: null, loading: false,
};
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, small = matchMedia('(max-width: 860px)');

const MESSAGES = {
  NOT_A_ZIP: 'That file isn\'t a complete zip. Get a fresh copy from the email Strava or Garmin sent you, or from your iPhone, then drop it here without opening it.',
  NO_ACTIVITIES: 'There are no workouts in there. It needs to be the whole export from Strava\'s or Garmin\'s email, the whole export.zip from the iPhone Health app, or one activity saved as a GPX, FIT or TCX file. A planned route won\'t work, because nobody has done it yet.',
  BAD_DATES: 'The dates in this export couldn\'t be read, probably because Strava is set to another language. Switch Strava to English (bottom of strava.com), then request a new export.',
  NO_ENCODER: 'This browser can\'t save video. Open this page in an up-to-date Chrome, Edge or Safari on a computer. Your export will work there too.',
  CLIP_UNREADABLE: 'This browser can\'t read that video. Try an up-to-date Chrome or Safari. If it came from an iPhone, you can also set Camera to "Most Compatible" (Settings, Camera, Formats) before you film.',
  CLIP_SHORT: `That video is too short. It needs to be at least ${SHORTEST} seconds long.`,
  CLIP_FIRST: 'That\'s a video, and it needs an activity to go with it. Bring your export or a GPX, FIT or TCX file first, then choose Race or Workout and add the video under Background.',
  NO_3D: 'This browser couldn\'t start 3D graphics. Close other tabs and reload, or open this page in Chrome on a computer.',
};
function fail(e) {
  if (e?.message === 'CANCELLED') return;
  console.error(e); S.lastError = e?.message ?? String(e);
  const key = /webgl/i.test(S.lastError) ? 'NO_3D' : S.lastError;
  $('errorText').textContent = MESSAGES[key] ?? 'Something went wrong. Reload the page and try once more. If it happens again, the button below copies a message you can paste to an AI assistant.';
  $('error').hidden = false; appear($('error')); $('error').scrollIntoView({ block: 'nearest' });
}
const clearError = () => { $('error').hidden = true; };
const frame = document.querySelector('.frame');
/** The big loading screen, for a new export or year. The words stay put while it fades away. */
const busy = (msg, p = 0) => { if (msg) { say($('statusText'), msg); $('bar').value = p; } frame.classList.toggle('busy', !!msg); if (msg) updating(null); };
/** The small note, for changes to a film that is already playing. null hides it. */
function updating(p) { const on = p != null; frame.classList.toggle('updating', on); if (on) $('updateBar').value = p; $('updating').firstChild.textContent = on ? 'Updating your film' : ''; }
function view(name) {
  const was = document.body.dataset.view; document.body.dataset.view = name; mini(false);
  // While loading, the panel you came from stays visible but can't be used.
  if (name !== 'loading') for (const v of ['landing', 'edit', 'saved']) $(v).hidden = v !== name;
  $('panel').inert = name === 'loading'; scrollTo({ top: 0 });
  if (name !== 'loading' && name !== was) enter($(name));
}

// ---- Getting the export ----
async function load(files) {
  if (S.loading || S.saving) return;
  if (files.length === 1 && isVideo(files[0])) { if (document.body.dataset.view !== 'edit' || S.kind === 'year') return fail(new Error('CLIP_FIRST')); return useClip(files[0]); }
  const from = document.body.dataset.view; S.loading = true; job++; stop(); clearError(); view('loading'); $('playSample').hidden = true; busy('Opening your export');
  try {
    const single = files.length === 1 && !files[0].webkitRelativePath && !files[0].relPath && !/\.(fit|gpx|tcx)(\.gz)?$/i.test(files[0].name);
    let src = single ? await openZip(files[0]) : openFileList(files), acts;
    const health = findHealthXml(src), from = health ? 'apple' : !hasActivitiesCsv(src) && isGarmin(src) ? 'garmin' : 'strava';
    if (from === 'apple') acts = await readHealth(src, health, p => busy('Finding your workouts. A big Health export can take a few minutes', p));
    else if (from === 'garmin') ({ acts, files: src } = await readGarmin(src, p => busy('Finding your activities. A big Garmin export can take a few minutes', p)));
    else acts = await readActivities(src);
    S.from = from; S.preset = {}; ready(acts, src); if (acts.length === 1) showKind(acts[0].race || looksLikeRace(acts[0].name) ? 'race' : 'workout');
    await useYear(); view('edit'); S.loading = false; await build({ at: 0, play: !calm });
  } catch (e) { building = false; busy(''); view(from); $('playSample').hidden = !!S.film; fail(e); } finally { S.loading = false; }
}
for (const id of ['zip', 'folder']) $(id).onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) load(f); };
$('pickFolder').onclick = () => $('folder').click();
const dragging = on => document.body.classList.toggle('dragging', on);
for (const n of ['dragenter', 'dragover']) addEventListener(n, e => { e.preventDefault(); dragging(true); });
for (const n of ['dragleave', 'drop']) addEventListener(n, e => { e.preventDefault(); dragging(false); });
addEventListener('drop', async e => { const f = await filesFromDrop(e.dataTransfer); if (f.length) load(f); });
for (const r of document.getElementsByName('source')) r.onchange = () => { for (const [id, v] of [['howStrava', 'strava'], ['howGarmin', 'garmin'], ['howApple', 'apple']]) $(id).hidden = r.value !== v; };

// The sample is loaded behind the landing page, so trying it only means showing the editor.
async function sample() {
  const y = new Date().getFullYear() - (new Date().getMonth() < 6 ? 1 : 0), s = sampleData(y);
  S.preset = s; S.from = ''; ready(s.acts, null); await useYear();
}
const playSample = () => { $('playSample').hidden = true; return build({ at: S.kind === 'year' ? SAMPLE_START : 0, play: true }); };
$('playSample').onclick = playSample;
$('sample').onclick = () => { clearError(); view('edit'); if (!S.film && !building) playSample(); };
$('restart').onclick = async () => { clearError(); stop(); view('landing'); if (!S.preset.name) { await sample(); await build({ at: 0, play: !calm }); } };

function ready(acts, files) {
  S.all = acts; S.files = files; S.edits.clear(); S.places.clear(); S.home = ''; S.added.clear(); S.pick = { race: '', workout: '' }; S.where.clear(); S.detail = null; S.bg = 'land'; setClip(null);
  const count = {}; for (const a of acts) count[a.date.getFullYear()] = (count[a.date.getFullYear()] ?? 0) + 1;
  const years = Object.keys(count).map(Number).sort((a, b) => b - a);
  // In January the newest year has hardly begun, so offer the last full one.
  const pick = years.length > 1 && count[years[0]] < 15 && count[years[1]] > count[years[0]] ? years[1] : years[0];
  $('year').replaceChildren(...years.map(y => new Option(`${y} (${count[y]} activities)`, y, false, y === pick)));
  $('year').disabled = years.length < 2; $('privacy').checked = $('mark').checked = true; // on for every new film, whatever was chosen last time
  if (S.preset.name) { S.length = 30; S.focus = []; S.show = []; $('name').value = S.preset.name; store.showNext = true; setNext(S.preset.next); } else restore();
}

async function useYear() {
  S.year = +$('year').value; $('yearText').textContent = S.year; $('nextTitle').firstChild.textContent = `End on ${S.year + 1}`; foldNext();
  S.acts = S.all.filter(a => a.date.getFullYear() === S.year); let bad = 0;
  if (S.files) bad = await loadTracks(S.acts, S.files, p => busy('Reading your routes', p));
  const gps = S.acts.filter(a => a.track).length;
  $('summary').textContent = (S.acts.length === 1 ? `1 activity, ${gps ? 'with a' : 'without a'} route to draw.` : `${S.acts.length} activities, ${gps} with a route to draw.`) + (bad ? ` ${bad} route files couldn't be read and were skipped.` : '')
    + (S.from === 'apple' && !gps ? ' The app or watch that recorded these doesn\'t share its maps with Apple Health, so there is nothing to draw. Use an export from Strava or Garmin Connect instead.' : '');
  const maybe = S.acts.filter(a => a.race);
  S.on = new Set(ranked(maybe).slice(0, recipe(60).maxRaces).map(a => a.id));
  // Apple Health keeps no race names, and Garmin names most things "City Running", so offer the year's biggest efforts to choose from.
  S.suggest = [...maybe, ...S.from === 'apple' || S.from === 'garmin' ? S.acts.filter(a => !a.race).sort((a, b) => b.moving - a.moving).slice(0, 8).sort((a, b) => a.date - b.date) : []].map(a => a.id);
  pickFirst(); renderMix();
}

// ---- The cut: length and what to show off ----
// rules.js decides what is possible. This only shows it.
const box = (home, type, key, label, on, why, pick) => {
  let i = $(home).querySelector(`[value="${key}"]`); // kept between renders, so the change of colour is a fade
  if (!i) { i = el('input', { type, name: home, value: key }); $(home).append(el('label', {}, i, el('span'))); }
  i.nextSibling.textContent = label; i.checked = on; i.disabled = !!why; i.onchange = pick;
};
function renderMix() {
  const away = findPlaces(S.acts, skipped()).filter(p => p.away >= AWAY).length;
  const c = check(factsOf(S.acts, S.on.size, away), S.length, S.focus);
  S.length = c.length; S.focus = c.focus;
  for (const { value, why } of c.lengths) box('lengths', 'radio', value, value === 60 ? '1 min' : `${value} s`, value === c.length, why, () => { S.length = value; recut(); });
  for (const { key, label, why } of c.focuses) box('focuses', 'checkbox', key, label, c.focus.includes(key), why, e => { S.focus = e.target.checked ? [...c.max === 1 ? [] : S.focus, key] : S.focus.filter(k => k !== key); recut(); });
  const short = c.lengths.find(l => l.why); $('lengthNote').hidden = !short; $('lengthNote').textContent = short ? `${lengthName(short.value)}: ${short.why.replace('Needs', 'needs')}.` : '';
  const no = c.focuses.filter(f => f.why && f.why !== 'full').map(f => `${f.label}: ${f.why.replace(/^Needs/, 'needs').replace(/^Add/, 'add')}.`);
  say($('focusNote'), [`${c.max === 1 ? 'Pick one' : `Pick up to ${c.max}`} for ${lengthName(c.length)}. With none, you get a bit of everything.`, ...no].join(' '));
  renderRaces();
}
function recut() { glide($('edit'), renderMix); remember(); rebuildSoon(); }
/** Says in words what the rules made of it. */
function renderCut() {
  const { beats, races } = S.film.timeline, n = k => beats.filter(b => b.kind === k).length, some = (k, one) => k ? [`${k} ${one}${k > 1 ? 's' : ''}`] : [];
  const parts = [...some(races.length, 'race'), ...some(n('arrive'), 'trip'), ...beats.filter(b => b.stat).map(b => `a ${b.stat === 'days' ? 'day-by-day' : FOCUS[b.stat].label.toLowerCase()} shot`), ...n('map') ? ['a map of the year'] : []];
  say($('cut'), `This cut has ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? 'your year in one run'}.`);
}

// ---- Races ----
const ranked = acts => [...acts].sort((a, b) => S.added.has(b.id) - S.added.has(a.id) || b.marked - a.marked || b.elapsed - a.elapsed);
/** The featured races that fit in this cut. The others wait until there's room. */
const inCut = () => new Set(ranked(S.acts.filter(a => S.on.has(a.id))).slice(0, recipe(S.length, S.focus).maxRaces).map(a => a.id));
const day = a => a.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const units = () => $('edit').elements.units.value;
const far = a => a.dist > 300 ? (units() === 'km' ? `${(a.dist / 1000).toFixed(1)} km` : `${(a.dist / 1609.344).toFixed(1)} mi`) : hms(a.moving);
function words(a) {
  if (!S.edits.has(a.id)) { const p = S.preset.details?.[a.name] ?? {}; S.edits.set(a.id, { name: a.name, result: p.result ?? hms(a.elapsed), place: p.place ?? '' }); }
  return S.edits.get(a.id);
}
function bibCard(a, button = true) {
  const w = words(a);
  const input = (key, cls, label, extra) => el('input', { className: cls, value: w[key], ariaLabel: label, ...extra, oninput: e => { w[key] = e.target.value; fit(e.target); live(); } });
  const fit = i => i.classList.toggle('long', i.value.length > 8);
  const name = input('name', 'rname', 'Race name', { maxLength: 34 }); name.addEventListener('input', () => tell());
  const time = input('result', 'rtime', 'Time', { maxLength: 12 }); fit(time);
  const meta = el('p', { className: 'meta' }), tell = () => { meta.textContent = `${day(a)}, ${far(a)}${floorFor(a, w.name) ? ', shown on a race floor' : a.track ? '' : ', no route to draw'}`; }; tell();
  const card = el('div', { className: 'bib' },
    el('div', { className: 'sheet' }, el('div', { className: 'strip' }, name), time,
      input('place', 'rplace', 'Placing', { placeholder: 'Add a placing', maxLength: 26 }),
      meta),
    ...button ? [el('button', { type: 'button', className: 'text', textContent: 'Leave out', ariaLabel: `Leave out ${a.name}`, onclick: () => toggleRace(a, false) })] : []);
  card.dataset.id = a.id; return card;
}
function renderRaces() {
  const cut = inCut(), max = recipe(S.length, S.focus).maxRaces, on = S.acts.filter(a => cut.has(a.id)), waiting = S.acts.filter(a => S.on.has(a.id) && !cut.has(a.id)), full = on.length >= max, offer = S.acts.filter(a => S.suggest.includes(a.id) && !S.on.has(a.id)).slice(0, 8);
  $('races').replaceChildren(...on.map(bibCard));
  say($('raceCount'), `${on.length} of ${max}`);
  $('raceHint').textContent = on.length ? 'Type on a bib to fix a time or add your placing.' + (waiting.length ? ` This cut fits ${max} races, so the rest wait below. They move up if you leave one out or pick a longer film.` : full ? ' Leave one out to add another.' : '')
    : S.from === 'apple' ? 'Apple Health doesn\'t keep race names. These are your longest workouts. Add your races and type in their names.'
    : S.from === 'garmin' ? 'No races found by name or marked as a race in Garmin Connect. These are your longest activities. Add your races and type in their names.'
    : 'No races found by name. Add any activity below, or leave this empty.';
  const row = (a, cls, what, how, button) => { const e = el('div', { className: cls }, el('span', { className: 'when', textContent: day(a) }), el('span', { className: 'what', textContent: what }), el('span', { className: 'far', textContent: how }), el('button', { type: 'button', className: 'text', ...button })); e.dataset.id = a.id; return e; };
  $('suggest').replaceChildren(
    ...waiting.map(a => row(a, 'pick waiting', words(a).name, 'Waiting', { textContent: 'Leave out', ariaLabel: `Leave out ${a.name}`, onclick: () => toggleRace(a, false) })),
    ...offer.map(a => row(a, 'pick', a.name, far(a), { textContent: 'Add', ariaLabel: `Add ${a.name}, ${day(a)}`, disabled: full, onclick: () => toggleRace(a, true) })));
  $('addRace').replaceChildren(new Option('Choose an activity', ''), ...S.acts.filter(a => !S.on.has(a.id)).map(a => new Option(`${day(a)}  ${a.name}  (${far(a)})`, a.id)));
  $('addRace').disabled = full;
}
function toggleRace(a, on) {
  if (on) { S.on.add(a.id); S.added.add(a.id); } else { S.on.delete(a.id); S.added.delete(a.id); if (!S.suggest.includes(a.id)) S.suggest.push(a.id); }
  glide($('edit'), renderMix); rebuildSoon(on ? a.id : null);
  // The button that was pressed is gone, so put keyboard users somewhere sensible.
  if (on) document.querySelector(`.bib[data-id="${CSS.escape(a.id)}"] .rname`)?.focus({ preventScroll: true }); else $('addRace').focus({ preventScroll: true });
}
$('addRace').onchange = e => { const a = S.acts.find(a => a.id === e.target.value); if (a) toggleRace(a, true); };

// ---- One race or workout ----
const LEAD = {
  year: 'Feed it your Strava, Garmin or Apple Health export. Get your year as a vertical video with real 3D mountains, 20 seconds to a minute long.',
  race: 'Turn one race into a vertical video: your route over real 3D mountains or your own footage, your biggest climb or fastest mile, and your time on a race bib. 15 to 30 seconds.',
  workout: 'Turn one workout into a vertical video: your route over real 3D mountains or your own footage, your biggest climb or fastest mile, and your totals. 15 to 30 seconds.',
};
/** The activity a race or workout film is about. */
const picked = () => S.acts.find(a => a.id === S.pick[S.kind]);
function showKind(kind) {
  S.kind = document.body.dataset.kind = kind; for (const r of document.getElementsByName('kind')) r.checked = r.value === kind;
  $('lead').textContent = LEAD[kind]; if (kind !== 'year' && S.acts.length) renderOne();
}
/** For a new export or year. A tab with nothing to show can't be chosen. */
function pickFirst() {
  for (const r of document.getElementsByName('kind')) if (r.value !== 'year') {
    S.pick[r.value] = firstPick(S.acts, r.value, S.preset.pick?.[r.value])?.id ?? ''; r.disabled = !S.pick[r.value]; r.parentElement.title = r.disabled ? 'There are no activities here' : '';
  }
  showKind(S.kind !== 'year' && !S.pick[S.kind] ? 'year' : S.kind);
}
/** The place to name, if it's safe to: somewhere away from home, or anywhere once "Hide where I live" is off. */
function placeOf(a) {
  const home = findPlaces(S.acts, skipped())[0], p = a.place; if (!p) return '';
  return !$('privacy').checked || (p.away >= AWAY && home.acts.length >= 4) ? p.name : '';
}
const skipped = () => new Set([...S.places].filter(([, p]) => p.skip).map(([k]) => k));
function renderOne() {
  const a = picked(), race = S.kind === 'race'; if (!a) return;
  $('oneTitle').textContent = race ? 'Which race' : 'Which workout';
  fillMenu($('pick'), S.acts, S.kind, a.id, a => `${day(a)}  ${a.name}  (${far(a)})`, !!behind());
  const w = words(a), title = el('input', { value: w.name, maxLength: 34, ariaLabel: 'Title', oninput: e => { w.name = e.target.value; live(); } }), row = el('label', { className: 'field' }, el('span', { textContent: 'Title' }), title); row.dataset.seek = 1.2;
  $('one').replaceChildren(race ? bibCard(a, false) : row);
  $('where').value = S.where.get(a.id) ?? placeOf(a);
  for (const n of RECAP_LENGTHS) box('recapLengths', 'radio', n, `${n} s`, n === S.recap, '', () => { S.recap = n; glide($('edit'), renderShow); remember(); rebuildSoon(); });
  renderShow(); renderClip();
}
/** What to show off from one activity. What it has is only known once its film is built, so until then everything is offered. */
function renderShow() {
  const a = picked(), known = S.film?.offers && S.cfg.id === a.id && S.cfg.kind === S.kind, length = recapLength(), c = checkRecap(known ? S.film.offers : () => true, length, S.show), metric = units() === 'km', label = k => HIGHLIGHTS[k].label(metric, paceKind(a.type) === 'speed');
  for (const { key, why } of c.focuses) box('shows', 'checkbox', key, label(key), c.focus.includes(key), why, e => { S.show = e.target.checked ? [...c.max === 1 ? [] : c.focus, key] : c.focus.filter(k => k !== key); glide($('edit'), renderShow); remember(); rebuildSoon(); });
  const no = c.focuses.filter(f => f.why && f.why !== 'full'), none = no.length === c.focuses.length, floor = S.kind === 'race' && floorFor(a, words(a).name), why = [...new Set(no.map(f => f.why))].map(w => `${no.filter(f => f.why === w).map(f => label(f.key)).join(', ')}: ${w}.`);
  say($('showNote'), !c.max ? 'A film this short only has time for the basics. It needs 12 seconds to show something off.'
    : floor || known && !a.track ? `${floor ? 'A fitness race' : 'This one'} has no route, so ${none ? 'there is nothing to add here' : 'only heart rate can be added'}.`
    : [none ? '' : `${c.max === 1 ? 'Pick one' : `Pick up to ${c.max}`} for ${length} seconds. With none, you get your biggest climb on a hilly day, or your fastest split.`, ...why].filter(Boolean).join(' '));
}
/** How long the film will be. Over their own video, no longer than the video. */
const recapLength = () => behind() ? clipLength(S.recap, S.clip.duration, S.clip.start) : S.recap;
/** Says why part of the route is missing, when it isn't obvious. */
function renderOneNote() {
  const a = picked(), hide = $('privacy').checked && a?.track, s = !canFilm(a, S.kind, words(a).name, !!behind()) ? 'This one has no route to draw. Choose "My video" below to put your own footage behind it.' : !hide || (behind() && S.kind === 'race' && floorFor(a, words(a).name)) ? '' : !S.film.drawn ? 'This whole route is close to where you start or finish, so "Hide where I live" leaves nothing to draw. You can turn that off under Options.'
    : !knowsHome(S.acts) ? 'The start and finish are left blank, because there isn\'t enough history here to tell where you live. If they aren\'t near your home, you can turn off "Hide where I live" under Options.' : '';
  $('oneNote').hidden = !s; $('oneNote').textContent = s;
}
for (const r of document.getElementsByName('kind')) r.onchange = () => {
  clearError(); glide($('edit'), () => showKind(r.value)); tellSave(); $('playSample').hidden = true;
  if (S.acts.length) build({ at: 0, play: !calm || document.body.dataset.view === 'landing', keep: true });
};
$('pick').onchange = e => { S.pick[S.kind] = e.target.value; glide($('edit'), renderOne); build({ at: 0, keep: true }); };
$('where').oninput = e => { S.where.set(picked().id, e.target.value); live(); };

// ---- Their own video ----
const isVideo = f => /^video\//.test(f.type) || /\.(mov|mp4|m4v)$/i.test(f.name), mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** The clip this film uses, if any. */
const behind = () => S.kind !== 'year' && S.bg === 'clip' ? S.clip : null;
/** The film on screen may still be using the old clip. If so, build() lets go of it. */
function setClip(clip) { const old = S.clip; S.clip = clip; if (old && old !== S.film?.clip) old.dispose(); if (clip) clip.onframe = () => { if (!S.playing && !S.saving && S.film?.clip === clip) S.film.draw(S.t); }; }
function renderClip() {
  const c = S.clip, on = S.bg === 'clip'; for (const r of document.getElementsByName('bg')) r.checked = r.value === S.bg;
  $('clipPart').hidden = !on; $('clipMore').hidden = !c; $('clipPick').lastChild.textContent = c ? 'Choose another' : 'Choose a video'; $('clipName').textContent = c ? `${c.name}, ${mmss(c.duration)}` : '';
  if (c) { $('clipStart').max = Math.max(0, c.duration - SHORTEST); $('clipStart').disabled = c.duration - SHORTEST < .1; $('clipStart').value = c.start; }
  $('sound').disabled = !!c?.silent; $('sound').checked = S.sound && !c?.silent; $('soundNote').textContent = c?.silent || (S.sound ? 'Saved with the film.' : 'Saved without sound, ready for a song when you post.');
  tellClip();
}
function tellClip() {
  const c = S.clip, len = c ? clipLength(S.recap, c.duration, c.start) : 0; $('clipAt').textContent = c ? mmss(c.start) : ''; $('clipStart').setAttribute('aria-valuetext', c ? `${mmss(c.start)} of ${mmss(c.duration)}` : '');
  $('clipNote').textContent = (c && len < S.recap ? `There are ${len} seconds of video from here, so the film is ${len} seconds long. ` : '') + 'Your video stays on this device. Watch it through before you post: it can show your street, your house or other people.';
  tellSave();
}
function tellSave() { if (!S.saving) $('saveNote').textContent = `1080 × 1920 MP4, ${behind() && S.sound && !S.clip.silent ? 'with your video\'s sound' : 'no sound'}`; }
let opening = 0;
async function useClip(file) {
  const id = ++opening; clearError(); S.bg = 'clip'; renderClip(); $('clipPick').classList.add('wait'); $('clipName').textContent = 'Opening your video';
  try {
    const clip = await openFootage(file); if (id !== opening || S.bg !== 'clip') return clip.dispose();
    setClip(clip); glide($('edit'), renderOne); build({ at: 0, play: true, keep: true });
  } catch (e) { if (id === opening) { renderClip(); fail(e); } } finally { if (id === opening) $('clipPick').classList.remove('wait'); }
}
$('clipFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) useClip(f); };
for (const r of document.getElementsByName('bg')) r.onchange = () => { opening++; $('clipPick').classList.remove('wait'); S.bg = r.value; glide($('edit'), renderOne); if (S.clip) build({ at: 0, keep: true }); };
$('clipStart').oninput = e => { stop(); S.clip.start = +e.target.value; tellClip(); S.t = 0; show(); };
$('clipStart').onchange = () => { if (S.film?.clip && clipLength(S.recap, S.clip.duration, S.clip.start) !== S.film.timeline.time.length) rebuildSoon(); };
$('sound').onchange = e => { S.sound = e.target.checked; S.clip?.sound(S.sound); renderClip(); remember(); };

// ---- Places ----
// Which places there are is only known once the film is built, so this list is drawn after each build.
function renderPlaces() {
  const tl = S.film.timeline, list = $('places'), typing = document.activeElement?.closest('#places [data-key]')?.dataset.key, caret = document.activeElement?.selectionStart;
  for (const p of tl.away) S.places.set(p.key, { name: '', ...S.places.get(p.key), when: p.acts[0].date, away: p.away, skip: false });
  const now = [...S.places].filter(([k, p]) => p.when.getFullYear() === S.year && (p.skip || tl.away.some(q => q.key === k))).sort((a, b) => a[1].when - b[1].when);
  $('placesPart').hidden = !tl.home || !now.length; $('placeCount').textContent = now.length ? `${now.filter(([, p]) => !p.skip).length + 1} places` : '';
  const map = tl.beats.find(b => b.kind === 'map'), seek = k => { const b = tl.beats.find(b => b.kind === 'arrive' && b.place.key === k); return b ? b.t0 + 1.1 : map ? map.t0 + 1.4 : 0; };
  const row = (key, when, input, ...rest) => { const e = el('div', { className: 'place' }, el('span', { className: 'when', textContent: when }), input, ...rest); e.dataset.key = key; e.dataset.seek = seek(key); return e; };
  const field = (value, placeholder, label, set) => el('input', { value, placeholder, ariaLabel: label, maxLength: 28, oninput: e => { set(e.target.value); live(); } });
  list.replaceChildren(row('', 'Home', field(S.home, $('privacy').checked ? 'Home' : tl.home?.name, 'Name for home', v => { S.home = v; })),
    ...now.map(([key, p]) => {
      const toggle = el('button', { type: 'button', className: 'text', textContent: p.skip ? 'Add back' : 'Leave out', ariaLabel: `${p.skip ? 'Add back' : 'Leave out'} ${key}`, onclick: () => { p.skip = !p.skip; toggle.disabled = true; glide($('edit'), renderMix); rebuildSoon(); } });
      const input = field(p.name || key, key, `Name for ${key}`, v => { p.name = v; }); input.disabled = p.skip;
      return row(key, p.when.toLocaleDateString('en-US', { month: 'short' }), input, el('span', { className: 'far', textContent: awayText(p.away) }), toggle);
    }));
  if (typing != null) { const i = [...list.children].find(e => e.dataset.key === typing)?.querySelector('input'); if (i && !i.disabled) { i.focus({ preventScroll: true }); i.setSelectionRange?.(caret, caret); } }
}
const awayText = m => units() === 'km' ? `${Math.round(m / 1000).toLocaleString('en-US')} km` : `${Math.round(m / 1609.344).toLocaleString('en-US')} mi`;

// ---- Next year ----
const WHEN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Spring', 'Summer', 'Fall', 'Autumn', 'Winter'];
const rows = () => [...$('next').children];
const nextText = () => rows().map(r => { const n = r.querySelector('input').value.trim(), w = r.querySelector('select').value; return n && (w ? `${w}  ${n}` : n); }).filter(Boolean).join('\n');
function planRow(r = { when: '', name: '' }) {
  const when = el('select', { ariaLabel: 'Month' }, new Option('Month', ''), ...WHEN.map(w => new Option(w, w)));
  when.value = WHEN.find(w => w.toLowerCase() === r.when.toLowerCase()) ?? '';
  const name = el('input', { value: r.name, placeholder: 'Add a race', ariaLabel: 'Upcoming race', maxLength: 60 });
  const x = el('button', { type: 'button', className: 'icon', ariaLabel: 'Remove', innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>' });
  const row = el('div', { className: 'plan' }, when, name, x), changed = () => { x.hidden = !name.value; spare(); live(); };
  x.hidden = !name.value; when.onchange = name.oninput = changed;
  x.onclick = () => { row.remove(); spare(); live(); rows().at(-1).querySelector('input').focus({ preventScroll: true }); };
  // Pasting a whole list fills one row per line.
  name.onpaste = e => { const s = e.clipboardData.getData('text'); if (!/\n/.test(s.trim())) return; e.preventDefault(); setNext(`${nextText()}\n${s}`); live(); rows().at(-1).querySelector('input').focus({ preventScroll: true }); };
  return row;
}
/** Keeps one empty row at the end, until there are seven. */
function spare() { if (rows().length < MAX_NEXT && (rows().at(-1)?.querySelector('input').value ?? 'x')) $('next').append(planRow()); }
function setNext(s) { $('next').replaceChildren(...parseNext(s ?? '').map(planRow)); spare(); }

/** "Apr  City Marathon" -> {when:'Apr', name:'City Marathon'}. Lines without a month still work. */
export function parseNext(s) {
  return s.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 7).map(l => {
    const m = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|spring|summer|fall|autumn|winter)[a-z]*\.?(?:\s+\d{1,2}(?:\s*[-–]\s*\d{1,2})?(?=\s|,|:))?[\s,:–-]+(.+)$/i.exec(l);
    return m ? { when: /^(spring|summer|fall|autumn|winter)$/i.test(m[1]) ? m[1] : m[1].slice(0, 3), name: m[2] } : { when: '', name: l };
  });
}

// ---- Look ----
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); return .3 * r + .59 * g + .11 * b; };
const swatch = ([k, t]) => {
  const l = el('label'), stops = t.dawn.map((c, j) => `<stop offset="${j / (t.dawn.length - 1)}" stop-color="${c}"/>`).join('');
  l.innerHTML = `<input type="radio" name="theme" value="${k}"${t === THEMES.alpenglow ? ' checked' : ''}><svg viewBox="0 0 88 56" aria-hidden="true"><defs><linearGradient id="sky-${k}" x2="0" y2="1">${stops}</linearGradient></defs>
    <path fill="url(#sky-${k})" d="M0 0h88v56H0z"/><path fill="${t.mid}" d="M0 40 14 28l8 6 16-18 12 14 8-6 14 14 16-8v26H0z"/><path fill="${t.snow}" d="m38 16-8 9 5-1 3 3 4-3 5 2z"/><path fill="${t.low}" d="M0 48l20-8 18 9 24-10 26 8v9H0z"/>
    <path fill="none" stroke="${t.fresh}" stroke-width="2" d="M6 52c14-8 24 2 36-4"/><path fill="none" stroke="${t.race}" stroke-width="2" d="M48 48c12-7 20 2 34-3"/></svg>`;
  l.append(t.label); return l;
};
$('themes').replaceChildren(...[['Dark', false], ['Light', true]].map(([name, light]) => el('div', {},
  el('p', { className: 'note', textContent: name }), el('div', { className: 'swatches' }, ...Object.entries(THEMES).filter(([, t]) => !!t.light === light).map(swatch)))));
function paintPage() {
  const t = THEMES[$('edit').elements.theme.value], css = document.documentElement.style, on = h => lum(h) > .6 ? '#15181b' : '#fff';
  for (const k of ['ink', 'paper', 'fresh', 'race']) css.setProperty(`--${k}`, t[k]);
  css.setProperty('--on-race', on(t.race)); css.setProperty('--on-fresh', on(t.fresh)); css.setProperty('--hole', t.light ? t.paper : t.ink);
  css.colorScheme = t.light ? 'light' : 'dark'; document.documentElement.classList.toggle('light', !!t.light);
}
if (!/^en-US|^en$/.test(navigator.language)) $('edit').elements.units.value = 'km';

const store = { get name() { return $('name').value; }, set name(v) { $('name').value = v; }, get next() { return nextText(); }, set next(v) { setNext(v); } };
for (const k of ['units', 'theme']) Object.defineProperty(store, k, { get: () => $('edit').elements[k].value, set: v => { for (const r of $('edit').elements[k]) if (r.value === v) r.checked = true; } });
Object.defineProperties(store, { length: { get: () => S.length, set: v => { S.length = +v || 30; } }, focus: { get: () => S.focus.join(' '), set: v => { S.focus = String(v).split(' ').filter(Boolean); } } });
for (const k of ['showNext', 'mark']) Object.defineProperty(store, k, { get: () => $(k).checked, set: v => { $(k).checked = v !== false; } });
Object.defineProperty(store, 'recap', { get: () => S.recap, set: v => { S.recap = RECAP_LENGTHS.includes(+v) ? +v : 20; } });
Object.defineProperty(store, 'show', { get: () => S.show.filter(k => k !== 'hr').join(' '), set: v => { S.show = String(v).split(' ').filter(k => HIGHLIGHTS[k] && k !== 'hr'); } }); // heart rate is a health record, so showing it is a fresh choice each time
Object.defineProperty(store, 'sound', { get: () => S.sound, set: v => { S.sound = v !== false; } });
const KEEP = ['name', 'units', 'theme', 'next', 'length', 'focus', 'showNext', 'recap', 'show', 'sound'];
/** The list of races only matters when the film ends on next year. */
function foldNext() { $('next').hidden = !store.showNext; $('nextNote').textContent = store.showNext ? 'The film closes with what\'s coming up. Add your races, or leave it empty to keep them quiet.' : `The film closes on your ${S.year} totals.`; }
function restore() {
  let o = {}; try { o = JSON.parse(localStorage.getItem('humblebrag') ?? '{}'); } catch { /* storage is optional */ }
  for (const k of KEEP) store[k] = o[k] ?? (k === 'name' || k === 'next' ? '' : k === 'showNext' ? true : store[k]); paintPage();
}
function remember() { if (S.preset.name) return; try { localStorage.setItem('humblebrag', JSON.stringify(Object.fromEntries(KEEP.map(k => [k, store[k]])))); } catch { /* storage is optional */ } }

// ---- Building the film ----
let job = 0, building = false, timer = 0;
const canSave = on => { for (const b of [$('save'), ...document.querySelectorAll('.cover')]) b.disabled = !on; };
/** Words and units: the film reads these every frame, so changing them is instant. */
function live() {
  remember(); if (!S.cfg) return;
  S.cfg.name = store.name.trim(); S.cfg.units = store.units; S.cfg.mark = store.mark; S.cfg.next = parseNext(store.next);
  S.cfg.home = S.home.trim(); S.cfg.places = Object.fromEntries([...S.places].map(([k, p]) => [k, p.name.trim()]));
  for (const id in S.cfg.races) { const w = S.edits.get(id); if (w) S.cfg.races[id] = { name: w.name.trim(), result: w.result.trim(), place: w.place.trim() }; }
  if (S.cfg.kind) {
    const a = picked(); S.cfg.where = (S.where.get(a.id) ?? S.cfg.auto).trim();
    if (S.kind === 'race' && floorFor(a, S.cfg.races[a.id].name) !== S.cfg.floor) { S.cfg.floor = floorFor(a, S.cfg.races[a.id].name); rebuildSoon(); } // now called HYROX, or no longer
  }
  if (!S.playing && !S.saving) show();
}
/** One activity, ready to film. */
async function makeRecap(canvas, say) {
  const a = picked(), race = S.kind === 'race'; if (S.detail?.id !== a.id) S.detail = { id: a.id, ...S.files ? await loadDetail(a, S.files) : { points: sampleDetail(a), pulse: samplePulse(a) } };
  const { points, pulse } = S.detail, auto = placeOf(a), w = { ...words(a) };
  const cfg = { kind: S.kind, id: a.id, name: '', units: 'mi', theme: store.theme, length: recapLength(), focus: [...S.show], pulse, races: { [a.id]: w }, hideHome: $('privacy').checked, mark: store.mark, auto, clip: behind(), named: !!auto, where: S.where.get(a.id) ?? auto, floor: race ? floorFor(a, w.name) : '' };
  return [await createRecap(canvas, a, points, mayShow(points, S.acts, race, $('privacy').checked), cfg, say), cfg];
}
/**
 * Makes a new film. A change to the one on screen (keep) leaves it playing until the new one can fade in
 * at the same point. at = where to start; left out, it carries on from wherever the old film has got to.
 */
async function build({ at = null, play = null, race = null, quiet = false, keep = false } = {}) {
  clearTimeout(timer); timer = 0; const id = ++job; building = true; clearError(); canSave(false); keep &&= !!S.film; if (!keep) { play ??= S.playing; stop(); }
  const say = p => { if (id !== job) throw new Error('CANCELLED'); if (keep) updating(Math.max(.08, p)); else if (!quiet) busy('Building your mountains', p); };
  const cut = inCut(), chosen = S.acts.filter(a => cut.has(a.id)), canvas = el('canvas', { id: 'film', role: 'img', ariaLabel: 'Film preview' }); let film = null;
  const kind = S.kind; let cfg = { name: '', year: S.year, units: 'mi', theme: store.theme, races: Object.fromEntries(chosen.map(a => [a.id, { ...words(a) }])), next: [], length: S.length, focus: [...S.focus], showNext: store.showNext, mark: store.mark,
    home: '', places: {}, hideHome: $('privacy').checked, skip: [...S.places].filter(([, p]) => p.skip).map(([k]) => k) };
  try {
    say(0); if (kind === 'year') film = await createFilm(canvas, prepareTracks(S.acts, cut, $('privacy').checked), cfg, say); else [film, cfg] = await makeRecap(canvas, say); say(1);
  } catch (e) {
    film?.dispose(); if (id !== job) return;
    building = false; busy(''); updating(null); canSave(!!S.film); if (quiet) { console.warn(e); $('playSample').hidden = !!S.film; } else fail(e); return;
  }
  building = false; busy(''); updating(null); const old = S.film, len = film.timeline.time.length; play ??= S.playing;
  at ??= S.t * (old ? len / old.timeline.time.length : 1); // the same point of the year
  S.film = film; S.cfg = cfg; S.t = at; $('scrub').max = len; if (kind === 'year') $('nextPart').dataset.seek = len - 1;
  if (race && raceTime(race)) { S.t = raceTime(race); play = false; }
  glide($('edit'), () => { if (kind === 'year') { renderPlaces(); renderCut(); } else { renderOneNote(); renderShow(); } });
  if (old?.clip && old.clip !== film.clip) { old.clip.pause(); if (old.clip !== S.clip) old.clip.dispose(); }
  if (film.clip) S.playing && play ? film.clip.play(S.t, S.sound) : film.clip.seek(S.t);
  if (!play) stop(); live(); film.draw(S.t); dissolve(frame, canvas); old?.dispose(); tellSave();
  drawRidge($('ridge'), film.timeline); $('playSample').hidden = true; $('flat').hidden = !film.flat;
  $('play').disabled = $('scrub').disabled = false; canSave(true); mark(S.t); if (play && !S.playing) start();
}
/** Several quick changes make one new film. */
function rebuildSoon(race) {
  clearTimeout(timer); canSave(false); if (S.film) updating(.04);
  timer = setTimeout(() => build({ race: race ?? null, keep: true }), 220);
}
const raceTime = id => { const b = S.film?.timeline.beats.find(b => b.race?.id === id); return b ? b.slam + .75 : null; };

$('edit').onsubmit = e => e.preventDefault();
$('name').oninput = live;
$('year').onchange = async () => { stop(); $('panel').inert = true; try { await useYear(); $('panel').inert = false; await build({ at: 0, play: !calm }); } catch (e) { busy(''); fail(e); } finally { $('panel').inert = false; } };
$('privacy').onchange = () => { if (S.kind !== 'year') renderOne(); rebuildSoon(); };
$('showNext').onchange = () => { glide($('edit'), foldNext); remember(); rebuildSoon(); };
$('mark').onchange = live;
$('redraw').onclick = () => build({ keep: true });
for (const r of $('edit').elements.units) r.onchange = () => { renderRaces(); if (S.kind !== 'year') renderOne(); else if (S.film) renderPlaces(); live(); };
for (const r of $('edit').elements.theme) r.onchange = () => { paintPage(); remember(); rebuildSoon(); };

// Working on part of the film? Show that part.
$('edit').addEventListener('focusin', e => {
  const typing = e.target.matches('input:not([type=radio], [type=checkbox], [type=file]), .plan select'); if (!typing) return;
  const card = e.target.closest('[data-id]'), t = card ? raceTime(card.dataset.id) : +e.target.closest('[data-seek]')?.dataset.seek;
  if (small.matches && !document.body.classList.contains('mini')) {
    shrink(e.target);
    if (e.target.getBoundingClientRect().top < 290) e.target.scrollIntoView({ block: 'center' });
  }
  if (S.film && !building && t) { stop(); S.t = t; show(); }
});
// Phones start with the places folded, to keep the page short.
for (const d of document.querySelectorAll('.fold')) { d.open = !small.matches; d.addEventListener('toggle', () => { if (d.open) for (const e of [...d.children].slice(1)) appear(e); }); }
function mini(on) { document.body.classList.toggle('mini', on); }
/** Shrinks the film without moving what's under your finger. */
function shrink(at) { const y = at.getBoundingClientRect().top; mini(true); scrollBy(0, at.getBoundingClientRect().top - y); }
// On a phone, a tap on any choice does the same, so you can see the film change.
$('edit').addEventListener('change', e => { if (small.matches && !document.body.classList.contains('mini') && e.target.matches('input, select')) shrink(e.target.closest('label') ?? e.target); }, true);

// ---- Playing ----
let raf = 0, last = 0;
function show() { if (!S.film) return; S.film.clip?.seek(S.t); S.film.draw(S.t); mark(S.t); }
function mark(t) { $('scrub').value = t; $('scrub').setAttribute('aria-valuetext', `${Math.floor(t)} of ${$('scrub').max} seconds`); moveRidge($('ridge'), t, +$('scrub').max); }
function tick(now) {
  if (!S.playing) return;
  const { clip, timeline } = S.film; // over their own video, the clip keeps the time, so sound and picture stay together
  S.t = clip ? clip.time : S.t + Math.min(.1, Math.max(0, now - last) / 1000); last = now;
  if (S.t >= timeline.time.length - (clip ? .02 : 0)) { S.t = 0; clip?.play(0, S.sound); }
  S.film.draw(S.t); mark(S.t); raf = requestAnimationFrame(tick);
}
function playing(on) { S.playing = on; cancelAnimationFrame(raf); document.body.classList.toggle('playing', on); $('play').ariaLabel = on ? 'Pause' : 'Play'; }
function start() { if (!S.film || S.saving) return; playing(true); S.film.clip?.play(S.t, S.sound); last = performance.now(); raf = requestAnimationFrame(tick); }
function stop() { playing(false); S.film?.clip?.pause(); }
const playPause = () => { if (S.playing) return stop(); if (small.matches && document.body.classList.contains('mini')) { mini(false); scrollTo({ top: 0 }); } start(); };
$('play').onclick = playPause;
frame.addEventListener('click', e => { if (e.target.id === 'film') playPause(); });
$('scrub').oninput = e => { stop(); S.t = +e.target.value; show(); };

// ---- Saving ----
let url = '';
const fileName = () => `humblebrag-${S.kind === 'year' ? S.year : slug(words(picked()).name) || S.kind}.mp4`;
$('save').onclick = async () => {
  clearError(); stop(); const note = $('saveNote').textContent, from = S.t;
  S.saving = new AbortController(); $('play').disabled = $('scrub').disabled = $('panel').inert = true; $('save').hidden = $('cover').hidden = true; $('coverNote').hidden = true; $('cancel').hidden = $('saveBar').hidden = false; $('saveBar').value = 0; let blob = null;
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    blob = await saveVideo($('film'), S.film, { signal: S.saving.signal, sound: S.sound, onProgress: p => { mark(p * S.film.timeline.time.length); $('saveBar').value = p; $('saveNote').textContent = `Saving, ${Math.round(p * 100)}%. Keep this tab open and in front`; } });
  } catch (e) { fail(e); }
  lock?.release(); S.saving = null; $('play').disabled = $('scrub').disabled = $('panel').inert = false; $('save').hidden = $('cover').hidden = false; $('cancel').hidden = $('saveBar').hidden = true; $('saveNote').textContent = note;
  S.t = blob ? 0 : from; show(); if (blob) saved(blob);
};
$('cancel').onclick = () => S.saving?.abort();

/** A still of the moment everything has landed: the bib, or the totals. It's drawn like any other frame, so whatever the film hides is hidden here too. */
async function coverPicture(film) {
  const { clip, cover } = film; let still = null, frames = null;
  try {
    if (clip) { frames = clip.frames([cover]); still = (await frames.next()).value; }
    if (film !== S.film) throw new Error('CANCELLED'); // changed while we waited
    if (clip) clip.still = still; film.draw(cover);
    return await new Promise((ok, no) => { film.canvas.toBlob(b => b ? ok(b) : no(new Error('NO_PICTURE')), 'image/jpeg', .94); if (clip) clip.still = null; film.draw(S.t); }); // toBlob has its copy already, so nothing flickers
  } finally { if (clip) clip.still = null; await frames?.return(); }
}
for (const b of document.querySelectorAll('.cover')) b.onclick = async () => {
  if (S.saving || building || !S.film) return; clearError(); const label = 'Save cover picture', note = b.id ? $('coverNote') : $('savedCover'), tell = s => { note.hidden = !s; note.textContent = s; };
  const share = file => navigator.share({ files: [file] }).catch(e => { if (e.name === 'NotAllowedError') { b.again = file; b.textContent = 'Ready. Tap again to save it'; } }); // some phones only share straight after a tap
  if (b.again) { const file = b.again; b.again = null; b.textContent = label; return share(file); }
  stop(); canSave(false);
  try {
    const name = fileName().replace(/\.mp4$/, '-cover.jpg'), blob = await coverPicture(S.film), file = new File([blob], name, { type: 'image/jpeg' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { tell(''); share(file); }
    else { const href = URL.createObjectURL(blob); el('a', { href, download: name }).click(); setTimeout(() => URL.revokeObjectURL(href), 60000); tell(`${name} is in your Downloads folder. Choose it as the cover when you post.`); }
  } catch (e) { fail(e); }
  if (!building && !timer) canSave(true);
};
function saved(blob) {
  URL.revokeObjectURL(url); url = URL.createObjectURL(blob);
  const link = $('download'), file = new File([blob], fileName(), { type: 'video/mp4' }), share = matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] });
  Object.assign(link, { href: url, download: fileName(), onclick: null });
  if (share) {
    // Phones: the share sheet is how a video gets into Photos. It needs a fresh tap.
    link.textContent = 'Save to Photos or share'; link.onclick = e => { e.preventDefault(); navigator.share({ files: [file] }).catch(() => {}); };
    $('savedTitle').textContent = 'Ready. Now act like someone asked'; $('savedText').textContent = 'Tap the button, then choose Save Video.';
  } else { link.click(); $('savedText').textContent = `${fileName()} is in your Downloads folder.`; }
  $('toPhone').hidden = !!share; view('saved'); $('savedTitle').focus({ preventScroll: true }); if (!calm) start();
}
$('keepEditing').onclick = () => view('edit');

$('askAi').onclick = async () => {
  const msg = `I'm using a free web page called Humblebrag that turns a Strava, Garmin or Apple Health export into a video. I'm not technical, so please give me one simple step at a time.\n\nWhat I saw: ${$('errorText').textContent}\nTechnical detail: ${S.lastError}\nHumblebrag version: ${VERSION}\nBrowser: ${navigator.userAgent}\n\nThe instructions for AI assistants are here: ${REPO}/blob/main/AGENTS.md`;
  try { await navigator.clipboard.writeText(msg); $('askAi').textContent = 'Copied. Paste it into your AI chat.'; } catch { prompt('Copy this message:', msg); }
};

// ---- What's new ----
$('version').textContent = `Version ${VERSION}.`;
$('releases').replaceChildren(...RELEASES.map(r => el('section', {},
  el('h3', { textContent: r.title }), el('p', { className: 'note', textContent: `Version ${r.version}, ${new Date(`${r.date}T12:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}` }),
  el('ul', {}, ...r.items.map(textContent => el('li', { textContent }))))));
$('whatsNew').onclick = () => $('news').showModal();
$('news').onclick = e => { if (e.target === $('news')) $('news').close(); }; // a click outside the box

// ---- First visit: the sample film plays beside the instructions ----
showKind('year');
const SAMPLE_START = 15; // matches assets/sample-poster.jpg, so the still turns into the film
paintPage();
if (/iPhone/.test(navigator.userAgent)) { const r = document.querySelector('[name=source][value=apple]'); r.checked = true; r.onchange(); }
sample().then(() => {
  if (S.loading) return;
  if (calm || small.matches || navigator.connection?.saveData) $('playSample').hidden = false;
  else return build({ at: SAMPLE_START, play: true, quiet: true });
});
