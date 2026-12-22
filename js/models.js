// 조선시대 건물 모형: 치수(m)로 짜는 기와집·초가·관아·성문. 앞면이 +z, 바닥 가운데가 원점이다
import * as THREE from './vendor/three.module.min.js';

// 재질 번호: 0 민무늬 1 기와 2 이엉 3 회벽·흙벽 4 나무 5 돌 6 창호 7 널문 8 서까래 9 옹기
export const C = {
  tile: [.060, .064, .068], ridge: [.085, .088, .09], straw: [.30, .225, .118], oldstraw: [.20, .162, .102], lime: [.47, .42, .335], mud: [.27, .19, .118], wood: [.155, .095, .055], dark: [.045, .032, .024], red: [.235, .052, .034], green: [.065, .155, .115], stone: [.27, .25, .222], paper: [.50, .44, .325], plank: [.185, .115, .066], jar: [.10, .052, .032], white: [.55, .53, .48],
};
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k], mix = (a, b, t) => a + (b - a) * t;

export class Geo {
  constructor(lod = 0) { this.P = []; this.N = []; this.T = []; this.C = []; this.I = []; this.lod = lod; this.o = [0, 0, 0, 1, 0]; }
  // 옮기고 돌린 자리에 그리기
  at(x, y, z, yaw, f) { const o = this.o, [ox, oy, oz, c, s] = o, cc = Math.cos(yaw), ss = Math.sin(yaw); this.o = [ox + x * c + z * s, oy + y, oz - x * s + z * c, c * cc - s * ss, s * cc + c * ss]; f(); this.o = o; return this; }
  v(x, y, z, nx, ny, nz, u, w, col, m) { const [ox, oy, oz, c, s] = this.o; this.P.push(ox + x * c + z * s, oy + y, oz - x * s + z * c); this.N.push(nx * c + nz * s, ny, -nx * s + nz * c); this.T.push(u, w); this.C.push(col[0], col[1], col[2], m); return this.P.length / 3 - 1; }
  // 네 점(바깥에서 보아 반시계). 위쪽 두 점은 처마 그늘만큼 어둡게 할 수 있다
  quad(a, b, c, d, m, col, top = 1, uv) {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...n) || 1; n = n.map(q => q / l); const U = Math.hypot(...e), V = Math.hypot(...f), T = uv || [0, 0, U, V], t = top === 1 ? col : mul(col, top);
    const i = this.v(...a, ...n, T[0], T[1], col, m); this.v(...b, ...n, T[2], T[1], col, m); this.v(...c, ...n, T[2], T[3], t, m); this.v(...d, ...n, T[0], T[3], t, m); this.I.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  box(x0, y0, z0, x1, y1, z1, m, col, top = 1, lid = true) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], m, col, top); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], m, col, top);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], m, col, top); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], m, col, top); if (lid) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], m, col);
  }
  // 매개변수 곡면. f(i/n, j/k) → [x,y,z,u,v]
  surf(n, k, f, m, col, flip) {
    const s = this.P.length / 3, W = n + 1, e = 1e-3; for (let j = 0; j <= k; j++) for (let i = 0; i <= n; i++) { const a = i / n, b = j / k, p = f(a, b), p1 = f(Math.min(1, a + e), b), p0 = f(Math.max(0, a - e), b), q1 = f(a, Math.min(1, b + e)), q0 = f(a, Math.max(0, b - e)); const x = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], y = [q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]]; let q = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; let l = Math.hypot(...q); if (l < 1e-12) { q = [0, 1, 0]; l = 1; } if (flip) l = -l; this.v(p[0], p[1], p[2], q[0] / l, q[1] / l, q[2] / l, p[3] || 0, p[4] || 0, col, m); }
    for (let j = 0; j < k; j++) for (let i = 0; i < n; i++) { const a = s + j * W + i; if (flip) this.I.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); else this.I.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); }
  }
  lathe(x, y, z, prof, n, m, col) { const k = prof.length - 1; this.surf(n, k, (a, b) => { const t = b * k, i = Math.min(k - 1, Math.floor(t)), f = t - i, r = mix(prof[i][0], prof[i + 1][0], f), h = mix(prof[i][1], prof[i + 1][1], f), w = -a * 6.283185; return [x + Math.cos(w) * r, y + h, z + Math.sin(w) * r, a * 6.28 * Math.max(r, .1), h]; }, m, col); }
  // 이어진 점을 따라가는 각재(마루·담 덮개)
  beam(L, w, h, m, col) { for (let i = 0; i + 1 < L.length; i++) { const a = L[i], b = L[i + 1], dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, nx = -dz / l * w / 2, nz = dx / l * w / 2, up = (p, s, y) => [p[0] + nx * s, p[1] + y, p[2] + nz * s]; this.quad(up(a, 1, 0), up(b, 1, 0), up(b, 1, h), up(a, 1, h), m, col); this.quad(up(b, -1, 0), up(a, -1, 0), up(a, -1, h), up(b, -1, h), m, col); this.quad(up(a, 1, h), up(b, 1, h), up(b, -1, h), up(a, -1, h), m, col); if (!i) this.quad(up(a, -1, 0), up(a, 1, 0), up(a, 1, h), up(a, -1, h), m, col); if (i + 2 === L.length) this.quad(up(b, 1, 0), up(b, -1, 0), up(b, -1, h), up(b, 1, h), m, col); } }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('nrm', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('tuv', new THREE.Float32BufferAttribute(this.T, 2)); g.setAttribute('col', new THREE.Float32BufferAttribute(this.C, 4)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.I), 1)); return g; }
}

