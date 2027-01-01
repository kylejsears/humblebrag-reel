// The race floor, for hybrid fitness races (HYROX and the like). They happen indoors, so there is no
// route to draw. Instead: a hall with a running loop, eight stations, and athletes working at each one.
// Everything is posed from the time alone, so the preview and the saved video match.
import * as THREE from '../vendor/three.min.js';
import { clamp, lerp, easeInOut } from './geo.js';

/** The HYROX stations, in race order. -1 writes the name on the left of the mat, where it clears the athlete in front. Only a format we're sure of gets names; other floors go unlabelled. */
export const FLOORS = {
  hyrox: { labels: true, note: '8 runs   8 stations', stations: [['SkiErg', 'ski'], ['Sled push', 'push', -1], ['Sled pull', 'pull'], ['Burpee broad jumps', 'burpee'], ['Row', 'row'], ['Farmers carry', 'carry'], ['Sandbag lunges', 'lunge', -1], ['Wall balls', 'wallball']] },
  hybrid: { labels: false, note: '', stations: ['ski', 'push', 'box', 'row', 'carry', 'bike', 'lunge', 'wallball'].map(k => ['', k]) },
};

// ---- Poses ----
// Side-on, in metres, facing +x: [x, y] for hip, shoulder, two hands, two feet. Knees and elbows are worked out.
const TAU = Math.PI * 2, wave = q => (1 - Math.cos(q * TAU)) / 2, mix = (a, b, k) => a.map((v, i) => Array.isArray(v) ? mix(v, b[i], k) : lerp(v, b[i], k));
const stride = (q, reach, lift, x = 0) => [0, .5].map(o => { const a = (q + o) * TAU; return [x + Math.cos(a) * reach, .05 + Math.max(0, -Math.sin(a)) * lift]; });
const stand = [[0, .92], [.04, 1.44], [[.16, .92], [.16, .92]], [[.02, .05], [-.02, .05]]], crouch = [[-.12, .45], [.3, .78], [[.45, .05], [.45, .05]], [[0, .05], [0, .05]]];
const floor = [[-.4, .2], [.12, .24], [[.2, .05], [.2, .05]], [[-1.25, .06], [-1.25, .06]]], leap = [[.1, 1.15], [.3, 1.64], [[.6, 2.05], [.6, 2.05]], [[-.12, .4], [-.2, .36]]];
const keys = (q, list) => { for (let i = 1; i < list.length; i++) if (q <= list[i][0]) { const [a, p] = list[i - 1], [b, r] = list[i]; return mix(p, r, easeInOut((q - a) / (b - a))); } return list.at(-1)[1]; };

