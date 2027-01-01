// The film. draw(t) paints the exact picture for second t, so the preview and the saved
// video are always identical.
import * as THREE from '../vendor/three.min.js';
import places from '../data/places.js';
import { clamp, lerp, smooth, easeOut, easeInOut } from './geo.js';
import { THEMES } from './themes.js';
import { buildTimeline, totalsAt, dateAt } from './timeline.js';
import { AWAY } from './places.js';
import { buildTerrain, frameFor } from './terrain.js';
import { buildRibbons } from './ribbons.js';
import { buildGlobe, onGlobe } from './globe.js';
import { buildArena, FLOORS } from './arena.js';
import { floorFor } from './strava.js';
import { openStudio, hms, num, W, H, L, R, COND, TEXT } from './studio.js';
import { longestHop, timesUp, dayStats, monthHours, drawClimb, drawMarathons, drawTime, drawDays } from './spotlight.js';

/**
 * acts: this year's activities from prepareTracks().
 * s: { name, year, units:'mi'|'km', theme, races:{id:{name,result,place}}, next:[{when,name}],
 *      places:{key:name}, home:name, hideHome:true|false, skip:[keys of places to leave out],
 *      length:20|30|45|60, focus:[keys from FOCUS in rules.js], showNext:true|false, mark:true|false }
 * The page may change name, units, next, home, mark, and the words inside races and places at any time
 * and draw again. A different year, theme, length, focus, showNext, or set of races or places needs a new film.
 */
