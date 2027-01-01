// The film of one activity: a race or a workout. Same look and same rules as film.js, and it hands back the
// same things, so the page plays, scrubs and saves both alike. draw(t) depends only on t and the film's inputs.
import * as THREE from '../vendor/three.min.js';
import { clamp, lerp, smooth, easeOut, easeInOut, metres, mercX, mercY } from './geo.js';
import { THEMES } from './themes.js';
import { recapTimes } from './rules.js';
import { buildTerrain, frameFor } from './terrain.js';
import { buildRibbons } from './ribbons.js';
import { buildGlobe } from './globe.js';
import { buildArena, FLOORS } from './arena.js';
import { floorFor } from './strava.js';
import { measure, highlightOf, seconds, paceKind } from './effort.js';
import { openStudio, hms, num, W, H, L, R, COND, TEXT } from './studio.js';

const BOTTOM = 1040; // where a chart stands
const PACE = .5; // how gently the route starts and stops: 0 is steady, 1 is very gentle
const travelled = u => { u = clamp(u); return lerp(u, u * u * (3 - 2 * u), PACE); };
/** The other way round: when a given share of the route is reached. */
const reached = f => { let a = 0, b = 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; travelled(m) < f ? a = m : b = m; } return (a + b) / 2; };

/**
 * act: the activity. points: readDetail(). show: mayShow(), true for each point that may be drawn.
 * s: { kind:'race'|'workout', name, units, theme, length, races:{id:{name,result,place}}, where, hideHome, mark,
 *      showDate, clip or photo: their own video or picture from footage.js, shown instead of the globe and landscape }
 * Words, units, showDate and mark can change at any time. Anything else needs a new film.
 */