/** move(s): s = seconds. Returns { at: how far along the lane, pose, things: [shape, ...] }. Shapes are ['box'|'ball'|'bar', ...]. */
export const MOVES = {
  run(s) { const q = s * 2.6, f = stride(q, .44, .4); return { at: 0, pose: [[0, .92 + .04 * Math.abs(Math.sin(q * TAU))], [.12, 1.43], stride(q + .5, .28, .12, .16).map(([x, y]) => [x, y + 1.02]), f], things: [] }; },
  ski(s) {
    const w = wave(s * 1.1), hand = mix([.5, 2], [.1, .86], w);
    return { at: -.2, pose: [[-.18 * w, .92 - .12 * w], [lerp(.08, .3, w), lerp(1.44, 1.24, w)], [hand, hand], stand[3]],
      things: [['box', [.85, 1.12, 0], [.14, 2.2, .3], 'kit'], ['box', [.8, 2.2, 0], [.34, .36, .5], 'kit'], ['box', [.45, .04, 0], [1.3, .08, .6], 'kit'], ['bar', [.7, 2.14, .17], [...hand, .2], .012, 'kit'], ['bar', [.7, 2.14, -.17], [...hand, -.2], .012, 'kit']] };
  },
  push(s) {
    const at = -1.1 + Math.min(1.5, s * .42);
    return { at, pose: [[-.62, .74], [-.14, .98], [[.36, 1], [.36, 1]], stride(s * 1.7, .34, .2, -.98)],
      things: [['box', [.8, .1, 0], [1.1, .16, .7], 'kit'], ['bar', [.4, .1, .24], [.4, 1.15, .24], .035, 'kit'], ['bar', [.4, .1, -.24], [.4, 1.15, -.24], .035, 'kit'], ['box', [.92, .36, 0], [.42, .36, .5], 'load']] };
  },
  pull(s) {
    const near = 1.9 - Math.min(1.1, s * .3), q = s * 1.3 % 1, hand = o => { const k = wave((q + o) / 2 + (s * 1.3 % 2 >= 1 ? .5 : 0)); return [lerp(.62, .1, k), 1.02]; };
    return { at: -.95, pose: [[-.24, .74], [-.36, 1.25], [hand(0), hand(1)], [[.2, .05], [-.12, .05]]],
      things: [['bar', [.1, 1.02, 0], [near - .5, .3, 0], .022, 'load'], ['box', [near, .1, 0], [1, .16, .7], 'kit'], ['box', [near, .36, 0], [.42, .36, .5], 'load']] };
  },
  burpee(s) {
    const c = s / 1.35, n = Math.floor(c), q = c - n, jump = clamp((q - .62) / .26);
    return { at: -1.1 + .75 * ((n % 3) + jump), pose: keys(q, [[0, crouch], [.16, floor], [.3, floor], [.48, crouch], [.62, stand], [.75, leap], [.88, mix(stand, crouch, .4)], [1, crouch]]), things: [] };
  },
  row(s) {
    const w = wave(s * .95), hand = mix([.55, .74], [-.42, .78], w), hip = [lerp(-.12, -.5, w), .42];
    return { at: 0, pose: [hip, [hip[0] + lerp(.26, -.16, w), lerp(.86, .92, w)], [hand, hand], [[.36, .3], [.36, .3]]],
      things: [['box', [-.05, .26, 0], [1.9, .07, .12], 'kit'], ['box', [hip[0], .33, 0], [.24, .06, .26], 'kit'], ['box', [.95, .42, 0], [.3, .62, .36], 'kit'], ['box', [-.95, .13, 0], [.06, .26, .4], 'kit'], ['bar', [.85, .72, 0], [...hand, 0], .012, 'kit'], ['bar', [...hand, -.26], [...hand, .26], .025, 'load']] };
  },
  carry(s) {
    const hands = [[.04, .84], [.04, .84]];
    return { at: -1.1 + Math.min(2.1, s * .6), pose: [[0, .92], [.05, 1.44], hands, stride(s * 1.5, .3, .16)], wide: .32, things: [-1, 1].flatMap(z => [['ball', [.04, .58, z * .32], .15, 'load'], ['bar', [.04, .66, z * .32], [.04, .82, z * .32], .04, 'load']]) };
  },
  lunge(s) {
    const q = s * .5, dip = Math.abs(Math.cos(q * TAU)) ** 1.5, hip = [0, .92 - .36 * dip], up = [.03, hip[1] + .52];
    return { at: -1.1 + Math.min(2, s * .5), pose: [hip, up, [[.2, up[1] + .06], [.2, up[1] + .06]], stride(q, .5, .16)], things: [['bar', [-.1, up[1] + .1, -.42], [-.1, up[1] + .1, .42], .13, 'load']] };
  },
  wallball(s) {
    const q = s * .85 % 1, down = q < .42 ? wave(q / .42) : 0, fly = q < .42 ? 0 : (q - .42) / .58, body = mix(stand, [[-.24, .46], [.12, .94], [[0, 0], [0, 0]], stand[3]], down);
    const ball = fly ? [lerp(.3, .3, fly) + .32 * Math.sin(fly * Math.PI), 1.62 + 1.2 * Math.sin(fly * Math.PI)] : [.3, body[1][1] + lerp(.18, -.04, down)], hand = fly ? [.34, lerp(1.95, 1.6, clamp(Math.abs(fly - .5) * 2))] : [ball[0] - .04, ball[1]];
    return { at: -.2, pose: [body[0], body[1], [hand, hand], stand[3]], things: [['bar', [1, 0, 0], [1, 3.1, 0], .05, 'kit'], ['box', [.9, 2.85, 0], [.07, .62, .62], 'kit'], ['ball', [...ball, 0], .19, 'load']] };
  },
  box(s) {
    const q = s * .75 % 1, on = [[.72, 1.5], [.76, 2.02], [[.86, 1.5], [.86, 1.5]], [[.74, .65], [.7, .65]]], low = [[-.18, .62], [.14, 1.06], [[-.3, .9], [-.3, .9]], stand[3]], mid = [[.35, 1.4], [.5, 1.9], [[.85, 1.9], [.85, 1.9]], [[.36, .85], [.3, .85]]];
    return { at: -.45, pose: keys(q, [[0, stand], [.18, low], [.34, mid], [.46, on], [.66, on], [.82, mix(stand, on, .45)], [1, stand]]), things: [['box', [.78, .3, 0], [.62, .6, .7], 'load']] };
  },
  bike(s) {
    const q = s * 1.3, foot = o => [.14 + .17 * Math.cos((q + o) * -TAU), .42 + .17 * Math.sin((q + o) * -TAU)], k = Math.sin(q * TAU) * .16;
    return { at: 0, pose: [[-.24, .98], [.04, 1.44], [[.5 + k, 1.22], [.5 - k, 1.22]], [foot(0), foot(.5)]],
      things: [['box', [.1, .06, 0], [1.5, .1, .5], 'kit'], ['bar', [-.24, .1, 0], [-.24, .88, 0], .05, 'kit'], ['box', [-.26, .9, 0], [.3, .07, .24], 'kit'], ['bar', [.72, .56, -.09], [.72, .56, .09], .46, 'kit'], ['bar', [.4, .5, .2], [.5 + k, 1.25, .2], .03, 'load'], ['bar', [.4, .5, -.2], [.5 - k, 1.25, -.2], .03, 'load']] };
  },
};

