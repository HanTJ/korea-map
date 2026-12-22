import * as THREE from './vendor/three.module.min.js';
import { initData, loadOver, M, over, ll2w, w2ll, lon2u, lat2v, clamp, W } from './geo.js';
import { MapView, noiseTexture } from './map.js';
import { WalkView } from './walk.js';
import { SPOTS, LABELS, CATS } from './places.js';
import { Era, STOPS, reign, phase, Y0, Y1 } from './era.js';

const $ = s => document.querySelector(s), el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };
const mobile = matchMedia('(pointer:coarse)').matches || innerWidth < 760, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const load = $('#load'), bar = $('#bar'), msg = $('#msg'); let mode = 'boot', sel = null, map, walk, renderer, ratio, noise;
const fail = t => { load.classList.remove('off'); msg.textContent = t; bar.hidden = true; };
const loading = (t, v) => { load.classList.remove('off'); bar.hidden = false; msg.textContent = t; bar.value = v; };

async function boot() {
  try { renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: true, powerPreference: 'high-performance' }); } catch { return fail('이 브라우저에서는 3D(WebGL2)를 쓸 수 없습니다. 최신 Chrome이나 Safari로 열어 주세요.'); }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.setClearColor(0x06131a, 1); // 셰이더에서 직접 톤매핑·감마 처리
  ratio = Math.min(devicePixelRatio || 1, mobile ? 2 : 1.75); noise = noiseTexture(256); noise.anisotropy = 4;
  try { await initData(); bar.value = .08; await loadOver(); bar.value = .2; map = new MapView(renderer, noise, mobile); size(); await map.preload(v => bar.value = .2 + .8 * v); } catch (e) { console.error(e); return fail('지형 데이터를 불러오지 못했습니다. 연결을 확인하고 새로고침해 주세요.'); }
  Object.assign(map.s, map.home()); map.on = true; map.bind($('#gl'), tap); map.place(); mode = 'map'; ui(); labels(); requestAnimationFrame(tick);
  load.classList.add('off'); document.body.classList.remove('loading'); route(); addEventListener('hashchange', route);
}
function size() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); map?.resize(w, h); walk?.resize(w, h); }
addEventListener('resize', () => { if (renderer) size(); });
function route() { const h = location.hash.slice(1); if (/^y\d{4}$/.test(h) && mode === 'map') { openEra(+h.slice(1)); return; } const w = h.startsWith('walk-'), s = SPOTS.find(s => s.id === (w ? h.slice(5) : h)); if (s && w && mode === 'map') startWalk(s); else if (s && mode === 'map' && sel !== s) choose(s); }
const hash = h => { try { history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch {} };

// ── 지도 화면 ──
let cat = 'all';
function ui() {
  const cats = $('#cats'), cards = $('#cards');
  for (const [id, n] of CATS) { const b = el('button'); b.textContent = n; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', id === cat); b.onclick = () => { cat = id; [...cats.children].forEach(c => c.setAttribute('aria-selected', c === b)); fill(); }; cats.append(b); }
  const ov = new Image(); ov.src = new URL('../data/over.webp', import.meta.url).href;
  const r = M.z7, nx = r.x1 - r.x0 + 1, ny = r.y1 - r.y0 + 1;
  function fill() { cards.replaceChildren(...SPOTS.filter(s => cat === 'all' || s.cat === cat).map(s => { const b = el('button'), t = el('b'), h = el('span'); t.textContent = s.name; h.textContent = s.h ? s.h.toLocaleString() + 'm' : s.area; b.append(t, h); const z = 8, fx = (lon2u(s.lon) * 128 - r.x0) / nx, fy = (lat2v(s.lat) * 128 - r.y0) / ny, bw = 150 * nx * z / 4, bh = bw * ny / nx; b.style.backgroundImage = `url(${ov.src})`; b.style.backgroundSize = `${bw}px ${bh}px`; b.style.backgroundPosition = `${75 - fx * bw}px ${46 - fy * bh}px`; b.onclick = () => choose(s); return b; })); cards.scrollLeft = 0; }
  fill();
  $('#tilt').onclick = () => { map.fly(map.s.pitch > .25 ? { pitch: 0 } : { pitch: 1.02, dist: map.s.dist > 1100 ? map.s.dist * .74 : map.s.dist }, still ? 1 : 900); };
  $('#north').onclick = () => map.fly({ yaw: 0, pitch: 0 }, still ? 1 : 700);
  $('#zin').onclick = () => map.fly({ dist: Math.max(3.2, map.s.dist * .5) }, 350); $('#zout').onclick = () => map.fly({ dist: Math.min(map.home().dist, map.s.dist * 2) }, 350);
  $('#home').onclick = () => { unpick(); map.fly(map.home(), still ? 1 : 1500); }; $('#close').onclick = unpick; $('#go').onclick = () => sel && startWalk(sel);
  $('#find').onclick = () => { $('#search').hidden = false; hits(''); $('#q').value = ''; $('#q').focus(); }; $('#qx').onclick = () => $('#search').hidden = true; $('#q').oninput = e => hits(e.target.value);
  $('#old').onclick = () => eraOn() ? closeEra() : openEra();
  $('#cr').onclick = () => { const p = $('#credit p'); p.hidden = !p.hidden; };
  addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#search').hidden) $('#search').hidden = true; else if (mode === 'walk') endWalk(); else if (sel) unpick(); else if (eraOn()) closeEra(); } });
  walkUI();
}
// ── 조선시대 행정구역 ──
let era; const eraOn = () => !!era?.on;
async function openEra(y = era?.year || 1864) {
  if (!era) { era = new Era(map, mobile); $('#labels').prepend(era.box); eraUI(); } const b = $('#old'); b.disabled = true;
  try { await era.load(); } catch (e) { console.error(e); b.disabled = false; $('#era-y').textContent = ''; $('#browse').hidden = true; $('#era').hidden = false; $('#era-s').textContent = '행정구역 자료를 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.'; return; }
  b.disabled = false; era.on = true; b.setAttribute('aria-pressed', true); document.body.classList.add('era'); if (sel) unpick(); $('#browse').hidden = true; $('#era').hidden = false; setYear(y); if (map.s.dist > map.home().dist * .98) map.fly(eraHome(), still ? 1 : 900);
}
const eraHome = () => { const h = map.home(); return innerWidth < 760 ? { ...h, z: h.z + 125, dist: h.dist * 1.06 } : { ...h, x: h.x - 90, z: h.z + 25 }; };
function closeEra() { era.on = false; era.sel = null; $('#old').setAttribute('aria-pressed', false); document.body.classList.remove('era'); $('#era').hidden = true; if (!sel) $('#browse').hidden = false; for (const l of era.T || []) { l.on = false; l.e.classList.remove('on'); } hash(''); map.dirty = 3; }
let yt = 0, yw = null;
function setYear(y, soon) { // 끌 때는 숫자를 먼저 바꾸고 지도는 조금 늦게 따라온다
  y = Math.min(Y1, Math.max(Y0, Math.round(y))); yw = y; $('#era-r').value = y; $('#era-y').textContent = y + '년'; [...$('#era-c').children].forEach(b => b.setAttribute('aria-pressed', +b.dataset.y === y));
  { const c = $('#era-c'), b = c.querySelector('[aria-pressed=true]'); if (b) c.scrollLeft = b.offsetLeft - (c.clientWidth - b.offsetWidth) / 2; }
  clearTimeout(yt); const go = () => { era.set(yw); hash('y' + yw); $('#era-s').textContent = `${reign(yw)} · ${phase(yw)} · 고을 ${era.count}곳`; const d = era.diff(); $('#era-d').textContent = d.length ? '이해의 변화: ' + d.join(' / ') : '이해에는 구역 변화가 없습니다. 지도를 누르면 고을의 내력을 볼 수 있습니다.'; };
  if (soon) { $('#era-s').textContent = `${reign(y)} · ${phase(y)}`; yt = setTimeout(go, 90); } else go();
}
function eraUI() {
  $('#era-r').oninput = e => setYear(+e.target.value, true); $('#era-x').onclick = closeEra;
  $('#era-p').onclick = () => setYear([...era.turns].reverse().find(y => y < yw) ?? Y0); $('#era-n').onclick = () => setYear(era.turns.find(y => y > yw) ?? Y1);
  $('#era-c').append(...STOPS.map(([y, t]) => { const b = el('button'), s = el('b'); s.textContent = y; b.append(s, t); b.dataset.y = y; b.onclick = () => setYear(y); return b; }));
}
function townPanel(f, p) {
  era.sel = f; era.b.r = null; const y = era.year; panel({ id: '', name: f.dead ? era.title(f).replace(/(유후사|유수부|대도호부|도호부|부|목|군|현)$/, '') : era.title(f), area: `${y}년 ${era.provName(f.p)}`, extra: `넓이 약 ${f.km.toLocaleString()}㎢`, lat: p.lat, lon: p.lon, look: 0, d: f.dead ? '이해에는 폐지되었거나 다른 고을에 합쳐져 있었습니다.' : '' });
  const st = f.dead ? null : era.seat(f), go = $('#go'), gs = $('#seat'); gs.hidden = !st; if (st) { const [lat, lon] = w2ll(st.x, st.z), cp = era.groupIsCapital(f.g) && y >= 1395, sp = { ...sel, name: `${era.title(f)} ${cp ? '육조거리' : '관아'}`, sub: `${y}년`, lat, lon }; gs.textContent = cp ? '육조거리에서 걷기' : '관아 앞에서 걷기'; gs.disabled = !walkable(lat, lon); gs.onclick = () => startWalk(sp); go.classList.add('alt'); if (!go.disabled) go.textContent = '누른 곳에서 걷기'; }
  const S = era.story(f), L = $('#info .story'); L.hidden = false; const cur = S.filter(s => s[0] <= y).pop(); L.replaceChildren(...S.map(s => { const li = el('li'), b = el('b'); b.textContent = s[0]; li.append(b, s[1] + (s[2] ? `, ${s[2]}` : '')); if (s === cur) li.className = 'now'; return li; })); const n = L.querySelector('.now'); if (n) L.scrollTop = n.offsetTop - L.offsetTop - 30;
}
const KIND = { sea: '바다', range: '산맥', peak: '산', isle: '섬', river: '강·호수', land: '고원·평야' };
function hits(q) {
  q = q.replace(/\s/g, ''); const seen = new Set(), L = []; for (const s of SPOTS) if (s.name.replace(/\s/g, '').includes(q)) { L.push([s.name, '걷기 추천', () => choose(s)]); seen.add(s.name.split(' ')[0]); }
  for (const l of LABELS) if (l[1].includes(q) && !seen.has(l[1])) L.push([l[1], KIND[l[0]] + (l[5] ? ` ${l[5].toLocaleString()}m` : ''), () => goLabel(l)]);
  if (!L.length) { const p = el('p'); p.textContent = '찾는 지명이 없습니다. 지도를 직접 눌러도 그 자리에서 걸을 수 있습니다.'; $('#hits').replaceChildren(p); return; }
  $('#hits').replaceChildren(...L.map(([n, k, f]) => { const b = el('button'), s = el('span'); b.textContent = n; s.textContent = k; b.append(s); b.onclick = () => { $('#search').hidden = true; $('#q').blur(); f(); }; return b; }));
}
const walkable = (lat, lon) => { const u = lon2u(lon), v = lat2v(lat); return M.s9.has(Math.floor(u * 512) + '_' + Math.floor(v * 512)) && over.lc(u, v) >= 0; };
function goLabel(l) { const d = { sea: 420, range: 260, peak: 34, isle: 60, river: 90, land: 110 }[l[0]]; if (l[0] === 'peak' || l[0] === 'isle' || l[0] === 'land') choose({ id: '', name: l[1], lat: l[2], lon: l[3], h: l[5] || 0, area: KIND[l[0]], peak: l[0] === 'peak' ? 1 : 0, look: 0, dist: d, d: '' }); else { unpick(); fly(l[2], l[3], d); } }
function fly(lat, lon, dist, extra = {}) { const [x, z] = ll2w(lat, lon), portrait = innerHeight > innerWidth, k = map.s.pitch > .25 ? .06 : .10; return map.fly({ x, z: z + (portrait ? dist * k : 0), dist: dist * (portrait ? 1.25 : 1), yaw: 0, ...extra }, still ? 1 : 1900); }
function choose(s) { panel(s); fly(s.lat, s.lon, s.dist * 1.5); if (s.id) hash(s.id); }
function panel(s) {
  sel = s; $('#browse').hidden = true; $('#era').hidden = true; $('#info .story').hidden = true; $('#info').hidden = false; $('#info h2').textContent = s.name; $('#info .desc').textContent = s.d || ''; $('#info .meta').textContent = [s.area, s.extra || '', s.h ? `해발 ${Math.round(s.h).toLocaleString()}m` : '', s.sea || ''].filter(Boolean).join(' · ');
  const g = $('#go'); $('#seat').hidden = true; g.classList.remove('alt'); g.hidden = !!s.sea; g.disabled = !s.sea && !walkable(s.lat, s.lon); g.textContent = g.disabled ? '한반도 밖은 걸을 수 없습니다' : '걸어서 둘러보기'; map.dirty = 3;
}
function unpick() { sel = null; $('#browse').hidden = eraOn(); $('#era').hidden = !eraOn(); $('#info').hidden = true; if (eraOn()) { era.sel = null; era.b.r = null; hash('y' + era.year); } else hash(''); map.dirty = 3; }
function tap(x, y) {
  if (mode !== 'map') return; $('#credit p').hidden = true; const p = map.pick(x, y); if (!p) return; const u = lon2u(p.lon), v = lat2v(p.lat); if (!over.has(u, v)) return;
  if (eraOn()) { const f = era.hit(p.x, p.z); if (f) return townPanel(f, p); }
  let b = null, bd = 1e9; for (const l of LABELS) { if (l[0] === 'sea' || l[0] === 'range') continue; const [a, c] = ll2w(l[2], l[3]), d = Math.hypot(a - p.x, c - p.z); if (d < bd) { bd = d; b = l; } }
  const at = `${p.lat.toFixed(3)}°N ${p.lon.toFixed(3)}°E`, near = b && bd < 40 ? (bd < 2 ? b[1] : `${b[1]} 부근`) : null;
  if (p.h <= .3) { const dep = -Math.min(-1, over.lin(u, v)); const s = LABELS.filter(l => l[0] === 'sea' && l[4] === 0).map(l => { const [a, c] = ll2w(l[2], l[3]); return [Math.hypot(a - p.x, c - p.z), l[1]]; }).sort((a, b) => a[0] - b[0])[0][1]; panel({ name: s, area: at, sea: `수심 약 ${Math.round(dep).toLocaleString()}m`, lat: p.lat, lon: p.lon }); }
  else panel({ id: '', name: near || '선택한 지점', area: at, h: p.h, lat: p.lat, lon: p.lon, look: 0, d: '' });
}
// ── 이름표 ──
let L = [], pin;
function labels() {
  const box = $('#labels'); for (const l of LABELS) { const e = el('div', `lb ${l[0]} p${l[4]}`); e.textContent = l[1]; if (l[5]) { const s = el('small'); s.textContent = l[5].toLocaleString() + 'm'; e.append(s); } box.append(e); const [x, z] = ll2w(l[2], l[3]); L.push({ e, x, z, k: l[0], p: l[4], n: l[1], h: null, lat: l[2], lon: l[3], alt: l[5], on: false }); }
  L.sort((a, b) => a.p - b.p); for (const l of L) { l.w = l.e.offsetWidth; l.hh = l.e.offsetHeight; } pin = el('div'); pin.style.cssText = 'position:absolute;left:0;top:0'; const d = el('div'); d.id = 'pin'; pin.append(d); pin.hidden = true; box.append(pin);
  document.fonts?.ready.then(() => { for (const l of L) { l.w = l.e.offsetWidth; l.hh = l.e.offsetHeight; } map.dirty = 3; });
}
const o = { x: 0, y: 0, z: 0 };
function drawLabels() {
  const d = map.s.dist, k = d * Math.min(1, map.cam.aspect * 1.6), lim = k > 900 ? 1 : k > 520 ? 2 : k > 300 ? 3 : k > 170 ? 4 : k > 90 ? 5 : 6, used = [];
  const old = eraOn(); if (old) era.place(k, used, o);
  for (const l of L) {
    if (old && l.k !== 'sea' && (l.k === 'range' || l.k === 'land' || k > 240)) { if (l.on) { l.on = false; l.e.classList.remove('on'); } continue; }
    let on = l.p <= lim && !(l.k === 'range' && k < 60) && !(l.p === 0 && k < 90); if (on) { l.h = l.k === 'sea' ? 0 : map.height(l.x, l.z); on = map.project(l.x, l.z, l.h, o); }
    if (on) { const y = l.k === 'peak' ? o.y + l.hh / 2 - 4 : o.y, r = [o.x - l.w / 2 - 5, y - l.hh / 2 - 3, o.x + l.w / 2 + 5, y + l.hh / 2 + 3]; for (const u of used) if (r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1]) { on = false; break; } if (on) { used.push(r); l.e.style.transform = `translate(${(o.x - l.w / 2).toFixed(1)}px,${(y - l.hh / 2).toFixed(1)}px)`; } }
    if (on !== l.on) { l.on = on; l.e.classList.toggle('on', on); }
  }
  pin.hidden = !sel; if (sel) { const [x, z] = ll2w(sel.lat, sel.lon); if (map.project(x, z, map.height(x, z), o)) pin.style.transform = `translate(${o.x}px,${o.y}px)`; else pin.hidden = true; }
}
function hud() {
  drawLabels(); $('#tilt').setAttribute('aria-pressed', map.s.pitch > .25); $('#tilt').textContent = map.s.pitch > .25 ? '2D' : '3D'; $('#north svg').style.transform = `rotate(${map.s.yaw}rad)`;
  const lat = w2ll(map.s.x, map.s.z)[0], pxkm = innerHeight / (2 * Math.tan(17.5 * Math.PI / 180) * map.s.dist) * Math.cos(37.5 * Math.PI / 180) / Math.cos(lat * Math.PI / 180), max = 84 / pxkm, e = 10 ** Math.floor(Math.log10(max)), v = [5, 2, 1].map(q => q * e).find(q => q <= max); $('#scale i').style.width = v * pxkm + 'px'; $('#scale span').textContent = v >= 1 ? v + 'km' : v * 1000 + 'm';
}

// ── 걷기 화면 ──
let place, peaks = [], pi = 0, busy = false; const keys = new Set(), mini = $('#mini'), mc = mini.getContext('2d'); let stick = { x: 0, y: 0 }, runOn = false;
async function startWalk(s) {
  if (busy) return; busy = true; mode = 'load'; map.on = false; map.stop(); place = s; loading(`${s.name} 지형을 펼치는 중`, 0);
  try { if (!walk) { walk = new WalkView(renderer, noise, mobile); } s = place = { ...s, era: eraOn() ? era : null }; { const q = ratio; ratio = Math.min(saved || Math.min(cap(), 1.5), cap()); saved = q; } size(); await walk.load(s, v => bar.value = v); }
  catch (e) { console.error(e); swap(); busy = false; mode = 'map'; map.on = true; map.dirty = 3; loading('이곳의 지형을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 0); bar.hidden = true; setTimeout(() => load.classList.add('off'), 2200); return; }
  document.body.classList.add('walking'); $('#labels').hidden = false; for (const l of L) { l.e.classList.remove('on'); l.on = false; l.wk = null; } pin.hidden = true; $('#walk-ui').hidden = false; $('.where b').textContent = s.name;
  peaks = L.filter(l => l.k === 'peak' || l.k === 'isle').map(l => ({ l, d: Math.hypot(l.x - ll2w(s.lat, s.lon)[0], l.z - ll2w(s.lat, s.lon)[1]) })).filter(p => p.d < 110).map(p => p.l); peaks.forEach(l => l.e.classList.add('far')); pi = 0;
  const h = $('#hint'); h.textContent = mobile ? '왼쪽 원으로 걷고, 화면을 밀어 둘러보세요' : 'W A S D로 걷고, 드래그로 둘러보기. Shift는 달리기'; h.classList.remove('off'); clearTimeout(h.t); h.t = setTimeout(() => h.classList.add('off'), 5500);
  hour(); mode = 'walk'; busy = false; calm = performance.now() + 600; if (s.id) hash('walk-' + s.id); load.classList.add('off');
}
const swap = () => { const q = ratio; ratio = saved || q; saved = q; size(); };
function endWalk() {
  if (mode !== 'walk') return; const [lat, lon] = walk.ll(); mode = 'map'; walk.unload(); swap(); calm = performance.now() + 600; document.body.classList.remove('walking'); $('#walk-ui').hidden = true; for (const l of peaks) { l.e.classList.remove('far', 'on'); l.wk = null; } for (const l of L) l.on = false; map.on = true; keys.clear(); stick = { x: 0, y: 0 };
  const [x, z] = ll2w(lat, lon); Object.assign(map.s, { x, z, dist: Math.min(map.s.dist, 40) }); map.dirty = 3; if (sel) { if (eraOn() && era.sel) townPanel(era.sel, sel); else panel(sel); } if (place.id) hash(place.id);
}
const hour = () => { const v = +$('#hour').value; walk.setHour(v); $('#time output').textContent = `${Math.floor(v)}:${String(Math.floor(v % 1 * 60 + .01)).padStart(2, '0')}`; };
function walkUI() {
  $('#exit').onclick = endWalk; $('#board').onclick = () => walk.town?.board(); $('#hour').oninput = hour; const R = $('#run'); R.onclick = () => { runOn = !runOn; R.setAttribute('aria-pressed', runOn); };
  const S = $('#stick'), kn = S.firstElementChild; let sid = null; const mv = e => { const r = S.getBoundingClientRect(), m = r.width / 2; let x = (e.clientX - r.left - m) / (m * .8), y = (e.clientY - r.top - m) / (m * .8); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } stick = { x, y: -y }; kn.style.transform = `translate(${x * m * .7}px,${y * m * .7}px)`; };
  S.addEventListener('pointerdown', e => { sid = e.pointerId; S.setPointerCapture(sid); mv(e); e.preventDefault(); }); S.addEventListener('pointermove', e => { if (e.pointerId === sid) mv(e); }); const up = e => { if (e.pointerId === sid) { sid = null; stick = { x: 0, y: 0 }; kn.style.transform = ''; } }; S.addEventListener('pointerup', up); S.addEventListener('pointercancel', up);
  const g = $('#gl'); let id = null, px, py; g.addEventListener('pointerdown', e => { if (mode === 'walk' && id === null) { id = e.pointerId; g.setPointerCapture(id); px = e.clientX; py = e.clientY; } }); g.addEventListener('pointermove', e => { if (e.pointerId !== id) return; if (mode !== 'walk') { id = null; return; } const k = walk.cam.fov * Math.PI / 180 / innerHeight * 1.5; walk.p.yaw += (e.clientX - px) * k; walk.p.pitch = clamp(walk.p.pitch + (e.clientY - py) * k, -1.35, 1.35); px = e.clientX; py = e.clientY; }); const u = e => { if (e.pointerId === id) id = null; }; g.addEventListener('pointerup', u); g.addEventListener('pointercancel', u);
  const K = { KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 's', ShiftRight: 's' }; addEventListener('keydown', e => { if (mode === 'walk' && K[e.code] && e.target.id !== 'hour') { keys.add(K[e.code]); e.preventDefault(); } }); addEventListener('keyup', e => keys.delete(K[e.code])); addEventListener('blur', () => keys.clear());
}
let ht = 0;
function walkHud(now) {
  for (let n = 0; n < 2 && peaks.length; n++) { const l = peaks[pi++ % peaks.length]; if (l.k === 'isle' && l.n === place.name) continue; l.wk = walk.sight(l.lat, l.lon, l.alt || 0); }
  const used = []; for (const l of peaks) { let on = false; if (l.wk && l.wk.vis && l.wk.D > 900) { const s = walk.screen(l.wk.x, l.wk.y, l.wk.z); if (s) { const y = s[1] - l.hh - 28, r = [s[0] - l.w / 2 - 4, y, s[0] + l.w / 2 + 4, y + l.hh]; on = y > 150 && Math.abs(s[0] - innerWidth / 2) < innerWidth / 2 - l.w / 2 - 2 && !used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1]); if (on) { used.push(r); l.e.style.transform = `translate(${(s[0] - l.w / 2).toFixed(1)}px,${y.toFixed(1)}px)`; } } } if (on !== l.on) { l.on = on; l.e.classList.toggle('on', on); } }
  if (now - ht < 90) return; ht = now; $('#board').hidden = !walk.town?.landing(); const p = walk.p, [lat, lon] = walk.ll(), nt = walk.town?.note(); $('.where span').textContent = nt ? nt.filter(Boolean).join(' · ') : (place.era ? place.era.year + '년 · ' : '') + `해발 ${Math.max(0, Math.round(p.ground)).toLocaleString()}m${innerWidth > 700 ? ` · ${lat.toFixed(4)}°N ${lon.toFixed(4)}°E` : ''}`;
  const cw = $('#compass').clientWidth, hd = -p.yaw * 180 / Math.PI, c = $('#compass div'); if (!c.children.length) for (const [n, a] of [['북', 0], ['북동', 45], ['동', 90], ['남동', 135], ['남', 180], ['남서', 225], ['서', 270], ['북서', 315]]) { const s = el('span'); s.textContent = n; s.a = a; c.append(s); } for (const s of c.children) { const d = ((s.a - hd) % 360 + 540) % 360 - 180; s.style.left = cw / 2 + d / 90 * cw + 'px'; s.hidden = Math.abs(d) > 60; }
  const cv = walk.midCanvas, m = walk.mid; if (cv) { const s = 220, km = 3000, sc = cv.width / (m.du * walk.S), u = (walk.u0 + p.x / walk.S - m.u0) / m.du * cv.width, v = (walk.v0 + p.z / walk.S - m.v0) / m.dv * cv.height, w = km * 2 * sc; mc.save(); mc.clearRect(0, 0, s, s); mc.beginPath(); mc.arc(s / 2, s / 2, s / 2, 0, 7); mc.clip(); mc.translate(s / 2, s / 2); mc.rotate(p.yaw); mc.filter = 'brightness(1.25)'; mc.drawImage(cv, u - w * .75, v - w * .75, w * 1.5, w * 1.5, -s * .75, -s * .75, s * 1.5, s * 1.5); mc.filter = 'none'; if (walk.town) { const q = s / (km * 2); for (const c of [1, 0]) { mc.beginPath(); for (const e of walk.town.segs(p.x, p.z, km)) if (e[2] === c) { mc.moveTo((e[0][0] - p.x) * q, (e[0][1] - p.z) * q); mc.lineTo((e[1][0] - p.x) * q, (e[1][1] - p.z) * q); } mc.strokeStyle = c ? '#e8cf9c' : '#ffb27a'; mc.lineWidth = c ? 2 : 4; mc.stroke(); } const T = walk.town; if (T.city && T.city.wall) { mc.beginPath(); for (const e of T.city.W) mc.lineTo((e[0] - p.x) * q, (e[1] - p.z) * q); mc.closePath(); mc.strokeStyle = '#2b211a'; mc.lineWidth = 7; mc.stroke(); mc.strokeStyle = '#e6dfcf'; mc.lineWidth = 4; mc.stroke(); } mc.fillStyle = '#8fe0f5'; for (const f of T.fords) if (f.kind === 'ferry') for (const e of [f.A, f.B]) { mc.beginPath(); mc.arc((e[0] - p.x) * q, (e[1] - p.z) * q, 5, 0, 7); mc.fill(); } mc.fillStyle = '#fff1d0'; for (const S of walk.town.sites) if (S.gn) { const r = S.seat ? 6 : 2.6; mc.fillRect((S.x - p.x) * q - r, (S.z - p.z) * q - r, r * 2, r * 2); } } mc.rotate(-p.yaw); mc.fillStyle = '#d9492c'; mc.strokeStyle = '#fff'; mc.lineWidth = 3; mc.beginPath(); mc.moveTo(0, -15); mc.lineTo(10, 12); mc.lineTo(0, 6); mc.lineTo(-10, 12); mc.closePath(); mc.fill(); mc.stroke(); mc.restore(); }
}
// ── 루프: 느리면 해상도를 낮춘다 ──
let last = 0, slow = 0, fast = 0, calm = 0, saved = 0; const cap = () => Math.min(devicePixelRatio || 1, mobile ? 2 : 1.75);
function tick(now) {
  requestAnimationFrame(tick); const raw = now - last, dt = Math.min(100, raw); last = now; if (document.hidden) return;
  if (mode === 'map') { era?.update(now); if (map.update(now, dt)) hud(); }
  else if (mode === 'walk') { const k = n => keys.has(n) ? 1 : 0; walk.in.x = stick.x + k('r') - k('l'); walk.in.y = stick.y + k('u') - k('d'); walk.in.run = runOn || !!k('s'); walk.update(now, dt); walkHud(now); }
  else return;
  if (now < calm || raw > 220) { slow = fast = 0; return; } // 불러온 직후의 끊김은 세지 않는다
  if (dt > 28) { slow += dt > 55 ? 4 : 1; fast = 0; if (slow > 30) { slow = 0; if (ratio > .9) { ratio = Math.max(.85, ratio * (dt > 55 ? .72 : .85)); size(); calm = now + 250; } } }
  else { slow = Math.max(0, slow - 1); if (dt < 18 && ++fast > 900 && ratio < cap()) { ratio = Math.min(cap(), ratio * 1.1); size(); fast = 0; } }
}
window.__app = { get map() { return map; }, get walk() { return walk; }, get mode() { return mode; }, get era() { return era; }, openEra, setYear, startWalk, SPOTS, get r() { return renderer; }, get ratio() { return ratio; } };
boot();