export async function createRecap(canvas, act, points, show, s, onProgress = () => {}) {
  const own = s.clip ?? s.photo ?? null; if (own && floorFor(act, s.races[act.id]?.name)) points = show = []; // a fitness race indoors: only its time means anything
  const T = THEMES[s.theme] ?? THEMES.alpenglow, race = s.kind === 'race', color = race ? T.race : T.fresh;
  const m = measure(points, act, race), stops = {}, stopFor = metric => points.length > 1 && !floorNow() ? stops[metric] ??= highlightOf(m, metric, act.type) : null;
  const words = () => s.races[act.id] ?? {}, title = () => words().name || act.name, floorNow = () => race && !own ? floorFor(act, words().name) : '';
  const time = recapTimes(s.length, !!stopFor(false)), run = { from: time.intro + .2, to: time.stop - .5 }, slam = time.finish + .5;
  const drift = t => s.photo ? 1 + .06 * t / time.length : 1; // a slow push in, so a photo doesn't look like a frozen video
  let metric, dU, cU; const far = d => metric ? d / 1000 : d / 1609.344, high = d => metric ? d : d * 3.28084;

  // The pieces of route that may be drawn. A hidden stretch leaves a gap, never a straight line across it.
  const seen = points.flatMap((p, i) => show[i] ? [{ i, at: [p.lon, p.lat], f: m.along[i] }] : []), stride = Math.max(1, Math.ceil(seen.length / 1400)), kept = seen.filter((p, i) => i % stride === 0 || i === seen.length - 1 || seen[i + 1].i !== p.i + 1 || seen[i - 1]?.i !== p.i - 1);
  const hidden = new Int32Array(points.length + 1); points.forEach((p, i) => { hidden[i + 1] = hidden[i] + !show[i]; });
  const route = kept.map((p, i) => ({ ...p, joined: i > 0 && hidden[p.i + 1] === hidden[kept[i - 1].i + 1] })), drawn = route.length > 2;

  const studio = await openStudio(canvas, T, s), { ctx, text, faded, hexA, scrim, project } = studio;
  let globe, arena, set, flat = 0, done = 0; const step = () => onProgress(++done / 3);
  try {
    onProgress(0);
    if (own) placeRoute(); else await Promise.all([
      buildGlobe(T).then(async g => { globe = g; await studio.warm(g); step(); }),
      (async () => {
        if (!drawn) return step();
        const fr = frameFor([route.map(p => p.at)], { pad: 1.75, min: 4000, max: 160000 }), terrain = await buildTerrain(fr, T); if (!terrain.ok) flat++;
        await studio.breathe(); if (!studio.isOpen()) return;
        const rib = buildRibbons([{ track: route.map(p => p.at), times: route.map(p => lerp(run.from, run.to, reached(p.f))), joined: route.map(p => p.joined), race }], terrain, T);
        const scene = new THREE.Scene(); scene.add(terrain.mesh, rib.group);
        for (const p of route) p.m = terrain.toModel(...p.at);
        set = { scene, terrain, rib, labels: studio.pickLabels(fr, terrain), home: !s.named }; await studio.warm(scene); step();
      })(),
    ]);
    if (race && !own && studio.isOpen()) { arena = buildArena(T); arena.pose('hyrox', 1, 3); await studio.warm(arena.scene); } // naming a race HYROX needs it at once
    step();
  } catch (e) { studio.dispose(); throw e; }

  /** Over a video the route is a small line drawing in the corner, kept clear of whoever is in the middle of the picture. */
  function placeRoute() {
    if (!drawn) return; const at = route.map(p => [mercX(p.at[0]), mercY(p.at[1])]), xs = at.map(p => p[0]), ys = at.map(p => p[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min(300 / (x1 - x0 || 1e-9), 300 / (y1 - y0 || 1e-9)); route.forEach((p, i) => { p.m = { x: R - 12 - (x1 - at[i][0]) * k, y: 352 + (at[i][1] - y0) * k, z: 0 }; if (i && metres(p.at, route[i - 1].at) >= 2000) p.joined = false; });
  }
  function routeLine(f, t) {
    if (!drawn) return; const p = leader(f), line = (width, style, to) => { ctx.beginPath(); for (const q of route) { if (q.f > to) break; q.joined ? ctx.lineTo(q.m.x, q.m.y) : ctx.moveTo(q.m.x, q.m.y); } if (to < 1 && p.on) ctx.lineTo(p.x, p.y); ctx.lineWidth = width; ctx.strokeStyle = style; ctx.stroke(); };
    ctx.save(); ctx.lineJoin = ctx.lineCap = 'round'; line(16, hexA(T.ink, .45), 1); line(5, hexA(T.paper, .5), 1); if (f > 0) line(9, color, f); ctx.restore();
    if (p.on && f < 1) dot(p.x, p.y, t, .7);
  }
  function dot(x, y, t, k = 1) {
    const beat = t * 1.2 % 1; ctx.save(); ctx.globalAlpha = 1 - beat; ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x, y, (14 + beat * 44) * k, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 18 * k, 0, 7); ctx.fill(); ctx.fillStyle = T.light ? '#ffffff' : T.paper; ctx.beginPath(); ctx.arc(x, y, 10 * k, 0, 7); ctx.fill(); ctx.restore();
  }

  const middle = drawn ? route[route.length >> 1].at : null;
  /** Where the leader is at f of the distance. on is false inside a hidden stretch. */
  function leader(f) {
    let a = 0, b = route.length - 1; while (b - a > 1) { const k = (a + b) >> 1; route[k].f <= f ? a = k : b = k; }
    const p = route[a], q = route[b], k = clamp((f - p.f) / (q.f - p.f || 1)), inside = f >= route[0].f && f <= route.at(-1).f;
    return { on: inside && q.joined && metres(p.at, q.at) < 2000, x: lerp(p.m.x, q.m.x, k), y: lerp(p.m.y, q.m.y, k), z: lerp(p.m.z, q.m.z, k) };
  }
  /** A steadier version for the camera to follow. */
  function aim(f) { const o = { x: 0, y: 0, z: 0 }, n = 11; for (let i = 0; i < n; i++) { const p = leader(clamp(f + (i / (n - 1) - .5) * .16)); o.x += p.x / n; o.y += p.y / n; o.z += p.z / n; } return o; }

  /** The clock stops on the official time if one is typed in, or else on the watch's. */
  function total() { const typed = seconds(words().result); if (!race) return act.moving || m.totals.secs; return typed && Math.abs(typed / (act.elapsed || typed) - 1) < .2 ? typed : act.elapsed || m.totals.secs; }
  const clockText = secs => `${Math.floor(secs / 60 % 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`, clock = secs => secs >= 3600 ? hms(Math.floor(secs)) : clockText(secs);
  /** Minutes a mile on foot, miles an hour on wheels. [number, unit] */
  function pace(secs, dist) { const kind = paceKind(act.type); if (!kind || !(secs > 0) || !(dist > 0)) return null; return kind === 'pace' ? [hms(secs / far(dist)), `/${dU}`] : [(far(dist) / secs * 3600).toFixed(1), metric ? 'km/h' : 'mph']; }
  const date = () => s.showDate === false ? '' : act.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const header = (a, top = own ? .6 : .8) => studio.header(a, top, date(), s.where);

  /** A long name goes on two lines, split where they come out most even. */
  function lines(str) {
    const w = str.trim().split(/\s+/); if (str.length < 13 || w.length < 2) return [str]; let best = null;
    for (let i = 1; i < w.length; i++) { const p = [w.slice(0, i).join(' '), w.slice(i).join(' ')], l = Math.max(p[0].length, p[1].length); if (!best || l < best.l) best = { l, p }; }
    return best.p;
  }

  const BINS = 200, hills = m.profile(BINS);
  /** The route's ups and downs, lit from one point to another (0 to 1). */
  function profile(y, h, from, to) {
    const w = R - L, px = f => L + w * f, hy = f => { const i = clamp(f) * (BINS - 1), a = Math.floor(i); return y - 6 - lerp(hills[a], hills[Math.min(BINS - 1, a + 1)], i - a) * h; };
    const path = () => { ctx.beginPath(); ctx.moveTo(L, y); for (let i = 0; i < BINS; i++) ctx.lineTo(px(i / (BINS - 1)), hy(i / (BINS - 1))); ctx.lineTo(R, y); ctx.closePath(); };
    path(); ctx.fillStyle = hexA(T.paper, .16); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(px(from), y - h - 40, Math.max(0, px(to) - px(from)), h + 50); ctx.clip(); path(); const g = ctx.createLinearGradient(0, y - h, 0, y); g.addColorStop(0, color); g.addColorStop(1, hexA(color, .35)); ctx.fillStyle = g; ctx.fill(); ctx.restore();
    return [px(to), hy(to)];
  }

  function hud(u) {
    const f = travelled(u), q = m.at(f), secs = (points.length ? q.timeShare : f) * total(); scrim(980, 1420, .9);
    if (!points.length) { if (total() > 0) { const w = text(clock(secs), L - 6, 1296, 212, { w: 800, max: 620 }); text(race ? 'on the clock' : 'moving', L + w + 10, 1296, 56, { w: 600, a: .85, max: R - L - w - 10 }); } }
    else { const w = text(far(q.dist).toFixed(1), L - 6, 1296, 212, { w: 800, max: 520 }); text(dU, L + w + 6, 1296, 76, { w: 700, a: .85 }); }
    if (m.hasTime) { text(clock(secs), R, 1236, 124, { align: 'right', max: 340 }); text(race ? 'on the clock' : 'moving', R, 1292, 40, { w: 600, font: TEXT, align: 'right', a: .8 }); }
    if (hills) { const [x, y] = profile(1436, 92, 0, f); ctx.fillStyle = T.paper; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill(); }
    else { ctx.fillStyle = hexA(T.paper, .16); ctx.fillRect(L, 1420, R - L, 12); ctx.fillStyle = color; ctx.fillRect(L, 1420, (R - L) * f, 12); }
    if (act.gain > 0 && hills) { const v = text(num(high(q.gain)), L, 1524, 82); text(`${cU} up`, L + v + 8, 1524, 38, { w: 600, a: .8 }); }
    const p = m.hasTime && f > .03 && pace(secs, q.dist); if (p) { const v = text(p[1], R, 1524, 38, { w: 600, align: 'right', a: .8 }); text(p[0], R - v - 8, 1524, 82, { align: 'right' }); }
  }

  /** The mountains, with the camera between the whole route (close 0) and the leader (1). */
  function landscape(t, turn, close, f, more = {}) {
    const p = close > 0 ? aim(f) : { x: 0, y: 0, z: 0 }, d = lerp(23.5, 13.5, close);
    studio.terrainShot(set, t, { az: -.55 + turn, pitch: lerp(.92, .7, close), d, far: Math.max(19, d), tx: p.x * close, tz: p.z * close, ty: lerp(set.terrain.top * .4, p.y, close), up: lerp(270, 330, close), dim: 1.25, ...more });
  }
  const backdrop = (t, zoom = 0) => studio.globeShot(globe, middle ?? [-30, 30], [], t, zoom, 30 - t * 5);

  function routeShot(t) {
    const u = (t - run.from) / (run.to - run.from), len = time.stop - time.intro, floor = floorNow();
    if (floor) { studio.floorShot(arena, floor, t - time.intro, len); scrim(1000, 1500, .9); header(1); const str = lines(title()), size = str.length > 1 ? 150 : 190; str.forEach((l, i) => text(l.toUpperCase(), L - 4, 1420 - (str.length - 1 - i) * size * .92, size, { w: 800, color, max: R - L })); if (FLOORS[floor].note) text(FLOORS[floor].note, L, 1510, 62, { w: 600, max: R - L }); return; }
    if (own || !drawn) { if (!own) backdrop(t); header(1); if (own) routeLine(travelled(u), t); return hud(u); }
    const f = travelled(u), close = smooth(-.02, .2, u) * (1 - smooth(.86, 1.04, u));
    landscape(t, (t - time.intro) / len * 1.1, close, f, { labels: smooth(.4, .8, t - time.intro) * (1 - close * .4), heat: race ? 0 : .7 });
    const p = leader(f); if (p.on && u < 1) { const [x, y] = project(new THREE.Vector3(p.x, p.y + .05, p.z)); dot(x, y, t); }
    header(1); hud(u);
  }

  function stopShot(t) {
    const u = (t - time.stop) / (time.finish - time.stop), k = easeInOut(u / .55), h = stopFor(metric) ?? stopFor(!metric); if (!h) return routeShot(time.stop - .01);
    const TOP = own ? 720 : 440; if (own) { scrim(560, 1100, .9); header(1); } else { scrim(300, 1150, .92); header(1, 0); } let head, big, unit, line;
    if (h.kind === 'climb') {
      const { gain, from, to, dist } = h.climb; profile(BOTTOM, BOTTOM - TOP - 60, from, lerp(from, to, k));
      for (const [v, a] of [[m.low, 0], [m.high, 1]]) text(`${num(high(v))} ${cU}`, R, lerp(BOTTOM - 14, TOP + 30, a), 40, { align: 'right', a: .8 });
      [head, big, unit, line] = ['Biggest climb', num(high(gain * k)), metric ? 'metres up' : 'feet up', `${far(dist).toFixed(1)} ${dU} at ${Math.round(gain / dist * 100)}%`];
    } else {
      const { step, all, best } = h.splits, each = (R - L) / all.length, slow = Math.max(...all.map(x => x.secs)), speed = x => best.secs / x.secs, low = speed({ secs: slow }) * .6;
      all.forEach((x, i) => {
        const on = easeOut((u - .02 - i / all.length * .4) / .2), hot = x === best, tall = (BOTTOM - TOP - 130) * (speed(x) - low) / (1 - low) * on, gap = Math.min(8, each * .14);
        ctx.fillStyle = hot ? color : hexA(T.settled, .55); ctx.beginPath(); ctx.roundRect(L + i * each + gap, BOTTOM - 54 - tall, each - gap * 2, Math.max(4, tall), [Math.min(8, each / 4), Math.min(8, each / 4), 0, 0]); ctx.fill();
        if (hot || i === 0 || i === all.length - 1) if (hot || Math.abs(i - all.indexOf(best)) * each > 70) text(String(x.to), L + (i + .5) * each, BOTTOM, 40, { align: 'center', a: hot ? 1 : .7, color: hot ? color : T.paper });
      });
      const name = metric ? 'kilometre' : 'mile', p = pace(best.secs, step * (metric ? 1000 : 1609.344)) ?? [hms(best.secs), ''];
      [head, big, unit, line] = [`Fastest ${step > 1 ? `${step} ${name}s` : name}`, p[0], p[1], step > 1 ? `From ${name} ${best.from} to ${best.to}` : `${name[0].toUpperCase() + name.slice(1)} ${best.to} of ${far(m.totals.dist).toFixed(1).replace(/\.0$/, '')}`];
    }
    faded(easeOut(u / .1), () => { text(head.toUpperCase(), L, 1168, 72, { sp: 2, max: R - L }); const w = text(big, L - 4, 1390, 236, { w: 800, color, max: 580 }); text(unit, L + w + 16, 1390, 92, { max: R - L - w - 16 }); });
    faded((u - .4) / .12, () => text(line, L, 1488, 62, { w: 600, max: R - L }));
  }

  function card() {
    const w = words(), floor = race ? floorFor(act, w.name) : '', bits = s.showDate === false ? [] : [act.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })];
    if (act.dist > 500) bits.push(`${far(act.dist).toFixed(1)} ${dU}`); if (high(act.gain) > 100) bits.push(`${num(high(act.gain))} ${cU} up`); if (FLOORS[floor]?.note) bits.push(FLOORS[floor].note);
    return { name: title(), result: w.result || hms(act.elapsed), place: w.place, bits };
  }
  function facts() {
    const secs = total(), p = pace(secs, m.totals.dist), out = []; if (m.totals.dist > 0) out.push([far(m.totals.dist).toFixed(1), metric ? 'kilometres' : 'miles']);
    if (secs > 0) out.push([hms(secs), 'moving']); if (p) out.push([p[0], p[1] === `/${dU}` ? `a ${metric ? 'kilometre' : 'mile'}` : metric ? 'km an hour' : 'miles an hour']); if (high(m.totals.gain) >= 10) out.push([num(high(m.totals.gain)), metric ? 'metres up' : 'feet up']);
    return { name: title(), facts: out };
  }

  function finishShot(t) {
    const u = (t - time.finish) / (time.length - time.finish), hit = race ? t - slam - .2 : 0, shake = hit > 0 ? Math.exp(-hit * 11) * 20 : 0, floor = floorNow();
    ctx.save(); ctx.translate(Math.sin(t * 91) * shake, Math.cos(t * 77) * shake);
    if (own) own.paint(ctx, drift(t) + shake / 400); else if (floor) studio.floorShot(arena, floor, time.stop - time.intro - .3 + (t - time.finish) * .15, time.stop - time.intro);
    else if (drawn) landscape(1e3 + t, 1.5 + u * .35, 0, 1, { up: 330, d: lerp(25, 22.5, easeOut(u)), heat: race ? 0 : .8 }); else backdrop(t);
    ctx.restore(); scrim(1000, 1700, .7); header(1); if (own) routeLine(1, t);
    if (hit > 0) { ctx.globalAlpha = Math.exp(-hit * 16) * .5; ctx.fillStyle = T.light ? '#ffffff' : T.paper; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    race ? studio.bib(card(), t, slam) : studio.card(facts(), t, slam - .3);
  }

  function draw(t) {
    metric = s.units === 'km'; dU = metric ? 'km' : 'mi'; cU = metric ? 'm' : 'ft'; t = clamp(t, 0, time.length - 1e-3); studio.begin(); if (own) own.paint(ctx, drift(t));
    if (t < time.intro) {
      const v = t * 3 / time.intro; if (!own) studio.globeShot(globe, middle ?? [-30, 30], [], t, middle ? easeInOut((v - 1.2) / 1.9) : 0, lerp(75, 0, easeOut(v / 2.4)));
      faded(1 - smooth(2.05, 2.4, v), () => {
        scrim(900, 1400, .9); const k = easeOut(t / .7), str = lines(title()).map(l => l.toUpperCase()); let size = 230;
        ctx.font = `800 ${size}px ${COND}`; size *= Math.min(1, (R - L) / Math.max(...str.map(l => ctx.measureText(l).width)));
        const day = date(), base = day ? 1424 : 1500; text(day, L, 1516 + (1 - k) * 24, 66, { w: 600 }); // the slide starts just above the Humblebrag line, never on it
        str.forEach((l, i) => text(l, L - 4, base - (str.length - 1 - i) * size * .9 + (1 - k) * 48, size, { w: 800, color }));
        if (s.name) text(s.name.toUpperCase(), L, base - str.length * size * .9 - 14 + (1 - k) * 24, 66, { sp: 2, max: R - L });
      });
    } else if (t < time.stop) routeShot(t); else if (t < time.finish) stopShot(t); else finishShot(t);
    if (!own) studio.wipe(t, time.intro, .4, 0); studio.mark();
  }

  // The playback bar shows the route's ups and downs in film time, with a flag where the bib lands.
  const heights = Array.from({ length: 240 }, (_, i) => { const t = i / 239 * time.length; if (t < time.intro || t > time.stop) return 0; const u = (t - run.from) / (run.to - run.from), edge = Math.min(1, (t - time.intro) * 3, (time.stop - t) * 3); return (hills && !floorNow() ? .12 + .75 * hills[Math.round(travelled(u) * (BINS - 1))] : .4) * edge; });
  const beats = race ? [{ kind: 'race', race: act, slam, t0: time.finish, t1: time.length }] : [];
  return { draw, timeline: { time, beats, heights, acts: [act], races: race ? [act] : [], away: [], home: null }, flat, drawn, own, clip: s.clip ?? null, dispose: studio.dispose };
}
