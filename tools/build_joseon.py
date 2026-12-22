"""조선시대 행정구역(1392~1910) → data/joseon.json
  python tools/build_joseon.py <자료 폴더: hist.xlsx, x/*.shp·dbf>
자료: 「조선시대 행정구역 DB」, 2026년 1월 기준, 역지사지(https://www.hisgeo.info). 비영리 사용·출처 표기.
이웃한 고을의 경계는 한 번만 저장한다(호). 80m 안에서 단순화하고 0.015㎢보다 작은 섬 조각은 뺀다(독도의 두 섬은 남는다)."""
import sys, os, glob, re, json, time, collections
import numpy as np
from rasterio.warp import transform
from rasterio.features import rasterize
from scipy.ndimage import distance_transform_edt
sys.path.insert(0, os.path.dirname(__file__)); from joseon_read import dbf, shp, xlsx
D = sys.argv[1]; t0 = time.time(); TOL, MIN, B = 80., 1.5e4, 22; OUT = os.path.join(os.path.dirname(__file__), '../data/joseon.json')

# ── 이력: 고을마다 이름·읍격·소속의 변화 ──
R = xlsx(D + '/hist.xlsx'); H = collections.defaultdict(list)
for r in R:
    if r['adm_level'] == 'lv2' and r['base_year'][:4].isdigit(): H[r['admid_group']].append(r)
FAM = {'양광': '충청', '교주강릉': '강원', '서북': '평안', '동북': '함경', '영길': '함경', '함길': '함경', '영안': '함경', '서해': '황해', '풍해': '황해', '경기좌': '경기', '경기우': '경기'}
P13 = {'경기': '경기', '강원': '강원', '황해': '황해', **{a + b: a[0] + {'남': '남', '북': '북'}[b] for a in ('충청', '전라', '경상', '평안', '함경') for b in '남북'}}
def prov(s, y):
    s = re.sub('도$|면$', '', s.strip())
    if s.endswith('부'): return s
    return P13.get(s, FAM.get(s, s)) if y >= 1896 else FAM.get(s, s)
def rank(s):
    for k, v in (('大都護', '대도호부'), ('대도호', '대도호부'), ('都護', '도호부'), ('도호', '도호부'), ('留守', '유수부'), ('유수', '유수부'), ('牧', '목'), ('목', '목'), ('州', '지주사'), ('지주', '지주사'), ('郡', '군'), ('군', '군'), ('縣', '현'), ('현', '현'), ('감무', '현'), ('府', '부'), ('부', '부')):
        if k in s: return v
KO = '[가-힣一-龥]'
# 1896년 뒤에 새로 생겨 소속 변경 이력이 따로 없는 고을
FIX = {'전라_완도': '전남', '전라_지도': '전남', '전라_돌산': '전남', '전라_여수': '전남', '전라_제주군(1897)': '전남', '함경_성진': '함북', '경상_진남': '경남', '충청_오천': '충남'}
def push(L, y, v):
    if v is None: return
    if L and L[-1][0] == y: L[-1][1] = v
    else: L.append([y, v])
    if len(L) > 1 and L[-2][1] == v: L.pop()
G = {}
for g, rows in H.items():
    p0, n0 = g.split('_') if '_' in g else (None, None)
    if not n0: continue
    rows.sort(key=lambda r: (r['group'] != 'begin', int(r['base_year'][:4])))
    N, K, V = [], [], []; y0 = int(rows[0]['base_year'][:4])
    m = re.findall(rf'({KO}+)_({KO}+?)\(([^()]+)\)', rows[0]['hist_contents']); m = m[-1] if m else None
    best = [q for q in re.findall(rf'({KO}+)_({KO}+?)\(([^()]+)\)', rows[0]['hist_contents']) if q[1] == n0 and rank(q[2])]; m = best[-1] if best else m
    ini = re.match(rf'ㆍ({KO}+)_', rows[0]['hist_contents'])
    N.append([y0, m[1] if m and (best or rows[0]['hist_type'] in ('기준', '개척생성')) else n0]); push(K, y0, rank(m[2]) if m else '현'); V.append([y0, prov(m[0] if m else ini[1] if ini else p0, y0)])
    for r in rows[1:]:
        y, h, c = int(r['base_year'][:4]), r['hist_type'], r['hist_contents']
        if '19101001' in c: continue # 국권을 빼앗긴 뒤의 개편은 넣지 않는다
        if h in ('개명', '개명읍격'):
            q = re.search(rf'(?:→|[이가를]\s)\s*(?:{KO}+[_ ])?({KO}+?)(?:으로|로)\s*개명', c)
            if q: push(N, y, q[1])
        if '읍격' in h:
            q = re.search(r'(?:→|, )([^→,]*?)(?:으로|로)\s*(?:읍격)?(?:승격|강등|변동|동일)', c)
            if q: push(K, y, rank(q[1]))
        if '소속' in h:
            q = re.search(rf'→\s*({KO}+?)(?:으로|로)\s*소속', c)
            if q: push(V, y, prov(q[1], y))
    if not K: K.append([y0, '현'])
    if g in FIX: push(V, max(1896, y0), FIX[g])
    if '(' in g: N = [[y0, n0.split('(')[0]]]
    # 살아 있던 기간: 소멸·폐지되면 끊기고 다시 생기거나 복설되면 이어진다
    Z = [[y0, 9999]]; into = {}
    for r in rows[1:]:
        y, h, c = int(r['base_year'][:4]), r['hist_type'], r['hist_contents']
        if h == '편입소멸':
            q = re.match(rf'ㆍ{KO}+_({KO}+)→({KO}+_{KO}+?)(?:에|으로|로) ', c)
            if '곧 복원' in c or (q and q[2] == g and q[1] != n0): continue # 다른 고을이 이곳에 합쳐진 기록
            if q: into[y] = q[2]
        if (h.endswith('소멸') or h == '폐지') and Z[-1][1] == 9999: Z[-1][1] = y
        elif (h.endswith('생성') or h == '복설') and Z[-1][1] != 9999: Z.append([y, 9999])
    if Z[-1][1] != 9999 and rows[-1]['group'] == 'end' and rows[-1]['hist_type'] == '기준': Z[-1][1] = 9999
    G[g] = {'n': N, 'k': K, 'v': V, 'into': into, 'z': [z for z in Z if z[0] < z[1]]}
