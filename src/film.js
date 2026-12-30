// The film. draw(t) paints the exact picture for second t, so the preview and the saved
// video are always identical.
import * as THREE from '../vendor/three.min.js';
import places from '../data/places.js';
import { clamp, lerp, smooth, easeOut, easeInOut, mercX, mercY } from './geo.js';
import { THEMES } from './themes.js';
import { FILM, buildTimeline, totalsAt, dateAt } from './timeline.js';
import { buildTerrain, frameFor } from './terrain.js';
import { buildRibbons } from './ribbons.js';
import { buildGlobe, onGlobe } from './globe.js';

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
 * s: { name, year, units:'mi'|'km', theme, races:{id:{name,result,place}}, next:[{when,name}] }
 * The page may change name, units, next and the words inside races at any time and draw again.
 * A different year, theme or set of races needs a new film.
 */
export async function createFilm(canvas, acts, s, onProgress = () => {}) {
  const T = THEMES[s.theme] ?? THEMES.alpenglow, ctx = canvas.getContext('2d', { alpha: false });
  canvas.width = W; canvas.height = H;
  const tl = buildTimeline(acts, new Set(Object.keys(s.races)));
  let metric, dU, cU; // set at the top of draw(), so units can change without a new film
  const dist = m => metric ? m / 1000 : m / 1609.344, climb = m => metric ? m : m * 3.28084;
  await Promise.all([600, 700, 800].map(w => document.fonts.load(`${w} 40px "Barlow Condensed"`)).concat([400, 600].map(w => document.fonts.load(`${w} 40px Barlow`)))).catch(() => {});

  // --- 3D set-up ---
  const glCanvas = document.createElement('canvas');
  const gl = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.setSize(W, H, false); gl.setClearColor(0, 0);
  const cam = new THREE.PerspectiveCamera(34, W / H, .1, 200);
  const globe = buildGlobe(T);
  const wipeMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, uniforms: { p: { value: 0 }, seed: { value: 0 }, ink: { value: new THREE.Color(T.ink) }, line: { value: new THREE.Color(T.settled) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: WIPE, blending: THREE.NoBlending });
  const wipeScene = new THREE.Scene(); const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), wipeMat); quad.frustumCulled = false; wipeScene.add(quad);

  // --- One landscape per place, plus a close-up for each race that has GPS ---
  const wanted = new Map();
  for (const b of tl.beats) {
    if (b.kind === 'race' && b.race.track) wanted.set(b.race, { items: [b.race], race: true });
    else if (b.place) wanted.set(b.place, { items: b.place.acts });
  }
  if (tl.home) wanted.set(tl.home, { items: tl.home.acts });
  const sets = new Map(); let done = 0, flat = 0;
  const dispose = () => { gl.dispose(); gl.forceContextLoss(); };
  try { onProgress(0); for (const [key, w] of wanted) {
    const fr = frameFor(w.items.map(a => a.track), w.race ? { pad: 1.75, min: 5000, max: 160000 } : { pad: 1.35, min: 9000, max: 80000, trim: w.items.length > 3 ? .03 : 0 });
    const terrain = await buildTerrain(fr, T); if (!terrain.ok) flat++;
    const rib = buildRibbons(w.items.map(a => ({ track: a.track, t0: a.t0, t1: a.t1, race: !!w.race || tl.races.includes(a) })), terrain, T);
    const scene = new THREE.Scene(); scene.add(terrain.mesh, rib.group);
    sets.set(key, { scene, terrain, rib, labels: w.race ? [] : pickLabels(fr, terrain) });
    onProgress(++done / wanted.size); await new Promise(r => setTimeout(r));
  } } catch (e) { dispose(); throw e; } // the page throws from onProgress to cancel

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

  function header(a, top = .8, year = true) { faded(a, () => { const g = ctx.createLinearGradient(0, 0, 0, 420); g.addColorStop(0, hexA(T.ink, top)); g.addColorStop(.6, hexA(T.ink, top * .75)); g.addColorStop(1, hexA(T.ink, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 420); text((s.name || '').toUpperCase(), L, 282, 46, { sp: 2, max: 620 }); if (year) text(String(s.year), R, 282, 46, { align: 'right', sp: 2 }); }); }

  function hud(t) {
    const q = totalsAt(tl.acts, t), d = dateAt(tl.acts, t) ?? new Date(y0);
    scrim(980, 1420, .9);
    text(d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(), L - 6, 1296, 212, { w: 800 });
    text(num(q.n), R, 1236, 104, { align: 'right' }); text('activities', R, 1292, 40, { w: 600, font: TEXT, align: 'right', a: .8 });
    drawRidge(t, 1428, 78);
    const col = (x, v, u, align) => {
      if (align === 'right') { const wU = text(u, x, 1524, 38, { w: 600, align, a: .8 }); text(v, x - wU - 8, 1524, 82, { align }); }
      else { const wV = text(v, x, 1524, 82); text(u, x + wV + 8, 1524, 38, { w: 600, a: .8 }); }
    };
    col(L, num(dist(q.dist)), dU); col(L + 310, num(q.moving / 3600), 'hrs'); col(R, num(climb(q.gain)), cU + ' up', 'right');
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
    if (labels > 0) {
      const used = [];
      for (const l of set.labels) {
        const [x, y] = project(l.p); if (x < L || x > R - 120 || y < 340 || y > 1060 || used.some(q => Math.abs(q[1] - y) < 46 && Math.abs(q[0] - x) < 220)) continue;
        used.push([x, y]); ctx.save(); ctx.globalAlpha = labels; ctx.shadowColor = T.ink; ctx.shadowBlur = 14;
        ctx.fillStyle = T.paper; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); text(l.name, x + 14, y + 10, 34, { w: 600, font: TEXT }); ctx.restore();
      }
    }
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

  const cuts = [FILM.intro, ...tl.beats.map(b => b.t1).filter(x => x < FILM.finale - .01), FILM.finale, FILM.teaser];

  function draw(t) {
    metric = s.units === 'km'; dU = metric ? 'km' : 'mi'; cU = metric ? 'm' : 'ft';
    t = clamp(t, 0, FILM.length - 1e-3);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    sky(T.sky, [0, .55, 1]);
    if (t < FILM.intro) {
      globeShot(t, easeInOut((t - 1.2) / 1.9), lerp(75, 0, easeOut(t / 2.4)));
      faded(1 - smooth(2.05, 2.4, t), () => {
        scrim(1000, 1500, .85); const k = easeOut(t / .7);
        text((s.name || 'My year').toUpperCase(), L, 1212 + (1 - k) * 60, 92, { sp: 1, max: R - L });
        text(String(s.year), L - 14, 1520 + (1 - k) * 90, 372, { w: 800, color: T.fresh, max: R - L });
      });
    } else if (t < FILM.finale) {
      const i = Math.max(0, tl.beats.findIndex(b => t < b.t1)), b = tl.beats[i];
      const u = b ? (t - b.t0) / (b.t1 - b.t0) : 0, own = b && b.kind === 'race' && sets.get(b.race), set = own || (b && sets.get(b.place));
      if (b?.kind === 'race') {
        const hit = t - b.slam - .2, shake = hit > 0 ? Math.exp(-hit * 11) * 20 : 0;
        ctx.save(); ctx.translate(Math.sin(t * 91) * shake, Math.cos(t * 77) * shake);
        if (set) terrainShot(set, t, { az: -.7 + i * .8 + u * .5, pitch: lerp(.95, .62, easeOut(u * 1.6)), d: lerp(36, 22, easeOut(u * 1.8)), up: 330, dim: own ? 1.25 : .5 });
        else globeShot(t, .25, 40 - t * 6);
        ctx.restore(); scrim(1000, 1700, .7); header(1);
        if (hit > 0) { ctx.globalAlpha = Math.exp(-hit * 16) * .5; ctx.fillStyle = T.light ? '#ffffff' : T.paper; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
        bib(b, t);
      } else {
        if (set) terrainShot(set, t, { az: -.35 + (t - 3) * .055, pitch: lerp(.98, .8, easeOut(u)), d: lerp(22.5, 20, easeOut(u)), dim: 1.3, labels: smooth(.15, .4, t - b.t0) });
        else globeShot(t, .25, 40 - t * 6);
        header(1); hud(t);
      }
    } else if (t < FILM.teaser) {
      const u = (t - FILM.finale) / 3, set = sets.get(tl.home), q = totalsAt(tl.acts, 1e9), n = easeOut(u * 2.4);
      if (set) terrainShot(set, 1e3 + t, { az: .5 + u * .35, pitch: lerp(1.35, 1.05, easeInOut(u)), d: lerp(18, 23, easeOut(u)), heat: .62 * smooth(.0, .22, u) * (1 - .35 * smooth(.45, 1, u)) });
      else globeShot(t, 0, t * 12);
      header(1); scrim(820, 1300, .93);
      const row = (y, v, unit, size, color, delay) => faded((t - FILM.finale - delay) / .2, () => { const w = text(v, L - 4, y, size, { w: 800, color }); text(unit, L + w + 14, y, size * .36, { w: 600, a: .85, max: R - L - w - 14 }); });
      row(1118, num(dist(q.dist) * n), metric ? 'kilometres' : 'miles', 236, T.fresh, 0);
      row(1284, num(climb(q.gain) * n), metric ? 'metres climbed' : 'feet climbed', 150, T.paper, .25);
      row(1424, num(q.moving / 3600 * n), 'hours moving', 150, T.paper, .5);
      const ev = q.gain / 8849;
      faded((t - FILM.finale - .9) / .25, () => text(q.gain < 300 ? `${num(q.n)} activities` : ev >= .5 ? `${num(q.n)} activities. Everest, ${ev.toFixed(1)} times.` : `${num(q.n)} activities. The Eiffel Tower, ${num(q.gain / 330)} times.`, L, 1512, 52, { w: 600, max: R - L }));
    } else {
      const u = (t - FILM.teaser) / 3, set = sets.get(tl.home), rise = easeOut(u * 2.2);
      sky(T.dawn, [0, .24, .42, .56]);
      // The year is painted first and the mountains over it, so it rises from behind the ridge like the sun.
      text(String(s.year + 1), W / 2, 800 + (1 - rise) * 330, 560, { w: 800, align: 'center', color: T.paper, max: 960 });
      if (set) terrainShot(set, 1e4, { az: .55 + u * .12, pitch: .2, d: 13.5, up: -40, dim: .7, routes: .3, ty: set.terrain.top * .5 });
      scrim(980, 1240, .96); header(1, 0, false);
      const list = s.next?.length ? s.next.slice(0, 7) : [{ when: '', name: 'See you out there' }], gap = Math.min(84, 520 / list.length);
      list.forEach((r, i) => { const k = easeOut((t - FILM.teaser - .5 - i * .13) / .35); faded(k, () => {
        const y = 1120 + i * gap, x = L + (1 - k) * 70, size = Math.min(66, gap * .8);
        if (r.when) text(r.when.toUpperCase(), x, y, size, { color: T.fresh, max: 180 });
        text(r.name, x + (r.when ? 200 : 0), y, size, { w: 600, max: R - x - (r.when ? 200 : 0) });
      }); });
    }
    for (const [i, c] of cuts.entries()) {
      const half = c === FILM.intro ? .4 : .2, p = (t - c) / half;
      if (Math.abs(p) < 1) { wipeMat.uniforms.p.value = p; wipeMat.uniforms.seed.value = i * 3.7; paint3d(wipeScene); }
    }
  }

  return { draw, timeline: tl, flat, sets: sets.size, dispose };
}