// ── 지붕 ──
// 기와지붕. L·D: 처마 끝까지의 반길이·반너비, kind: mat 맞배, pal 팔작, woo 우진각
export function tileRoof(g, { L, D, H, y, kind = 'pal', lift = .32, over = 0, col = C.tile, soffit = C.wood, wall }) {
  const lo = g.lod, tg = kind === 'mat' ? 0 : kind === 'pal' ? .46 : 1, hip = kind === 'woo' ? Math.min(D, L * .8) : D * .95, xh = t => L - hip * Math.min(t, tg), pr = t => t - .15 * Math.sin(Math.PI * t), Y = (s, t) => y + H * pr(t) + lift * Math.abs(s) ** 3 * (1 - t) ** 2, ns = lo ? 2 : 10, nt = lo ? 2 : 5, sl = Math.hypot(D, H);
  for (const f of [1, -1]) g.surf(ns, nt, (a, t) => { const s = (a * 2 - 1) * f, x = s * xh(t); return [x, Y(s, t), f * D * (1 - t), x, t * sl]; }, 1, col);
  if (tg) for (const f of [1, -1]) g.surf(lo ? 2 : 6, lo ? 1 : 3, (a, b) => { const t = b * tg, s = -(a * 2 - 1) * f, z = s * D * (1 - t); return [f * xh(t), Y(s, t), z, z, t * sl]; }, 1, col);
  // 합각·박공 벽
  if (tg < 1) for (const f of [1, -1]) { const x = f * (kind === 'mat' ? (wall ?? L - .7) : xh(tg) - .12), n = lo ? 1 : 4; for (let i = 0; i < n; i++) { const t0 = mix(tg, 1, i / n), t1 = mix(tg, 1, (i + 1) / n), z0 = D * (1 - t0) * .97, z1 = D * (1 - t1) * .97, y0 = Y(0, t0) - .1, y1 = Y(0, t1) - .1; f > 0 ? g.quad([x, y0, z0], [x, y0, -z0], [x, y1, -z1], [x, y1, z1], kind === 'mat' ? 3 : 7, kind === 'mat' ? C.lime : mul(C.plank, .7)) : g.quad([x, y0, -z0], [x, y0, z0], [x, y1, z1], [x, y1, -z1], kind === 'mat' ? 3 : 7, kind === 'mat' ? C.lime : mul(C.plank, .7)); } }
  // 처마 끝과 서까래
  const th = .17, inn = Math.max(.5, Math.min(over || 1, D * .6)), rise = inn * H / D * .75; for (const f of [1, -1]) {
    g.surf(ns, 1, (a, b) => { const s = (a * 2 - 1) * f; return [s * L, Y(s, 0) - th * (1 - b), f * D, s * L, b * .2]; }, 0, mul(col, .8)); if (!lo) g.surf(ns, 1, (a, b) => { const s = -(a * 2 - 1) * f; return [s * (L - inn * b * (tg ? 1 : 0)), Y(s * (1 - b * .3), 0) - th + rise * b, f * (D - inn * b), s * L, b * inn]; }, 8, mul(soffit, .75));
    if (tg) { g.surf(lo ? 2 : 6, 1, (a, b) => { const s = -(a * 2 - 1) * f; return [f * L, Y(s, 0) - th * (1 - b), s * D, s * D, b * .2]; }, 0, mul(col, .8)); if (!lo) g.surf(6, 1, (a, b) => { const s = (a * 2 - 1) * f; return [f * (L - inn * b), Y(s * (1 - b * .3), 0) - th + rise * b, s * (D - inn * b), s * D, b * inn]; }, 8, mul(soffit, .75)); }
  }
  if (lo) { g.beam([[-xh(1), Y(0, 1) - .1, 0], [xh(1), Y(0, 1) - .1, 0]], .4, .4, 0, C.ridge); return; }
  const rx = xh(1), R = []; for (let i = 0; i <= 8; i++) { const s = i / 4 - 1; R.push([s * rx, y + H - .12 + .16 * s * s * lift * 3, 0]); } g.beam(R, .34, .44, 0, C.ridge);
  for (const f of [1, -1]) for (const q of [1, -1]) {
    if (tg < 1) { const M = []; for (let i = 0; i <= 4; i++) { const t = mix(1, kind === 'mat' ? .03 : tg * .96, i / 4); M.push([f * (xh(tg) - .14), Y(kind === 'mat' ? 1 : 0, t) - .03, q * D * (1 - t)]); } g.beam(M, .26, .30, 0, C.ridge); }
    if (tg) { const M = []; for (let i = 0; i <= 4; i++) { const t = mix(tg, .03, i / 4); M.push([f * xh(t), Y(1, t) - .03, q * D * (1 - t)]); } g.beam(M, .24, .26, 0, C.ridge); }
  }
}
// 초가지붕: 모서리가 둥근 이엉
export function thatch(g, { L, D, H, y, col = C.straw }) {
  const lo = g.lod, n = lo ? 10 : 28, rl = Math.max(.25, L - D * .82), out = a => { const c = Math.cos(a), s = Math.sin(a), e = .42; return [L * Math.sign(c) * Math.abs(c) ** e, D * Math.sign(s) * Math.abs(s) ** e]; }, th = .30;
  g.surf(n, lo ? 3 : 6, (a, t) => { const [x, z] = out(-a * 6.283185), rx = Math.max(-rl, Math.min(rl, x)), k = t ** 1.02; return [mix(x, rx, k), y + th + H * (1 - (1 - t) ** 1.75) - .10 * (1 - t) ** 6, mix(z, 0, k), a * (L + D) * 4, t * Math.hypot(D, H)]; }, 2, col);
  g.surf(n, 1, (a, t) => { const [x, z] = out(-a * 6.283185), k = 1 - .06 * (1 - t); return [x * k, y + (th - .10) * t, z * k, a * (L + D) * 4, t * .3 - .3]; }, 2, mul(col, .62));
  if (!lo) { g.surf(n, 1, (a, t) => { const [x, z] = out(a * 6.283185), k = .94 - .3 * t; return [x * k, y + .25 * t, z * k, a * (L + D) * 4, t]; }, 8, mul(C.wood, .7)); const R = []; for (let i = 0; i <= 6; i++) { const s = i / 3 - 1; R.push([s * rl * 1.02, y + th + H - .06 - .05 * s * s, 0]); } g.beam(R, .42, .16, 2, mul(col, .85)); }
}

