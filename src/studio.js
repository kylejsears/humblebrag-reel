// Everything both kinds of film draw with: the 3D camera, text that stays readable, the landscape and
// globe shots, the race bib and the Humblebrag line. film.js (the year) and recap.js (one activity) decide what to show when.
import * as THREE from '../vendor/three.min.js';
import places from '../data/places.js';
import { clamp, lerp, smooth, easeOut, mercX, mercY } from './geo.js';
import { FLOORS } from './arena.js';
import { onGlobe } from './globe.js';
import { MARK } from './mark.js';

THREE.ColorManagement.enabled = false;
export const W = 1080, H = 1920;
// Instagram and TikTok cover the top, the bottom and the right edge with buttons.
// All text stays inside this box.
export const L = 76, R = 936;
export const COND = '"Barlow Condensed", "Arial Narrow", sans-serif', TEXT = 'Barlow, Arial, sans-serif';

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
export const num = n => Math.round(n).toLocaleString('en-US');

/** s needs { name, hideHome, mark }. They are read on every frame, so they can change at any time. */
export async function openStudio(canvas, T, s) {
  const ctx = canvas.getContext('2d', { alpha: false });
  canvas.width = W; canvas.height = H;
  await Promise.all([600, 700, 800].map(w => document.fonts.load(`${w} 40px "Barlow Condensed"`)).concat([400, 600].map(w => document.fonts.load(`${w} 40px Barlow`)))).catch(() => {});

  const glCanvas = document.createElement('canvas');
  const gl = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.setSize(W, H, false); gl.setClearColor(0, 0);
  const cam = new THREE.PerspectiveCamera(34, W / H, .1, 200);
  const wipeMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, uniforms: { p: { value: 0 }, seed: { value: 0 }, ink: { value: new THREE.Color(T.ink) }, line: { value: new THREE.Color(T.settled) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: WIPE, blending: THREE.NoBlending });
  const wipeScene = new THREE.Scene(); const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), wipeMat); quad.frustumCulled = false; wipeScene.add(quad);
  let alive = true;
  const dispose = () => { alive = false; gl.dispose(); gl.forceContextLoss(); };
  // Between steps, let the page draw. Everything is sent to the graphics card now, so no cut stutters later.
  const breathe = () => new Promise(r => setTimeout(r)), warm = async scene => {
    if (!alive) return; await breathe(); if (!alive) return;
    scene.traverse(o => { const m = o.material?.uniforms?.map?.value; if (m) gl.initTexture(m); }); await breathe(); if (!alive) return;
    cam.position.set(0, 14, 14); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); gl.render(scene, cam); await breathe();
  };

  function pickLabels(fr, terrain) {
    const out = [];
    for (const [name, la, lo, rank] of places) {
      const u = (mercX(lo) - fr.x) / fr.size, v = (mercY(la) - fr.y) / fr.size;
      if (u < .14 || u > .86 || v < .14 || v > .86) continue;
      const m = terrain.toModel(lo, la); out.push({ name, rank, p: new THREE.Vector3(m.x, m.y + .05, m.z) });
    }
    return out.sort((a, b) => a.rank - b.rank).slice(0, 5);
  }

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
  const orbit = (az, pitch, d, ty = 0, up = 0, tx = 0, tz = 0) => {
    cam.position.set(tx + Math.sin(az) * Math.cos(pitch) * d, ty + Math.sin(pitch) * d, tz + Math.cos(az) * Math.cos(pitch) * d);
    cam.up.set(0, 1, 0); cam.lookAt(tx, ty, tz); cam.setViewOffset(W, H, 0, up, W, H); cam.updateMatrixWorld();
  };
  const project = v => { const p = v.clone().project(cam); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H, p.z]; };

  function header(a, top = .8, right = '', where = '') { faded(a, () => { const deep = where ? 500 : 420, g = ctx.createLinearGradient(0, 0, 0, deep); g.addColorStop(0, hexA(T.ink, top)); g.addColorStop(.6, hexA(T.ink, top * .75)); g.addColorStop(1, hexA(T.ink, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, deep); text((s.name || '').toUpperCase(), L, 282, 46, { sp: 2, max: 620 }); if (right) text(right, R, 282, 46, { align: 'right', sp: 2 }); if (where) pinned(where, L, 372, 82); }); }
  /** A place name with a map pin. */
  function pinned(name, x, y, size) {
    const k = size / 82; ctx.fillStyle = T.fresh; ctx.beginPath(); ctx.arc(x + 20 * k, y - 38 * k, 20 * k, Math.PI * .86, Math.PI * .14); ctx.lineTo(x + 20 * k, y + 2 * k); ctx.closePath(); ctx.arc(x + 20 * k, y - 38 * k, 7 * k, 0, 7); ctx.fill('evenodd');
    text(name.toUpperCase(), x + 56 * k, y, size, { w: 800, color: T.fresh, sp: 1, max: R - x - 56 * k });
  }

  const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); return .3 * r + .59 * g + .11 * b; };

  /** The race bib lands at slam. out (0 to 1) slides it away again. bits are the small facts along the bottom. */
  function bib({ name, result, place, bits }, t, slam, out = 0) {
    const k = clamp((t - slam) / .22); if (k <= 0) return;
    const w = 820, h = 452, sc = lerp(2.3, 1, k * k * (3 - 2 * k)) * (1 + .03 * Math.sin(clamp((t - slam - .22) / .3) * Math.PI));
    ctx.save(); ctx.globalAlpha = clamp(k * 1.6); ctx.translate(L + w / 2 + 14, 1318 + out * 900); ctx.rotate(lerp(-.16, -.035, k)); ctx.scale(sc, sc);
    ctx.shadowColor = T.light ? 'rgba(0,0,0,.32)' : 'rgba(0,0,0,.55)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 26; ctx.fillStyle = T.light ? '#fffdf8' : '#f7f3ea';
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 14); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.save(); ctx.clip(); ctx.fillStyle = T.race; ctx.fillRect(-w / 2, -h / 2, w, 122); ctx.restore();
    ctx.fillStyle = T.light ? T.paper : T.ink; for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.beginPath(); ctx.arc(x * (w / 2 - 30), y * (h / 2 - 30), 10, 0, 7); ctx.fill(); }
    const dark = '#15181b', onRace = lum(T.race) > .6 ? dark : '#fff';
    text(name.toUpperCase(), 0, -h / 2 + 86, 74, { align: 'center', color: onRace, max: w - 150 });
    text(result, 0, place ? 78 : 98, place ? 206 : 236, { w: 800, align: 'center', color: dark, max: w - 110 });
    if (place) text(place, 0, 142, 54, { align: 'center', color: dark, max: w - 120 });
    text(bits.join('   '), 0, place ? 202 : 180, place ? 38 : 44, { w: 600, align: 'center', color: dark, a: .72, max: w - 120 });
    ctx.restore();
  }

  /** A workout's totals, on the same paper as a race bib but without the pins. facts: up to four [number, unit]. */
  function card({ name, facts }, t, land) {
    const k = easeOut((t - land) / .45); if (k <= 0) return; const two = facts.length > 2, w = R - L, h = two ? 500 : 330, y = 1550 - h + (1 - k) * 160, dark = '#15181b';
    ctx.save(); ctx.globalAlpha = k; ctx.shadowColor = T.light ? 'rgba(0,0,0,.25)' : 'rgba(0,0,0,.5)'; ctx.shadowBlur = 50; ctx.shadowOffsetY = 20; ctx.fillStyle = T.light ? '#fffdf8' : '#f7f3ea';
    ctx.beginPath(); ctx.roundRect(L, y, w, h, 14); ctx.fill(); ctx.shadowColor = 'transparent'; ctx.save(); ctx.clip(); ctx.fillStyle = T.fresh; ctx.fillRect(L, y, w, 112); ctx.restore();
    text(name.toUpperCase(), L + 40, y + 80, 70, { color: lum(T.fresh) > .6 ? dark : '#fff', max: w - 80 });
    facts.forEach(([v, unit], i) => { const x = L + 40 + (i % 2) * (w / 2), base = y + 232 + (i >> 1) * 186; faded(k * easeOut((t - land - .2 - i * .1) / .3), () => { text(v, x, base, 138, { w: 800, color: dark, max: w / 2 - 70 }); text(unit, x, base + 46, 40, { w: 600, font: TEXT, color: dark, a: .72 }); }); });
    ctx.restore();
  }

  function terrainShot(set, t, { az, pitch, d, up = 230, heat = 0, dim = 1, labels = 0, tx, ty, tz, routes = 1, far = d }) {
    orbit(az, pitch, d, ty ?? set.terrain.top * .4, up, tx, tz);
    const u = set.rib.uniforms; u.now.value = t; u.heat.value = heat; set.rib.group.visible = routes > 0; for (const m of set.rib.group.children) m.material.uniforms.alpha.value = m.userData.alpha * routes;
    set.terrain.mesh.material.uniforms.far.value = far * 1.25; set.terrain.mesh.material.uniforms.dim.value = dim;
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
  function floorShot(arena, kind, at, len) {
    const u = at / len, k = easeOut(at / 1.1);
    orbit(lerp(-.5, -.1, k) + u * .16, lerp(.42, .74, k), lerp(33, 45.5, k), 0, lerp(215, 285, k));
    const stations = arena.pose(kind, at, len); paint3d(arena.scene);
    if (FLOORS[kind].labels) for (const { name, on, p, side } of stations) faded(on, () => { const [x, y] = project(p); ctx.lineJoin = 'round'; ctx.lineWidth = 9; ctx.strokeStyle = hexA(T.ink, .85); ctx.font = `700 38px ${COND}`; const align = ctx.textAlign = side > 0 ? 'right' : 'left'; ctx.strokeText(name, x, y + 6); text(name, x, y + 6, 38, { align }); });
  }

  /** The Earth, turned to look at a place from far off (zoom 0) to close by (1). spots glow. */
  function globeShot(globe, homeAt, spots, t, zoom, spin) {
    const c = onGlobe(homeAt[0] - spin, homeAt[1] * lerp(.4, 1, zoom)), d = lerp(6.5, 1.3, zoom);
    cam.position.copy(c.multiplyScalar(d)); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.setViewOffset(W, H, 0, lerp(210, 0, zoom), W, H); cam.updateMatrixWorld();
    paint3d(globe);
    for (const p of spots) {
      const v = onGlobe(p.at[0], p.at[1]); if (v.dot(cam.position) < 1.02) continue;
      const [x, y] = project(v), pulse = (t * 1.1 + p.acts.length * .13) % 1;
      ctx.save(); ctx.fillStyle = T.fresh; ctx.shadowColor = T.fresh; ctx.shadowBlur = 26; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      ctx.globalAlpha = 1 - pulse; ctx.strokeStyle = T.fresh; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 8 + pulse * 46, 0, 7); ctx.stroke(); ctx.restore();
    }
  }

  /** The contour wipe, centred on time c. */
  function wipe(t, c, half, seed) { const p = (t - c) / half; if (Math.abs(p) < 1) { wipeMat.uniforms.p.value = p; wipeMat.uniforms.seed.value = seed; paint3d(wipeScene); } }

  /** One quiet line under everything else, above where Instagram puts its caption: the name on the left.
   * The web address fades in on the right once the last shot has begun, at time last. */
  function mark(t, last) {
    if (s.mark === false) return;
    const y = 1592, size = 27, o = { w: 600, font: TEXT };
    faded(.72, () => {
      ctx.shadowColor = hexA(T.ink, .9); ctx.shadowBlur = 10;
      ctx.fillStyle = T.paper;
      ctx.beginPath(); for (const [i, [px, py]] of [[0, 21], [10, 3], [16, 12], [19, 8], [30, 21]].entries()) i ? ctx.lineTo(L + px, y - 21 + py) : ctx.moveTo(L + px, y - 21 + py); ctx.fill();
      text(MARK.line, L + 40, y, size, o); ctx.globalAlpha *= easeOut((t - last - .5) / .6); text(MARK.address, R, y, size, { ...o, align: 'right' });
    });
  }

  /** Clears everything left over from the last frame. */
  function begin() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; sky(T.sky, [0, .55, 1]); }

  return { ctx, cam, begin, dispose, breathe, warm, isOpen: () => alive, pickLabels, text, faded, sky, hexA, scrim, paint3d, orbit, project, header, pinned, lum, bib, card, terrainShot, floorShot, globeShot, wipe, mark };
}
