// The opening shot: a dark Earth, drawn from open coastline data.
import * as THREE from '../vendor/three.min.js';
import land from '../data/land.js';
import towns from '../data/places.js';
import { makeWorld } from './workshop.js';

// The coast and the towns are the same for every film, so work them out once.
let shapes = null;
function outline() {
  if (shapes) return shapes; const line = [], dots = [], size = [];
  for (const r of land) for (let i = 2; i < r.length; i += 2) if (Math.abs(r[i] - r[i - 2]) < 20) line.push(...xyz(r[i - 2], r[i - 1], 1.0008), ...xyz(r[i], r[i + 1], 1.0008));
  for (const [, la, lo, rank] of towns) if (rank < 8) { dots.push(...xyz(lo, la, 1.001)); size.push(9 - rank); }
  return shapes = { line: new Float32Array(line), dots: new Float32Array(dots), size: new Float32Array(size) };
}

export async function buildGlobe(theme) {
  const tex = new THREE.DataTexture(await makeWorld(theme), 4096, 2048, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, rim: { value: new THREE.Color(theme.sun) } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN,vP; void main(){ vUv=uv; vN=normalize(normalMatrix*normal); vec4 m=modelViewMatrix*vec4(position,1.); vP=m.xyz; gl_Position=projectionMatrix*m; }',
    fragmentShader: `uniform sampler2D map; uniform vec3 rim; varying vec2 vUv; varying vec3 vN,vP;
      void main(){ vec3 V=normalize(-vP); float f=1.-max(dot(vN,V),0.); float l=.5+.75*max(dot(vN,normalize(vec3(-.6,.7,.6))),0.);
      gl_FragColor=vec4(texture2D(map,vUv).rgb*l+rim*pow(f,3.5)*.75*l,1.); }`,
  }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.16, 96, 64), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, uniforms: { rim: { value: new THREE.Color(theme.sun) } },
    vertexShader: 'varying vec3 vN,vP; void main(){ vN=normalize(normalMatrix*normal); vec4 m=modelViewMatrix*vec4(position,1.); vP=m.xyz; gl_Position=projectionMatrix*m; }',
    fragmentShader: 'uniform vec3 rim; varying vec3 vN,vP; void main(){ float d=abs(dot(normalize(vN),normalize(vP))); float a=pow(smoothstep(0.,.55,d),2.6)*.5; gl_FragColor=vec4(rim*a,a); }',
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  // Crisp coastlines and town lights, so a close view inland still looks like somewhere.
  const { line, dots, size } = outline();
  const coast = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(line, 3)), new THREE.LineBasicMaterial({ color: theme.settled, transparent: true, opacity: .55 }));
  const lights = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dots, 3)).setAttribute('size', new THREE.BufferAttribute(size, 1)), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color(theme.settled) } },
    vertexShader: 'attribute float size; varying float a; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; float z=-m.z; gl_PointSize=clamp(size*1.5/z,1.5,14.); a=clamp(size*.16/z,.0,.8); }',
    fragmentShader: 'uniform vec3 c; varying float a; void main(){ float k=a*(1.-smoothstep(.25,.5,length(gl_PointCoord-.5))); gl_FragColor=vec4(c*k,k); }',
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  const scene = new THREE.Scene(); scene.add(halo, mesh, coast, lights);
  return scene;
}

const xyz = (lon, lat, r) => { const a = (lon + 180) * Math.PI / 180, b = lat * Math.PI / 180; return [-Math.cos(a) * Math.cos(b) * r, Math.sin(b) * r, Math.sin(a) * Math.cos(b) * r]; };
export const onGlobe = (lon, lat, r = 1) => new THREE.Vector3(...xyz(lon, lat, r));