// ── 몸채 ──
// 칸 표시: d 띠살문, w 벽, W 벽+작은 창, o 대청(트임), p 널문, g 지나다니는 문간, k 부엌문
const DOOR = { d: 1, W: 1, p: 1, k: 1 };
export function body(g, { bays, bw = 2.4, dep = 4.2, h = 2.3, y = .45, pal = 'plain', wall = C.lime, side = 'w', back = 'W', post = .2, toe = 0, floor = .42, x0 }) {
  const n = bays.length, W = n * bw / 2, X = x0 ?? -W, Z = dep / 2, wd = pal === 'red' ? C.red : C.wood, dr = pal === 'red' ? C.green : C.wood, lo = g.lod, T = y + h, sh = .5;
  const panel = (q, u, len, f) => { // f(s,h,d): 벽면 좌표 → 공간. 칸마다 벽·문·창을 붙인다
    const m = (a, b, c, d, mt, cl, t = 1, o = 0) => g.quad(f(a, b, o), f(c, b, o), f(c, d, o), f(a, d, o), mt, cl, t, [a, b, c, d]), e = u + len;
    if (q === 'o' || q === 'g') return; const mudH = y + (q === 'k' ? .1 : .5);
    m(u, y, e, T, 3, q === 'p' ? mul(C.plank, .9) : wall, sh); if (lo) { if (DOOR[q]) m(u + len * .22, y + .35, e - len * .22, y + h * .8, q === 'd' ? 6 : 7, q === 'd' ? C.paper : C.dark, .7, .03); return; }
    if (q === 'd') { const c = u + len / 2, w = Math.min(.95, len * .42); m(u, y, e, mudH - .06, 7, wd, 1, .02); m(c - w, mudH, c + w, y + h * .84, 6, C.paper, .62, .05); for (const [a, b, d, i] of [[c - w - .07, mudH - .07, c - w, y + h * .84 + .07], [c + w, mudH - .07, c + w + .07, y + h * .84 + .07], [c - .035, mudH, c + .035, y + h * .84], [c - w, y + h * .84, c + w, y + h * .84 + .07], [c - w, mudH - .07, c + w, mudH]]) m(a, b, d, i, 4, dr, .7, .075); }
    else if (q === 'W') { const c = u + len / 2, w = .42; m(c - w, y + h * .42, c + w, y + h * .74, 6, C.paper, .7, .05); for (const [a, b, d, i] of [[c - w - .06, y + h * .42 - .06, c + w + .06, y + h * .42], [c - w - .06, y + h * .74, c + w + .06, y + h * .74 + .06], [c - w - .06, y + h * .42, c - w, y + h * .74], [c + w, y + h * .42, c + w + .06, y + h * .74]]) m(a, b, d, i, 4, dr, .7, .075); m(u, y + h * .30, e, y + h * .35, 4, wd, 1, .03); }
    else if (q === 'p' || q === 'k') { const c = u + len / 2, w = q === 'k' ? .62 : len * .36; m(c - w, y + .06, c + w, y + h * .82, 7, q === 'k' ? mul(C.plank, .6) : C.plank, .6, .05); }
    else m(u, y + h * .48, e, y + h * .53, 4, wd, .8, .03);
  };
  const F = (s, a, o) => [s, a, Z + o], Bk = (s, a, o) => [-s, a, -Z - o], Rt = (s, a, o) => [X + n * bw + o, a, -s], Lt = (s, a, o) => [X - o, a, s];
  for (let i = 0; i < n; i++) { const u = X + i * bw, q = bays[i]; panel(q, u, bw, F); const b = q === 'o' ? (typeof back === 'string' && back[0] === 'p' ? 'p' : 'w') : q === 'g' ? 'g' : back.length > 1 ? back[i % back.length] : back; panel(b, -u - bw, bw, Bk);
    if (q === 'o' || q === 'g') { const e = u + bw, l = i === 0 || (bays[i - 1] !== q), r = i === n - 1 || (bays[i + 1] !== q); if (q === 'o') { g.box(u, y, -Z, e, y + floor, Z + .02, 4, mul(C.wood, 1.35)); g.quad([u, y, -Z + .06], [e, y, -Z + .06], [e, T, -Z + .06], [u, T, -Z + .06], 7, mul(C.plank, .8), .45); }
      g.quad([u, T - .02, -Z], [e, T - .02, -Z], [e, T - .02, Z], [u, T - .02, Z], 8, mul(C.wood, .45)); if (l) g.quad([u + .03, y, Z], [u + .03, y, -Z], [u + .03, T, -Z], [u + .03, T, Z], 3, mul(wall, .8), .45); if (r) g.quad([e - .03, y, -Z], [e - .03, y, Z], [e - .03, T, Z], [e - .03, T, -Z], 3, mul(wall, .8), .45); } }
  const ns = Math.max(1, Math.round(dep / 2.6)); for (let i = 0; i < ns; i++) { const s = -Z + i * dep / ns; if (bays[n - 1] !== 'o' || side !== 'o') panel(side, s, dep / ns, Rt); panel(side, s, dep / ns, Lt); }
  if (lo) return; const p2 = post / 2; for (let i = 0; i <= n; i++) for (const z of [Z, -Z]) { const x = X + i * bw; if (post > .28) g.lathe(x, y, z, [[p2, 0], [p2, h]], 8, 4, wd); else g.box(x - p2, y, z - p2, x + p2, T, z + p2, 4, wd, .5, false); }
  for (const z of [Z, -Z]) { g.box(X - .1, T - .24, z - .09, X + n * bw + .1, T, z + .09, 4, mul(pal === 'red' ? C.green : C.wood, .8)); } for (const x of [X, X + n * bw]) g.box(x - .08, T - .24, -Z, x + .08, T, Z, 4, mul(wd, .7));
  if (toe) { const t = bays.map((q, i) => q === 'd' || q === 'o' ? i : -1).filter(i => i >= 0); if (t.length) { const a = X + t[0] * bw, b = X + (t[t.length - 1] + 1) * bw; g.box(a, y + .30, Z + .08, b, y + .38, Z + toe, 4, mul(C.wood, 1.5)); for (let i = t[0]; i <= t[t.length - 1] + 1; i++) g.box(X + i * bw - .06, y, Z + toe - .14, X + i * bw + .06, y + .3, Z + toe - .02, 4, C.wood, 1, false); } }
}
export function base(g, w, d, h, { steps = 0, x = 0, z = 0, sx = 0, down = 1.6 } = {}) { // 기단: 땅이 기울어도 뜨지 않게 아래로 더 내린다
  g.box(x - w / 2, -down, z - d / 2, x + w / 2, h, z + d / 2, 5, C.stone); if (steps && !g.lod) { const n = Math.max(1, Math.round(h / .22)); for (const s of steps === 1 ? [sx] : [-w * .22, w * .22]) for (let i = 1; i < n; i++) g.box(x + s - 1.1, -.3, z + d / 2, x + s + 1.1, h - i * h / n, z + d / 2 + i * .32, 5, mul(C.stone, 1.08)); }
}
const chimney = (g, x, z, h) => { if (g.lod) return; g.lathe(x, -.3, z, [[.34, 0], [.30, h], [.36, h + .02], [.30, h + .16], [.12, h + .16]], 8, 3, C.mud); };

