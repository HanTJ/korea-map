// 타일 디코딩 워커: 고도 PNG(16bit)를 캔버스 없이 정확히 풀고, 정점 고도와 경사 텍스처를 만든다.
let OFF = 5000, BASE = '';
const grids = new Map();
const lru = (m, k, v, n) => { m.delete(k); m.set(k, v); while (m.size > n) m.delete(m.keys().next().value); return v; };

async function inflate(parts) {
  const s = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function png(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf); let p = 8, w, h, id = [];
  while (p < b.length) {
    const n = dv.getUint32(p), t = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    if (t === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); } else if (t === 'IDAT') id.push(b.subarray(p + 8, p + 8 + n));
    p += n + 12;
  }
  const r = await inflate(id), c = 3, s = w * c, H = new Uint16Array(w * h), L = new Uint8Array(w * h);
  let prev = new Uint8Array(s), cur = new Uint8Array(s);
  for (let y = 0, i = 0; y < h; y++) {
    const f = r[i++];
    for (let x = 0; x < s; x++) {
      const a = x >= c ? cur[x - c] : 0, u = prev[x], v = x >= c ? prev[x - c] : 0; let k = 0;
      if (f === 1) k = a; else if (f === 2) k = u; else if (f === 3) k = (a + u) >> 1;
      else if (f === 4) { const e = a + u - v, A = Math.abs(e - a), B = Math.abs(e - u), C = Math.abs(e - v); k = A <= B && A <= C ? a : B <= C ? u : v; }
      cur[x] = r[i++] + k;
    }
    for (let x = 0, q = y * w; x < w; x++, q++) { H[q] = cur[x * 3] << 8 | cur[x * 3 + 1]; L[q] = cur[x * 3 + 2]; }
    [prev, cur] = [cur, prev];
  }
  return { w, h, H, L };
}
async function get(url, tries = 3) {
  for (let t = 0; ; t++) try { const r = await fetch(BASE + url); if (!r.ok) throw new Error(url + ' ' + r.status); return r; } catch (e) { if (t >= tries - 1) throw e; await new Promise(r => setTimeout(r, 500 * (t + 1))); }
}
function grid(url) { // 진행 중인 요청도 공유
  if (grids.has(url)) return lru(grids, url, grids.get(url), 14);
  const p = get(url).then(r => r.arrayBuffer()).then(png); p.catch(() => grids.delete(url));
  return lru(grids, url, p, 14);
}
const blobs = new Map();
function blob(url) {
  if (blobs.has(url)) return lru(blobs, url, blobs.get(url), 24);
  const p = get(url).then(r => r.blob()); p.catch(() => blobs.delete(url));
  return lru(blobs, url, p, 24);
}
// 경사 인코딩: 부호있는 제곱근. 바다/해안: 128 기준 위=육지 아래=수심
const eS = s => Math.max(0, Math.min(255, 128 + 127 * Math.sign(s) * Math.sqrt(Math.min(1, Math.abs(s) / 2))));
const eH = h => h >= 0 ? Math.min(255, 128 + h * 4) : Math.max(0, 128 - Math.sqrt(-h) * 2.2);
function surf(g, x0, y0, n, out, cell, sc) { // g의 (x0,y0)부터 n칸을 out² 텍스처로
  const T = new Uint8Array(out * out * 4), { w, h, H, L } = g, k = n / out;
  const at = (x, y) => { x = Math.max(0, Math.min(w - 1.001, x)); y = Math.max(0, Math.min(h - 1.001, y)); const i = x | 0, j = y | 0, a = x - i, b = y - j, q = j * w + i; return ((H[q] * (1 - a) + H[q + 1] * a) * (1 - b) + (H[q + w] * (1 - a) + H[q + w + 1] * a) * b) / sc - OFF; };
  const d = Math.max(1, k * .75);
  for (let j = 0, q = 0; j < out; j++) for (let i = 0; i < out; i++, q += 4) {
    const x = x0 + (i + .5) * k, y = y0 + (j + .5) * k;
    const xa = Math.max(0, x - d), xb = Math.min(w - 1, x + d), ya = Math.max(0, y - d), yb = Math.min(h - 1, y + d);
    T[q] = eS((at(xb, y) - at(xa, y)) / ((xb - xa) * cell)); T[q + 1] = eS((at(x, yb) - at(x, ya)) / ((yb - ya) * cell));
    T[q + 2] = eH(at(x, y)); const lc = L[Math.min(h - 1, Math.round(y)) * w + Math.min(w - 1, Math.round(x))];
    T[q + 3] = lc === 1 ? 255 : 0;
  }
  return T;
}
onmessage = async ({ data: m }) => {
  if (m.init) { OFF = m.off; BASE = m.base; return; }
  try {
    if (m.type === 'node') { // 지도 타일
      const [g, b] = await Promise.all([grid(m.h), blob(m.i)]);
      const s = m.sub, n = (g.w - 1) * s.w, x0 = (g.w - 1) * s.x, y0 = (g.h - 1) * s.y, V = m.seg + 1, hs = new Float32Array(V * V); let lo = 1e9, hi = -1e9;
      for (let j = 0, q = 0; j < V; j++) for (let i = 0; i < V; i++, q++) {
        const x = Math.min(g.w - 1, x0 + i / m.seg * n), y = Math.min(g.h - 1, y0 + j / m.seg * n), a = x | 0, c = y | 0, a1 = Math.min(g.w - 1, a + 1), c1 = Math.min(g.h - 1, c + 1), fx = x - a, fy = y - c;
        const v = ((g.H[c * g.w + a] * (1 - fx) + g.H[c * g.w + a1] * fx) * (1 - fy) + (g.H[c1 * g.w + a] * (1 - fx) + g.H[c1 * g.w + a1] * fx) * fy) / (m.scale || 1) - OFF;
        hs[q] = Math.max(0, v); if (hs[q] < lo) lo = hs[q]; if (hs[q] > hi) hi = hs[q];
      }
      const res = Math.min(256, Math.max(64, n | 0)), tex = surf(g, x0, y0, n, res, m.cell / n, m.scale || 1);
      const img = await createImageBitmap(b, Math.round(m.iw * s.x), Math.round(m.ih * s.y), Math.round(m.iw * s.w), Math.round(m.ih * s.h || m.ih * s.w), { resizeWidth: m.px, resizeHeight: m.px, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      postMessage({ id: m.id, hs, lo, hi, tex, res, img }, [hs.buffer, tex.buffer, img]);
    } else if (m.type === 'grid') { // 걷기용 원본 격자
      const g = await grid(m.h); const H = g.H.slice(), L = g.L.slice(); postMessage({ id: m.id, w: g.w, h: g.h, H, L }, [H.buffer, L.buffer]);
    } else if (m.type === 'img') {
      const b = await blob(m.i), o = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }; if (m.px) { o.resizeWidth = m.px; o.resizeHeight = m.py || m.px; o.resizeQuality = 'high'; }
      const img = await (m.crop ? createImageBitmap(b, ...m.crop, o) : createImageBitmap(b, o)); postMessage({ id: m.id, img }, [img]);
    }
  } catch (e) { postMessage({ id: m.id, error: String(e && e.message || e) }); }
};
