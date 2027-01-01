// The film. draw(t) paints the exact picture for second t, so the preview and the saved
// video are always identical.
import * as THREE from '../vendor/three.min.js';
import places from '../data/places.js';
import { clamp, lerp, smooth, easeOut, easeInOut, mercX, mercY } from './geo.js';
import { THEMES } from './themes.js';
import { buildTimeline, totalsAt, dateAt } from './timeline.js';
import { AWAY } from './places.js';
import { buildTerrain, frameFor } from './terrain.js';
import { buildRibbons } from './ribbons.js';
import { buildGlobe, onGlobe } from './globe.js';
import { buildArena, FLOORS } from './arena.js';
import { floorFor } from './strava.js';
import { MARK } from './mark.js';
import { longestHop, timesUp, dayStats, monthHours, drawClimb, drawMarathons, drawTime, drawDays } from './spotlight.js';

THREE.ColorManagement.enabled = false;
export const W = 1080, H = 1920;
// Instagram and TikTok cover the top, the bottom and the right edge with buttons.
// All text stays inside this box.
const L = 76, R = 936;
const COND = '"Barlow Condensed", "Arial Narrow", sans-serif', TEXT = 'Barlow, Arial, sans-serif';

const WIPE = `precision highp float; varying vec2 vUv; uniform float p, seed; uniform vec3 ink, line;
float h(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 q){ return n(q)*.55+n(q*2.1+7.)*.28+n(q*4.3+3.)*.17; }
void main(){ vec2 q=vUv*vec2(1.,1.78); float f=fbm(q*2.6+seed)*.62+vUv.y*.6;
  float d=p<0.?(1.+p)*1.42-.12-f:f-(p*1.42-.12);
  float a=smoothstep(0.,.004,d); float b=abs(fract(d*13.)-.5); float w=fwidth(d*13.);
  float l=(1.-smoothstep(w*.6,w*1.8,.5-b))*exp(-max(d,0.)*1.1);
  gl_FragColor=vec4(mix(ink,line,clamp(l,0.,1.)*.9)*a,a); }`;

export const hms = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const num = n => Math.round(n).toLocaleString('en-US');

/**
 * acts: this year's activities from prepareTracks().
 * s: { name, year, units:'mi'|'km', theme, races:{id:{name,result,place}}, next:[{when,name}],
 *      places:{key:name}, home:name, hideHome:true|false, skip:[keys of places to leave out],
 *      length:20|30|45|60, focus:[keys from FOCUS in rules.js], showNext:true|false, mark:true|false }
 * The page may change name, units, next, home, mark, and the words inside races and places at any time
 * and draw again. A different year, theme, length, focus, showNext, or set of races or places needs a new film.
 */
