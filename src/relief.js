// The heavy sums behind each landscape: heights, sea, shadows, colours and mesh. No page, no 3D
// library and no network in here, so it can run on a background thread (see relief-worker.js).
import { unzlibSync } from '../vendor/fflate.min.js';
import land from '../data/land.js';
import { clamp, lerp, smooth, mercX, mercY } from './geo.js';

const N = 512, TEX = 1280;
export const SIZE = 10; // the model is 10 x 10 units, whatever it covers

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

const decoded = new Map();
function decode({ url, bytes }) {
  if (!decoded.has(url)) { if (decoded.size > 60) decoded.delete(decoded.keys().next().value); decoded.set(url, decodePng(bytes)); }
  return decoded.get(url);
}

/** grid = { n, span, X0, Y0, Y1, W } from tileGrid(), tiles = [{url, bytes} or null] in the same order. */
function heights(fr, { n, span, X0, Y0, Y1, W }, files) {
  const tiles = files.map(f => { try { return f && decode(f); } catch { return null; } }), missing = tiles.filter(t => !t).length, H = new Float32Array(N * N);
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
  const c = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: 128, height: 128 }) : new OffscreenCanvas(128, 128);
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
  // The data ripples by a metre or so beside the shore, which would paint stripes of land in the water.
  // So let the sea run up to 16 cells over ground under 1 m, then fill gaps up to 8 cells wide if they're under 2 m.
  let edge = []; for (let k = 0; k < sea.length; k++) if (sea[k]) edge.push(k);
  for (let step = 0; step < 16 && edge.length; step++) {
    const more = [];
    for (const k of edge) { const i = k % N; for (const m of [i ? k - 1 : -1, i < N - 1 ? k + 1 : -1, k - N, k + N]) if (m >= 0 && m < N * N && !sea[m] && H[m] < 1) { sea[m] = 1; more.push(m); } }
    edge = more;
  }
  const wide = spread(sea, 4, 1), full = spread(wide, 4, 0);
  for (let k = 0; k < sea.length; k++) if (full[k] && H[k] < 2) sea[k] = 1;
  return sea;
}
/** Grows (v = 1) or shrinks (v = 0) a mask by r cells: a cell becomes v if any cell within r is v. */
export function spread(A, r, v, n = N) {
  let from = A;
  for (const [step, other] of [[1, n], [n, 1]]) {
    const to = new Uint8Array(n * n).fill(1 - v);
    for (let a = 0; a < n; a++) for (let b = 0, last = -1e9, next = 0; b < n; b++) {
      while (next < n && next <= b + r) { if (from[a * other + next * step] === v) last = next; next++; }
      if (last >= b - r) to[a * other + b * step] = v;
    }
    from = to;
  }
  return from;
}
/** Softens a mask, so a shoreline is a line and not a staircase. */
function soften(A) {
  let from = Float32Array.from(A);
  for (let pass = 0; pass < 2; pass++) for (const s of [1, N]) {
    const to = new Float32Array(N * N);
    for (let k = 0; k < N * N; k++) { const c = s === 1 ? k % N : k / N | 0; to[k] = (from[c ? k - s : k] + 2 * from[k] + from[c < N - 1 ? k + s : k]) / 4; }
    from = to;
  }
  return from;
}

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

/** Reads the height at any point between grid cells. */
export const bil = (A, x, y) => {
  const i = Math.min(N - 2, x | 0), j = Math.min(N - 2, y | 0), u = x - i, v = y - j, p = j * N + i;
  return (A[p] * (1 - u) + A[p + 1] * u) * (1 - v) + (A[p + N] * (1 - u) + A[p + N + 1] * u) * v;
};
export const CELLS = N, PIXELS = TEX;

export function relief({ fr, grid, tiles, theme }) {
  const { H, ok } = heights(fr, grid, tiles);
  const sea = findSea(H, fr);
  for (let k = 0; k < H.length; k++) if (sea[k]) H[k] = 0;
  const water = soften(sea), sorted = Float32Array.from(H).sort(), lo = sorted[Math.floor(N * N * .02)], hi = sorted[Math.floor(N * N * .98)];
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
  const e = 1.2;
  for (let j = 0; j < TEX; j++) for (let i = 0; i < TEX; i++) {
    const x = i / (TEX - 1) * (N - 1), y = j / (TEX - 1) * (N - 1), h = bil(H, x, y), wet = bil(water, x, y);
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
  const M = 384, pos = new Float32Array(M * M * 3), uv = new Float32Array(M * M * 2), idx = new Uint32Array((M - 1) ** 2 * 6);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const p = j * M + i, u = i / (M - 1), v = j / (M - 1);
    pos.set([(u - .5) * SIZE, bil(Z, u * (N - 1), v * (N - 1)), (v - .5) * SIZE], p * 3); uv.set([u, v], p * 2);
  }
  for (let j = 0, q = 0; j < M - 1; j++) for (let i = 0; i < M - 1; i++, q += 6) { const a = j * M + i; idx.set([a, a + M, a + 1, a + 1, a + M, a + M + 1], q); }
  return { px, Z, pos, uv, idx, ok, exaggeration, top: (hi - base) * k };
}

/** The flat world map that wraps the globe, upside down because that's how the graphics card wants it. */
export function worldMap(theme, w = 4096) {
  const h = w / 2, c = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : new OffscreenCanvas(w, h);
  const g = c.getContext('2d'), X = lon => (lon + 180) / 360 * w, Y = lat => (90 + lat) / 180 * h;
  g.fillStyle = theme.sea; g.fillRect(0, 0, w, h);
  g.beginPath();
  for (const r of land) { for (let i = 0; i < r.length; i += 2) i ? g.lineTo(X(r[i]), Y(r[i + 1])) : g.moveTo(X(r[0]), Y(r[1])); g.closePath(); }
  // Echo lines around the coast, like depth contours on a nautical chart.
  g.lineJoin = 'round'; g.strokeStyle = theme.settled;
  for (const [lw, a] of [[34, .05], [22, .07], [11, .12]]) { g.globalAlpha = a; g.lineWidth = lw; g.stroke(); }
  g.globalAlpha = 1; g.fillStyle = theme.mid; g.fill('evenodd');
  g.globalAlpha = .75; g.lineWidth = 1.6; g.stroke();
  return new Uint8Array(g.getImageData(0, 0, w, h).data.buffer);
}