G['강원_강릉']['v'][-1] = [1896, '강원'] # 원자료의 1896년 줄은 ‘개성부→경기도’로 잘못 옮겨 적혀 있다
# 1755년 평양 줄은 ‘부윤→도호부사로 승격’이라 앞뒤가 맞지 않는다. 평양은 1895년까지 줄곧 부였다
G['평안_평양']['k'] = [k for k in G['평안_평양']['k'] if k[0] != 1755]
# 서산의 복구 기록 세 줄은 ‘郡→縣으로 승격(복구)’로 화살표가 뒤집혀 있다
G['충청_서산']['k'] = [[1392, '군'], [1695, '현'], [1713, '군'], [1733, '현'], [1742, '군'], [1776, '현'], [1785, '군']]
for x in G.values():
    for v in x['n']: v[1] = {'伊山': '이산', '제주군': '제주', '榮州': '영주', '永州': '영주', '榮川': '영천', '永川': '영천'}.get(v[1], v[1])
G['경도_한성'] = {'n': [[1392, '한양'], [1395, '한성']], 'k': [[1392, '부'], [1895, '군'], [1896, '부']], 'v': [[1392, '경기'], [1394, '한성'], [1895, '한성부'], [1896, '한성']]}
g = G['경기_개성']; g['n'] = [[1392, '개성']]; g['k'] = [[1392, '부'], [1395, '유후사'], [1438, '유수부']] + [k for k in g['k'] if k[0] > 1466]; g['v'] = [[1392, '개성'], [1466, '경기']] + [v for v in g['v'] if v[0] > 1466]

# ── 도 이름의 변화 ──
PN = {'충청': [[1392, '양광도']], '강원': [[1392, '교주강릉도']], '평안': [[1392, '서북면']], '함경': [[1392, '동북면']], '황해': [[1392, '서해도']], '경상': [[1392, '경상도']], '전라': [[1392, '전라도']], '경기': [[1392, '경기'], [1394, '경기좌·우도'], [1414, '경기'], [1896, '경기도']], '개성': [[1392, '개성부'], [1395, '개성유후사'], [1438, '개성부']], '한성': [[1394, '한양부'], [1395, '한성부']]}
for r in R:
    if r['adm_level'] == 'lv1' and r['hist_type'] == '개명' and r['admid_group'] in PN and r['admid_group'] != '한성':
        push(PN[r['admid_group']], int(r['base_year'][:4]), re.search(rf'→({KO}+?)로 개명', r['hist_contents'])[1])
for a in ('충청', '전라', '경상', '평안', '함경'):
    for b in '남북': PN[a[0] + b] = [[1896, a + b + '도']]

