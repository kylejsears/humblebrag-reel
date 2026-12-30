// Real mountains. Downloads open elevation tiles for one square of the world and turns them
// into a 3D model with sunlight, shadows and contour lines painted on (the sums are in relief.js).
import * as THREE from '../vendor/three.min.js';
import { EARTH, clamp, mercX, mercY, latOf } from './geo.js';
import { SIZE, CELLS, PIXELS, bil } from './relief.js';
import { makeRelief } from './workshop.js';

// Free public dataset, no key needed: https://registry.opendata.aws/terrain-tiles/
const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

// Downloads happen here on the page, never on a background thread, so the privacy lock in index.html covers them.
const cache = new Map();
function tile(z, x, y) {
  const url = TILE_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  if (!cache.has(url)) cache.set(url, (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout?.(15000) });
        if (r.ok) return { url, bytes: new Uint8Array(await r.arrayBuffer()) };
      } catch { /* try again */ }
      await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
    }
    cache.delete(url); return null;
  })());
  return cache.get(url);
}

/** Picks the square of the world to show for a set of tracks. */
export function frameFor(tracks, { pad, min, max, trim = 0 }) {
  const xs = [], ys = [];
  for (const t of tracks) for (const [lo, la] of t) { xs.push(mercX(lo)); ys.push(mercY(la)); }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const q = (a, f) => a[Math.round((a.length - 1) * f)];
  const x0 = q(xs, trim), x1 = q(xs, 1 - trim), y0 = q(ys, trim), y1 = q(ys, 1 - trim);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, perMetre = 1 / (EARTH * Math.cos(latOf(cy) * Math.PI / 180));
  const want = clamp(Math.max(x1 - x0, y1 - y0) * pad, min * perMetre, max * perMetre);
  // Snap to a grid, so tiny differences between two builds still reuse the same landscape.
  const size = 2 ** (Math.ceil(Math.log2(want) * 12 - .02) / 12), g = size / 40, X = Math.round(cx / g) * g, Y = Math.round(cy / g) * g;
  return { x: X - size / 2, y: Y - size / 2, size, metres: size / perMetre };
}

/** Which map tiles cover a square, in reading order. */
async function download(fr) {
  const z = clamp(Math.ceil(Math.log2(700 / 256 / fr.size)), 0, 13), n = 2 ** z, span = fr.size * n;
  const X0 = Math.floor(fr.x * n), X1 = Math.floor(fr.x * n + span), Y0 = Math.floor(fr.y * n), Y1 = Math.floor(fr.y * n + span), jobs = [];
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) jobs.push(y < 0 || y >= n ? null : tile(z, ((x % n) + n) % n, y));
  return { grid: { n, span, X0, Y0, Y1, W: X1 - X0 + 1 }, tiles: await Promise.all(jobs) };
}

export async function buildTerrain(fr, theme) {
  const paints = Object.fromEntries(['low', 'mid', 'high', 'snow', 'sun', 'sea', 'settled', 'light'].map(k => [k, theme[k]])), got = await download(fr);
  const { px, Z, pos, uv, idx, ok, exaggeration, top } = await makeRelief(JSON.stringify([fr.x, fr.y, fr.size, paints, got.tiles.map(t => !!t)]), { fr, theme: paints, ...got });
  const tex = new THREE.DataTexture(px, PIXELS, PIXELS, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;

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
    return { x: (u - .5) * SIZE, z: (v - .5) * SIZE, y: on ? bil(Z, u * (CELLS - 1), v * (CELLS - 1)) : 0, on };
  };
  return { mesh: new THREE.Mesh(geo, mat), toModel, ok, frame: fr, exaggeration, top };
}
