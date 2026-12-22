// 조선시대 지도에 세우는 작은 관아 모형: 읍격이 높을수록 크고, 읍성이 있던 해에는 성벽을 두른다
import * as THREE from './vendor/three.module.min.js';
import { clamp } from './geo.js';
import { Geo, KIT, C } from './models.js';

const TIER = { 유수부: 5, 유후사: 5, 대도호부: 4, 부: 4, 목: 4, 도호부: 3, 군: 2, 현: 1 };
const VS = `attribute vec3 nrm; attribute vec4 col,a; varying vec3 vN,vC; void main(){ vN=nrm; vC=col.rgb; vec4 p=vec4(position*a.w+a.xyz,1.); gl_Position=projectionMatrix*viewMatrix*p; }`;
const FS = `precision highp float; uniform vec3 sun; varying vec3 vN,vC; vec3 tone(vec3 c){ c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); return pow(clamp(c,0.,1.),vec3(1./2.2)); }
void main(){ vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n; float l=max(dot(n,sun),0.); gl_FragColor=vec4(tone(vC*(.55+.45*n.y+1.75*l)),1.); }`;
function shape(big, wall) { // 약 100m 너비로 줄인 모형. 집은 알아보기 쉽게 키우고 조금 높였다
  const g = new Geo(1), y = [.215, .165, .095], put = (id, x, z, s, r = 0) => { const n = g.P.length; g.at(0, 0, 0, r, () => KIT[id][0](g)); for (let i = n; i < g.P.length; i += 3) { g.P[i] = g.P[i] * s + x; g.P[i + 1] = g.P[i + 1] * s * 1.25 + 1; g.P[i + 2] = g.P[i + 2] * s + z; } };
  if (wall) { const R = 62, N = 16, q = []; for (let i = 0; i < N; i++) { const a = i / N * 6.283, b = (i + 1) / N * 6.283; q.push([Math.sin(a) * 60, .9, Math.cos(a) * 60]); if (i && i < N - 1) g.beam([[Math.sin(a) * R, 1, Math.cos(a) * R], [Math.sin(b) * R, 1, Math.cos(b) * R]], 6, 15, 0, [.30, .275, .235]); } for (let i = 0; i < N; i += 2) g.quad([0, .9, 0], q[i], q[i + 1], q[(i + 2) % N], 0, y); put('seong', 0, 60, 2.1); }
  else g.box(-50, -3, -42, 50, .9, 46, 0, y);
  if (big) { put('seon', 0, -21, 2.9); put('munru', 0, 27, 2.5); put('dong5', -36, 6, 2, 1.57); put('dong5', 36, 6, 2, -1.57); } else { put('dong7', 0, -16, 2.7); put('samun', 0, 24, 2.5); put('cho3', -33, 20, 2.7); put('cho3', 34, 22, 2.7); }
  return g.build();
}
function mark(id) { // 나루는 돛단배, 다리는 홍교 옆모습. 위에서도 보이게 북쪽으로 눕혀 세운다
  const g = new Geo(1), P = (a, b, k) => [a, 4 + b * .5 + k, -b * .86 + 14], poly = (L, c, k = 0) => { for (let i = 1; i + 1 < L.length; i += 2) g.quad(P(...L[0], k), P(...L[i], k), P(...L[i + 1], k), P(...(L[i + 2] || L[i + 1]), k), 0, c); }, D = [.03, .022, .016];
  if (id === 'boat') { poly([[-40, -26], [40, -26], [60, 6], [-60, 6]], D); poly([[-14, 0], [44, 0], [40, 88], [-14, 96]], D); poly([[-34, -20], [35, -20], [50, 0], [-50, 0]], [.34, .19, .09], 3); poly([[-7, 7], [36, 7], [33, 81], [-7, 88]], [.86, .60, .20], 3); return g.build(); }
  const N = 14, f = t => 26 + 26 * (1 - t * t); for (let i = 0; i < N; i++) { const t = i / N * 2 - 1, u = (i + 1) / N * 2 - 1, h = q => { const m = ((q + 1) * 1.5) % 1 * 2 - 1; return Math.abs(m) < .72 && Math.abs(q) < .98 ? Math.sqrt(1 - (m / .72) ** 2) * 30 - 8 : -14; }; poly([[t * 66, h(t) - 6], [u * 66, h(u) - 6], [u * 66, f(u) + 7], [t * 66, f(t) + 7]], D); poly([[t * 60, h(t)], [u * 60, h(u)], [u * 60, f(u)], [t * 60, f(t)]], [.72, .69, .62], 3); } return g.build();
}
export class Icons {
  constructor(map, era) {
    this.map = map; this.era = era; this.L = []; this.m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { sun: map.U.sun }, side: THREE.DoubleSide }); this.K = []; this.S = new Map();
    for (const [b, w] of [[0, 0], [0, 1], [1, 0], [1, 1], ['boat'], ['bridge']]) { const s = w === undefined ? mark(b) : shape(b, w), q = new THREE.InstancedBufferGeometry(); q.index = s.index; for (const n of ['position', 'nrm', 'col']) q.setAttribute(n, s.attributes[n]); q.setAttribute('a', new THREE.InstancedBufferAttribute(new Float32Array(700 * 4), 4).setUsage(THREE.DynamicDrawUsage)); q.instanceCount = 0; const o = new THREE.Mesh(q, this.m); o.frustumCulled = false; o.renderOrder = 10 + this.K.length; o.visible = false; map.scene.add(o); this.K.push(o); }
    this.K[0].onBeforeRender = r => r.clearDepth(); // 산에 묻히지 않게 지형 위에 그린다
  }
  set(y) {
    const E = this.era; this.L = []; this.S.clear(); for (const s of E.R.seat) { if (s.a > y || y >= s.b) continue; const t = E.groupIsCapital(s.g) ? 6 : TIER[E.rank(s.g, y)] || 1, gam = E.R.gam.some(g => g.a <= y && y < g.b && Math.hypot(g.x - s.x, g.z - s.z) < 1.2), w = E.R.wall.some(q => q[0] === s.g && q[1] >= 0 && q[3] <= y && y < q[4]), o = { x: s.x, z: s.z, g: s.g, t: gam ? Math.max(t, 5) : t, w: w || t === 6 }; o.k = (o.t > 2 ? 2 : 0) + (o.w ? 1 : 0); this.L.push(o); this.S.set(s.g, o); }
    for (const f of E.R.fe) if (f.a <= y && y < f.b) this.L.push({ x: f.x, z: f.z, k: 4, far: f.n ? 330 : f.c ? 95 : 190, z0: 23 }); for (const b of E.R.br) if (b.y <= y) this.L.push({ x: b.x, z: b.z, k: 5, far: 260, z0: 27 });
  }
  size(o) { return (o.z0 || [0, 19, 21, 25, 29, 35, 42][o.t]) * this.f; }
  shown(o) { return o.far ? this.k < o.far : o.t > 4 || (o.t > 3 ? this.k < 760 : o.t > 2 ? this.k < 560 : this.k < 430); }
  px(g) { const o = this.S.get(g); return o && this.shown(o) ? this.size(o) : 0; }
  update(on) {
    const m = this.map, d = m.s.dist; this.k = d * Math.min(1, m.cam.aspect * 1.6); this.f = clamp(1.25 - this.k / 1400, .62, 1.1); for (const o of this.K) o.visible = on; if (!on || (m.dirty <= 0 && !m.anim)) return; const n = this.K.map(() => 0), u = d * .6306 / m.h, ex = m.U.ex.value * .001, h = d * m.cam.aspect * .55 + d * .4;
    for (const o of this.L) { if (!this.shown(o) || Math.abs(o.x - m.s.x) > h * 2.2 || Math.abs(o.z - m.s.z) > h * 2.2) continue; const a = this.K[o.k].geometry.attributes.a.array, i = n[o.k]++ * 4; a[i] = o.x; a[i + 1] = m.height(o.x, o.z) * ex; a[i + 2] = o.z; a[i + 3] = this.size(o) * u / (o.w ? 128 : 100); }
    this.K.forEach((o, i) => { o.geometry.instanceCount = n[i]; o.geometry.attributes.a.needsUpdate = true; }); this.K[0].visible = true;
  }
}
