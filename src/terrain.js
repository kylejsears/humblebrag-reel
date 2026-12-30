// Real mountains. Downloads open elevation tiles for one square of the world and turns them
// into a 3D model with sunlight, shadows and contour lines painted on.
import * as THREE from '../vendor/three.min.js';
import { unzlibSync } from '../vendor/fflate.min.js';
import land from '../data/land.js';
import { EARTH, clamp, lerp, smooth, mercX, mercY, latOf } from './geo.js';

// Free public dataset, no key needed: https://registry.opendata.aws/terrain-tiles/
const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const N = 512, TEX = 1280;
export const SIZE = 10; // the model is 10 x 10 units, whatever it covers

const cache = new Map();
function tile(z, x, y) {
  const url = TILE_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  if (!cache.has(url)) cache.set(url, (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout?.(15000) });
        if (r.ok) return decodePng(new Uint8Array(await r.arrayBuffer()));
      } catch { /* try again */ }
      await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
    }
    cache.delete(url); return null;
  })());
  return cache.get(url);
}

/**
 * Small PNG reader. We avoid the browser's own, because privacy features in Brave and Safari
 * subtly alter pixels read back from a canvas, and here one shade of red is 256 metres.
 */
export function decodePng(u) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength), idat = []; let w, h, ch;
  for (let p = 8; p < u.length;) {
    const len = v.getUint32(p), type = String.fromCharCode(...u.subarray(p + 4, p + 8));
    if (type === 'IHDR') {
      w = v.getUint32(p + 8); h = v.getUint32(p + 12); ch = { 2: 3, 6: 4 }[u[p + 17]];
      if (u[p + 16] !== 8 || !ch || u[p + 20]) throw new Error('unsupported PNG');
    }
    if (type === 'IDAT') idat.push(u.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const all = new Uint8Array(idat.reduce((s, d) => s + d.length, 0)); let o = 0;
  for (const d of idat) { all.set(d, o); o += d.length; }
  const raw = unzlibSync(all), row = w * ch, px = new Uint8Array(row * h), elev = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], s = y * (row + 1) + 1, d = y * row;
    for (let i = 0; i < row; i++) {
      const a = i >= ch ? px[d + i - ch] : 0, b = y ? px[d + i - row] : 0, c = y && i >= ch ? px[d + i - row - ch] : 0;
      let add = 0;
      if (f === 1) add = a; else if (f === 2) add = b; else if (f === 3) add = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, qa = Math.abs(q - a), qb = Math.abs(q - b), qc = Math.abs(q - c); add = qa <= qb && qa <= qc ? a : qb <= qc ? b : c; }
      px[d + i] = raw[s + i] + add;
    }
  }
  for (let i = 0; i < elev.length; i++) elev[i] = px[i * ch] * 256 + px[i * ch + 1] + px[i * ch + 2] / 256 - 32768;
  return { w, h, elev };
}

/** Picks the square of the world to show for a set of tracks. */
export function frameFor(tracks, { pad, min, max, trim = 0 }) {
  const xs = [], ys = [];
  for (const t of tracks) for (const [lo, la] of t) { xs.push(mercX(lo)); ys.push(mercY(la)); }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const q = (a, f) => a[Math.round((a.length - 1) * f)];
  const x0 = q(xs, trim), x1 = q(xs, 1 - trim), y0 = q(ys, trim), y1 = q(ys, 1 - trim);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, perMetre = 1 / (EARTH * Math.cos(latOf(cy) * Math.PI / 180));
  const size = clamp(Math.max(x1 - x0, y1 - y0) * pad, min * perMetre, max * perMetre);
  return { x: cx - size / 2, y: cy - size / 2, size, metres: size / perMetre };
}