# ── 도형 ──
f2 = glob.glob(D + '/x/*lv2_pg*.dbf')[0]; f1 = glob.glob(D + '/x/*lv1_pg*.dbf')[0]
F = [(r['admid_grp'], int(r['time_begin'][:4]), int(r['time_end'][:4]), s) for r, s in zip(dbf(f2), shp(f2[:-3] + 'shp'))]
F += [('경기_개성', int(r['time_begin'][:4]), int(r['time_end'][:4]), s) for r, s in zip(dbf(f1), shp(f1[:-3] + 'shp')) if r['admid_grp'] == '개성']
F = [(g, a, 1685 if g == '경기_양근' and b == 1668 else b, s) for g, a, b, s in F] # 1668~1685년 양근 도형이 원자료에 빠져 있다
def cover(i, y): # y년에 다른 고을의 구역이 이 도형을 덮는 비율(격자 표본)
    g, _, _, (p, raw) = F[i]; X = np.frombuffer(raw, '<f8').reshape(-1, 2); x0, y0 = X.min(0); x1, y1 = X.max(0); c = max(x1 - x0, y1 - y0) / 80; T = (c, 0, x0, 0, c, y0)
    def grid(p, raw):
        X = np.frombuffer(raw, '<f8').reshape(-1, 2); j = int(np.argmax(np.diff(p))); return rasterize([{'type': 'Polygon', 'coordinates': [X[p[j]:p[j + 1]].tolist()]}], (81, 81), transform=T) > 0
    me = grid(p, raw); got = np.zeros_like(me)
    for h, a, b, (q, r2) in F:
        if h != g and a <= y < b and any(z[0] <= y < z[1] for z in G[h].get('z', [[1392, 9999]])):
            Y = BB[id(r2)]
            if Y[0] < x1 and Y[2] > x0 and Y[1] < y1 and Y[3] > y0: got |= grid(q, r2)
    return (me & got).sum() / max(1, me.sum())
BB = {id(f[3][1]): np.r_[np.frombuffer(f[3][1], '<f8').reshape(-1, 2).min(0), np.frombuffer(f[3][1], '<f8').reshape(-1, 2).max(0)] for f in F}
F2 = []
for i, (g, a, b, s) in enumerate(F):
    z = G[g].get('z', [[1392, 9999]])
    for (_, y), (y1, _) in zip(z, z[1:] + [[9999, 0]]): # 합쳐진 동안 도형이 비면 합친 고을의 땅으로 그린다
        t = G[g].get('into', {}).get(y); c, d = max(a, y), min(b, y1)
        if c >= d or c > 1910 or cover(i, c) >= .5: continue
        F2.append((t, c, d, s, 0) if t in G else (g, c, d, s, 1)); print('  편입' if t in G else '  폐지', g, '→', t, c, d)
    for z in G[g].get('z', [[1392, 9999]]):
        if max(a, z[0]) < min(b, z[1]) and max(a, z[0]) <= 1910: F2.append((g, max(a, z[0]), min(b, z[1]), s, 0))
print('기간을 이력에 맞춤', len(F), '→', len(F2)); F = F2; rings, own = [], []; area = np.zeros(len(F)); big = {}
for i, (g, a, b, (p, raw), _) in enumerate(F):
    x = np.frombuffer(raw, '<f8').reshape(-1, 2); L = []
    for j in range(len(p) - 1):
        q = x[p[j]:p[j + 1]]; o = q - q[0]; s = -np.sum(o[:-1, 0] * o[1:, 1] - o[1:, 0] * o[:-1, 1]) / 2; area[i] += s; L.append((abs(s), q))
    top = max(L, key=lambda t: t[0]); big[i] = top[1]
    for s, q in L:
        if s > MIN or s == top[0]: rings.append(q); own.append(i)
n = np.array([len(q) for q in rings]); V = np.concatenate(rings); q = np.round(V * 10).astype(np.int64)
u, first, inv = np.unique(q[:, 0] * (1 << 32) + q[:, 1], return_index=True, return_inverse=True); XY = V[first]; nu = len(u); st = np.r_[0, np.cumsum(n)]
seq = []
for i in range(len(n)):
    k = inv[st[i]:st[i + 1]]; k = k[np.r_[True, k[1:] != k[:-1]]]; seq.append(k[:-1] if k[0] == k[-1] else k)