/** The joint between a and b, for two bones of length l. side says which way it bends. */
export function joint(a, b, l, side) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1e-6, h = Math.sqrt(Math.max(0, l * l - d * d / 4)) * side;
  return [(a[0] + b[0]) / 2 - dy / d * h, (a[1] + b[1]) / 2 + dx / d * h];
}

// ---- The floor plan ----
// A rounded loop around two columns of four. Up the left, back down the right, finishing nearest the camera.
const HX = 6.3, HZ = 8, BEND = 2.6, COL = 2.75, ROW = 3.3, SIZE = 1.3;
const spots = Array.from({ length: 8 }, (_, i) => [i < 4 ? -COL : COL, (i < 4 ? 1.5 - i : i - 5.5) * ROW]);
const EDGE = { x: 2 * (HX - BEND), z: 2 * (HZ - BEND), arc: BEND * Math.PI / 2 }, LAP = 2 * EDGE.x + 2 * EDGE.z + 4 * EDGE.arc;
/** Where you are after d metres, starting front and centre and heading left: [x, z, heading]. */
export function onLoop(d, out = 0) {
  d = ((d + EDGE.x / 2) % LAP + LAP) % LAP;
  for (let k = 0; ; k = (k + 1) % 4) {
    const len = k % 2 ? EDGE.z : EDGE.x, turn = -k * Math.PI / 2, c = Math.cos(turn), s = Math.sin(turn); // each side, in its own frame, runs toward -x along its outer edge
    const w = k % 2 ? HZ : HX, h = k % 2 ? HX : HZ, world = (x, z, a) => [x * c + z * s, -x * s + z * c, a + turn];
    if (d < len) return world(w - BEND - d, h + out, Math.PI);
    d -= len;
    if (d < EDGE.arc) { const a = d / BEND; return world(-(w - BEND) - Math.sin(a) * (BEND + out), h - BEND + Math.cos(a) * (BEND + out), Math.PI - a); }
    d -= EDGE.arc;
  }
}
const passes = spots.map(([x, z]) => { let best = 0, low = Infinity; for (let d = 0; d < LAP; d += .1) { const p = onLoop(d), e = Math.abs(p[1] - z) + (Math.sign(p[0]) === Math.sign(x) && Math.abs(p[0]) > HX - .5 ? 0 : 99); if (e < low) { low = e; best = d; } } return best; });
/** When each station lights up, in seconds from the start of a shot of this length. */
export const lightsAt = len => passes.map((_, i) => .2 + (len - .95) * i / 7);
/** How far round the loop the leader is. */
export function leaderAt(s, len) {
  const at = [0, ...lightsAt(len), len], d = [passes[0] - 5, ...passes, LAP]; let i = 1; while (i < at.length - 1 && s > at[i]) i++;
  return lerp(d[i - 1], d[i], clamp((s - at[i - 1]) / (at[i] - at[i - 1])));
}

const hash = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