export async function createFilm(canvas, acts, s, onProgress = () => {}) {
  const T = THEMES[s.theme] ?? THEMES.alpenglow;
  const tl = buildTimeline(acts, new Set(Object.keys(s.races)), new Set(s.skip), { length: s.length, focus: s.focus, next: s.showNext !== false }), FILM = tl.time, { lead } = tl.rule;
  // Never name the home town while "Hide where I live" is on, unless the person typed a name themselves.
  const placeName = p => !p ? '' : p === tl.home ? s.home || (s.hideHome === false ? p.name : tl.away.length ? 'Home' : '') : s.places?.[p.key] || (s.hideHome !== false && p.away < AWAY ? '' : p.name);
  let metric, dU, cU; // set at the top of draw(), so units can change without a new film
  const dist = m => metric ? m / 1000 : m / 1609.344, climb = m => metric ? m : m * 3.28084;
  const studio = await openStudio(canvas, T, s), { ctx, cam, dispose, breathe, warm, isOpen, pickLabels, text, faded, sky, hexA, scrim, paint3d, project, terrainShot, floorShot } = studio;

  // --- One landscape per place, plus a close-up for each race that has GPS ---
  const wanted = new Map();
  for (const b of tl.beats) {
    if (b.kind === 'race' && b.race.track) wanted.set(b.race, { items: [b.race], race: true });
    else if (b.place && b.kind !== 'arrive') wanted.set(b.place, { items: b.place.acts });
  }
  if (tl.home) wanted.set(tl.home, { items: tl.home.acts });
  const sets = new Map(); let done = 0, flat = 0, globe, arena;
  const step = () => onProgress(++done / (wanted.size + 1));
  try {
    onProgress(0);
    await Promise.all([buildGlobe(T).then(async g => { globe = g; await warm(g); step(); }), ...[...wanted].map(async ([key, w]) => {
      const fr = frameFor(w.items.map(a => a.track), w.race ? { pad: 1.75, min: 5000, max: 160000 } : { pad: 1.35, min: 9000, max: 80000, trim: w.items.length > 3 ? .03 : 0 });
      const terrain = await buildTerrain(fr, T); if (!terrain.ok) flat++;
      await breathe(); if (!isOpen()) return;
      const rib = buildRibbons(w.items.map(a => ({ track: a.track, t0: a.t0, t1: a.t1, race: !!w.race || tl.races.includes(a) })), terrain, T);
      const scene = new THREE.Scene(); scene.add(terrain.mesh, rib.group);
      sets.set(key, { scene, terrain, rib, labels: w.race ? [] : pickLabels(fr, terrain), home: key === tl.home });
      await warm(scene); step();
    })]);
    // Only a year with a race needs the race floor. Any race can be renamed on its bib, so it's ready for all of them.
    if (tl.races.length && isOpen()) { arena = buildArena(T); arena.pose('hyrox', 1, 3); await warm(arena.scene); }
  } catch (e) { dispose(); throw e; } // the page throws from onProgress to cancel

  // The year as a mountain range: height = hours trained around that day.
  const y0 = Date.UTC(s.year, 0, 1), yLen = Date.UTC(s.year + 1, 0, 1) - y0, BINS = 160, ridge = new Float32Array(BINS);
  const yearPos = d => clamp((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - y0) / yLen);
  for (const a of tl.acts) { const c = yearPos(a.date) * (BINS - 1); for (let i = 0; i < BINS; i++) ridge[i] += Math.sqrt(a.moving) * Math.exp(-((i - c) ** 2) / 5); }
  const ridgeTop = Math.max(...ridge, 1);
  function drawRidge(t, y, h) {
    const w = R - L, now = t >= FILM.finale - .05 ? 1 : yearPos(dateAt(tl.acts, t) ?? new Date(y0));
    const path = () => { ctx.beginPath(); ctx.moveTo(L, y); for (let i = 0; i < BINS; i++) ctx.lineTo(L + w * i / (BINS - 1), y - 3 - ridge[i] / ridgeTop * h); ctx.lineTo(R, y); ctx.closePath(); };
    path(); ctx.fillStyle = hexA(T.paper, .14); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(L, y - h - 20, w * now, h + 30); ctx.clip(); path();
    const g = ctx.createLinearGradient(0, y - h, 0, y); g.addColorStop(0, T.fresh); g.addColorStop(1, hexA(T.fresh, .35)); ctx.fillStyle = g; ctx.fill(); ctx.restore();
    for (const r of tl.races) { const x = L + w * yearPos(r.date), on = t >= r.t0; ctx.fillStyle = on ? T.race : hexA(T.paper, .4); ctx.fillRect(x - 2, y - h - 16, 4, h + 16); ctx.beginPath(); ctx.moveTo(x, y - h - 16); ctx.lineTo(x + 24, y - h - 6); ctx.lineTo(x, y - h + 4); ctx.fill(); }
  }

  const header = (a, top, year = true, where) => studio.header(a, top, year ? String(s.year) : '', where);

  function hud(t) {
    const q = totalsAt(tl.acts, t), d = dateAt(tl.acts, t) ?? new Date(y0);
    scrim(980, 1420, .9);
    text(d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(), L - 6, 1296, 212, { w: 800 });
    // Whatever the film shows off gets the big number. The other three sit under the ridge.
    const all = { count: [num(q.n), 'activities', 'logged'], distance: [num(dist(q.dist)), metric ? 'kilometres' : 'miles', dU], time: [num(q.moving / 3600), 'hours', 'hrs'], climb: [num(climb(q.gain)), metric ? 'metres up' : 'feet up', cU + ' up'] };
    const big = all[lead ?? 'count'], [a, b, c] = Object.entries(all).filter(([k]) => k !== (lead ?? 'count')).map(([, v]) => v);
    text(big[0], R, 1236, lead ? 124 : 104, { align: 'right', color: lead ? T.fresh : T.paper }); text(big[1], R, 1292, 40, { w: 600, font: TEXT, align: 'right', a: .8 });
    drawRidge(t, 1428, 78);
    const col = (x, v, u, align) => {
      if (align === 'right') { const wU = text(u, x, 1524, 38, { w: 600, align, a: .8 }); text(v, x - wU - 8, 1524, 82, { align }); }
      else { const wV = text(v, x, 1524, 82); text(u, x + wV + 8, 1524, 38, { w: 600, a: .8 }); }
    };
    col(L, a[0], a[2]); col(L + 310, b[0], b[2]); col(R, c[0], c[2], 'right');
  }

  const floorOf = b => floorFor(b.race, s.races[b.race.id]?.name);
  /** What's written on a race's bib. */
  function card(b) {
    const e = s.races[b.race.id] ?? {};
    const bits = [b.race.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })];
    if (b.race.dist > 500) bits.push(`${dist(b.race.dist).toFixed(1)} ${dU}`);
    if (climb(b.race.gain) > 100) bits.push(`${num(climb(b.race.gain))} ${cU} up`);
    const floor = floorOf(b); if (FLOORS[floor]?.note) bits.push(FLOORS[floor].note);
    return { name: e.name || b.race.name, result: e.result || hms(b.race.elapsed), place: e.place, bits };
  }

  const homeAt = tl.home?.at ?? [-100, 40];
  const globeShot = (t, zoom, spin) => studio.globeShot(globe, homeAt, tl.places, t, zoom, spin);

  // --- Travel ---
  const unit = p => onGlobe(p[0], p[1]), angle = (a, b) => a.angleTo(b);
  const between = (a, b, k) => { const w = angle(a, b); return w < 1e-4 ? a.clone() : a.clone().multiplyScalar(Math.sin((1 - k) * w)).addScaledVector(b, Math.sin(k * w)).divideScalar(Math.sin(w)).normalize(); };
  function look(dir, d, up) { cam.position.copy(dir).multiplyScalar(d); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.setViewOffset(W, H, 0, up, W, H); cam.updateMatrixWorld(); }
  // A point is hidden if the Earth is between it and the camera.
  const seen = v => { const o = cam.position, r = v.clone().sub(o), l = r.length(); r.divideScalar(l); const b = o.dot(r), c = o.lengthSq() - .998, q = b * b - c; return q < 0 || -b - Math.sqrt(q) > l - .004; };
  /** The flight from a to b, drawn up to k (0 to 1). */
  function arc(a, b, k, width = 7, alpha = 1) {
    if (k <= 0) return null; const w = angle(a, b), lift = Math.min(.32, w * .22), N = 72; let on = false, tip = null;
    ctx.save(); ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const u = k * i / N, v = between(a, b, u).multiplyScalar(1.002 + lift * Math.sin(u * Math.PI)); if (!seen(v)) { on = false; tip = null; continue; }
      const [x, y] = project(v); on ? ctx.lineTo(x, y) : ctx.moveTo(x, y); on = true; tip = [x, y];
    }
    ctx.globalAlpha *= alpha; ctx.strokeStyle = hexA(T.light ? '#ffffff' : T.ink, .65); ctx.lineWidth = width + 7; ctx.stroke();
    ctx.shadowColor = T.fresh; ctx.shadowBlur = T.light ? 0 : 22; ctx.strokeStyle = T.fresh; ctx.lineWidth = width; ctx.stroke(); ctx.restore();
    return tip;
  }
  function spot(v, r, { color = T.fresh, ring = 0 } = {}) {
    if (!seen(v)) return null; const [x, y] = project(v); ctx.save();
    ctx.fillStyle = T.light ? '#ffffff' : T.ink; ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 7); ctx.fill(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    if (ring > 0 && ring < 1) { ctx.globalAlpha *= 1 - ring; ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, r + ring * 130, 0, 7); ctx.stroke(); }
    ctx.restore(); return [x, y];
  }
  // Exact distances from several places would add up to a fix on the home town, so round them while it's hidden.
  const farFrom = p => { const d = dist(p.away), to = s.hideHome === false ? 1 : d < 300 ? 25 : d < 1000 ? 50 : 100; return `${to > 1 ? 'About ' : ''}${num(Math.round(d / to) * to)} ${metric ? 'km' : 'miles'} from home`; };

  const bearings = new Map(tl.beats.filter(b => b.kind === 'arrive').map(b => {
    const out = [], z = unit(b.place.at), gap = .055;
    for (const [name, la, lo, rank] of [...places].sort((x, y) => x[3] - y[3])) {
      if (rank > 5 || out.length > 7) break; const v = onGlobe(lo, la), w = angle(z, v);
      if (w > gap * 1.2 && w < .2 && out.every(o => angle(o.v, v) > gap * 1.6)) out.push({ name, v });
    }
    return [b, out];
  }));
  function arriveShot(b, t) {
    const len = b.t1 - b.t0, u = (t - b.t0) / len, a = unit(b.from.at), z = unit(b.place.at), k = easeInOut((u - .04) / .62), w = angle(a, z);
    look(between(a, z, k), lerp(2.1, 2.2, k) + Math.sin(k * Math.PI) * clamp(w * 1.1, .1, 1.7), 250); paint3d(globe);
    // A few big cities for bearings, since inland there is no coast to recognise.
    faded(smooth(.5, .66, u) * .75, () => { for (const c of bearings.get(b)) { const q = seen(c.v) && project(c.v); if (!q || q[0] < 40 || q[0] > W - 200 || q[1] < 400 || q[1] > 1010) continue; ctx.fillStyle = T.paper; ctx.beginPath(); ctx.arc(q[0], q[1], 5, 0, 7); ctx.fill(); text(c.name, q[0] + 14, q[1] + 11, 34, { w: 600, font: TEXT }); } });
    spot(a, 10, { color: T.paper }); const tip = arc(a, z, k, 9);
    if (k > .97) spot(z, 15, { ring: (u - .6) / .35 }); else if (tip) { ctx.fillStyle = T.paper; ctx.beginPath(); ctx.arc(...tip, 12, 0, 7); ctx.fill(); }
    scrim(900, 1300, .95); header(1);
    const p = easeOut((u - .12) / .26), hit = easeOut((u - .2) / .25);
    faded(p, () => text(b.date.toLocaleDateString('en-US', { month: 'long' }).toUpperCase(), L, 1168, 72, { sp: 2 }));
    faded(p, () => text(placeName(b.place).toUpperCase(), L - 6, 1418 + (1 - p) * 70, 250, { w: 800, color: T.fresh, max: R - L }));
    faded(hit, () => text(farFrom(b.place), L, 1508, 62, { w: 600, max: R - L }));
  }

  const everywhere = [...tl.away].sort((a, b) => a.acts[0].date - b.acts[0].date), farthest = [...tl.away].sort((a, b) => b.away - a.away)[0];
  function mapShot(b, t) {
    const u = (t - b.t0) / (b.t1 - b.t0), h = unit(homeAt), vs = everywhere.map(p => unit(p.at));
    const mid = vs.reduce((s, v) => s.add(v), h.clone()); if (mid.length() < .2) mid.copy(h); mid.normalize();
    // Far enough back for the widest place to fit across the picture.
    const wide = Math.min(1.45, Math.max(angle(mid, h), ...vs.map(v => angle(mid, v)))), d = clamp(Math.cos(wide) + Math.sin(wide) / .125, 1.55, 6.9);
    look(mid.applyAxisAngle(new THREE.Vector3(0, 1, 0), lerp(-.14, 0, easeOut(u))), d * lerp(1.12, 1.06, easeOut(u)), 250); paint3d(globe);
    const n = vs.length, step = .42 / n, tags = [];
    everywhere.forEach((p, i) => arc(h, vs[i], easeOut((u - .06 - i * step) / .2), 6, .95));
    everywhere.forEach((p, i) => { const on = (u - .2 - i * step) / .08; if (on > 0) { const q = spot(vs[i], 11, { ring: on / 4 }); if (q) tags.push([q, placeName(p), p.away, clamp(on)]); } });
    const at = spot(h, 13, { color: T.paper }); if (at) tags.push([at, placeName(tl.home), Infinity, 1]);
    const used = tags.map(([[x, y]]) => [x - 14, y, 28]);
    for (const [[x, y], name, , a] of tags.sort((p, q) => q[2] - p[2])) {
      ctx.font = `700 46px ${COND}`; const w = ctx.measureText(name).width, free = x0 => x0 > 30 && x0 + w < W - 30 && !used.some(r => x0 < r[0] + r[2] && x0 + w > r[0] && Math.abs(y - r[1]) < 50);
      const right = x + 26, left = x - 26 - w, x0 = right + w <= R && free(right) ? right : free(left) ? left : null;
      if (!name || x0 == null) continue; used.push([x0, y, w]);
      faded(a, () => { ctx.lineJoin = 'round'; ctx.lineWidth = 10; ctx.strokeStyle = hexA(T.ink, .8); ctx.font = `700 46px ${COND}`; ctx.textAlign = 'left'; ctx.strokeText(name, x0, y + 15); text(name, x0, y + 15, 46); });
    }
    scrim(980, 1320, .95); header(1);
    const p = easeOut((u - .05) / .2), q = easeOut((u - .3) / .2), count = everywhere.length + 1;
    faded(p, () => { const w = text(num(count), L - 4, 1384 + (1 - p) * 60, 236, { w: 800, color: T.fresh }); text('places', L + w + 14, 1384 + (1 - p) * 60, 100, { w: 700 }); });
    faded(q, () => text(`Farthest: ${placeName(farthest)}, ${farFrom(farthest).replace('About', 'about')}`, L, 1484, 58, { w: 600, max: R - L }));
  }

  // --- Showing off one number ---
  const kit = { ctx, text, faded, hexA, T, L, R }, year = totalsAt(tl.acts, 1e9), days = dayStats(tl.acts), hop = longestHop(year.dist);
  function statShot(b, t) {
    const u = (t - b.t0) / (b.t1 - b.t0), k = easeInOut(u / .6); let head, big, unitText, line;
    const map = b.stat === 'distance' && (hop || year.dist > 4e7); if (!map) scrim(300, 1150, .92); // the same dark floor as every other shot
    if (b.stat === 'distance' && !map) {
      drawMarathons(kit, year.dist, u); const n = year.dist / 42195;
      [head, big, unitText, line] = ['Distance', num(dist(year.dist) * k), metric ? 'kilometres' : 'miles', `That's ${(Math.floor(n * 10) / 10).toFixed(1).replace(/\.0$/, '')} marathons`];
    } else if (b.stat === 'distance') {
      const laps = year.dist / 40075000, a = unit(hop?.from ?? [0, 20]), z = unit(hop?.to ?? [30, 20]), w = angle(a, z), wide = Math.min(1.35, w / 2);
      look(w > 1.9 ? between(a, z, lerp(.2, .8, k)) : between(a, z, .5), clamp(Math.cos(wide) + Math.sin(wide) / .125, 1.55, 6.4), 250); paint3d(globe);
      if (hop) {
        const name = (v, str, on) => { const p = on > 0 && spot(v, 12, { color: str === hop.a ? T.paper : T.fresh, ring: str === hop.a ? 0 : (u - .55) / .3 }); if (p) faded(on, () => { ctx.shadowColor = T.ink; ctx.shadowBlur = 16; const flip = p[0] > 620; text(str, p[0] + (flip ? -28 : 28), p[1] + 15, 48, { align: flip ? 'right' : 'left' }); }); };
        arc(a, z, k, 9); name(a, hop.a, 1); name(z, hop.b, (u - .52) / .08);
      }
      [head, big, unitText] = ['Distance', num(dist(year.dist) * k), metric ? 'kilometres' : 'miles'];
      line = laps >= 1 ? `${(Math.floor(laps * 10) / 10).toFixed(1)} times around the Earth` : `Farther than ${hop.a} to ${hop.b}`;
    } else if (b.stat === 'climb') {
      drawClimb(kit, year.gain, u);
      [head, big, unitText, line] = ['Climbing', num(climb(year.gain) * k), metric ? 'metres up' : 'feet up', timesUp(year.gain)];
    } else if (b.stat === 'time') {
      drawTime(kit, tl.acts, u); const m = monthHours(tl.acts), d = year.moving / 86400;
      [head, big, unitText] = ['Time', num(year.moving / 3600 * k), 'hours moving'];
      line = d >= 1.5 ? `${d.toFixed(1).replace(/\.0$/, '')} days, nonstop` : `Biggest month: ${new Date(s.year, m.indexOf(Math.max(...m)), 1).toLocaleDateString('en-US', { month: 'long' })}`;
    } else {
      drawDays(kit, tl.acts, s.year, tl.races, u);
      [head, big, unitText, line] = ['Showing up', num(days.active * k), 'active days', days.streak > 1 ? `Longest streak: ${days.streak} days in a row` : `${num(days.active / 3.65)}% of the year`];
    }
    if (map) scrim(960, 1300, .95); header(1, map ? .8 : 0);
    faded(easeOut(u / .1), () => text(head.toUpperCase(), L, 1168, 72, { sp: 2 }));
    faded(easeOut(u / .1), () => { const size = 236, w = text(big, L - 4, 1390, size, { w: 800, color: T.fresh, max: 560 }); text(unitText, L + w + 16, 1390, 92, { max: R - L - w - 16 }); });
    faded((u - .5) / .12, () => text(line, L, 1488, 62, { w: 600, max: R - L }));
  }

  function draw(t) {
    metric = s.units === 'km'; dU = metric ? 'km' : 'mi'; cU = metric ? 'm' : 'ft';
    t = clamp(t, 0, FILM.length - 1e-3);
    studio.begin();
    if (t < FILM.intro) {
      const v = t * 3 / FILM.intro; // written for a 3 s opening
      globeShot(t, easeInOut((v - 1.2) / 1.9), lerp(75, 0, easeOut(v / 2.4)));
      faded(1 - smooth(2.05, 2.4, v), () => {
        scrim(1000, 1500, .85); const k = easeOut(t / .7);
        text((s.name || 'My year').toUpperCase(), L, 1212 + (1 - k) * 60, 92, { sp: 1, max: R - L });
        text(String(s.year), L - 14, 1520 + (1 - k) * 90, 372, { w: 800, color: T.fresh, max: R - L });
      });
    } else if (t < FILM.finale) {
      const i = Math.max(0, tl.beats.findIndex(b => t < b.t1)), b = tl.beats[i];
      const u = b ? (t - b.t0) / (b.t1 - b.t0) : 0, own = b && b.kind === 'race' && sets.get(b.race), set = own || (b && sets.get(b.place));
      if (b?.kind === 'arrive') arriveShot(b, t);
      else if (b?.kind === 'map') mapShot(b, t);
      else if (b?.kind === 'stat') statShot(b, t);
      else if (b?.kind === 'race') {
        const hit = t - b.slam - .2, shake = hit > 0 ? Math.exp(-hit * 11) * 20 : 0;
        ctx.save(); ctx.translate(Math.sin(t * 91) * shake, Math.cos(t * 77) * shake);
        const floor = floorOf(b);
        if (floor) floorShot(arena, floor, t - b.t0, b.t1 - b.t0);
        else if (set) terrainShot(set, t, { az: -.7 + i * .8 + u * .5, pitch: lerp(.95, .62, easeOut(u * 1.6)), d: lerp(26, 22, easeOut(u * 1.8)), up: 330, dim: own ? 1.25 : .5 });
        else globeShot(t, .25, 40 - t * 6);
        ctx.restore(); scrim(1000, 1700, .7); header(1, .8, true, placeName(b.race.place));
        if (hit > 0) { ctx.globalAlpha = Math.exp(-hit * 16) * .5; ctx.fillStyle = T.light ? '#ffffff' : T.paper; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
        studio.bib(card(b), t, b.slam, smooth(b.t1 - .18, b.t1, t));
      } else {
        // A straight cut lands with a small push in. If the last shot showed the same hills, look from another side.
        let run = 0; while (b && tl.beats[i - 1 - run]?.kind === 'build' && tl.beats[i - 1 - run].place === b.place) run++;
        const turn = run % 2 ? 1.3 : 0, push = b ? 1 + .09 * Math.exp(-(t - b.t0) * 9) : 1;
        if (set) terrainShot(set, t, { az: -.35 + turn + (t - 3) * 1.65 / FILM.length, pitch: lerp(.98, .8, easeOut(u)), d: lerp(22.5, 20, easeOut(u)) * push, dim: 1.3, labels: smooth(.15, .4, t - b.t0) });
        else globeShot(t, .25, 40 - t * 6);
        header(1, .8, true, placeName(b?.place)); hud(t);
      }
    } else if (t < FILM.teaser) {
      const u = (t - FILM.finale) / (FILM.teaser - FILM.finale), set = sets.get(tl.home), q = totalsAt(tl.acts, 1e9), n = easeOut(u * 2.4);
      if (set) terrainShot(set, 1e3 + t, { az: .5 + u * .35, pitch: lerp(1.35, 1.05, easeInOut(u)), d: lerp(18, 23, easeOut(u)), heat: .62 * smooth(.0, .22, u) * (1 - .35 * smooth(.45, 1, u)) });
      else globeShot(t, 0, t * 12);
      header(1); scrim(820, 1300, .93);
      const row = (y, v, unit, size, color, delay) => faded((t - FILM.finale - delay) / .2, () => { const w = text(v, L - 4, y, size, { w: 800, color, max: 590 }); text(unit, L + w + 14, y, size * .36, { w: 600, a: .85, max: R - L - w - 14 }); });
      const rows = [['distance', num(dist(q.dist) * n), metric ? 'kilometres' : 'miles'], ['climb', num(climb(q.gain) * n), metric ? 'metres climbed' : 'feet climbed'], ['time', num(q.moving / 3600 * n), 'hours moving']];
      rows.sort((a, b) => (b[0] === lead) - (a[0] === lead)); // whatever the film shows off comes first
      rows.forEach(([, v, unit], i) => row([1118, 1284, 1424][i], v, unit, i ? 150 : 236, i ? T.paper : T.fresh, i * .25));
      faded((t - FILM.finale - .9) / .25, () => text(tl.rule.stats.includes('days') ? `${num(q.n)} activities on ${num(days.active)} days` : q.gain < 660 || tl.rule.stats.includes('climb') ? `${num(q.n)} activities` : `${num(q.n)} activities. ${timesUp(q.gain)}`, L, 1512, 52, { w: 600, max: R - L }));
    } else {
      const u = (t - FILM.teaser) / (FILM.length - FILM.teaser), set = sets.get(tl.home), rise = easeOut(u * 2.2);
      sky(T.dawn, [0, .24, .42, .56]);
      // The year is painted first and the mountains over it, so it rises from behind the ridge like the sun.
      text(String(s.year + 1), W / 2, 800 + (1 - rise) * 330, 560, { w: 800, align: 'center', color: T.paper, max: 960 });
      if (set) terrainShot(set, 1e4, { az: .55 + u * .12, pitch: .2, d: 13.5, up: -40, dim: .7, routes: .3, ty: set.terrain.top * .5 });
      scrim(980, 1240, .96); header(1, 0, false);
      const list = s.next?.length ? s.next.slice(0, 7) : [{ when: '', name: 'See you out there' }], gap = Math.min(84, 470 / list.length);
      list.forEach((r, i) => { const k = easeOut((t - FILM.teaser - .5 - i * .13) / .35); faded(k, () => {
        const y = 1120 + i * gap, x = L + (1 - k) * 70, size = Math.min(66, gap * .8);
        if (r.when) text(r.when.toUpperCase(), x, y, size, { color: T.fresh, max: 180 });
        text(r.name, x + (r.when ? 200 : 0), y, size, { w: 600, max: R - x - (r.when ? 200 : 0) });
      }); });
    }
    for (const [i, c] of tl.wipes.entries()) studio.wipe(t, c, c === FILM.intro ? .4 : .2, i * 3.7);
    studio.mark(t, tl.wipes.includes(FILM.teaser) ? FILM.teaser : FILM.finale);
  }

  return { draw, timeline: tl, flat, sets: sets.size, canvas, cover: (FILM.teaser < FILM.length ? FILM.teaser : FILM.length) - .25, dispose };
}