// 한 채: 기단+몸채+지붕
export function hall(g, { bays, bw = 2.6, dep = 5, h = 2.6, b = .7, roof = 'pal', H, over = 1.2, pal = 'plain', steps = 1, wall, side, back, post = .24, toe = 0, col, lift, floor }) {
  const W = bays.length * bw; base(g, W + 1.6, dep + 1.6, b, { steps }); body(g, { bays, bw, dep, h, y: b, pal, wall, side, back, post, toe, floor });
  const o = { L: W / 2 + over, D: dep / 2 + over, H: H ?? dep * .42 + .5, y: b + h, over, col }; if (roof === 'thatch') thatch(g, { ...o, L: W / 2 + .75, D: dep / 2 + .85, H: H ?? dep * .36 }); else tileRoof(g, { ...o, kind: roof, lift, wall: W / 2, soffit: pal === 'red' ? C.green : C.wood });
}

// ── 목록 ── 각 모형은 [그리는 함수, 바닥 반너비, 반깊이, 높이, (문이면) 막는 부분들]
const seq = (s) => s.split('');
// 성문 아래: 무지개문을 낸 돌 몸체. W 반너비, T 높이, Z 반두께, r 문 반너비, h 무지개가 시작되는 높이
function gateBase(g, W, T, Z, r, h) {
  for (const s of [-1, 1]) g.box(s < 0 ? -W : r, -2, -Z, s < 0 ? -r : W, T, Z, 5, C.stone); const A = 8, k = (T - h) * .72; for (let i = 0; i < A; i++) { const p = q => [-Math.cos(q) * r, h + Math.sin(q) * k], [x0, y0] = p(Math.PI * i / A), [x1, y1] = p(Math.PI * (i + 1) / A); g.quad([x0, y0, Z], [x1, y1, Z], [x1, T, Z], [x0, T, Z], 5, C.stone); g.quad([x1, y1, -Z], [x0, y0, -Z], [x0, T, -Z], [x1, T, -Z], 5, C.stone); g.quad([x0, y0, -Z], [x1, y1, -Z], [x1, y1, Z], [x0, y0, Z], 5, mul(C.stone, .6)); }
  g.quad([-r, T, Z], [r, T, Z], [r, T, -Z], [-r, T, -Z], 5, C.stone); if (!g.lod) for (const z of [Z - .2, .2 - Z]) g.beam([[-W, T, z], [W, T, z]], .35, .75, 5, mul(C.stone, 1.1));
  for (const s of [-1, 1]) { const x = s * (r - .05), e = Math.min(r, 1.9) + .2; g.quad([x, 0, -.2], [x, 0, -e], [x, h + .9, -e], [x, h + .9, -.2], 7, mul(C.plank, .7)); g.quad([x, 0, -e], [x, 0, -.2], [x, h + .9, -.2], [x, h + .9, -e], 7, mul(C.plank, .7)); }
}
// 문루: 붉은 기둥 위의 기와지붕. skirt면 위층을 받치는 낮은 지붕
function tower(g, T, n, bw, Z, h, H, skirt) {
  const W = n * bw, p = bw > 3.2 ? .26 : .19; for (let i = 0; i <= n; i++) for (const z of [-Z, Z]) g.lathe(-W / 2 + i * bw, T, z, [[p, 0], [p, h]], g.lod ? 4 : 8, 4, C.red); for (const z of [-Z, Z]) { g.box(-W / 2, T + h - .3, z - .1, W / 2, T + h, z + .1, 4, C.green); if (!g.lod) g.beam([[-W / 2, T, z], [W / 2, T, z]], .06, .7, 7, C.green); } tileRoof(g, { L: W / 2 + 1.6, D: Z + 1.6, H, y: T + h, kind: skirt ? 'woo' : 'pal', lift: .5, over: 1.5, soffit: C.green });
}
// 나룻배 몸통: L 길이, w 반너비. 이물과 고물이 들려 있다
function hull(g, L, w) {
  const n = g.lod ? 5 : 12, wd = mul(C.wood, 1.35), S = i => { const t = i / n * 2 - 1, q = Math.abs(t) ** 2.6; return { z: t * L / 2, w: w * (1 - .34 * q), y0: -.28 + .52 * q, y1: .42 + .42 * q }; };
  for (let i = 0; i < n; i++) { const a = S(i), b = S(i + 1), k = .82; for (const s of [-1, 1]) { const o = (p, y, e = 0) => [s * (p.w * (y ? 1 : k) - e), y ? p.y1 : p.y0, p.z]; const q = [o(a, 0), o(a, 1), o(b, 1), o(b, 0)], r = [o(b, 0, .07), o(b, 1, .07), o(a, 1, .07), o(a, 0, .07)]; g.quad(...(s > 0 ? q : q.reverse()), 4, wd); g.quad(...(s > 0 ? r : r.reverse()), 4, mul(wd, .7)); g.quad(...(s > 0 ? [o(a, 1), o(a, 1, .09), o(b, 1, .09), o(b, 1)] : [o(b, 1), o(b, 1, .09), o(a, 1, .09), o(a, 1)]), 4, mul(wd, 1.3)); } g.quad([-a.w * k, a.y0 + .1, a.z], [-b.w * k, b.y0 + .1, b.z], [b.w * k, b.y0 + .1, b.z], [a.w * k, a.y0 + .1, a.z], 7, mul(wd, .9)); }
  for (const i of [0, n]) { const a = S(i); g.quad([-a.w * .82, a.y0, a.z], [a.w * .82, a.y0, a.z], [a.w, a.y1, a.z], [-a.w, a.y1, a.z], 7, wd); } if (g.lod) return; for (const t of [-.5, -.05, .42]) g.box(-w * .93, .2, t * L / 2 - .14, w * .93, .27, t * L / 2 + .14, 4, mul(wd, 1.25)); g.beam([[.3, .75, -L * .36], [.75, .1, -L * .66]], .1, .07, 4, mul(wd, 1.2));
}
export const KIT = {
  // 민가
  cho3: [g => { hall(g, { bays: seq('kdd'), bw: 2.4, dep: 3.7, h: 2.05, b: .32, roof: 'thatch', wall: C.mud, steps: 0, post: .16, toe: .7, back: 'W' }); }, 4.4, 2.7, 4.2],
  cho4: [g => { hall(g, { bays: seq('kdod'), bw: 2.35, dep: 3.9, h: 2.1, b: .36, roof: 'thatch', wall: C.mud, steps: 0, post: .17, toe: .75, back: 'W' }); chimney(g, 5.1, -1.6, 1.9); }, 5.4, 2.8, 4.4],
  cho4n: [g => { hall(g, { bays: seq('kdod'), bw: 2.35, dep: 3.9, h: 2.1, b: .36, roof: 'thatch', wall: C.mud, steps: 0, post: .17, toe: .75, back: 'W' }); }, 5.4, 2.8, 4.4],
  choL: [g => { hall(g, { bays: seq('dod'), bw: 2.4, dep: 3.9, h: 2.1, b: .36, roof: 'thatch', wall: C.mud, steps: 0, post: .17, toe: .75, back: 'W', col: C.oldstraw }); g.at(-5.1, 0, 2.2, 1.5708, () => hall(g, { bays: seq('dkw'), bw: 2.3, dep: 3.5, h: 2.0, b: .34, roof: 'thatch', wall: C.mud, steps: 0, post: .16, back: 'w', col: C.oldstraw })); }, 6.8, 5, 4.4],
  shed: [g => { hall(g, { bays: seq('ow'), bw: 2.1, dep: 2.7, h: 1.8, b: .12, roof: 'thatch', wall: C.mud, steps: 0, post: .14, back: 'w', floor: .02, col: C.oldstraw }); }, 2.8, 1.9, 3.2],
  giL: [g => { hall(g, { bays: seq('ddoodd'), bw: 2.5, dep: 4.8, h: 2.45, b: .65, roof: 'pal', post: .2, toe: .9, back: 'W', H: 2.3 }); g.at(-8.6, 0, 3.4, 1.5708, () => hall(g, { bays: seq('dkkd'), bw: 2.4, dep: 4, h: 2.3, b: .55, roof: 'mat', post: .18, back: 'W', steps: 0, H: 1.9, over: .9 })); chimney(g, 8, -3.6, 2.3); }, 11, 7.5, 6],
  gi5: [g => { hall(g, { bays: seq('ddood'), bw: 2.5, dep: 4.7, h: 2.45, b: .7, roof: 'pal', post: .2, toe: .9, back: 'W', H: 2.25 }); chimney(g, 6.6, -3.5, 2.3); }, 7.2, 3.6, 6],
  gimun: [g => { hall(g, { bays: seq('pwg'), bw: 2.4, dep: 3, h: 2.2, b: .18, roof: 'mat', steps: 0, post: .18, back: 'w', H: 1.35, over: .7 }); }, 3.8, 1.9, 4, [[-3.6, 1.2]]],
  // 관아
  dong7: [g => hall(g, { bays: seq('ddooodd'), bw: 2.9, dep: 7.2, h: 3.2, b: 1.05, steps: 2, post: .34, back: 'Wp', toe: 1, H: 3.7, over: 1.6, lift: .5 }), 11.2, 4.6, 8.4],
  dong5: [g => hall(g, { bays: seq('doood'), bw: 2.8, dep: 6.2, h: 2.9, b: .9, steps: 1, post: .30, back: 'Wp', toe: .9, H: 3.1, over: 1.4, lift: .42 }), 8, 4, 7.4],
  seon: [g => hall(g, { bays: seq('ddooooodd'), bw: 3, dep: 9, h: 3.6, b: 1.3, steps: 2, post: .4, pal: 'red', back: 'Wp', toe: 1, H: 4.6, over: 1.9, lift: .62 }), 14.4, 5.4, 10],
  naea: [g => { hall(g, { bays: seq('ddood'), bw: 2.6, dep: 5, h: 2.5, b: .7, post: .22, toe: .9, back: 'W', H: 2.4 }); g.at(7.6, 0, 3.2, -1.5708, () => hall(g, { bays: seq('dkk'), bw: 2.4, dep: 4.2, h: 2.4, b: .6, roof: 'mat', post: .2, steps: 0, H: 2, over: .9 })); }, 9.9, 6.6, 6],
  gaeksa: [g => { // 가운데 정청은 높이고 양쪽에 익헌을 붙인다
    hall(g, { bays: seq('ddd'), bw: 3.1, dep: 7.4, h: 3.9, b: 1.05, roof: 'mat', steps: 1, post: .38, pal: 'red', back: 'w', H: 3.7, over: 1.4, lift: .3 }); for (const s of [-1, 1]) g.at(s * 9.9, 0, 0, 0, () => hall(g, { bays: seq(s < 0 ? 'ood' : 'doo'), bw: 3.1, dep: 6.4, h: 2.9, b: .85, roof: 'pal', steps: 0, post: .32, pal: 'red', back: 'p', H: 3, over: 1.3, lift: .4 })); }, 15.6, 4.6, 9],
  geun: [g => { // 근정전: 두 단 월대 위 겹지붕
    g.box(-21, -2, -16, 21, 1.1, 20, 5, C.stone); g.box(-18, 1.1, -13, 18, 2.2, 16, 5, C.stone); if (!g.lod) for (let i = 0; i < 6; i++) g.box(-3, -.3, 16 + i * .4, 3, 2.2 - i * .36, 16.4 + i * .4, 5, C.stone);
    g.at(0, 2.2, 0, 0, () => { body(g, { bays: seq('ddddd'), bw: 5.2, dep: 17, h: 5.4, y: .4, pal: 'red', side: 'd', back: 'd', post: .6 }); tileRoof(g, { L: 16.4, D: 11.9, H: 5, y: 5.8, kind: 'woo', lift: 1, over: 3, soffit: C.green }); body(g, { bays: seq('ddddd'), bw: 4, dep: 11, h: 3.4, y: 8, pal: 'red', side: 'd', back: 'd', post: .45 }); tileRoof(g, { L: 13.2, D: 8.6, H: 5.2, y: 11.4, kind: 'pal', lift: .9, over: 2.6, soffit: C.green }); }); }, 21, 17, 18],
  samun: [g => { hall(g, { bays: seq('ggg'), bw: 2.7, dep: 3.6, h: 3, b: .2, roof: 'mat', steps: 0, post: .3, pal: 'red', H: 1.9, over: 1, lift: .3 }); for (const x of [-2.7, 0, 2.7]) for (const s of [-1, 1]) g.quad([x + s * 1.2, .25, 0], [x + s * 1.2, .25, -1.15], [x + s * 1.2, 2.9, -1.15], [x + s * 1.2, 2.9, 0], 7, C.red, .7), g.quad([x + s * 1.2, .25, -1.15], [x + s * 1.2, .25, 0], [x + s * 1.2, 2.9, 0], [x + s * 1.2, 2.9, -1.15], 7, C.red, .7); }, 4.8, 2.3, 5.4, []],
  munru: [g => { // 아문: 아래는 문간, 위는 누마루
    const bw = 3.1, W = bw * 3, d = 5, Z = d / 2; base(g, W + 1.4, d + 1.2, .22); for (let i = 0; i <= 3; i++) for (const z of [-Z, Z]) { const x = -W / 2 + i * bw; g.lathe(x, .2, z, [[.24, 0], [.24, .5], [.19, .5], [.19, 5.9]], g.lod ? 4 : 8, 4, C.red); }
    g.box(-W / 2 - .5, 3.05, -Z - .5, W / 2 + .5, 3.3, Z + .5, 4, mul(C.wood, 1.2)); g.quad([-W / 2 - .5, 3.05, -Z - .5], [W / 2 + .5, 3.05, -Z - .5], [W / 2 + .5, 3.05, Z + .5], [-W / 2 - .5, 3.05, Z + .5], 8, mul(C.wood, .6)); for (const [a, b, c, e] of [[-W / 2 - .45, Z + .45, W / 2 + .45, Z + .45], [-W / 2 - .45, -Z - .45, W / 2 + .45, -Z - .45], [-W / 2 - .45, -Z - .45, -W / 2 - .45, Z + .45], [W / 2 + .45, -Z - .45, W / 2 + .45, Z + .45]]) { g.beam([[a, 3.95, b], [c, 3.95, e]], .1, .1, 4, C.red); if (!g.lod) { g.beam([[a, 3.35, b], [c, 3.35, e]], .05, .34, 7, C.green); const n = Math.round(Math.hypot(c - a, e - b) / 1.5); for (let i = 0; i <= n; i++) { const x = mix(a, c, i / n), z = mix(b, e, i / n); g.box(x - .05, 3.3, z - .05, x + .05, 4, z + .05, 4, C.red); } } }
    for (const z of [-Z, Z]) g.box(-W / 2 - .1, 5.65, z - .1, W / 2 + .1, 5.95, z + .1, 4, C.green); for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const x = -W / 2 + (i + .5) * bw + s * 1.35; g.quad([x, .25, 0], [x, .25, -1.3], [x, 2.9, -1.3], [x, 2.9, 0], 7, C.red, .7); g.quad([x, .25, -1.3], [x, .25, 0], [x, 2.9, 0], [x, 2.9, -1.3], 7, C.red, .7); }
    tileRoof(g, { L: W / 2 + 1.7, D: Z + 1.7, H: 2.9, y: 5.95, kind: 'pal', lift: .55, over: 1.6, soffit: C.green }); }, 5.6, 3.2, 9, []],
  cheong6: [g => hall(g, { bays: seq('ddoodd'), bw: 2.5, dep: 4.8, h: 2.4, b: .6, post: .22, toe: .85, back: 'W', H: 2.2 }), 8.2, 3.6, 6],
  haeng: [g => hall(g, { bays: seq('dpdd'), bw: 2.5, dep: 3.6, h: 2.2, b: .4, roof: 'mat', steps: 0, post: .18, back: 'w', H: 1.6, over: .8 }), 5.4, 2.4, 4.6],
  chang: [g => hall(g, { bays: seq('pppppp'), bw: 2.8, dep: 5.4, h: 2.7, b: .5, roof: 'mat', steps: 0, post: .24, back: 'w', H: 2.4, over: .9, wall: C.lime }), 8.8, 3.3, 6],
  ok: [g => hall(g, { bays: seq('ppp'), bw: 2.5, dep: 3.6, h: 2, b: .4, roof: 'mat', steps: 0, post: .24, back: 'w', H: 1.5, over: .7, wall: C.mud }), 4.2, 2.3, 4.2],
  daeseong: [g => hall(g, { bays: seq('ddd'), bw: 3, dep: 7, h: 3.4, b: 1.2, roof: 'mat', steps: 2, post: .36, pal: 'red', back: 'w', H: 3.4, over: 1.3, lift: .3 }), 5.6, 4.5, 8.6],
  myeong: [g => hall(g, { bays: seq('doood'), bw: 2.7, dep: 6, h: 2.8, b: .8, roof: 'mat', steps: 1, post: .3, back: 'p', H: 2.7, over: 1.1 }), 7.8, 3.9, 7],
  hong: [g => { for (const x of [-1.9, 1.9]) g.lathe(x, -.5, 0, [[.15, 0], [.12, 6.4]], g.lod ? 4 : 8, 4, mul(C.red, 1.5)); for (const y of [4.7, 5.3]) g.beam([[-2.2, y, 0], [2.2, y, 0]], .12, .12, 4, mul(C.red, 1.5)); if (!g.lod) for (let i = -9; i <= 9; i++) g.box(i * .2 - .02, 4.6, -.02, i * .2 + .02, 6.1 + (Math.abs(i) < 2 ? .5 : 0), .02, 4, mul(C.red, 1.5)); }, 2.2, .3, 6.5, [[-2.1, -1.7], [1.7, 2.1]]],
  // 성문: 돌 육축에 홍예, 위에 문루
  seong: [g => { gateBase(g, 8, 4.9, 3.6, 2, 2.1); tower(g, 4.9, 3, 3, 2.2, 2.7, 2.6); }, 8, 3.6, 11, [[-8, -2], [2, 8]]],
  seong0: [g => gateBase(g, 8, 4.9, 3.6, 2, 2.1), 8, 3.6, 5.6, [[-8, -2], [2, 8]]], // 문루가 없던 때
  dae: [g => { // 숭례문·흥인지문: 두 층 문루
    gateBase(g, 13.5, 6.6, 5.2, 2.7, 3.1); tower(g, 6.6, 5, 3.5, 3.3, 3.1, 2.3, 1); g.box(-7.4, 11, -2.3, 7.4, 13.4, 2.3, 7, C.red); tower(g, 11.1, 5, 2.9, 2.4, 2.4, 3.6); }, 13.5, 5.2, 18.5, [[-13.5, -2.7], [2.7, 13.5]]],
  dae0: [g => gateBase(g, 13.5, 6.6, 5.2, 2.7, 3.1), 13.5, 5.2, 7.3, [[-13.5, -2.7], [2.7, 13.5]]],
  // 배: 바닥이 넓적한 나룻배, 누런 돛을 단 짐배
  boat: [g => hull(g, 9.6, 1.25), 1.3, 4.8, 1],
  sail: [g => { hull(g, 14, 1.7); g.lathe(0, 0, .6, [[.13, 0], [.09, 9.4]], g.lod ? 4 : 7, 4, mul(C.wood, 1.4)); const n = g.lod ? 2 : 6; g.surf(3, n, (a, b) => { const x = (a - .5) * (4.6 - b * .5); return [x, 1.7 + b * 6.8, .75 + .55 * Math.sin(Math.PI * a) * (1 - b * .4), x, b * 6.8]; }, 2, [.36, .235, .085]); if (!g.lod) for (let i = 0; i <= 6; i++) g.box(-2.25 + i * .04, 1.7 + i * 1.13, .68, 2.25 - i * .04, 1.76 + i * 1.13, .74, 4, C.wood); g.box(-1.1, .35, -5.2, 1.1, 1.5, -2.6, 2, C.oldstraw); }, 1.8, 7, 9.5],
  // 살림·길가
  jang: [g => { if (g.lod) return; g.box(-1.3, -.4, -.8, 1.3, .22, .8, 5, C.stone); let i = 0; for (const [x, z, s] of [[-.9, -.35, 1], [-.3, -.4, 1.1], [.35, -.35, .95], [.95, -.4, .85], [-.95, .3, .6], [-.5, .35, .5], [-.05, .3, .65], [.45, .35, .45], [.9, .32, .6]]) { g.lathe(x, .22, z, [[.20 * s, 0], [.36 * s, .38 * s], [.33 * s, .68 * s], [.24 * s, .80 * s], [.31 * s, .82 * s], [.05, .92 * s]], 9, 9, mul(C.jar, .85 + .3 * ((i++ * 7 % 5) / 5))); } }, 1.4, .9, 1.2],
  byeo: [g => { g.lathe(0, -.2, 0, [[1.2, 0], [1.25, 1.1], [.85, 1.9], [.12, 2.7]], g.lod ? 6 : 14, 2, C.straw); }, 1.2, 1.2, 2.6],
  well: [g => { if (g.lod) return; for (const [a, b, c, d] of [[-.8, .6, .8, .8], [-.8, -.8, .8, -.6], [-.8, -.6, -.6, .6], [.6, -.6, .8, .6]]) g.box(a, -.4, b, c, .62, d, 5, C.stone); g.quad([-.6, .1, .6], [.6, .1, .6], [.6, .1, -.6], [-.6, .1, -.6], 0, [.01, .015, .02]); }, .9, .9, .7],
  seung: [g => { for (const x of [-.7, .7]) { g.lathe(x, -.4, 0, [[.17, 0], [.18, 1.7], [.22, 1.9], [.21, 2.35], [.28, 2.4], [.26, 2.62], [.10, 2.7]], g.lod ? 5 : 9, 4, mul(C.wood, 1.5)); if (!g.lod) { for (const s of [-1, 1]) { g.lathe(x + s * .08, 1.72, .2, [[0, 0], [.055, .03], [.055, .09], [0, .12]], 6, 0, C.white); } g.box(x - .035, 1.52, .19, x + .035, 1.74, .27, 4, mul(C.wood, 1.7)); g.box(x - .10, 1.40, .18, x + .10, 1.46, .22, 0, C.red); g.box(x - .07, .55, .17, x + .07, 1.25, .195, 0, C.white); } } }, 1, .3, 2.6],
  sot: [g => { for (const [x, h] of [[0, 5.2], [.9, 4.4]]) { g.lathe(x, -.4, 0, [[.07, 0], [.04, h]], 5, 4, C.wood); g.box(x - .28, h - .4, -.06, x + .22, h - .27, .06, 4, C.wood); g.box(x + .16, h - .3, -.03, x + .3, h - .12, .03, 4, C.wood); } }, .3, .3, 5],
  biseok: [g => { for (let i = 0; i < 5; i++) { const x = (i - 2) * 1.35, h = 1.3 + (i * 7 % 3) * .16; g.box(x - .42, -.3, -.28, x + .42, .22, .28, 5, C.stone); g.box(x - .27, .2, -.09, x + .27, h, .09, 5, mul(C.stone, .8)); g.box(x - .36, h, -.17, x + .36, h + .2, .17, 5, C.stone); } }, 3.3, .4, 1.6],
  flag: [g => { g.lathe(0, -.4, 0, [[.08, 0], [.05, 8.4]], 6, 4, C.wood); g.quad([.06, 6.3, 0], [2.5, 6.15, .12], [2.5, 7.75, .12], [.06, 7.9, 0], 10, C.white, 1, [0, 0, 1, 1]); g.quad([2.5, 6.15, .12], [.06, 6.3, 0], [.06, 7.9, 0], [2.5, 7.75, .12], 10, C.white, 1, [1, 0, 0, 1]); }, .2, .2, 8],
  jeonsin: [g => { g.lathe(0, -.8, 0, [[.13, 0], [.09, 7.8]], 6, 4, mul(C.wood, 1.2)); for (const y of [6.3, 6.8]) { g.box(-.7, y, -.05, .7, y + .1, .05, 4, C.wood); for (const x of [-.6, .6]) g.box(x - .04, y + .1, -.04, x + .04, y + .24, .04, 0, C.white); } }, .2, .2, 7.8],
  stall: [g => { for (const x of [-2.2, 2.2]) for (const z of [-1.2, 1.2]) g.box(x - .07, -.3, z - .07, x + .07, 2.15, z + .07, 4, C.wood); thatch(g, { L: 2.8, D: 1.8, H: .75, y: 2.1, col: C.oldstraw }); if (!g.lod) { g.box(-1.9, .5, -.6, 1.9, .58, .7, 4, mul(C.wood, 1.5)); for (let i = 0; i < 6; i++) g.lathe(-1.5 + i * .6, .58, .05 + (i % 2) * .2, [[.13, 0], [.22, .14], [.18, .16], [0, .2 + (i % 3) * .05]], 7, i % 2 ? 9 : 2, i % 2 ? C.jar : C.straw); } }, 2.6, 1.6, 3],
  sajik: [g => { g.box(-4, -1.5, -4, 4, .8, 4, 5, C.stone); g.box(-.25, .8, -.25, .25, 1.4, .25, 5, C.stone); }, 4, 4, 1],
  pave: [g => { hall(g, { bays: seq('ooo'), bw: 2.8, dep: 5.4, h: 2.7, b: .9, roof: 'pal', post: .3, pal: 'red', back: 'o', side: 'o', H: 2.6, over: 1.5, lift: .5 }); }, 5.4, 3.6, 7],
};
// 벽에 난 문간이 있는 집의 막는 부분은 기본으로 바닥 전체다
export function model(id, lod) { const g = new Geo(lod); KIT[id][0](g); return g.build(); }

