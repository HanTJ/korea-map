// 좌표계: 웹메르카토르 정규화(u,v∈[0,1]) ↔ 지도 월드(km, 북위 37.5도 기준)
export const W = 40075.0167 * Math.cos(37.5 * Math.PI / 180);
export const lon2u = l => (l + 180) / 360;
export const lat2v = a => { const r = a * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; };
export const u2lon = u => u * 360 - 180;
export const v2lat = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180 / Math.PI;
export const U0 = lon2u(127.8), V0 = lat2v(38);
export const ll2w = (lat, lon) => [(lon2u(lon) - U0) * W, (lat2v(lat) - V0) * W];
export const w2ll = (x, z) => [v2lat(z / W + V0), u2lon(x / W + U0)];
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

export const BASE = new URL('../data/', import.meta.url).href;
export let M; // manifest
let workers, seq = 0; const wait = new Map();
export async function initData() {
  const r = await fetch(BASE + 'manifest.json'); if (!r.ok) throw new Error('지형 데이터를 불러오지 못했습니다');
  M = await r.json(); M.s8 = new Set(M.l8.map(a => a.join('_'))); M.s9 = new Set(M.l9.map(a => a.join('_')));
  // 샌드박스에서도 뜨도록 워커 소스를 blob으로 만든다
  const src = await (await fetch(new URL('./worker.js', import.meta.url))).text();
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  workers = [0, 1, 2].map(() => { const w = new Worker(url); w.postMessage({ init: 1, off: M.off, base: BASE }); w.onmessage = ({ data }) => { const p = wait.get(data.id); wait.delete(data.id); data.error ? p.no(new Error(data.error)) : p.ok(data); }; return w; });
}
export function ask(msg, key = 0) { return new Promise((ok, no) => { const id = ++seq; wait.set(id, { ok, no }); workers[key % workers.length].postMessage({ ...msg, id }); }); }
export const askKey = (x, y) => (x * 7 + y * 13) >>> 0;

// 주어진 z/x/y 노드가 쓸 수 있는 가장 정밀한 원본 파일
export function source(z, x, y) {
  const pick = f => { const k = 2 ** (z - f), fx = Math.floor(x / k), fy = Math.floor(y / k); return { f, fx, fy, sub: { x: x / k - fx, y: y / k - fy, w: 1 / k } }; };
  if (z > 10) { const k = 2 ** (z - 13); let b = null, bd = 1e9; for (const id in M.spots) { const [sx, sy] = M.spots[id], a = x / k, c = y / k, e = 1 / k; if (a < sx || c < sy || a + e > sx + 4 || c + e > sy + 4) continue; const d = Math.hypot(a + e / 2 - sx - 2, c + e / 2 - sy - 2); if (d < bd) { bd = d; b = { spot: id, fx: sx, fy: sy, sub: { x: (a - sx) / 4, y: (c - sy) / 4, w: e / 4 }, iw: 1024, scale: 2 }; } } if (b) return b; }
  if (z >= 9 && M.s9.has((x >> (z - 9)) + '_' + (y >> (z - 9))) && z >= 10) return { ...pick(9), iw: 2048 };
  if (z >= 9 && M.s8.has((x >> (z - 8)) + '_' + (y >> (z - 8)))) return { ...pick(8), iw: 1024 };
  if (z >= 8) return { ...pick(7), iw: 1024 };
  return null;
}
// 명소 고해상 구역과 겹치는 노드인지(지도에서 더 잘게 나눌 곳)
export const nearSpot = (z, x, y) => { const k = 2 ** (z - 13), a = x / k, b = y / k, e = 1 / k; for (const id in M.spots) { const [sx, sy] = M.spots[id]; if (a < sx + 4 && a + e > sx && b < sy + 4 && b + e > sy) return true; } return false; };
export const inRegion = (z, x, y) => { const k = 2 ** (z - 7), r = M.z7; return x >= r.x0 * k && x < (r.x1 + 1) * k && y >= r.y0 * k && y < (r.y1 + 1) * k; };

// 규칙 격자 고도(모서리 정렬). u0,v0,du,dv: 정규화 메르카토르 범위
export class Grid {
  constructor(w, h, H, L, u0, v0, du, dv, scale = 1) { Object.assign(this, { w, h, H, L, u0, v0, du, dv, scale }); }
  xy(u, v) { return [(u - this.u0) / this.du * (this.w - 1), (v - this.v0) / this.dv * (this.h - 1)]; }
  has(u, v) { return u >= this.u0 && v >= this.v0 && u <= this.u0 + this.du && v <= this.v0 + this.dv; }
  lin(u, v) {
    const x = clamp((u - this.u0) / this.du * (this.w - 1), 0, this.w - 1.001), y = clamp((v - this.v0) / this.dv * (this.h - 1), 0, this.h - 1.001), i = x | 0, j = y | 0, a = x - i, b = y - j, q = j * this.w + i, H = this.H, w = this.w;
    return ((H[q] * (1 - a) + H[q + 1] * a) * (1 - b) + (H[q + w] * (1 - a) + H[q + w + 1] * a) * b) / this.scale - M.off;
  }
  // 3차 B-스플라인: 양자화 계단과 격자 모서리를 없앤다
  spl(u, v) {
    const x = (u - this.u0) / this.du * (this.w - 1), y = (v - this.v0) / this.dv * (this.h - 1); let i = Math.floor(x), j = Math.floor(y); const a = x - i, b = y - j, H = this.H, w = this.w, h = this.h;
    if (i < 1 || j < 1 || i > w - 3 || j > h - 3) return this.lin(u, v);
    const a2 = a * a, a3 = a2 * a, b2 = b * b, b3 = b2 * b;
    const p0 = (1 - 3 * a + 3 * a2 - a3) / 6, p1 = (4 - 6 * a2 + 3 * a3) / 6, p2 = (1 + 3 * a + 3 * a2 - 3 * a3) / 6, p3 = a3 / 6, q0 = (1 - 3 * b + 3 * b2 - b3) / 6, q1 = (4 - 6 * b2 + 3 * b3) / 6, q2 = (1 + 3 * b + 3 * b2 - 3 * b3) / 6, q3 = b3 / 6;
    let q = (j - 1) * w + i - 1; const r = k => H[k] * p0 + H[k + 1] * p1 + H[k + 2] * p2 + H[k + 3] * p3;
    return (r(q) * q0 + r(q + w) * q1 + r(q + 2 * w) * q2 + r(q + 3 * w) * q3) / this.scale - M.off;
  }
  lc(u, v) { const x = clamp(Math.round((u - this.u0) / this.du * (this.w - 1)), 0, this.w - 1), y = clamp(Math.round((v - this.v0) / this.dv * (this.h - 1)), 0, this.h - 1); return this.L[y * this.w + x]; }
}
export let over; // 전국 저해상 격자
export async function loadOver() {
  const g = await ask({ type: 'grid', h: 'over.png' }), r = M.z7;
  over = new Grid(g.w, g.h, g.H, g.L, r.x0 / 128, r.y0 / 128, (r.x1 - r.x0 + 1) / 128, (r.y1 - r.y0 + 1) / 128);
}
