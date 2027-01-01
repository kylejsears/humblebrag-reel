// Draws thousands of route pieces as glowing lines that appear at the right moment.
import * as THREE from '../vendor/three.min.js';
import { clamp, metres } from './geo.js';

const vert = `
attribute vec3 a, b; attribute vec3 info; // info = time start, time end, 1 if race
uniform vec2 res; uniform float width, cap; varying float vT, vSide, vRace;
void main(){
  vec4 A=projectionMatrix*modelViewMatrix*vec4(a,1.), B=projectionMatrix*modelViewMatrix*vec4(b,1.);
  vec2 d=(B.xy/B.w-A.xy/A.w)*res; float l=length(d); d=l>1e-4?d/l:vec2(1.,0.);
  vec2 n=vec2(-d.y,d.x); vec4 P=position.x<.5?A:B; float w=width*(1.+vec3(info).z*.7);
  P.xy+=(n*position.y+d*(position.x*2.-1.)*cap)*w/res*P.w; P.z-=.0012*P.w;
  if(A.w<.05||B.w<.05) P=vec4(2.,2.,2.,1.);
  gl_Position=P; vT=mix(info.x,info.y,position.x); vSide=position.y; vRace=info.z;
}`;
const frag = `
uniform float now, glow, heat, alpha, quiet, light; uniform vec3 fresh, settled, race; varying float vT, vSide, vRace;
void main(){
  if(vT>now) discard; float age=now-vT;
  float hot=max(exp(-age*2.6),heat); vec3 c=mix(settled,fresh,clamp(hot*1.5,0.,1.)); c=mix(c,race,vRace);
  c=mix(c,vec3(1.),exp(-age*16.)*.85*(1.-light));
  float s=abs(vSide), al=glow>.5?pow(1.-s,2.2)*(.10+.42*max(hot,vRace*.7)):(1.-smoothstep(.55,1.,s))*mix(.5,1.,max(clamp(hot*2.,0.,1.),vRace));
  al*=alpha*mix(1.,mix(quiet,1.,clamp(hot,0.,1.)),1.-vRace); 
  // Light can't glow on a pale page, so there the wide layer is a white edge, as on a printed map.
  if(light>.5&&glow>.5){ gl_FragColor=vec4(vec3(1.),1.)*min(al*1.3,.7); return; }
  gl_FragColor=vec4(c*al, glow>.5?al*.25:al);
}`;

/**
 * items: [{track, t0, t1, race}]. Each route is drawn at a steady speed from t0 to t1, or give times, one for each point.
 * joined, if given, says for each point whether a line may be drawn to it from the one before.
 */
export function buildRibbons(items, terrain, theme) {
  const A = [], B = [], I = [];
  for (const it of items) {
    const cum = [0]; for (let i = 1; i < it.track.length; i++) cum.push(cum[i - 1] + metres(it.track[i - 1], it.track[i]));
    const total = cum.at(-1) || 1, typical = total / it.track.length;
    let prev = null;
    it.track.forEach((p, i) => {
      const m = terrain.toModel(p[0], p[1]), t = it.times ? it.times[i] : it.t0 + (it.t1 - it.t0) * cum[i] / total;
      // Skip long straight jumps: they're GPS dropouts or a privacy circle, not somewhere you ran.
      if (prev && prev.m.on && m.on && it.joined?.[i] !== false && cum[i] - cum[i - 1] < Math.max(400, typical * 6)) {
        A.push(prev.m.x, prev.m.y + .02, prev.m.z); B.push(m.x, m.y + .02, m.z); I.push(prev.t, t, it.race ? 1 : 0);
      }
      prev = { m, t };
    });
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [n, d] of [['a', A], ['b', B], ['info', I]]) geo.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(d), 3));
  geo.instanceCount = A.length / 3;
  // Busy years get finer, fainter lines so the mountains stay visible.
  const thinner = clamp(Math.sqrt(45 / items.length), .42, 1);
  const shared = { light: { value: theme.light ? 1 : 0 }, quiet: { value: thinner }, now: { value: 0 }, heat: { value: 0 }, res: { value: new THREE.Vector2(1080, 1920) }, fresh: { value: new THREE.Color(theme.fresh) }, settled: { value: new THREE.Color(theme.settled) }, race: { value: new THREE.Color(theme.race) } };
  const group = new THREE.Group();
  const layer = (width, glow, alpha, depthTest, order) => {
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, depthTest, side: THREE.DoubleSide,
      uniforms: { ...shared, width: { value: width * (items.length > 1 ? .45 + .55 * thinner : 1.25) }, cap: { value: glow ? 0 : .35 }, glow: { value: glow }, alpha: { value: alpha } },
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: glow && !theme.light ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
    }));
    m.userData.alpha = alpha; m.frustumCulled = false; m.renderOrder = order; group.add(m);
  };
  layer(theme.light ? 14 : 26, 1, 1, true, 1);
  layer(3.4, 0, .16, false, 2); // faint: parts of the route hidden behind a mountain
  layer(theme.light ? 4.8 : 3.8, 0, 1, true, 3);
  return { group, uniforms: shared };
}