export function buildArena(T) {
  const scene = new THREE.Scene(), hue = (a, b = a, k = 0) => new THREE.Color(a).lerp(new THREE.Color(b), k), light = !!T.light;
  scene.add(new THREE.HemisphereLight('#ffffff', light ? '#b8b8b8' : '#59636c', light ? 2.3 : 1.8)); const sun = new THREE.DirectionalLight('#ffffff', light ? 1.3 : 2); sun.position.set(-5, 12, 7); scene.add(sun);
  const C = { idle: hue(T.settled, T.mid, light ? .2 : .5), lit: hue(T.fresh), done: hue(T.paper), lead: hue(T.race), kit: hue(light ? T.settled : T.high, T.low, light ? 0 : .35), load: hue(light ? T.paper : T.snow, T.mid, light ? .15 : .35), crowd: hue(T.mid, light ? T.settled : T.low, .35), board: hue(T.low, T.mid, light ? 0 : .5) };

  // The floor is one painted picture that fades out into the dark at its edges.
  const px = 2048, span = 36, c = document.createElement('canvas'), g = c.getContext('2d'), k = px / span; c.width = c.height = px;
  g.translate(px / 2, px / 2); g.scale(k, k);
  const css = (a, b, m) => `#${hue(a, b, m).getHexString()}`, ring = out => { g.beginPath(); for (let d = 0; d <= LAP; d += .25) { const [x, z] = onLoop(d, out); g.lineTo(x, z); } g.closePath(); };
  g.fillStyle = light ? T.high : css(T.low, T.mid, .22); g.fillRect(-span, -span, span * 2, span * 2);
  ring(0); g.lineWidth = 2.5; g.strokeStyle = light ? css(T.mid, T.low, .15) : css(T.mid, T.high, .08); g.stroke(); g.strokeStyle = T.settled;
  for (const o of [-1.25, 1.25]) { ring(o); g.lineWidth = .1; g.stroke(); } g.globalAlpha = .4; g.setLineDash([.7, .7]); ring(0); g.lineWidth = .06; g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  for (const [x, z] of spots) { g.fillStyle = light ? css(T.high, T.mid, .55) : css(T.low, T.ink, .45); g.beginPath(); g.roundRect(x - 2.45, z - 1.42, 4.9, 2.84, .18); g.fill(); }
  for (let i = 0; i < 2; i++) for (let j = 0; j < 8; j++) { g.fillStyle = (i + j) % 2 ? T.ink : T.paper; g.fillRect(i * .31, HZ - 1.24 + j * .31, .31, .31); } // the finish line
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-in'; const fade = g.createRadialGradient(px / 2, px / 2, px * .3, px / 2, px / 2, px * .5); fade.addColorStop(0, '#000'); fade.addColorStop(1, '#0000'); g.fillStyle = fade; g.fillRect(0, 0, px, px);
  const map = new THREE.CanvasTexture(c); map.anisotropy = 8; map.colorSpace = THREE.NoColorSpace;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(span, span).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false })); scene.add(ground);

  // Three brushes. Each frame clears them and paints every athlete and object again.
  const N = 2600, brush = (geo, mat = new THREE.MeshLambertMaterial()) => { const m = new THREE.InstancedMesh(geo, mat, N); m.frustumCulled = false; m.setColorAt(0, C.lit); scene.add(m); return m; };
  const shade = brush(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: light ? .16 : .4, depthWrite: false })), glow = brush(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  shade.renderOrder = 2; glow.renderOrder = 1;
  const bars = brush(new THREE.CylinderGeometry(1, 1, 1, 10)), balls = brush(new THREE.SphereGeometry(1, 14, 10)), boxes = brush(new THREE.BoxGeometry(1, 1, 1)), all = [shade, glow, bars, balls, boxes];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), dir = new THREE.Vector3(), size = new THREE.Vector3(), black = new THREE.Color(0);
  const put = (m, color) => { if (m.count >= N) return; m.setMatrixAt(m.count, M); m.setColorAt(m.count++, color); };
  const ball = (p, r, color) => { M.makeScale(r, r, r).setPosition(...p); put(balls, color); };
  const bar = (a, b, r, color) => { dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = dir.length() || 1e-4; Q.setFromUnitVectors(UP, dir.divideScalar(l)); M.compose(pos.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), Q, size.set(r, l, r)); put(bars, color); };
  const slab = (m, p, s, turn, color) => { Q.setFromAxisAngle(UP, turn); M.compose(pos.set(...p), Q, size.set(...s)); put(m, color); };

  /** One athlete (and what they're holding) at x, z, facing turn. */
  function athlete(x, z, turn, { at, pose: [hip, neck, hands, feet], wide = .2, things }, color, S = SIZE, props = C) {
    const cs = Math.cos(turn) * S, sn = Math.sin(turn) * S, P = ([a, b], w = 0) => [x + (a + at) * cs + w * sn, b * S, z - (a + at) * sn + w * cs], R = r => r * S;
    M.makeScale(R(.42), 1, R(.3)).setPosition(...P([hip[0], 0]).map((v, i) => i === 1 ? .02 : v)); put(shade, black);
    const lean = Math.hypot(neck[0] - hip[0], neck[1] - hip[1]) || 1, on = d => [neck[0] + (neck[0] - hip[0]) / lean * d, neck[1] + (neck[1] - hip[1]) / lean * d];
    bar(P(hip), P(neck), R(.15), color); ball(P(neck), R(.17), color); ball(P(hip), R(.155), color); ball(P(on(.33)), R(.145), color);
    [-1, 1].forEach((side, i) => {
      const limb = (a, b, l, bend, w0, w1, r) => { const j = joint(a, b, l, bend), A = P(a, side * w0), J = P(j, side * (w0 + w1) / 2), B = P(b, side * w1); bar(A, J, R(r), color); bar(J, B, R(r * .85), color); ball(J, R(r), color); ball(B, R(r), color); };
      limb(neck, hands[i], .31, -1, .2, wide, .062); limb(hip, feet[i], .47, 1, .1, .12, .082);
    });
    for (const [shape, p, q, r, col] of things) {
      if (shape === 'box') slab(boxes, P(p, p[2]), q.map(R), turn, props[r]); else if (shape === 'ball') ball(P(p, p[2]), R(q), props[r]); else bar(P(p, p[2]), P(q, q[2]), R(r), props[col]);
    }
  }

  /** s = seconds into a shot of length len. Returns each station's name, where to write it, and how lit it is (0 to 1). */
  function pose(kind, s, len) {
    for (const m of all) m.count = 0;
    const lights = lightsAt(len), lead = leaderAt(s, len), col = new THREE.Color();
    for (let d = passes[0] - 5; d < lead; d += .3) { const a = onLoop(d), e = Math.min(.32, lead - d); slab(glow, [a[0], .03, a[1]], [e, 1, .34], a[2], C.lit); }
    const [lx, lz, la] = onLoop(lead); athlete(lx, lz, la, MOVES.run(s), C.lead, 1.55);
    for (let i = 0; i < 17; i++) { const d = i / 17 * LAP + hash(i) * 2 + s * (2.6 + hash(i + 40)), gap = Math.abs(((d - lead) % LAP + LAP * 1.5) % LAP - LAP / 2); if (gap < 1.6) continue; const p = onLoop(d, (i % 2 ? .72 : -.72)); athlete(p[0], p[1], p[2], MOVES.run(s * .8 + hash(i + 9)), C.idle, 1.15); }
    const out = FLOORS[kind].stations.map(([name, move, side = 1], i) => {
      const [x, z] = spots[i], on = clamp((s - lights[i]) / .12), hot = on * Math.exp(-Math.max(0, s - lights[i] - .3) * 2.2);
      if (on > 0) { col.copy(C.lit); for (const [w, h, dx, dz] of [[4.9, .1, 0, 1.4], [4.9, .1, 0, -1.4], [.1, 2.84, 2.42, 0], [.1, 2.84, -2.42, 0]]) slab(glow, [x + dx * on, .035, z + dz * on], [w * on, 1, h * on], 0, col); }
      col.copy(C.idle).lerp(C.done, on).lerp(C.lit, hot); athlete(x, z, 0, MOVES[move](s + .2 + hash(i) * .3), col.clone());
      return { name, on, side, p: new THREE.Vector3(x + side * 2.3, 0, z + 1) };
    });
    // Barriers and a crowd, along the back and both sides.
    for (let i = 0; i < 10; i++) slab(boxes, [-9.9 + i * 2.2, .5, -HZ - 2], [2.1, 1, .1], 0, C.board);
    for (let i = 0; i < 78; i++) {
      const row = i % 3, x = -11 + (i / 78) * 22 + hash(i) * .3, z = -HZ - 2.8 - row * .9, hop = Math.max(0, Math.sin(s * 9 + hash(i + 7) * 6)) * .16 * (hash(i + 3) > .5), y = row * .35 + hop, tall = 1.35 + hash(i + 21) * .3;
      bar([x, y, z], [x, y + tall, z], .26, C.crowd); ball([x, y + tall + .32, z], .21, C.crowd);
      if (hash(i + 5) > .62) for (const w of [-1, 1]) bar([x + w * .24, y + tall - .1, z], [x + w * .34, y + tall + .75, z], .075, C.crowd);
    }
    for (const m of all) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    return out;
  }
  return { scene, pose };
}