// ── 재질 셰이더(조명은 걷기 화면의 공통 함수를 쓴다) ──
export const MAT = `
vec3 bldMat(float m, vec2 uv, vec3 col, vec3 P, inout vec3 n, float d, float sd){
 float px=max(fwidth(uv.x)+fwidth(uv.y),.0001); vec4 a=texture2D(noise,uv*.043+sd), b=texture2D(noise,uv*.31+sd*.7); vec3 c=col; vec3 up=vec3(0.,1.,0.); vec3 t=normalize(cross(abs(n.y)>.95?vec3(0.,0.,1.):up,n)), w=cross(n,t);
 if(m<.5){ c*=.8+.4*a.y; }
 else if(m<1.5){ float x=uv.x/.30, k=fract(x)-.5, r=cos(k*6.2832), v=fract(uv.y/.34), vis=1.-smoothstep(.10,.30,px); c*=.68+.75*mix(.5,a.z,.8); c*=mix(1.,(.52+.75*smoothstep(-.3,.6,r))*(1.-.35*smoothstep(.80,1.,v)),vis); n=normalize(n-t*sin(k*6.2832)*.85*vis*step(-.35,r)); c=mix(c,vec3(.075,.085,.055),smoothstep(.66,.9,a.w)*.22); }
 else if(m<2.5){ float f=texture2D(noise,vec2(uv.x*1.9,uv.y*.16)+sd).w, l=fract(uv.y/.55+a.x*.7), vis=1.-smoothstep(.05,.4,px); c*=.55+.85*mix(.5,f,vis)+.25*(a.y-.5); c*=1.-.34*vis*smoothstep(.78,1.,l); vec2 q=abs(fract(vec2(uv.x/1.25,uv.y/1.1))-.5); c=mix(c,vec3(.17,.12,.065),vis*.7*(1.-smoothstep(.015,.035,.5-max(q.x,q.y)))); n=normalize(n+t*(f-.5)*.9*vis); }
 else if(m<3.5){ c*=.74+.30*a.x+.22*b.z; c=mix(c,vec3(.17,.125,.08),(1.-smoothstep(.0,.55,uv.y-.1*a.y))*.45); }
 else if(m<4.5){ float g=texture2D(noise,vec2(uv.x*2.6,uv.y*.11)+sd).w; c*=.6+.8*g; }
 else if(m<5.5){ vec2 q=uv/vec2(.58,.34); q.y+=(texture2D(noise,vec2(uv.x*.021,uv.y*.09)+sd).x-.5)*.9; float row=floor(q.y), rh=fract(sin(row*17.31+sd)*431.7); q.x=q.x*(.65+.75*rh)+rh*9.+(texture2D(noise,vec2(uv.x*.05,row*.17)).y-.5)*1.3; vec2 id=vec2(floor(q.x),row), f=fract(q); f.y+=(fract(sin(dot(id,vec2(4.1,9.7)))*913.)-.5)*.16; vec2 e=min(f,1.-f); float h=fract(sin(dot(id,vec2(12.98,78.23))+sd)*4375.5), vis=1.-smoothstep(.10,.45,px); float j=smoothstep(.02,.20,min(e.x*1.5,e.y)); vec3 tn=mix(vec3(1.05,.98,.88),vec3(.94,.98,1.),fract(h*5.3)); c*=mix(vec3(.80),(.70+.36*h)*tn*mix(.36,1.,j),vis)*(.70+.6*b.y); n=normalize(n+(t*(fract(h*7.)-.5+(.5-f.x)*(1.-j)*1.6)+w*(fract(h*13.)-.5+(.5-f.y)*(1.-j)*1.6))*.34*vis); c=mix(c,vec3(.10,.11,.06),smoothstep(.55,.85,a.w)*.35); }
 else if(m<6.5){ vec2 q=uv; float gx=abs(fract(q.x/.085)-.5), gy=abs(fract(q.y/.42)-.5), vis=1.-smoothstep(.02,.07,px); float s=max(step(.40,gx),step(.44,gy)*step(.3,fract(q.y/1.26))); c=mix(c*mix(1.,.72,1.-vis),vec3(.10,.065,.04),s*vis*.9); c*=.86+.2*a.x; }
 else if(m<7.5){ float k=fract(uv.x/.24), vis=1.-smoothstep(.04,.2,px), g=texture2D(noise,vec2(uv.x*1.7,uv.y*.09)+sd).w; c*=(.6+.75*g)*mix(1.,.45+.55*smoothstep(0.,.10,min(k,1.-k)),vis); }
 else if(m<8.5){ float k=abs(fract(uv.x/.36)-.5), vis=1.-smoothstep(.06,.3,px); c*=mix(.8,.42+1.15*smoothstep(.12,.22,.5-k),vis); }
 else if(m<9.5){ c*=.85+.3*a.x; }
 else if(m>10.5){ vec2 q=P.xz*.35; vec2 r=texture2D(noise,q*.21+sd).xy-.5; n=normalize(vec3(r.x*.25,1.,r.y*.25)); float f=pow(1.-clamp(dot(n,normalize(cameraPosition-P)),0.,1.),4.); c=mix(c,vec3(.20,.27,.31),.12+.75*f); }
 else { vec2 q=(uv-.5)*vec2(1.5,1.); float r=length(q); c=vec3(.70,.69,.64); if(r<.25){ vec2 z=mat2(.83,.55,-.55,.83)*q; float s=z.y; if(length(z-vec2(-.125,0.))<.125) s=1.; if(length(z-vec2(.125,0.))<.125) s=-1.; c=s>0.?vec3(.55,.03,.035):vec3(.02,.06,.26); } else { vec2 g=abs(q); vec2 z=g-vec2(.50,.30); z=mat2(.83,.55,-.55,.83)*z; float bar=step(abs(z.y),.085)*step(abs(z.x),.012)+step(abs(z.y),.085)*step(abs(abs(z.x)-.04),.012); c=mix(c,vec3(.02),clamp(bar,0.,1.)); } }
 return c; }
`;