a = np.concatenate(seq); b = np.concatenate([np.roll(k, -1) for k in seq]); e = np.unique(np.minimum(a, b) * nu + np.maximum(a, b)); node = np.bincount(np.concatenate([e // nu, e % nu]), minlength=nu) != 2
def dp(P, tol):
    keep = np.zeros(len(P), bool); keep[[0, -1]] = True; S = [(0, len(P) - 1)]
    if np.allclose(P[0], P[-1]) and len(P) > 3: m = int(np.argmax(((P - P[0]) ** 2).sum(1))); keep[m] = True; S = [(0, m), (m, len(P) - 1)]
    while S:
        i, j = S.pop()
        if j - i < 2: continue
        d = P[j] - P[i]; w = P[i + 1:j] - P[i]; l = np.hypot(*d); k = np.abs(w[:, 0] * d[1] - w[:, 1] * d[0]) / l if l > 0 else np.hypot(w[:, 0], w[:, 1]); m = int(np.argmax(k))
        if k[m] > tol: m += i + 1; keep[m] = True; S += [(i, m), (m, j)]
    return keep
arcs, idx, feat = [], {}, [[] for _ in F]
for k, i in zip(seq, own):
    w = np.flatnonzero(node[k])
    if len(w): k = np.roll(k, -w[0]); w = w - w[0]; cut = list(w) + [len(k)]
    else: k = np.roll(k, -int(np.argmin(k))); cut = [0, len(k)]
    k = np.r_[k, k[0]]; ring = []
    for s, t in zip(cut, cut[1:]):
        c = k[s:t + 1]; r = c[::-1]; rev = (r[0], r[1], r[-2]) < (c[0], c[1], c[-2]); c = r if rev else c; key = (len(c), c[0], c[-1], c[1], c[len(c) // 2])
        if key not in idx: idx[key] = len(arcs); arcs.append(c)
        ring.append(~idx[key] if rev else idx[key])
    feat[i].append(ring)
print('호', len(arcs), '구역', len(F), f'{time.time() - t0:.0f}s')
allp = [XY[c] for c in arcs]; allp = [p[dp(p, min(TOL, max(np.ptp(p, axis=0)) / 14 if np.allclose(p[0], p[-1]) else TOL))] for p in allp]; m = np.array([len(p) for p in allp]); W = np.concatenate(allp)
def merc(P):
    lo, la = transform('EPSG:5179', 'EPSG:4326', P[:, 0], P[:, 1]); lo, la = np.array(lo), np.radians(la); return np.c_[(lo + 180) / 360, (1 - np.log(np.tan(la) + 1 / np.cos(la)) / np.pi) / 2]
Q = np.round(merc(W) * 2 ** B).astype(np.int64); cs = np.r_[0, np.cumsum(m)]
def enc(P):
    o = [];
    for v in np.diff(P, axis=0, prepend=[[0, 0]]).ravel().tolist():
        v = v << 1 if v >= 0 else ~(v << 1)
        while v >= 32: o.append(chr((32 | v & 31) + 63)); v >>= 5
        o.append(chr(v + 63))
    return ''.join(o)
ref = Q.min(0); A = [enc(Q[cs[i]:cs[i + 1]] - ref) for i in range(len(arcs))]
# 이름표 자리: 가장 큰 땅덩이에서 경계로부터 가장 먼 점
lab = []
for i in range(len(F)):
    P = big[i]; x0, y0 = P.min(0); s = max(np.ptp(P, axis=0)) / 60; M = np.pad(rasterize([{'type': 'Polygon', 'coordinates': [P.tolist()]}], (62, 62), transform=(s, 0, x0, 0, s, y0)), 1); j, k = np.unravel_index(np.argmax(distance_transform_edt(M)), M.shape); lab.append((x0 + (k - .5) * s, y0 + (j - .5) * s))
lab = np.round(merc(np.array(lab)) * 2 ** B).astype(np.int64) - ref
names = sorted({f[0] for f in F}); gi = {g: i for i, g in enumerate(names)}
O = {'src': '「조선시대 행정구역 DB」, 2026년 1월 기준, 역지사지(https://www.hisgeo.info)', 'bits': B, 'ref': ref.tolist(), 'prov': PN, 'g': [[G[g]['n'], G[g]['k'], G[g]['v']] for g in names],
     'f': [[gi[f[0]], f[1], f[2], round(area[i] / 1e6), *lab[i].tolist(), feat[i], f[4]] for i, f in enumerate(F)], 'a': A}
json.dump(O, open(OUT, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':')); print('점', len(W), 'KB', os.path.getsize(OUT) // 1024, f'{time.time() - t0:.0f}s')

# ── 점검 ──
json.dump({g: G[g] for g in names}, open(D + '/check.json', 'w', encoding='utf8'), ensure_ascii=False); print('빈 이력', [g for g in names if not (G[g]['n'] and G[g]['k'] and G[g]['v'])])
at = lambda L, y: next((v for a, v in reversed(L) if a <= y), None)
bad = collections.Counter(); ok8, ok13 = {'경기', '충청', '경상', '전라', '강원', '황해', '함경', '평안', '한성', '개성'}, set(P13.values()) | {'한성'}
for y in range(1392, 1911):
    for g, a, b, _, _ in F:
        if a <= y < b:
            v = at(G[g]['v'], y)
            if not (v in ok8 if y < 1895 else str(v).endswith('부') if y == 1895 else v in ok13): bad[g, v, 1895 if y == 1895 else 1896 if y > 1895 else 0] += 1
print('소속 이상', bad)
for y in (1392, 1432, 1530, 1765, 1864, 1895, 1896, 1910): print(y, collections.Counter(at(G[g]['v'], y) for g, a, b, _, x in F if a <= y < b and not x).most_common())