async function heights(fr) {
  const z = clamp(Math.ceil(Math.log2(700 / 256 / fr.size)), 0, 13), n = 2 ** z, span = fr.size * n;
  const X0 = Math.floor(fr.x * n), X1 = Math.floor(fr.x * n + span), Y0 = Math.floor(fr.y * n), Y1 = Math.floor(fr.y * n + span);
  const jobs = [];
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) jobs.push(y < 0 || y >= n ? null : tile(z, ((x % n) + n) % n, y));
  const tiles = await Promise.all(jobs), W = X1 - X0 + 1, missing = tiles.filter(t => !t).length;
  const H = new Float32Array(N * N);
  if (missing > tiles.length / 3) return { H, ok: false };
  const at = (gx, gy) => { // gx, gy count in 1/256ths of a tile
    const tx = clamp(Math.floor(gx / 256), 0, W - 1), ty = clamp(Math.floor(gy / 256), 0, Y1 - Y0), t = tiles[ty * W + tx];
    if (!t) return 0;
    const i = clamp(Math.floor((gx / 256 - tx) * t.w), 0, t.w - 1), j = clamp(Math.floor((gy / 256 - ty) * t.h), 0, t.h - 1);
    return t.elev[j * t.w + i];
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const gx = (fr.x * n + span * i / (N - 1) - X0) * 256 - .5, gy = (fr.y * n + span * j / (N - 1) - Y0) * 256 - .5;
    const a = Math.floor(gx), b = Math.floor(gy), u = gx - a, v = gy - b;
    H[j * N + i] = lerp(lerp(at(a, b), at(a + 1, b), u), lerp(at(a, b + 1), at(a + 1, b + 1), u), v);
  }
  return { H, ok: true };
}

/** Which grid cells are open sea? Below zero AND connected to water on the world map (so not Death Valley). */
function findSea(H, fr) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff';
  const f = 128 / fr.size;
  g.beginPath();
  for (const r of land) for (let i = 0; i < r.length; i += 2) {
    const x = (mercX(r[i]) - fr.x) * f, y = (mercY(clamp(r[i + 1], -84, 84)) - fr.y) * f;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.fill('evenodd');
  const d = g.getImageData(0, 0, 128, 128).data, sea = new Uint8Array(N * N), stack = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i;
    if (H[k] <= 0 && d[((j >> 2) * 128 + (i >> 2)) * 4 + 3] < 128) { sea[k] = 1; stack.push(k); }
  }
  while (stack.length) {
    const k = stack.pop(), i = k % N;
    for (const m of [i ? k - 1 : -1, i < N - 1 ? k + 1 : -1, k - N, k + N]) if (m >= 0 && m < N * N && !sea[m] && H[m] <= 0) { sea[m] = 1; stack.push(m); }
  }
  return sea;
}

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

