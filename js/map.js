import * as THREE from './vendor/three.module.min.js';
import { W, U0, V0, M, over, ask, askKey, source, nearSpot, inRegion, ll2w, w2ll, clamp, lerp, smooth } from './geo.js';

const FOV = 35, T35 = Math.tan(FOV / 2 * Math.PI / 180);
export const sunMap = new THREE.Vector3(-.62, .62, -.48).normalize();

export function noiseTexture(n = 256) { // 타일링되는 값 노이즈(4채널, 서로 다른 주파수)
  const d = new Uint8Array(n * n * 4); let s = 1234567; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let c = 0; c < 4; c++) {
    const acc = new Float32Array(n * n); let amp = 1, tot = 0;
    for (let o = 0, f = [4, 8, 16, 32][c]; o < 4 && f <= n / 2; o++, f *= 2, amp *= .5) {
      const g = new Float32Array(f * f).map(rnd); tot += amp;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const X = x / n * f, Y = y / n * f, i = X | 0, j = Y | 0; let a = X - i, b = Y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const i1 = (i + 1) % f, j1 = (j + 1) % f;
        acc[y * n + x] += amp * ((g[j * f + i] * (1 - a) + g[j * f + i1] * a) * (1 - b) + (g[j1 * f + i] * (1 - a) + g[j1 * f + i1] * a) * b);
      }
    }
    for (let i = 0; i < n * n; i++) d[i * 4 + c] = clamp((acc[i] / tot - .5) * 1.6 + .5, 0, 1) * 255;
  }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