export async function createFilm(canvas, acts, s, onProgress = () => {}) {
  const T = THEMES[s.theme] ?? THEMES.alpenglow, ctx = canvas.getContext('2d', { alpha: false });
  canvas.width = W; canvas.height = H;
  const tl = buildTimeline(acts, new Set(Object.keys(s.races)), new Set(s.skip), { length: s.length, focus: s.focus, next: s.showNext !== false }), FILM = tl.time, { lead } = tl.rule;
  // Never name the home town while "Hide where I live" is on, unless the person typed a name themselves.
  const placeName = p => !p ? '' : p === tl.home ? s.home || (s.hideHome === false ? p.name : tl.away.length ? 'Home' : '') : s.places?.[p.key] || (s.hideHome !== false && p.away < AWAY ? '' : p.name);
  let metric, dU, cU; // set at the top of draw(), so units can change without a new film
  const dist = m => metric ? m / 1000 : m / 1609.344, climb = m => metric ? m : m * 3.28084;
  await Promise.all([600, 700, 800].map(w => document.fonts.load(`${w} 40px "Barlow Condensed"`)).concat([400, 600].map(w => document.fonts.load(`${w} 40px Barlow`)))).catch(() => {});

  // --- 3D set-up ---
  const glCanvas = document.createElement('canvas');
  const gl = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.setSize(W, H, false); gl.setClearColor(0, 0);
  const cam = new THREE.PerspectiveCamera(34, W / H, .1, 200);
  const wipeMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, uniforms: { p: { value: 0 }, seed: { value: 0 }, ink: { value: new THREE.Color(T.ink) }, line: { value: new THREE.Color(T.settled) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: WIPE, blending: THREE.NoBlending });
  const wipeScene = new THREE.Scene(); const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), wipeMat); quad.frustumCulled = false; wipeScene.add(quad);

  // --- One landscape per place, plus a close-up for each race that has GPS ---
  const wanted = new Map();
  for (const b of tl.beats) {
    if (b.kind === 'race' && b.race.track) wanted.set(b.race, { items: [b.race], race: true });
    else if (b.place && b.kind !== 'arrive') wanted.set(b.place, { items: b.place.acts });
  }
  if (tl.home) wanted.set(tl.home, { items: tl.home.acts });
  const sets = new Map(); let done = 0, flat = 0, alive = true, globe, arena;
  const dispose = () => { alive = false; gl.dispose(); gl.forceContextLoss(); };
  // Between steps, let the page draw. Everything is sent to the graphics card now, so no cut stutters later.
  const breathe = () => new Promise(r => setTimeout(r)), warm = async scene => {
    if (!alive) return; await breathe(); if (!alive) return;
    scene.traverse(o => { const m = o.material?.uniforms?.map?.value; if (m) gl.initTexture(m); }); await breathe(); if (!alive) return;
    cam.position.set(0, 14, 14); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); gl.render(scene, cam); await breathe();
  };
  const step = () => onProgress(++done / (wanted.size + 1));
  try {
    onProgress(0);
    await Promise.all([buildGlobe(T).then(async g => { globe = g; await warm(g); step(); }), ...[...wanted].map(async ([key, w]) => {
      const fr = frameFor(w.items.map(a => a.track), w.race ? { pad: 1.75, min: 5000, max: 160000 } : { pad: 1.35, min: 9000, max: 80000, trim: w.items.length > 3 ? .03 : 0 });
      const terrain = await buildTerrain(fr, T); if (!terrain.ok) flat++;
      await breathe(); if (!alive) return;
      const rib = buildRibbons(w.items.map(a => ({ track: a.track, t0: a.t0, t1: a.t1, race: !!w.race || tl.races.includes(a) })), terrain, T);
      const scene = new THREE.Scene(); scene.add(terrain.mesh, rib.group);
      sets.set(key, { scene, terrain, rib, labels: w.race ? [] : pickLabels(fr, terrain), home: key === tl.home });
      await warm(scene); step();
    })]);
    // Only a year with a race needs the race floor. Any race can be renamed on its bib, so it's ready for all of them.
    if (tl.races.length && alive) { arena = buildArena(T); arena.pose('hyrox', 1, 3); await warm(arena.scene); }
  } catch (e) { dispose(); throw e; } // the page throws from onProgress to cancel

  function pickLabels(fr, terrain) {
    const out = [];
    for (const [name, la, lo, rank] of places) {
      const u = (mercX(lo) - fr.x) / fr.size, v = (mercY(la) - fr.y) / fr.size;
      if (u < .14 || u > .86 || v < .14 || v > .86) continue;
      const m = terrain.toModel(lo, la); out.push({ name, rank, p: new THREE.Vector3(m.x, m.y + .05, m.z) });
    }
    return out.sort((a, b) => a.rank - b.rank).slice(0, 5);
  }

  // --- Drawing helpers ---
  const text = (str, x, y, size, { w = 700, font = COND, color = T.paper, align = 'left', sp = 0, a = 1, max } = {}) => {
    ctx.font = `${w} ${size}px ${font}`; ctx.letterSpacing = sp + 'px';
    if (max) { const m = ctx.measureText(str).width; if (m > max) { size *= max / m; ctx.font = `${w} ${size}px ${font}`; } }
    ctx.globalAlpha *= a; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic'; ctx.fillText(str, x, y);
    const width = ctx.measureText(str).width; ctx.globalAlpha /= a || 1; ctx.letterSpacing = '0px'; return width;
  };
  const faded = (a, fn) => { if (a <= 0) return; ctx.save(); ctx.globalAlpha = clamp(a); fn(); ctx.restore(); };
  const sky = (cols, stops) => { const g = ctx.createLinearGradient(0, 0, 0, H); cols.forEach((c, i) => g.addColorStop(stops[i], c)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); };
  const hexA = (h, a) => h + Math.round(clamp(a) * 255).toString(16).padStart(2, '0');
  const scrim = (y0, y1, a) => { const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, hexA(T.ink, 0)); g.addColorStop(1, hexA(T.ink, a)); ctx.fillStyle = g; ctx.fillRect(0, y0, W, H - y0); };
  const paint3d = scene => { gl.clear(); gl.render(scene, cam); ctx.drawImage(glCanvas, 0, 0); };
  const orbit = (az, pitch, d, ty = 0, up = 0) => {
    cam.position.set(Math.sin(az) * Math.cos(pitch) * d, ty + Math.sin(pitch) * d, Math.cos(az) * Math.cos(pitch) * d);
    cam.up.set(0, 1, 0); cam.lookAt(0, ty, 0); cam.setViewOffset(W, H, 0, up, W, H); cam.updateMatrixWorld();
  };
  const project = v => { const p = v.clone().project(cam); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H, p.z]; };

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

  function header(a, top = .8, year = true, where = '') { faded(a, () => { const deep = where ? 500 : 420, g = ctx.createLinearGradient(0, 0, 0, deep); g.addColorStop(0, hexA(T.ink, top)); g.addColorStop(.6, hexA(T.ink, top * .75)); g.addColorStop(1, hexA(T.ink, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, deep); text((s.name || '').toUpperCase(), L, 282, 46, { sp: 2, max: 620 }); if (year) text(String(s.year), R, 282, 46, { align: 'right', sp: 2 }); if (where) pinned(where, L, 372, 82); }); }
  /** A place name with a map pin. */
  function pinned(name, x, y, size) {
    const k = size / 82; ctx.fillStyle = T.fresh; ctx.beginPath(); ctx.arc(x + 20 * k, y - 38 * k, 20 * k, Math.PI * .86, Math.PI * .14); ctx.lineTo(x + 20 * k, y + 2 * k); ctx.closePath(); ctx.arc(x + 20 * k, y - 38 * k, 7 * k, 0, 7); ctx.fill('evenodd');
    text(name.toUpperCase(), x + 56 * k, y, size, { w: 800, color: T.fresh, sp: 1, max: R - x - 56 * k });
  }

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

  function bib(b, t) {
    const k = clamp((t - b.slam) / .22), out = smooth(b.t1 - .18, b.t1, t); if (k <= 0) return;
    const e = s.races[b.race.id] ?? {}, w = 820, h = 452, sc = lerp(2.3, 1, k * k * (3 - 2 * k)) * (1 + .03 * Math.sin(clamp((t - b.slam - .22) / .3) * Math.PI));
    ctx.save(); ctx.globalAlpha = clamp(k * 1.6); ctx.translate(L + w / 2 + 14, 1318 + out * 900); ctx.rotate(lerp(-.16, -.035, k)); ctx.scale(sc, sc);
    ctx.shadowColor = T.light ? 'rgba(0,0,0,.32)' : 'rgba(0,0,0,.55)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 26; ctx.fillStyle = T.light ? '#fffdf8' : '#f7f3ea';
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 14); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.save(); ctx.clip(); ctx.fillStyle = T.race; ctx.fillRect(-w / 2, -h / 2, w, 122); ctx.restore();
    ctx.fillStyle = T.light ? T.paper : T.ink; for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.beginPath(); ctx.arc(x * (w / 2 - 30), y * (h / 2 - 30), 10, 0, 7); ctx.fill(); }
    const dark = '#15181b', onRace = lum(T.race) > .6 ? dark : '#fff';
    text((e.name || b.race.name).toUpperCase(), 0, -h / 2 + 86, 74, { align: 'center', color: onRace, max: w - 150 });
    text(e.result || hms(b.race.elapsed), 0, e.place ? 78 : 98, e.place ? 206 : 236, { w: 800, align: 'center', color: dark, max: w - 110 });
    const bits = [b.race.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })];
    if (b.race.dist > 500) bits.push(`${dist(b.race.dist).toFixed(1)} ${dU}`);
    if (climb(b.race.gain) > 100) bits.push(`${num(climb(b.race.gain))} ${cU} up`);
    const floor = floorOf(b); if (FLOORS[floor]?.note) bits.push(FLOORS[floor].note);
    if (e.place) text(e.place, 0, 142, 54, { align: 'center', color: dark, max: w - 120 });
    text(bits.join('   '), 0, e.place ? 202 : 180, e.place ? 38 : 44, { w: 600, align: 'center', color: dark, a: .72, max: w - 120 });
    ctx.restore();
  }
  const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); return .3 * r + .59 * g + .11 * b; };

  function terrainShot(set, t, { az, pitch, d, up = 230, heat = 0, dim = 1, labels = 0, ty, routes = 1 }) {
    orbit(az, pitch, d, ty ?? set.terrain.top * .4, up);
    const u = set.rib.uniforms; u.now.value = t; u.heat.value = heat; set.rib.group.visible = routes > 0; for (const m of set.rib.group.children) m.material.uniforms.alpha.value = m.userData.alpha * routes;
    set.terrain.mesh.material.uniforms.far.value = d * 1.25; set.terrain.mesh.material.uniforms.dim.value = dim;
    paint3d(set.scene);
    if (labels > 0 && !(set.home && s.hideHome !== false)) {
      const used = [];
      for (const l of set.labels) {
        const [x, y] = project(l.p); if (x < L || x > R - 120 || y < 440 || y > 1060 || used.some(q => Math.abs(q[1] - y) < 46 && Math.abs(q[0] - x) < 220)) continue;
        used.push([x, y]); ctx.save(); ctx.globalAlpha = labels; ctx.shadowColor = T.ink; ctx.shadowBlur = 14;
        ctx.fillStyle = T.paper; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); text(l.name, x + 14, y + 10, 34, { w: 600, font: TEXT }); ctx.restore();
      }
    }
  }

  /** A hybrid fitness race: low and close as it starts, then up to see the whole floor light up. */
  const floorOf = b => floorFor(b.race, s.races[b.race.id]?.name);
  function floorShot(b, t, kind) {
    const at = t - b.t0, len = b.t1 - b.t0, u = at / len, k = easeOut(at / 1.1);
    orbit(lerp(-.5, -.1, k) + u * .16, lerp(.42, .74, k), lerp(33, 45.5, k), 0, lerp(215, 285, k));
    const stations = arena.pose(kind, at, len); paint3d(arena.scene);
    if (FLOORS[kind].labels) for (const { name, on, p, side } of stations) faded(on, () => { const [x, y] = project(p); ctx.lineJoin = 'round'; ctx.lineWidth = 9; ctx.strokeStyle = hexA(T.ink, .85); ctx.font = `700 38px ${COND}`; const align = ctx.textAlign = side > 0 ? 'right' : 'left'; ctx.strokeText(name, x, y + 6); text(name, x, y + 6, 38, { align }); });
  }

  const homeAt = tl.home?.at ?? [-100, 40];
  function globeShot(t, zoom, spin) {
    const c = onGlobe(homeAt[0] - spin, homeAt[1] * lerp(.4, 1, zoom)), d = lerp(6.5, 1.3, zoom);
    cam.position.copy(c.multiplyScalar(d)); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.setViewOffset(W, H, 0, lerp(210, 0, zoom), W, H); cam.updateMatrixWorld();
    paint3d(globe);
    for (const p of tl.places) {
      const v = onGlobe(p.at[0], p.at[1]); if (v.dot(cam.position) < 1.02) continue;
      const [x, y] = project(v), pulse = (t * 1.1 + p.acts.length * .13) % 1;
      ctx.save(); ctx.fillStyle = T.fresh; ctx.shadowColor = T.fresh; ctx.shadowBlur = 26; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      ctx.globalAlpha = 1 - pulse; ctx.strokeStyle = T.fresh; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 8 + pulse * 46, 0, 7); ctx.stroke(); ctx.restore();
    }
  }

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
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    sky(T.sky, [0, .55, 1]);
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
        if (floor) floorShot(b, t, floor);
        else if (set) terrainShot(set, t, { az: -.7 + i * .8 + u * .5, pitch: lerp(.95, .62, easeOut(u * 1.6)), d: lerp(26, 22, easeOut(u * 1.8)), up: 330, dim: own ? 1.25 : .5 });
        else globeShot(t, .25, 40 - t * 6);
        ctx.restore(); scrim(1000, 1700, .7); header(1, .8, true, placeName(b.race.place));
        if (hit > 0) { ctx.globalAlpha = Math.exp(-hit * 16) * .5; ctx.fillStyle = T.light ? '#ffffff' : T.paper; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
        bib(b, t);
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
    for (const [i, c] of tl.wipes.entries()) {
      const half = c === FILM.intro ? .4 : .2, p = (t - c) / half;
      if (Math.abs(p) < 1) { wipeMat.uniforms.p.value = p; wipeMat.uniforms.seed.value = i * 3.7; paint3d(wipeScene); }
    }
    if (s.mark !== false) mark(t);
  }

  /** One quiet line under everything else, above where Instagram puts its caption. The address joins it on the last shot. */
  function mark(t) {
    const last = tl.wipes.includes(FILM.teaser) ? FILM.teaser : FILM.finale, y = 1592, size = 27, o = { w: 600, font: TEXT, align: 'right' };
    faded(.72, () => {
      ctx.shadowColor = hexA(T.ink, .9); ctx.shadowBlur = 10;
      const w = text(MARK.line, R, y, size, o), x = R - w - 40; ctx.fillStyle = T.paper;
      ctx.beginPath(); for (const [i, [px, py]] of [[0, 21], [10, 3], [16, 12], [19, 8], [30, 21]].entries()) i ? ctx.lineTo(x + px, y - 21 + py) : ctx.moveTo(x + px, y - 21 + py); ctx.fill();
      faded(.72 * easeOut((t - last - .5) / .4), () => text(MARK.address, L, y, size, { ...o, align: 'left' }));
    });
  }

  return { draw, timeline: tl, flat, sets: sets.size, dispose };
}