export async function buildTerrain(fr, theme) {
  const { H, ok } = await heights(fr);
  const sea = findSea(H, fr);
  for (let k = 0; k < H.length; k++) if (sea[k]) H[k] = 0;
  const sorted = Float32Array.from(H).sort(), lo = sorted[Math.floor(N * N * .02)], hi = sorted[Math.floor(N * N * .98)];
  const base = sorted[0], relief = Math.max(1, hi - lo);
  // Exaggerate height so hills read as hills on a phone. Big mountains get little or none.
  const exaggeration = clamp(.13 / (relief / fr.metres), 1, 5), k = exaggeration * SIZE / fr.metres;

  const cell = SIZE / (N - 1), Z = H.map(h => (h - base) * k);
  // Shadows: walk from each point toward the sun and see if something taller is in the way.
  const sx = -.8, sy = -.6, rise = .42 * cell, lit = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const z = Z[j * N + i]; let s = 1;
    for (let q = 2; q < 90; q += q < 20 ? 1 : 3) {
      const a = Math.round(i + sx * q), b = Math.round(j + sy * q); if (a < 0 || b < 0) break;
      s = Math.min(s, 1 - (Z[b * N + a] - z - rise * q) / (cell * 3)); if (s <= 0) { s = 0; break; }
    }
    lit[j * N + i] = clamp(s);
  }

  // Paint.
  const C = Object.fromEntries(['low', 'mid', 'high', 'snow', 'sun', 'sea'].map(n => [n, rgb(theme[n])]));
  const line2 = theme.light ? C.low.map(v => v * .55) : C.snow; // contour lines
  const shade = C.low.map((v, c) => lerp(v, rgb(theme.settled)[c], .6)); // shadows on light themes
  const step = [5, 10, 20, 25, 50, 100, 200, 250].find(s => relief / s < 16) ?? 500;
  const px = new Uint8Array(TEX * TEX * 4);
  const bil = (A, x, y) => {
    const i = Math.min(N - 2, x | 0), j = Math.min(N - 2, y | 0), u = x - i, v = y - j, p = j * N + i;
    return (A[p] * (1 - u) + A[p + 1] * u) * (1 - v) + (A[p + N] * (1 - u) + A[p + N + 1] * u) * v;
  };
  const e = 1.2;
  for (let j = 0; j < TEX; j++) for (let i = 0; i < TEX; i++) {
    const x = i / (TEX - 1) * (N - 1), y = j / (TEX - 1) * (N - 1), h = bil(H, x, y), wet = bil(sea, x, y);
    const xa = Math.max(0, x - e), xb = Math.min(N - 1, x + e), ya = Math.max(0, y - e), yb = Math.min(N - 1, y + e);
    const dx = (bil(Z, xb, y) - bil(Z, xa, y)) / ((xb - xa) * cell), dy = (bil(Z, x, yb) - bil(Z, x, ya)) / ((yb - ya) * cell);
    const inv = 1 / Math.hypot(dx, dy, 1), slope = clamp((-dx * -.68 + -dy * -.5 + .54) * inv), sun = slope * lerp(.25, 1, bil(lit, x, y));
    const f = clamp((h - lo) / relief), up = f < .5 ? [C.low, C.mid, f * 2] : f < .85 ? [C.mid, C.high, (f - .5) / .35] : [C.high, C.snow, (f - .85) / .15];
    const grad = Math.hypot(dx, dy) / k * (SIZE / TEX); // metres of height per painted pixel
    const line = (s, w) => { const m = Math.abs(((h / s) % 1 + 1.5) % 1 - .5) * s; return clamp(w - m / Math.max(grad, s * .01)); };
    const contour = ok && wet < .5 ? Math.max(line(step, 1) * .16, line(step * 5, 1.5) * .3) : 0;
    const p = (j * TEX + i) * 4;
    for (let c = 0; c < 3; c++) {
      let q = lerp(up[0][c], up[1][c], up[2]);
      // Pale land is shaded with the theme's own colour, not grey, like a printed relief map.
      if (theme.light) q = lerp(shade[c] * (.82 + .3 * slope), lerp(q, 255, .35 * sun * sun), clamp(.12 + 1.05 * sun)); else q = q * (.4 + 1.25 * sun) + C.sun[c] * .26 * sun * sun;
      q = lerp(q, line2[c], contour);
      px[p + c] = clamp(lerp(q, C.sea[c] + 10, smooth(.35, .65, wet)), 0, 255);
    }
    px[p + 3] = 255;
  }
  const tex = new THREE.DataTexture(px, TEX, TEX, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;

  const M = 384, pos = new Float32Array(M * M * 3), uv = new Float32Array(M * M * 2), idx = new Uint32Array((M - 1) ** 2 * 6);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const p = j * M + i, u = i / (M - 1), v = j / (M - 1);
    pos.set([(u - .5) * SIZE, bil(Z, u * (N - 1), v * (N - 1)), (v - .5) * SIZE], p * 3); uv.set([u, v], p * 2);
  }
  for (let j = 0, q = 0; j < M - 1; j++) for (let i = 0; i < M - 1; i++, q += 6) { const a = j * M + i; idx.set([a, a + M, a + 1, a + 1, a + M, a + M + 1], q); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide,
    uniforms: { map: { value: tex }, haze: { value: new THREE.Color(theme.sky[1]) }, far: { value: 22 }, dim: { value: 1 }, light: { value: theme.light ? 1 : 0 } },
    vertexShader: 'varying vec2 vUv; varying float vD; void main(){ vUv=uv; vec4 m=modelViewMatrix*vec4(position,1.); vD=-m.z; gl_Position=projectionMatrix*m; }',
    fragmentShader: `uniform sampler2D map; uniform vec3 haze; uniform float far, dim, light; varying vec2 vUv; varying float vD;
      void main(){ vec2 e=abs(vUv-.5)*2.; float r=length(pow(e,vec2(3.))); float a=1.-smoothstep(.62,.99,pow(r,1./3.));
        vec3 c=texture2D(map,vUv).rgb; c*=light>.5?mix(1.,min(dim,1.),.7):dim; c=mix(c,haze,smoothstep(far*.45,far*1.25,vD)*.75); gl_FragColor=vec4(c*a,a); }`,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const toModel = (lon, lat) => {
    const u = (mercX(lon) - fr.x) / fr.size, v = (mercY(lat) - fr.y) / fr.size, on = u >= 0 && u <= 1 && v >= 0 && v <= 1;
    return { x: (u - .5) * SIZE, z: (v - .5) * SIZE, y: on ? bil(Z, u * (N - 1), v * (N - 1)) : 0, on };
  };
  return { mesh: new THREE.Mesh(geo, mat), toModel, ok, frame: fr, exaggeration, top: (hi - base) * k };
}