const VS = `
attribute float aH; uniform vec3 org; uniform float size, ex, drop; varying vec2 vUv; varying vec3 vP;
void main(){ vUv=position.xz; vec3 p=vec3(org.x+position.x*size, aH*.001*ex-position.y*drop, org.z+position.z*size); vP=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const FS = `
precision highp float;
uniform sampler2D img, surf, noise; uniform float ex, time, cdist, tilt, fade; uniform vec3 sun, cam, edge; uniform vec4 bounds; varying vec2 vUv; varying vec3 vP;
uniform sampler2D eraA, eraB; uniform vec4 erA, erB; uniform float eraOn;
vec3 tone(vec3 c){ c*=1.05; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); return pow(clamp(c,0.,1.),vec3(1./2.2)); }
vec3 sea(float d, float west){
  vec3 c=mix(vec3(.060,.150,.155),vec3(.022,.100,.128),smoothstep(0.,18.,d));
  c=mix(c,vec3(.009,.056,.094),smoothstep(15.,90.,d)); c=mix(c,vec3(.005,.032,.068),smoothstep(80.,900.,d)); c=mix(c,vec3(.0025,.017,.045),smoothstep(700.,2600.,d));
  return mix(c,vec3(.070,.118,.105),west*.6*(1.-smoothstep(6.,75.,d)));
}
void main(){
  vec4 s=texture2D(surf,vUv); vec2 t=(s.xy*255.-128.)/127.; vec2 sl=sign(t)*t*t*2.;
  float code=s.z*255., k=max(0.,128.-code)/2.2, depth=k*k, seaM=1.-smoothstep(127.4,130.,code);
  vec3 im=texture2D(img,vUv).rgb;
  vec3 V=normalize(cam-vP);
  // 육지: 위성 색 + 음영기복
  float sx=ex*mix(1.15,2.6,smoothstep(60.,900.,cdist)); vec3 n=normalize(vec3(-sl.x*sx,1.,-sl.y*sx)); float nl=dot(n,sun), flat_=sun.y;
  float sh=nl/flat_; vec3 c=im*(mix(vec3(.24,.30,.42),vec3(1.10,1.05,.96),smoothstep(-.25,1.2,sh))+max(0.,sh-1.05)*vec3(.80,.72,.58)); c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(1.02,1.,.96),.24); c*=vec3(.94,.92,1.04);
  float hz=clamp(vP.y/ex/2.2,0.,1.); c=mix(c,c*vec3(1.10,1.05,.96)+.012,hz*.5);
  // 물결
  vec2 q=vP.xz; float ws=cdist*.012; vec2 a1=texture2D(noise,q/ws/6.+time*vec2(.006,.004)).xy-.5, a2=texture2D(noise,q/ws/2.3-time*vec2(.008,.005)).zw-.5;
  vec3 wn=normalize(vec3((a1+a2*.7)*mix(.16,.09,tilt),1.).xzy); vec3 R=reflect(-V,wn); float spec=pow(max(dot(R,sun),0.),90.);
  float fr=.02+.98*pow(1.-max(dot(V,wn),0.),5.);
  float lon=vP.x+(sin(vP.z*.01)*20.); float west=1.-smoothstep(-90.,60.,lon+max(0.,vP.z-330.)*.55);
  vec3 w=sea(depth,west); w*=1.+clamp(sh-1.,-.7,1.)*.38*smoothstep(20.,200.,depth); w*=1.+(a1.x+a2.y)*mix(.08,.03,tilt);
  w=mix(w,max(im,vec3(.03,.06,.07)),.30*(1.-smoothstep(1.,9.,depth)));
  float foam=smoothstep(124.6,127.6,code)*(1.-smoothstep(127.6,129.6,code)); w+=foam*.05*(.5+a2.x)*(1.-smoothstep(100.,500.,cdist));
  vec3 sky=vec3(.42,.56,.70); w=mix(w,sky,fr*.8)+spec*vec3(1.,.93,.8)*.55;
  c=mix(c,mix(im*.7,sky,fr*.6+.05)+spec*.5,s.w*.75); c=mix(c,w,seaM);
  // 원근 안개와 자료 경계
  float d=distance(cam,vP); float f=1.-exp(-max(0.,d-cdist*1.25)/(cdist*3.2+60.)); c=mix(c,vec3(.44,.56,.68),f*tilt*.85);
  vec2 e=min(vP.xz-bounds.xy,bounds.zw-vP.xz); float ed=smoothstep(0.,150.,min(e.x,e.y)); c=mix(edge,c,ed*ed*(3.-2.*ed));
  c=tone(c*.96);
  // 옛 행정구역: 전국용(A) 위에 화면 주변용(B)을 겹친다. 색은 땅의 명암을 따르고 경계선은 그대로 남는다
  if(eraOn>0.){
    vec2 a=(vP.xz-erA.xy)*erA.zw, b=(vP.xz-erB.xy)*erB.zw; vec4 o=(min(a.x,a.y)>0.&&max(a.x,a.y)<1.)?texture2D(eraA,a):vec4(0.); vec2 m=smoothstep(vec2(.5),vec2(.47),abs(b-.5)); o=mix(o,texture2D(eraB,b),m.x*m.y);
    o*=(1.-seaM)*ed*eraOn; float rl=clamp(dot(c,vec3(.3,.59,.11))*1.55+.40,.5,1.12); c=c*(1.-o.a)+o.rgb*mix(rl,1.,smoothstep(.66,.92,o.a));
  }
  gl_FragColor=vec4(c,1.);
}`;

function gridGeo(seg) {
  const V = seg + 1, p = [], ix = [], src = [];
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { p.push(i / seg, 0, j / seg); src.push(j * V + i); }
  for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * V + i; ix.push(a, a + V, a + 1, a + 1, a + V, a + V + 1); }
  const edge = (f) => { const b = p.length / 3; for (let i = 0; i < V; i++) { const [x, y] = f(i); p.push(x / seg, 1, y / seg); src.push(y * V + x); if (i < seg) { const [x1, y1] = f(i + 1), a = y * V + x, c = y1 * V + x1; ix.push(a, c, b + i, c, b + i + 1, b + i); } } };
  edge(i => [i, 0]); edge(i => [i, seg]); edge(i => [0, i]); edge(i => [seg, i]);
  return { pos: new THREE.BufferAttribute(new Float32Array(p), 3), idx: new THREE.BufferAttribute(new Uint16Array(ix), 1), src };
}

export class MapView {
  constructor(renderer, noise, mobile) {
    this.r = renderer; this.mobile = mobile; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(FOV, 1, 1, 6000);
    this.seg = mobile ? 48 : 72; this.geo = gridGeo(this.seg); this.nodes = new Map(); this.busy = 0; this.frame = 0; this.dirty = 3;
    const r = M.z7, o = this.org(7, r.x0, r.y0), e = this.org(7, r.x1 + 1, r.y1 + 1);
    this.bounds = new THREE.Vector4(o[0], o[1], e[0], e[1]);
    this.U = { noise: { value: noise }, ex: { value: 2.5 }, time: { value: 0 }, cdist: { value: 1 }, tilt: { value: 0 }, sun: { value: sunMap }, cam: { value: this.cam.position }, bounds: { value: this.bounds }, fade: { value: 1 }, edge: { value: new THREE.Vector3() }, eraA: { value: noise }, eraB: { value: noise }, erA: { value: new THREE.Vector4(0, 0, 1, 1) }, erB: { value: new THREE.Vector4(1e6, 1e6, 1, 1) }, eraOn: { value: 0 } }; this.sky = new THREE.Color(); this.lo = ll2w(33.0, 123.9); this.hi = ll2w(43.0, 131.9); this.lim = [Math.min(this.lo[0], this.hi[0]), Math.max(this.lo[0], this.hi[0]), Math.min(this.lo[1], this.hi[1]), Math.max(this.lo[1], this.hi[1])];
    const c = ll2w(38.0, 127.7); this.s = { x: c[0], z: c[1], dist: 2000, yaw: 0, pitch: 0 }; this.vel = { x: 0, z: 0 }; this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.anim = null; this.ty = 0;
  }
  org(z, x, y) { const n = 2 ** z; return [(x / n - U0) * W, (y / n - V0) * W]; }
  home() { // 세로 화면은 아래쪽 목록만큼 위로, 가로 화면은 왼쪽 목록만큼 오른쪽으로 비켜 보인다
    const a = this.cam.aspect, tall = a < .8, [x, z] = ll2w(38.02, 127.75), dist = Math.max(1210 / 2 / T35, 640 / 2 / T35 / a) * (tall ? 1.12 : 1.1); return { x: a > 1.2 ? x - dist * T35 * 2 * a * .12 : x, z: z + (tall ? 150 : 95), dist, yaw: 0, pitch: 0 };
  }
  resize(w, h) { this.w = w; this.h = h; this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = 3; }
  exag(d) { return d < 25 ? lerp(1.1, 1.5, smooth(6, 25, d)) : lerp(1.5, 2.7, smooth(25, 700, d)); }
  height(x, z) { // m, 화면에 올라온 가장 정밀한 타일 우선
    const u = x / W + U0, v = z / W + V0;
    for (let zl = 15; zl >= 8; zl--) { const n = 2 ** zl, t = this.nodes.get(zl + '/' + Math.floor(u * n) + '/' + Math.floor(v * n)); if (t && t.hs) { const S = this.seg, a = clamp((u * n) % 1 * S, 0, S - .001), b = clamp((v * n) % 1 * S, 0, S - .001), i = a | 0, j = b | 0, V = S + 1, q = j * V + i, f = a - i, g = b - j; return (t.hs[q] * (1 - f) + t.hs[q + 1] * f) * (1 - g) + (t.hs[q + V] * (1 - f) + t.hs[q + V + 1] * f) * g; } }
    return Math.max(0, over.lin(u, v));
  }
  mesh(t) {
    const [x, z] = this.org(t.z, t.x, t.y), size = W / 2 ** t.z, g = new THREE.BufferGeometry(); g.setAttribute('position', this.geo.pos); g.setIndex(this.geo.idx);
    const hs = new Float32Array(this.geo.src.length); this.geo.src.forEach((s, i) => hs[i] = t.hs[s]); g.setAttribute('aH', new THREE.BufferAttribute(hs, 1));
    const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { ...this.U, org: { value: new THREE.Vector3(x, 0, z) }, size: { value: size }, drop: { value: size * .03 }, img: { value: t.img }, surf: { value: t.surf } }, side: THREE.DoubleSide });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.visible = false; this.scene.add(o); t.mesh = o;
  }
  tex(img, srgb) { const t = new THREE.Texture(img); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t; }
  data(d, n) { const t = new THREE.DataTexture(d, n, n); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; }
  async load(t) {
    t.state = 1; this.busy++;
    try {
      const s = t.z === 7 ? { over: 1 } : source(t.z, t.x, t.y), size = W / 2 ** t.z * 1000, r = M.z7; let q;
      if (s.over) { const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1; q = { h: 'over.png', i: 'over.webp', sub: { x: (t.x - r.x0) / w, y: (t.y - r.y0) / h, w: 1 / w, h: 1 / h }, iw: w * 512, ih: h * 512, px: 512, key: 0 }; }
      else if (s.spot) q = { h: `spots/${s.spot}.png`, i: `spots/${s.spot}.webp`, sub: { ...s.sub, h: s.sub.w }, iw: s.iw, ih: s.iw, px: Math.min(512, s.iw * s.sub.w), key: askKey(s.fx, s.fy), scale: s.scale };
      else q = { h: `h${s.f}/${s.fx}_${s.fy}.png`, i: `i${s.f}/${s.fx}_${s.fy}.webp`, sub: { ...s.sub, h: s.sub.w }, iw: s.iw, ih: s.iw, px: Math.max(64, Math.min(t.z === 10 && s.f === 9 ? 1024 : 512, s.iw * s.sub.w)), key: askKey(s.fx, s.fy) };
      const d = await ask({ type: 'node', ...q, seg: this.seg, cell: size }, q.key);
      t.hs = d.hs; t.lo = d.lo; t.hi = d.hi; t.img = this.tex(d.img, true); t.surf = this.data(d.tex, d.res); this.mesh(t); t.state = 2; this.r.initTexture(t.img); this.dirty = 3;
    } catch (e) { t.state = 3; t.retry = performance.now() + 4000; this.err = e; }
    this.busy--;
  }
  drop(k, t) { if (t.mesh) { this.scene.remove(t.mesh); t.mesh.geometry.deleteAttribute('position'); t.mesh.geometry.setIndex(null); t.mesh.geometry.dispose(); t.mesh.material.dispose(); t.img.dispose(); t.img.image?.close?.(); t.surf.dispose(); } this.nodes.delete(k); }
  node(z, x, y) { const k = z + '/' + x + '/' + y; let t = this.nodes.get(k); if (!t) this.nodes.set(k, t = { z, x, y, state: 0 }); t.used = this.frame; return t; }
  async preload(prog) {
    const r = M.z7, all = []; for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) all.push(this.node(7, x, y)); let n = 0;
    await Promise.all(all.map(t => this.load(t).then(() => { if (t.state !== 2) throw this.err; prog(++n / all.length); })));
  }
  select() {
    const c = this.cam.position, ex = this.U.ex.value, K = this.h * this.r.getPixelRatio() / (2 * T35), want = [], show = [], box = new THREE.Box3(), lim = this.mobile ? 1.45 : 1.25, H = 2.8 * ex;
    const visit = t => {
      const s = W / 2 ** t.z, [x, z] = this.org(t.z, t.x, t.y); box.min.set(x, 0, z); box.max.set(x + s, t.hs ? t.hi * .001 * ex : H, z + s);
      if (!this.fr.intersectsBox(box)) return; const d = Math.max(.5, box.distanceToPoint(c)), px = s / d * K;
      const src = t.z < 10 && (t.z === 7 || (t.z === 8 ? M.s8.has(t.x + '_' + t.y) : M.s9.has(t.x + '_' + t.y))) || (t.z >= 10 && t.z < 15 && px > 900 && nearSpot(t.z, t.x, t.y));
      if (src && px > 512 * lim) {
        const ch = []; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) ch.push(this.node(t.z + 1, t.x * 2 + i, t.y * 2 + j));
        let ok = true; for (const q of ch) { if (q.state === 0 || (q.state === 3 && performance.now() > q.retry)) want.push([px, q]); if (q.state !== 2) ok = false; }
        if (ok) { ch.forEach(visit); return; }
      }
      show.push(t);
    };
    const r = M.z7; for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) visit(this.node(7, x, y));
    for (const t of this.nodes.values()) if (t.mesh) t.mesh.visible = false; for (const t of show) if (t.mesh) t.mesh.visible = true;
    want.sort((a, b) => a[1].z - b[1].z || b[0] - a[0]); for (const [, t] of want) { if (this.busy >= 8) break; this.load(t); }
    const cap = this.mobile ? 80 : 150; if (this.nodes.size > cap) { const old = [...this.nodes].filter(([, t]) => t.z > 7 && t.state !== 1 && t.used < this.frame - 30).sort((a, b) => a[1].used - b[1].used); for (const [k, t] of old.slice(0, this.nodes.size - cap)) this.drop(k, t); }
  }
  place() {
    const s = this.s, ex = this.exag(s.dist), g = this.height(s.x, s.z) * .001 * ex; this.ty = this.ty + (g - this.ty) * (this.anim ? .25 : .12); this.U.ex.value = ex;
    const p = s.pitch, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), sp = Math.sin(p), cp = Math.cos(p), c = this.cam;
    c.position.set(s.x + sy * sp * s.dist, this.ty + cp * s.dist, s.z + cy * sp * s.dist);
    const min = this.height(c.position.x, c.position.z) * .001 * ex + Math.min(.25, s.dist * .03); if (c.position.y < min) c.position.y = min;
    c.up.set(-sy * cp, sp, -cy * cp).normalize(); c.lookAt(s.x, this.ty, s.z); c.near = s.dist * .02; c.far = s.dist * 4 + 900; c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.fr.setFromProjectionMatrix(this.pm.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)); this.U.cdist.value = s.dist; this.U.tilt.value = Math.sin(p); { const k = smooth(.25, .85, Math.sin(p)), e = [[.006, .44], [.030, .56], [.058, .68]].map(([a, b]) => lerp(a, b, k)), t = v => { v *= .96 * 1.05; v = v * (2.51 * v + .03) / (v * (2.43 * v + .59) + .14); return clamp(v, 0, 1) ** (1 / 2.2); }; this.U.edge.value.set(...e); this.sky.setRGB(...e.map(t)); this.r.setClearColor(this.sky, 1); }
  }
  limit() { const s = this.s; s.dist = clamp(s.dist, 3, this.home().dist * 1.15); const q = this.lim; s.x = clamp(s.x, q[0], q[1]); s.z = clamp(s.z, q[2], q[3]); s.pitch = clamp(s.pitch, 0, lerp(1.36, .95, smooth(150, 1200, s.dist))); }
  ray(px, py) { const v = new THREE.Vector3(px / this.w * 2 - 1, 1 - py / this.h * 2, .5).unproject(this.cam).sub(this.cam.position).normalize(); return v; }
  plane(px, py, y = this.ty) { const d = this.ray(px, py), c = this.cam.position; let t = (y - c.y) / d.y; if (d.y > -.04 || t < 0) t = this.s.dist * 6; t = Math.min(t, this.s.dist * 6); return [c.x + d.x * t, c.z + d.z * t]; }
  pick(px, py) { const d = this.ray(px, py), c = this.cam.position; let y = this.ty, p; if (d.y > -.03) return null; for (let i = 0; i < 12; i++) { const t = (y - c.y) / d.y; p = [c.x + d.x * t, c.z + d.z * t]; y = lerp(y, this.height(p[0], p[1]) * .001 * this.U.ex.value, .7); } const [lat, lon] = w2ll(p[0], p[1]); return { x: p[0], z: p[1], lat, lon, h: this.height(p[0], p[1]) }; }
  project(x, z, h, out) { const v = this._v || (this._v = new THREE.Vector3()); v.set(x, h * .001 * this.U.ex.value, z).project(this.cam); out.x = (v.x + 1) / 2 * this.w; out.y = (1 - v.y) / 2 * this.h; out.z = v.z; return v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05; }
  zoomAt(px, py, k) { const a = this.plane(px, py); this.s.dist *= k; this.limit(); this.place(); const b = this.plane(px, py); this.s.x += a[0] - b[0]; this.s.z += a[1] - b[1]; this.limit(); this.dirty = 3; }
  fly(to, ms = 1900) {
    const a = { ...this.s }, b = { ...a, ...to }, tau = Math.PI * 2; b.yaw = a.yaw + ((((b.yaw - a.yaw) % tau) + tau * 1.5) % tau - tau / 2); const D = Math.hypot(b.x - a.x, b.z - a.z), hop = Math.max(0, Math.log(Math.max(1, D * 1.1 / Math.max(a.dist, b.dist)))); this.vel.x = this.vel.z = 0;
    return new Promise(ok => { this.anim = { a, b, hop, t0: performance.now(), ms, ok }; });
  }
  stop() { if (this.anim) { this.anim.ok(false); this.anim = null; } this.vel.x = this.vel.z = 0; }
  bind(el, onTap) {
    const P = new Map(); let g = null, down = null, last = 0; const s = this.s;
    const start = () => { const a = [...P.values()]; g = a.length >= 2 ? { mode: null, a0: { ...a[0] }, b0: { ...a[1] } } : null; if (g) Object.assign(g, this.two(a)); };
    el.addEventListener('pointerdown', e => { if (!this.on) return; el.setPointerCapture(e.pointerId); this.stop(); P.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (P.size === 1) down = { x: e.clientX, y: e.clientY, t: performance.now(), rot: e.button === 2 || e.ctrlKey || e.shiftKey, moved: 0 }; else down = null; start(); });
    el.addEventListener('pointermove', e => {
      const p = P.get(e.pointerId); if (!p || !this.on) return; const ox = p.x, oy = p.y; p.x = e.clientX; p.y = e.clientY; this.dirty = 3;
      if (P.size === 1) {
        if (down) down.moved = Math.max(down.moved, Math.hypot(p.x - down.x, p.y - down.y)); if (down && down.moved < 6) return;
        if (down && down.rot) { s.yaw -= (p.x - ox) * .006; s.pitch -= (p.y - oy) * .006; this.limit(); return; }
        const a = this.plane(ox, oy), b = this.plane(p.x, p.y), dx = a[0] - b[0], dz = a[1] - b[1], n = performance.now(), dt = Math.max(8, n - last); last = n; s.x += dx; s.z += dz; this.vel.x = lerp(this.vel.x, dx / dt, .4); this.vel.z = lerp(this.vel.z, dz / dt, .4); this.limit(); this.place();
      } else if (g) {
        const a = [...P.values()], n = this.two(a), dya = a[0].y - g.a0.y, dyb = a[1].y - g.b0.y, dxa = a[0].x - g.a0.x, dxb = a[1].x - g.b0.x;
        if (!g.mode) { const sp = Math.abs(n.d - (g.d0 ??= g.d)); if (Math.abs(dya) > 9 && Math.abs(dyb) > 9 && dya * dyb > 0 && Math.abs(dya) > 1.6 * Math.abs(dxa) && Math.abs(dyb) > 1.6 * Math.abs(dxb) && sp < 26) g.mode = 'tilt'; else if (sp > 14 || Math.abs(this.ang(n.a - g.a)) > .12 || Math.hypot(dxa + dxb, dya + dyb) > 60) g.mode = 'zoom'; else return; Object.assign(g, n); return; }
        if (g.mode === 'tilt') s.pitch -= (n.y - g.y) * .0085;
        else { const w = this.plane(g.x, g.y); s.dist *= clamp(g.d / n.d, .7, 1.4); s.yaw += this.ang(n.a - g.a); this.limit(); this.place(); const v = this.plane(n.x, n.y); s.x += w[0] - v[0]; s.z += w[1] - v[1]; }
        Object.assign(g, n); this.limit();
      }
    });
    const up = e => { if (!P.has(e.pointerId)) return; P.delete(e.pointerId); if (down && down.moved < 6 && e.type === 'pointerup' && performance.now() - down.t < 450) { const n = performance.now(); if (this.tap && n - this.tap.t < 300 && Math.hypot(this.tap.x - e.clientX, this.tap.y - e.clientY) < 30) { clearTimeout(this.tap.id); this.tap = null; const p = this.plane(e.clientX, e.clientY); this.fly({ x: lerp(s.x, p[0], .6), z: lerp(s.z, p[1], .6), dist: s.dist * .45 }, 500); } else { const x = e.clientX, y = e.clientY; this.tap = { t: n, x, y, id: setTimeout(() => onTap(x, y), 260) }; } this.vel.x = this.vel.z = 0; } if (performance.now() - last > 60) this.vel.x = this.vel.z = 0; down = P.size ? { moved: 9, x: 0, y: 0 } : null; start(); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('wheel', e => { if (!this.on) return; e.preventDefault(); this.stop(); this.zoomAt(e.clientX, e.clientY, Math.exp(clamp(e.deltaY, -120, 120) * .0016)); }, { passive: false });
  }
  ang(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
  two(a) { const dx = a[1].x - a[0].x, dy = a[1].y - a[0].y; return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.max(20, Math.hypot(dx, dy)), a: Math.atan2(dy, dx) }; }
  update(now, dt) {
    const s = this.s, A = this.anim; this.frame++;
    if (A) { const t = clamp((now - A.t0) / A.ms, 0, 1), e = t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; s.dist = Math.exp(lerp(Math.log(A.a.dist), Math.log(A.b.dist), e) + Math.sin(Math.PI * e) * A.hop * .8); s.x = lerp(A.a.x, A.b.x, e); s.z = lerp(A.a.z, A.b.z, e); s.yaw = lerp(A.a.yaw, A.b.yaw, e); s.pitch = lerp(A.a.pitch, A.b.pitch, e); this.dirty = 3; if (t >= 1) { this.anim = null; A.ok(true); } }
    else if (Math.abs(this.vel.x) + Math.abs(this.vel.z) > s.dist * 1e-6) { if (!this.held) { s.x += this.vel.x * dt; s.z += this.vel.z * dt; const k = Math.exp(-dt / 260); this.vel.x *= k; this.vel.z *= k; this.limit(); this.dirty = 3; } }
    this.U.time.value = now / 1000; if (this.dirty <= 0 && this.busy === 0 && this.frame % 3) return false;
    this.place(); this.select(); this.r.render(this.scene, this.cam); this.dirty--; return true;
  }
  async quiet(ms = 6000) { const t = performance.now(); while (performance.now() - t < ms) { await new Promise(r => setTimeout(r, 120)); if (!this.busy && this.frame > 3) return; } }
}
