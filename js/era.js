// 조선시대 행정구역(1392~1910): 연도별 도·고을 경계를 지형 위에 입힌다
// 자료: 「조선시대 행정구역 DB」, 역지사지(https://www.hisgeo.info) → tools/build_joseon.py
import * as THREE from './vendor/three.module.min.js';
import { BASE, W, U0, V0, clamp } from './geo.js';
import { Icons } from './icons.js';

export const Y0 = 1392, Y1 = 1910;
const at = (L, y) => { let v = L[0][1]; for (const [a, b] of L) if (a <= y) v = b; else break; return v; };
const full = (g, y) => at(g[0], y) + at(g[1], y).replace('지주사', ''); // 지주사가 다스린 고을은 이름 자체가 ‘○주’다
const COL = { 경기: '#e2b13c', 충청: '#8fbf4a', 전라: '#e07f3a', 경상: '#c4569a', 강원: '#4f93dc', 황해: '#dd5a50', 평안: '#8f74dc', 함경: '#33b59b', 한성: '#fdeebd', 개성: '#f5d68a' };
// 23부는 옛 도의 색을 나누어 쓴다: [바탕 도, 색상 변화, 밝기 변화]
const BU = { 한성부: ['경기', 0, .06], 인천부: ['경기', -22, -.10], 개성부: ['경기', 16, -.16], 충주부: ['충청', 0, .05], 홍주부: ['충청', 34, -.04], 공주부: ['충청', -22, -.12], 전주부: ['전라', 0, .04], 남원부: ['전라', -16, -.10], 나주부: ['전라', 20, .02], 제주부: ['전라', -6, .12], 대구부: ['경상', 0, .04], 안동부: ['경상', -34, .04], 진주부: ['경상', 26, -.04], 동래부: ['경상', -14, -.14], 춘천부: ['강원', 0, 0], 강릉부: ['강원', -26, .06], 해주부: ['황해', 0, 0], 평양부: ['평안', 0, .05], 의주부: ['평안', -24, -.06], 강계부: ['평안', 26, -.10], 함흥부: ['함경', 0, .02], 갑산부: ['함경', 30, -.08], 경성부: ['함경', -30, .02] };
const c3 = new THREE.Color(), hs = {}; const shift = (h, dh, dl) => { c3.set(h).convertLinearToSRGB().getHSL(hs); const q = (hs.h + dh / 360 + 1) % 1, l = clamp(hs.l + dl, 0, 1), f = n => { const k = (n + q * 12) % 12, a = hs.s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return `rgb(${f(0)},${f(8)},${f(4)})`; };
const HALF = { 충: '충청', 전: '전라', 경: '경상', 평: '평안', 함: '함경' };
const color = p => COL[p] || (BU[p] ? shift(COL[BU[p][0]], BU[p][1], BU[p][2]) : p[1] === '남' ? shift(COL[HALF[p[0]]], 10, .05) : p[1] === '북' ? shift(COL[HALF[p[0]]], -16, -.09) : '#ccc');
const KING = [[1392, 1391, '태조'], [1398, 1398, '정종'], [1400, 1400, '태종'], [1418, 1418, '세종'], [1450, 1450, '문종'], [1452, 1452, '단종'], [1455, 1454, '세조'], [1468, 1468, '예종'], [1469, 1469, '성종'], [1494, 1494, '연산군'], [1506, 1505, '중종'], [1544, 1544, '인종'], [1545, 1545, '명종'], [1567, 1567, '선조'], [1608, 1608, '광해군'], [1623, 1622, '인조'], [1649, 1649, '효종'], [1659, 1659, '현종'], [1674, 1674, '숙종'], [1720, 1720, '경종'], [1724, 1724, '영조'], [1776, 1776, '정조'], [1800, 1800, '순조'], [1834, 1834, '헌종'], [1849, 1849, '철종'], [1863, 1863, '고종'], [1907, 1906, '순종']];
export const reign = y => { let k = KING[0]; for (const q of KING) if (q[0] <= y) k = q; const n = y - k[1]; return k[2] + (n ? ` ${n}년` : ' 즉위년'); };
export const phase = y => y < 1395 ? '고려의 도 구분을 이어 쓰던 때' : y < 1413 ? '도를 새로 짜던 때' : y < 1895 ? '8도 체제' : y === 1895 ? '23부 체제' : '13도 체제';
export const STOPS = [[1392, '건국'], [1395, '충청·강원도 등장'], [1413, '8도 완성'], [1449, '4군 6진'], [1530, '동국여지승람'], [1789, '정조'], [1864, '대동여지도 무렵'], [1895, '23부'], [1896, '13도'], [1910, '대한제국 말']];
const WEIGHT = { 유후사: 5, 유수부: 5, 대도호부: 4, 부: 4, 목: 4, 도호부: 3, 군: 2, 현: 1 };

const NUDGE1 = [[0, 0]], NUDGE = [[0, 0], [0, -14], [0, 14], [-22, 0], [22, 0], [-22, -14], [22, 14], [-22, 14], [22, -14], [0, -28], [0, 28], [-40, 0], [40, 0]]; // 도 이름이 겹치면 조금씩 비켜 놓는다

export class Era {
  constructor(map, mobile) { this.map = map; this.on = false; this.year = 1864; this.sel = null; this.N = mobile ? 1536 : 2048; this.tq = 0; this.box = document.createElement('div'); this.box.id = 'era-lb'; }
  async load() {
    if (this.F) return; const [J, Q] = await Promise.all(['joseon.json', 'roads.json'].map(async f => { const r = await fetch(BASE + f); if (!r.ok) throw new Error(f); return r.json(); })), K = W / 2 ** J.bits, ox = (J.ref[0] / 2 ** J.bits - U0) * W, oz = (J.ref[1] / 2 ** J.bits - V0) * W;
    this.A = J.a.map(s => { const o = []; let v = 0, k = 0, x = 0, y = 0, odd = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i) - 63; v |= (c & 31) << k; k += 5; if (c < 32) { const d = v & 1 ? ~(v >> 1) : v >> 1; if (odd) { y += d; o.push(ox + x * K, oz + y * K); } else x += d; odd ^= 1; v = k = 0; } } const p = new Float32Array(o); let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } p.bb = [a, b, c, d]; return p; });
    this.G = J.g; this.P = J.prov; this.F = J.f.map(([g, a, b, km, x, z, rings, dead]) => { const q = [1e9, 1e9, -1e9, -1e9]; for (const r of rings) for (const i of r) { const e = this.A[i < 0 ? ~i : i].bb; q[0] = Math.min(q[0], e[0]); q[1] = Math.min(q[1], e[1]); q[2] = Math.max(q[2], e[2]); q[3] = Math.max(q[3], e[3]); } return { g, a, b, km, x: ox + x * K, z: oz + z * K, rings, dead, bb: q }; });
    const e = [1e9, 1e9, -1e9, -1e9]; for (const f of this.F) { e[0] = Math.min(e[0], f.bb[0]); e[1] = Math.min(e[1], f.bb[1]); e[2] = Math.max(e[2], f.bb[2]); e[3] = Math.max(e[3], f.bb[3]); }
    const w = e[2] - e[0] + 4, h = e[3] - e[1] + 4, n = 1024; this.a = this.canvas(n, Math.round(n * h / w)); this.a.r = [e[0] - 2, e[1] - 2, w, h]; this.b = this.canvas(this.N, this.N); this.b.r = null;
    const s = new Set(); for (const f of this.F) { s.add(f.a); if (f.b <= Y1) s.add(f.b); } for (const g of this.G) for (const L of g) for (const v of L) s.add(v[0]); for (const p in this.P) for (const v of this.P[p]) s.add(v[0]); this.turns = [...s].filter(y => y >= Y0 && y <= Y1).sort((a, b) => a - b);
    this.towns(Q); this.icons = new Icons(this.map, this);
    const U = this.map.U; U.eraA.value = this.a.t; U.eraB.value = this.b.t; U.erA.value.set(this.a.r[0], this.a.r[1], 1 / w, 1 / h);
  }
  // 읍치·감영·읍성·옛길(tools/build_roads.py)
  towns(Q) {
    const n = 2 ** Q.bits, U = q => (q + Q.ref[0]) / n, V = q => (q + Q.ref[1]) / n, S = Q.s.map(([a, b]) => ({ u: U(a), v: V(b), x: (U(a) - U0) * W, z: (V(b) - V0) * W }));
    const dec = s => { const o = []; let v = 0, k = 0, x = 0, y = 0, odd = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i) - 63; v |= (c & 31) << k; k += 5; if (c < 32) { const d = v & 1 ? ~(v >> 1) : v >> 1; if (odd) { y += d; o.push(U(x), V(y)); } else x += d; odd ^= 1; v = k = 0; } } return o; };
    const uv = (a, b) => ({ u: U(a), v: V(b), x: (U(a) - U0) * W, z: (V(b) - V0) * W }), ps = L => L.map(([a, b]) => [U(a), V(b)]); this.R = { fe: Q.fe.map(([a, b, c, d, y0, y1, cl, sea, n]) => ({ u0: U(a), v0: V(b), u1: U(c), v1: V(d), a: y0, b: y1, c: cl, sea, n, ...uv((a + c) / 2, (b + d) / 2) })), br: Q.br.map(([a, b, k, y, n, wet]) => ({ ...uv(a, b), k, y, n, wet })), city: { m: Q.city.w.map(([a, b]) => { const q = uv(a, b); return [q.x, q.z]; }), w: ps(Q.city.w), g: Q.city.g, s: Q.city.s.map(ps), c: ps(Q.city.c) }, seat: Q.seat.map(([g, a, b, s]) => ({ g, a, b, ...S[s] })), gam: Q.gam.map(([n, a, b, s]) => ({ n, a, b, ...S[s] })), wall: Q.wall, name: Q.road, r: Q.r.map(([c, a, b, r, s]) => { const p = dec(s), q = new Float32Array(p.length), bb = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i += 2) { const x = q[i] = (p[i] - U0) * W, z = q[i + 1] = (p[i + 1] - V0) * W; bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], z); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], z); } q.bb = bb; return { c, a, b, r, p, q }; }) };
  }
  rank(g, y = this.year) { return at(this.G[g][1], y); }
  nameOf(g, y = this.year) { return at(this.G[g][0], y); }
  groupIsCapital(g) { return /^한[성양]$/.test(this.G[g][0][this.G[g][0].length - 1][1]) || this.G[g][0].some(v => v[1] === '한성'); }
  seat(f, y = this.year) { return this.R.seat.find(s => s.g === f.g && s.a <= y && y < s.b); }
  seatsNear(u, v, r) { return this.R.seat.filter(s => s.a <= this.year && this.year < s.b && Math.hypot(s.u - u, s.v - v) < r).map(s => [s.u, s.v]); }
  canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.flipY = false; t.premultiplyAlpha = true; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return { c, x: c.getContext('2d'), t }; }
  prov(f, y = this.year) { return at(this.G[f.g][2], y); }
  provName(p, y = this.year) { return this.P[p] ? at(this.P[p], y) : p; }
  title(f, y = this.year) { return full(this.G[f.g], y); }
  // 그해에 있던 구역과 경계의 종류(도 경계·고을 경계)를 정리한다
  set(y) {
    this.year = y = clamp(Math.round(y), Y0, Y1); const L = this.L = this.F.filter(f => f.a <= y && f.b > y), side = new Map(); this.by = new Map();
    for (const f of L) { f.p = this.prov(f, y); let q = this.by.get(f.p); if (!q) this.by.set(f.p, q = { p: f.p, f: [], n: new Set(), km: 0, x: 0, z: 0 }); q.f.push(f); if (!f.dead) q.n.add(f.g); const w = Math.min(f.km, 2500); q.km += w; q.x += f.x * w; q.z += f.z * w; for (const r of f.rings) for (const i of r) { const k = i < 0 ? ~i : i, s = side.get(k); if (!s) side.set(k, [f]); else s.push(f); } }
    this.E = [[], [], []]; for (const [k, s] of side) this.E[s.length < 2 ? 2 : s.some(f => f.p !== s[0].p) ? 0 : s.every(f => f.g === s[0].g) ? 2 : 1].push(this.A[k]);
    this.count = new Set(L.filter(f => !f.dead).map(f => f.g)).size; if (this.sel) this.sel = L.find(f => f.g === this.sel.g) || null; this.names(); this.icons.set(y); this.draw(this.a, 1.9); this.b.r = null; this.map.dirty = 3;
  }
  // 직전 해와 달라진 점
  diff(y = this.year) {
    if (y <= Y0) return ['조선이 고려의 구역을 그대로 이어받음']; const o = [], alive = q => new Set(this.F.filter(f => f.a <= q && f.b > q && !f.dead).map(f => f.g)), a = alive(y - 1), b = alive(y), nm = (g, q) => at(this.G[g][0], q);
    if (y === 1895) o.push('8도를 없애고 전국을 23부로 나눔'); else if (y === 1896) o.push('23부를 없애고 13도로 나눔'); else for (const p in this.P) { const n = this.provName(p, y), m = this.provName(p, y - 1); if (this.P[p][0][0] < y && n !== m) o.push(`${m} → ${n}`); }
    const born = [...b].filter(g => !a.has(g)).map(g => nm(g, y)), gone = [...a].filter(g => !b.has(g)).map(g => nm(g, y - 1)), re = [...b].filter(g => a.has(g) && nm(g, y) !== nm(g, y - 1)).map(g => `${nm(g, y - 1)}→${nm(g, y)}`), mv = y === 1895 || y === 1896 ? [] : [...b].filter(g => a.has(g) && at(this.G[g][2], y) !== at(this.G[g][2], y - 1)).map(g => `${nm(g, y)}(${this.provName(at(this.G[g][2], y), y)}로)`);
    const cut = (t, L) => { if (L.length) o.push(t + ' ' + L.slice(0, 4).join(', ') + (L.length > 4 ? ` 외 ${L.length - 4}곳` : '')); }; cut('새로 생김:', born); cut('없어짐:', gone); cut('소속 바뀜:', mv); cut('이름 바뀜:', re); return o;
  }
  // 한 고을의 이름·읍격·소속이 걸어온 길
  story(f) {
    const [N, K, V] = this.G[f.g], ys = [...new Set([...N, ...K, ...V].map(v => v[0]))].filter(y => y <= Y1).sort((a, b) => a - b), o = []; let n0 = '', p0 = ''; for (const y of ys) { const n = full(this.G[f.g], y), p = at(V, y); if (n === n0 && p === p0) continue; o.push([y, n, p !== p0 ? this.provName(p, y) : '']); n0 = n; p0 = p; } return o;
  }
  hit(x, z) { for (const f of this.L) { const b = f.bb; if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue; let c = false; for (const r of f.rings) for (const i of r) { const p = this.A[i < 0 ? ~i : i]; for (let k = 2; k < p.length; k += 2) if ((p[k + 1] > z) !== (p[k - 1] > z) && x < (p[k - 2] - p[k]) * (z - p[k + 1]) / (p[k - 1] - p[k + 1]) + p[k]) c = !c; } if (c) return f; } return null; }
  draw(T, dpr) { // 캔버스에 색과 경계를 그린다. dpr: 화면 1px에 해당하는 캔버스 px
    const { x: g, c, r } = T, s = c.width / r[2], cut = b => b[0] > r[0] + r[2] || b[2] < r[0] || b[1] > r[1] + r[3] || b[3] < r[1], km = r[2] / c.width * dpr; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.lineJoin = g.lineCap = 'round';
    const px = (p, rev, first) => { const n = p.length; let lx = 1e9, ly = 1e9; for (let q = 0; q < n; q += 2) { const i = rev ? n - 2 - q : q, X = (p[i] - r[0]) * s, Y = (p[i + 1] - r[1]) * s; if (q && q < n - 2 && Math.abs(X - lx) + Math.abs(Y - ly) < .8) continue; if (first && !q) g.moveTo(X, Y); else g.lineTo(X, Y); lx = X; ly = Y; } };
    const area = f => { for (const q of f.rings) { q.forEach((i, k) => px(this.A[i < 0 ? ~i : i], i < 0, !k)); g.closePath(); } };
    const near = clamp((km - .012) / .10, 0, 1); g.globalAlpha = .16 + .27 * near; // 가까이 가면 땅이 더 보이게 옅어진다
    for (const q of this.by.values()) { g.beginPath(); for (const f of q.f) if (!cut(f.bb)) area(f); g.fillStyle = color(q.p); g.fill('nonzero'); }
    const line = (L, w, col, a) => { g.beginPath(); for (const p of L) if (!cut(p.bb)) px(p, false, true); g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = w * dpr; g.stroke(); };
    const far = km > .9, way = (c, w, col, a) => { g.beginPath(); for (const o of this.R.r) if (o.c === c && o.a <= this.year && this.year < o.b && !cut(o.q.bb)) px(o.q, false, true); g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = w * dpr; g.stroke(); }; // 옛길: 큰길은 붉은 줄, 고을 사이 길은 가는 줄
    if (km < 1.1) { way(1, km < .45 ? 2.4 : 1.5, '#fff1d0', .5); way(1, km < .45 ? 1.2 : .75, '#7c3a1c', .95); } way(0, far ? 2.6 : 4.2, '#fff1d0', .75); way(0, far ? 1.4 : 2.4, '#a3271a', 1);
    line(this.E[1], far ? .55 : 1.15, '#fffbe9', far ? .5 : .85); line(this.E[0], far ? 3 : 4.6, '#2a1c12', .8); line(this.E[0], far ? 1.4 : 2.2, '#fff4cf', 1);
    if (this.year >= 1396 && km < .16) { const L = this.R.city.m, P = L.map(([x, z]) => [(x - r[0]) * s, (z - r[1]) * s]), e = clamp(.05 / km, .45, 1.5) * dpr, ring = (w, col, dash = []) => { g.setLineDash(dash); g.beginPath(); P.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.lineWidth = w * e; g.strokeStyle = col; g.stroke(); }; g.globalAlpha = 1; g.lineCap = 'butt'; ring(8, '#2b211a'); ring(5, '#cfc6b2'); ring(5, '#8b8172', [2 * e, 7 * e]); g.setLineDash([]); g.lineCap = 'round'; for (const [, i, big] of this.R.city.g) { const q = (big === 2 ? 7.5 : 5.5) * e; g.fillStyle = '#2b211a'; g.fillRect(P[i][0] - q, P[i][1] - q, q * 2, q * 2); g.fillStyle = '#d2442f'; g.fillRect(P[i][0] - q * .68, P[i][1] - q * .68, q * 1.36, q * 1.36); } } // 한양 도성
    if (this.sel && !cut(this.sel.bb)) { g.beginPath(); area(this.sel); g.globalAlpha = .9; g.strokeStyle = '#3a0f08'; g.lineWidth = 6 * dpr; g.stroke(); g.globalAlpha = 1; g.strokeStyle = '#ff6a45'; g.lineWidth = 3.2 * dpr; g.stroke(); } g.globalAlpha = 1; T.t.needsUpdate = true;
  }
  update(now) { // 화면이 움직이면 주변용 그림을 새로 그린다
    const U = this.map.U, k = U.eraOn.value, to = this.on && this.L ? 1 : 0; this.icons?.update(!!to); if (k !== to) { U.eraOn.value = Math.abs(to - k) < .04 ? to : k + (to - k) * .2; this.map.dirty = 3; } if (!to) return;
    const m = this.map, s = m.s, hh = s.dist * .3153, a = m.cam.aspect, t = Math.sin(s.pitch), d = Math.max(hh, hh * a) * 2 * (1.35 + t * .7), x = s.x - Math.sin(s.yaw) * t * s.dist * .3, z = s.z - Math.cos(s.yaw) * t * s.dist * .3, r = this.b.r;
    const still = !m.anim && Math.abs(m.vel.x) + Math.abs(m.vel.z) < s.dist * 1e-5, off = !r || Math.hypot(x - r[0] - r[2] / 2, z - r[1] - r[3] / 2) > r[2] * (still ? .06 : .16) || r[2] / d > (still ? 1.12 : 1.5) || r[2] / d < (still ? .9 : .72);
    if (!off || now - this.tq < (r ? 130 : 0)) return; this.tq = now; const R = this.b.r = [x - d / 2, z - d / 2, d, d]; this.draw(this.b, this.N / d * (2 * hh / m.h)); U.erB.value.set(R[0], R[1], 1 / d, 1 / d); m.dirty = 3;
  }
  // ── 이름표 ──
  names() {
    const mk = (c, t, s) => { const e = document.createElement('div'); e.className = 'lb ' + c; e.textContent = t; if (s) { const q = document.createElement('small'); q.textContent = s; e.append(q); } this.box.append(e); return e; }; this.box.replaceChildren(); this.T = [];
    const small = this.by.size > 11; for (const q of this.by.values()) { const t = this.provName(q.p); this.T.push({ e: mk(small ? 'pv sm' : 'pv', t), x: q.x / q.km, z: q.z / q.km, w: t.length * (small ? 15 : 23), h: small ? 18 : 27, k: 9, km: q.p === '한성' || q.p === '개성' ? 0 : q.km, on: false }); if (q.p === '한성' || q.p === '개성') this.sit(this.T[this.T.length - 1], q.f[0]); }
    const seen = new Set(); for (const f of [...this.L].sort((a, b) => b.km - a.km)) { if (seen.has(f.g) || f.p === '한성' || f.p === '개성') continue; seen.add(f.g); const g = this.G[f.g], n = at(g[0], this.year), r = at(g[1], this.year), t = f.dead ? `(${n})` : n; this.T.push({ e: mk('ct' + (WEIGHT[r] > 3 ? ' big' : '') + (f.dead ? ' dead' : ''), t), x: f.x, z: f.z, w: t.length * 15, h: 18, k: WEIGHT[r] || 1, km: f.km, on: false }); if (!f.dead) this.sit(this.T[this.T.length - 1], f); }
    const tag = (c, t, x, z, m, k, dn) => this.T.push({ e: mk(c, t), x, z, w: t.length * 14, h: 17, k, km: 0, m, dn, on: false }), y = this.year; if (y >= 1396) for (const [n, i, big] of this.R.city.g) tag('ct gt', n, ...this.R.city.m[i], big === 2 ? 30 : 22, .6, 18); const F = []; for (const f of this.R.fe) if (f.n && f.a <= y && y < f.b && !F.some(q => q.n === f.n && Math.hypot(q.x - f.x, q.z - f.z) < 12)) { F.push(f); tag('ct fd', f.n, f.x, f.z, 150, .4, 21); } for (const b of this.R.br) if (b.y <= y) tag('ct fd', b.n, b.x, b.z, 150, .5, 19);
    this.T.sort((a, b) => b.k - a.k || b.km - a.km);
  }
  sit(l, f) { const s = this.seat(f); if (s) { l.x = s.x; l.z = s.z; l.g = f.g; } } // 고을 이름은 읍치 아래에 적는다
  place(k, used, o) {
    for (const l of this.T) { const dn = l.g === undefined ? l.dn || 0 : this.icons.px(l.g) * .5 + (l.k === 9 ? 13 : 8);
      let on = l.k === 9 || (k < 760 && l.k > 3) || k < 500; if (l.m && k > l.m) on = false; if (on) on = this.map.project(l.x, l.z, this.map.height(l.x, l.z), o);
      if (on) { let x, y, r; for (const [dx, dy] of l.k === 9 && l.km ? NUDGE : NUDGE1) { x = o.x + dx; y = o.y + dy + dn; r = [x - l.w / 2 - 3, y - l.h / 2 - 2, x + l.w / 2 + 3, y + l.h / 2 + 2]; on = !used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1]); if (on) break; } if (on) { used.push(r); l.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`; } }
      if (on !== l.on) { l.on = on; l.e.classList.toggle('on', on); }
    }
  }
}
