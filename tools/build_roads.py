"""조선시대 읍치(관아가 있던 곳)·읍성·옛길 → data/roads.json
  python tools/build_roads.py <자료 폴더: x/*.shp·dbf, check.json(build_joseon.py가 만든다)>
읍치·감영 위치: 「조선시대 행정구역 DB」, 역지사지(https://www.hisgeo.info). 비영리 사용·출처 표기. 좌표는 약 10m로 줄인다.
옛길: 『대동지지』 10대로가 지난 고을을 차례로 잇되, 고을 사이는 지형에서 가장 걷기 쉬운 길을 계산해 넣는다(추정).
읍성: 『신증동국여지승람』 등에 나오는 곳을 손으로 정리했다. 쌓은 해가 뚜렷하지 않으면 1430년으로 둔다."""
import sys, os, glob, json, math, struct, time, collections
import numpy as np
from multiprocessing import Pool
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import Delaunay, cKDTree
sys.path.insert(0, os.path.dirname(__file__)); from joseon_read import dbf
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); B = 22
Z7 = (107, 46, 5, 6); T9 = 512; NX, NY = Z7[2] * 4 * T9, Z7[3] * 4 * T9; U0, V0 = Z7[0] / 128, Z7[1] / 128; DU = 1 / 128 / 4 / T9
def ll(lat, lon): return (lon + 180) / 360, (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2
def cell(u, v): return int((u - U0) / DU), int((v - V0) / DU)
def cellm(v): return 40075016.7 * DU * math.cos(math.atan(math.sinh(math.pi * (1 - 2 * v))))

# ── 지형: 화면에 쓰는 고도 타일을 약 120m 격자로 읽는다 ──
def window(x0, y0, x1, y1):
    H = np.zeros((y1 - y0, x1 - x0), np.float32); L = np.zeros((y1 - y0, x1 - x0), np.uint8)
    for ty in range(y0 // T9, (y1 - 1) // T9 + 1):
        for tx in range(x0 // T9, (x1 - 1) // T9 + 1):
            X, Y = tx + Z7[0] * 4, ty + Z7[1] * 4
            for z in (9, 8, 7):
                s = 2 ** (9 - z); f = f'{ROOT}/data/h{z}/{X // s}_{Y // s}.png'
                if os.path.exists(f): break
            else: continue
            a = tile(f); n = (a.shape[0] - 1) // s; k = np.arange(T9) * n / T9; a = a[(Y % s) * n + k.astype(int)][:, (X % s) * n + k.astype(int)]
            ax, ay = max(x0, tx * T9), max(y0, ty * T9); bx, by = min(x1, tx * T9 + T9), min(y1, ty * T9 + T9); q = a[ay - ty * T9:by - ty * T9, ax - tx * T9:bx - tx * T9]
            H[ay - y0:by - y0, ax - x0:bx - x0] = q[..., 0].astype(np.float32) * 256 + q[..., 1] - 5000; L[ay - y0:by - y0, ax - x0:bx - x0] = q[..., 2]
    return H, L
_c = collections.OrderedDict()
def tile(f):
    if f not in _c:
        _c[f] = np.asarray(Image.open(f))
        if len(_c) > 10: _c.popitem(False)
    return _c[f]
def route(p, q, used=None, pad=None):
    """두 칸 사이의 가장 걷기 쉬운 길. 비탈·물에는 큰 값을, 이미 난 길에는 작은 값을 준다"""
    d = math.hypot(p[0] - q[0], p[1] - q[1]); m = int(pad or max(24, d * .38)); x0, x1 = max(0, min(p[0], q[0]) - m), min(NX, max(p[0], q[0]) + m + 1); y0, y1 = max(0, min(p[1], q[1]) - m), min(NY, max(p[1], q[1]) + m + 1)
    H, L = window(x0, y0, x1, y1); h, w = H.shape; c = cellm(V0 + (y0 + y1) / 2 * DU); W = np.where(L == 0, 45., np.where(L == 1, 7., 1.)).astype(np.float32); W[(L == 6) & (H < 6)] *= 2
    if used is not None: W *= np.where(used[y0:y1, x0:x1], .55, 1.)
    N = np.arange(h * w).reshape(h, w); I, J, C = [], [], []
    for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1), (2, 1), (1, 2), (2, -1), (1, -2)):
        a = (slice(max(0, -dy), h - max(0, dy)), slice(0, w - dx)); b = (slice(max(0, dy), h - max(0, -dy)), slice(dx, w)); l = math.hypot(dx, dy) * c; s = np.abs(H[b] - H[a]) / l
        I.append(N[a].ravel()); J.append(N[b].ravel()); C.append((l * (1 + (s / .075) ** 1.6 + np.where(s > .45, 12, 0)) * (W[a] + W[b]) / 2).ravel())
    G = coo_matrix((np.concatenate(C), (np.concatenate(I), np.concatenate(J))), (h * w, h * w)).tocsr(); s, t = (p[1] - y0) * w + p[0] - x0, (q[1] - y0) * w + q[0] - x0
    D, P = dijkstra(G, directed=False, indices=s, return_predecessors=True); o = [t]
    while o[-1] != s: o.append(P[o[-1]])
    o = np.array(o[::-1]); y, x = o // w, o % w; return np.c_[x + x0, y + y0], L[y, x] == 0
def job(a): return route(*a[:2], MASK, a[2] if len(a) > 2 else None)
MASK = None
def init(m): global MASK; MASK = m

ROADS = [('의주로', 1392, '37.5679,126.9686 고양 파주 장단 개성 황해_금천 평산 서흥 봉산 황주 중화 평양 순안 숙천 안주 가산 정주 곽산 선천 철산 용천 의주'),
 ('경흥로', 1449, '37.5711,127.0096 포천 영평 김화 금성 회양 안변 덕원 문천 고원 영흥 정평 함흥 홍원 북청 함경_이성 단천 길주 명천 경성 함경_부령 회령 종성 온성 경원 경흥'),
 ('평해로', 1392, '37.5711,127.0096 37.608,127.225 양근 지평 원주 횡성 37.553,128.375 37.687,128.757 강릉 삼척 울진 평해'),
 ('동래로', 1392, '37.5600,126.9753 37.5290,127.0085 37.5185,127.0125 37.392,127.112 용인 양지 죽산 충주 연풍 문경 함창 36.363,128.299 인동 대구 청도 밀양 양산 동래'),
 ('봉화로', 1392, '37.5643,127.0099 37.5562,127.0445 37.5525,127.0490 37.5345,127.0930 37.5195,127.0980 37.5045,127.1010 경기_광주 경기_이천 음죽 충주 청풍 단양 36.899,128.433 풍기 榮川 봉화'),
 ('강화로', 1392, '37.5600,126.9753 37.5445,126.9130 37.5395,126.8975 양천 김포 통진 강화'),
 ('수원별로', 1795, '37.5600,126.9753 37.5235,126.9540 37.5135,126.9430 경기_금천 수원'),
 ('해남로', 1392, '37.5600,126.9753 37.5185,126.9790 37.5065,126.9785 과천 37.281,127.013 진위 직산 천안 공주 충청_이산 은진 여산 35.912,127.070 금구 태인 정읍 장성 나주 영암 해남'),
 ('충청수영로', 1509, '진위 평택 신창 예산 대흥 보령 36.446,126.521'),
 ('통영별로', 1604, '35.912,127.070 전주 임실 남원 운봉 함양 산음 단성 진주 사천 경상_고성 34.846,128.423'),
 ('제주로', 1392, '제주 정의')]
# 읍성: (고을, 둘레 m, 돌1·흙0, 쌓은 해, 헐린 해)
WALL = '''경기_수원 5700 1 1796 / 경기_강화 7100 1 1711 / 경기_개성 11300 1 1394 / 경기_교동 1000 1 1629 / 경기_남양 1200 0 1430
충청_해미 1800 1 1491 / 충청_서산 1200 1 1430 / 충청_태안 730 1 1417 / 충청_당진 900 1 1440 / 충청_면천 1560 1 1439 / 충청_홍주 1770 1 1451 / 충청_결성 1000 1 1451 / 충청_보령 700 1 1432 / 충청_남포 900 1 1446 / 충청_비인 1100 1 1430 / 충청_서천 1600 1 1451 / 충청_한산 1100 1 1430 / 충청_임천 1300 1 1430 / 충청_청주 1780 1 1487 / 충청_충주 1200 1 1430 / 충청_공주 2660 1 1392 / 충청_덕산 1000 1 1430 / 충청_홍산 700 0 1430 / 충청_온양 900 1 1430 / 충청_연산 600 0 1430
전라_전주 2600 1 1392 1907 / 전라_나주 3700 1 1457 / 전라_남원 2500 1 1430 / 전라_광주 2500 1 1430 / 전라_순천 1700 1 1430 / 전라_낙안 1410 1 1424 / 전라_고창 1680 1 1453 / 전라_무장 1200 0 1417 / 전라_흥덕 900 1 1430 / 전라_고부 1200 1 1430 / 전라_부안 2300 0 1430 / 전라_영광 1500 1 1452 / 전라_함평 900 1 1430 / 전라_무안 1300 1 1430 / 전라_진도 1200 1 1440 / 전라_해남 1100 1 1430 / 전라_강진 1500 1 1475 / 전라_영암 2000 1 1452 / 전라_장흥 1900 1 1430 / 전라_보성 1100 1 1451 / 전라_흥양 1100 1 1441 / 전라_광양 900 1 1430 / 전라_구례 1000 1 1430 / 전라_옥구 1000 1 1430 / 전라_임피 1300 1 1430 / 전라_만경 900 0 1430 / 전라_김제 1400 0 1430 / 전라_금산 900 1 1430 / 전라_여산 1000 0 1430 / 전라_용안 700 0 1430 / 전라_제주 2400 1 1411 / 전라_대정 1400 1 1418 / 전라_정의 1100 1 1423
경상_경주 2300 1 1392 / 경상_상주 1700 1 1392 / 경상_진주 1760 1 1392 / 경상_대구 2700 1 1736 1907 / 경상_대구 2100 0 1590 1597 / 경상_성주 2100 1 1430 / 경상_선산 1300 0 1430 / 경상_안동 1300 1 1392 / 경상_榮川 700 0 1430 / 경상_永川 900 1 1430 / 경상_김해 2000 1 1434 / 경상_창원 2000 1 1477 / 경상_밀양 2100 1 1479 / 경상_동래 1300 1 1446 1592 / 경상_동래 3800 1 1731 / 경상_울산 1700 1 1477 1592 / 경상_언양 1500 1 1500 / 경상_양산 1700 1 1492 / 경상_기장 1000 1 1430 / 경상_장기 1440 1 1439 / 경상_영일 1300 1 1430 / 경상_흥해 700 1 1430 / 경상_청하 600 1 1427 / 경상_영덕 900 1 1430 / 경상_영해 600 1 1430 / 경상_거제 1400 1 1451 / 경상_고성 1600 1 1448 / 경상_진해 700 1 1430 / 경상_웅천 1600 1 1434 / 경상_사천 1500 1 1445 / 경상_곤양 1700 1 1430 / 경상_하동 1400 1 1417 1704 / 경상_남해 1300 1 1459 / 경상_함안 2200 1 1510 / 경상_칠원 800 1 1492 / 경상_창녕 1200 1 1430 / 경상_영산 1000 1 1477 / 경상_현풍 800 1 1430 / 경상_청도 900 1 1592 / 경상_개령 700 0 1430 / 경상_김산 700 0 1430
강원_강릉 1300 1 1512 / 강원_삼척 1200 1 1392 / 강원_양양 1400 1 1392 / 강원_간성 900 1 1430 / 강원_고성 900 1 1430 / 강원_통천 800 1 1430 / 강원_울진 1000 1 1430 / 강원_평해 900 1 1430
황해_해주 3000 1 1392 / 황해_황주 5000 1 1392 / 황해_안악 1500 0 1430 / 황해_풍천 1300 1 1430 / 황해_장연 1000 1 1430 / 황해_옹진 900 1 1430 / 황해_강령 800 1 1430 / 황해_배천 1200 1 1430 / 황해_연안 1700 1 1591
평안_평양 9000 1 1392 / 평안_안주 5200 1 1392 / 평안_의주 5800 1 1392 / 평안_영변 5600 1 1416 / 평안_정주 2300 1 1448 / 평안_강계 1700 1 1436 / 평안_삭주 1500 1 1448 / 평안_창성 1700 1 1430 / 평안_벽동 1600 1 1430 / 평안_이산 1500 1 1430 / 평안_위원 1300 1 1443 / 평안_용천 1200 1 1430 / 평안_선천 1300 1 1430 / 평안_곽산 1000 1 1430 / 평안_자성 1500 1 1433 / 평안_여연 1500 1 1416
함경_함흥 5900 1 1392 / 함경_영흥 1800 1 1430 / 함경_안변 1200 1 1430 / 함경_덕원 900 1 1430 / 함경_고원 800 1 1430 / 함경_정평 1700 1 1430 / 함경_북청 2500 1 1430 / 함경_단천 1500 1 1430 / 함경_길주 2300 1 1430 / 함경_명천 1300 1 1513 / 함경_경성 1900 1 1437 / 함경_부령 2000 1 1449 / 함경_회령 2700 1 1434 / 함경_종성 3000 1 1441 / 함경_온성 3500 1 1441 / 함경_경원 2300 1 1429 / 함경_경흥 1100 1 1443 / 함경_갑산 1300 1 1391 / 함경_삼수 1000 1 1446 / 함경_무산 1700 1 1684'''

# ── 한양 도성(1396년~): 숭례문에서 시계 방향. 산 위(R)는 능선을 따라가고 평지(-)는 곧게 잇는다 ──
# 성문: 이름, 어귀 칸, 크기(2 겹처마 큰문 1 작은문), 문루가 있던 해들
CITY = '''숭례문 37.5600,126.9753 - / 소의문 37.5624,126.9722 - / 37.5655,126.9698 - / 돈의문 37.5679,126.9686 - / 37.5710,126.9660 R / 37.5745,126.9625 R / 37.5800,126.9590 R / 37.5849,126.9577 R / 37.5895,126.9620 R / 창의문 37.5926,126.9665 R / 37.5930,126.9736 R / 37.5960,126.9775 R / 숙정문 37.5956,126.9813 R / 37.5935,126.9850 R / 37.5915,126.9895 R / 37.5895,126.9975 - / 혜화문 37.5878,127.0037 R / 37.5810,127.0072 R / 37.5735,127.0085 - / 흥인지문 37.5711,127.0096 - / 37.5675,127.0100 - / 광희문 37.5643,127.0099 - / 37.5600,127.0075 R / 37.5555,127.0050 R / 37.5510,127.0010 R / 37.5497,126.9930 R / 37.5512,126.9882 R / 37.5540,126.9835 - / 37.5560,126.9790 -'''
GATE = {'숭례문': (2, [[1398, 1911]]), '흥인지문': (2, [[1398, 1911]]), '돈의문': (1, [[1422, 1592], [1711, 1911]]), '숙정문': (1, []), '혜화문': (1, [[1398, 1592], [1744, 1911]]), '창의문': (1, [[1398, 1592], [1741, 1911]]), '소의문': (1, [[1398, 1592], [1744, 1911]]), '광희문': (1, [[1398, 1592], [1719, 1911]])}
STREET = '''37.5757,126.9769 37.5700,126.9769 / 37.5679,126.9686 37.5694,126.9725 37.5700,126.9769 37.5701,126.9832 37.5706,126.9910 37.5709,127.0000 37.5711,127.0096 / 37.5701,126.9832 37.5687,126.9827 37.5660,126.9822 37.5625,126.9806 37.5609,126.9785 37.5600,126.9753 / 37.5709,126.9985 37.5760,127.0000 37.5815,127.0015 37.5878,127.0037 / 37.5660,126.9822 37.5663,126.9915 37.5659,127.0040 37.5643,127.0099 / 37.5752,126.9748 37.5800,126.9728 37.5865,126.9692 37.5926,126.9665 / 37.5700,126.9769 37.5665,126.9763 37.5609,126.9770 / 37.5706,126.9910 37.5784,126.9910 / 37.5684,126.9901 37.5705,126.9901 / 37.5663,126.9901 37.5684,126.9901'''
STREAM = '37.5694,126.9785 37.5687,126.9827 37.5684,126.9870 37.5684,126.9901 37.5686,126.9960 37.5691,127.0030 37.5693,127.0100 37.5698,127.0180'
# 이름난 나루와 돌다리: 가장 가까운 물 건너는 곳에 이름을 붙인다
FERRY = '양화진 37.543,126.903 / 노량진 37.518,126.949 / 동작진 37.512,126.979 / 한강진 37.524,127.011 / 송파나루 37.525,127.095 / 광나루 37.543,127.108 / 임진나루 37.890,126.767 / 벽란도 37.965,126.430 / 조강나루 37.760,126.570 / 갑곶나루 37.738,126.524 / 대동강나루 39.016,125.758 / 청천강나루 39.628,125.648 / 금강나루 36.465,127.120 / 낙동나루 36.358,128.301 / 견내량 34.866,128.417 / 남강나루 35.190,128.088 / 벽파진 34.545,126.350 / 삼랑진 35.397,128.845 / 여주나루 37.300,127.640 / 달천나루 36.968,127.893 / 청풍나루 37.000,128.170 / 구포나루 35.205,128.997 / 영산포 35.000,126.710'
BRIDGE = [('살곶이다리', 37.5543, 127.0468, 'slab', 1483), ('만안교', 37.4030, 126.9200, 'arch', 1795), ('벌교 홍교', 34.8480, 127.3430, 'arch', 1723), ('고막천석교', 35.0340, 126.5950, 'slab', 1392), ('농다리', 36.8300, 127.5000, 'heap', 1392)]
def ridge(p, q):  # 능선을 타는 길: 둘레 300m에서 가장 높은 곳에 가까울수록 싸다
    from scipy.ndimage import maximum_filter
    m = 9; x0, x1 = min(p[0], q[0]) - m, max(p[0], q[0]) + m + 1; y0, y1 = min(p[1], q[1]) - m, max(p[1], q[1]) + m + 1; H, _ = window(x0 - 4, y0 - 4, x1 + 4, y1 + 4); W = 1 + np.clip((maximum_filter(H, 5) - H) / 14, 0, 5); W = W[4:-4, 4:-4]; h, w = W.shape; N = np.arange(h * w).reshape(h, w); I, J, C = [], [], []
    for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1)):
        a = (slice(max(0, -dy), h - max(0, dy)), slice(0, w - dx)); b = (slice(max(0, dy), h - max(0, -dy)), slice(dx, w)); I.append(N[a].ravel()); J.append(N[b].ravel()); C.append((math.hypot(dx, dy) * (W[a] + W[b])).ravel())
    s, t = (p[1] - y0) * w + p[0] - x0, (q[1] - y0) * w + q[0] - x0; _, P = dijkstra(coo_matrix((np.concatenate(C), (np.concatenate(I), np.concatenate(J))), (h * w, h * w)).tocsr(), directed=False, indices=s, return_predecessors=True); o = [t]
    while o[-1] != s: o.append(P[o[-1]])
    o = np.array(o[::-1]); return [(U0 + (x + x0 + .5) * DU, V0 + (y + y0 + .5) * DU) for x, y in zip(o % w, o // w)][1:-1]
def city():
    L = [t.split() for t in CITY.replace('\n', ' / ').split(' / ')]; W, g = [], []
    for i, t in enumerate(L):
        a = ll(*map(float, t[-2].split(','))); b_ = ll(*map(float, L[(i + 1) % len(L)][-2].split(',')))
        if len(t) == 3: g.append([t[0], len(W), *GATE[t[0]]])
        W.append(a)
        if t[-1] == 'R':
            r = np.array([a, *ridge(cell(*a), cell(*b_)), b_])
            for _ in range(2): m = r.copy(); m[1:-1] = (r[:-2] + 2 * r[1:-1] + r[2:]) / 4; r = m
            W += [tuple(v) for v in r[1:-1]]
    return W, g
def lcat(X):  # 화면 자료(약 60m)의 피복
    o = np.full(len(X), 9); T = np.floor(X * 512).astype(int)
    for t in {tuple(t) for t in T}:
        p = f'{ROOT}/data/h9/{t[0]}_{t[1]}.png'
        if os.path.exists(p): a = tile(p); m = (T == t).all(1); g = X[m] * 512 - t; k = a.shape[0] - 1; o[m] = a[(g[:, 1] * k + .5).astype(int), (g[:, 0] * k + .5).astype(int), 2]
    return o
def fords(X):  # 길이 물을 건너는 구간 [(시작점, 끝점, 폭 m)]
    M = 40075016.7 * .8; d = np.r_[0, np.cumsum(np.hypot(*np.diff(X, axis=0).T))]; q = np.arange(0, d[-1], 14 / M)
    if len(q) < 3: return []
    P = np.c_[np.interp(q, d, X[:, 0]), np.interp(q, d, X[:, 1])]; w = lcat(P) < 2; o = []; i = 0
    while i < len(w):
        if not w[i]: i += 1; continue
        j = i
        while j + 1 < len(w) and w[j + 1:j + 6].any(): j += 1
        if i and j < len(w) - 1: o.append((P[i - 1], P[j + 1], (j - i + 1) * 14))
        i = j + 1
    return o

def main():
    t0 = time.time(); D = sys.argv[1]; G = json.load(open(D + '/check.json', encoding='utf8')); names = list(G); gi = {g: i for i, g in enumerate(names)}; at = lambda L, y: next((v for a, v in reversed(L) if a <= y), L[0][1])
    from rasterio.warp import transform
    f = glob.glob(D + '/x/*all_pt*.dbf')[0]; R = dbf(f); b = open(f[:-3] + 'shp', 'rb').read(); P = []; o = 100
    while o < len(b): P.append(struct.unpack('<2d', b[o + 12:o + 28])); o += 8 + struct.unpack('>i', b[o + 4:o + 8])[0] * 2
    lo, la = transform('EPSG:5179', 'EPSG:4326', [p[0] for p in P], [p[1] for p in P]); R = [(r['feature_cd'], r['admid_grp'], int(r['time_begin'][:4]), int(r['time_end'][:4]), round(a, 4), round(c, 4)) for r, a, c in zip(R, la, lo)]
    sites = []; rec = []; gam = []
    def site(a, c):
        for i, (x, y) in enumerate(sites):
            if math.hypot((x - a) * 111, (y - c) * 88) < .15: return i
        sites.append((a, c)); return len(sites) - 1
    for k, g, a, b_, la_, lo_ in R:
        if a > 1910: continue
        if k == '읍치':
            if g in gi: rec.append([gi[g], a, min(b_, 1911), site(la_, lo_)])
            elif g.split('_')[1] + '(1392)' in ' '.join(gi): rec.append([gi[g + '(1392)'], a, min(b_, 1911), site(la_, lo_)])
        else: gam.append([g, a, min(b_, 1911), site(la_, lo_)])
    uv = [ll(*s) for s in sites]; C = [cell(*p) for p in uv]
    now = {}; # 1864년 읍치
    for g, a, b_, s in rec:
        if a <= 1864 < b_: now[names[g]] = s
    print('자리', len(sites), '읍치 기록', len(rec), '1864년', len(now), '없음', [g for g in names if at(G[g]['n'], 1864) and any(z[0] <= 1864 < z[1] for z in G[g].get('z', [])) and g not in now][:9])
    by = collections.defaultdict(list)
    for g in now: by[g.split('_')[1]].append(g); by[at(G[g]['n'], 1864)].append(g)
    def pt(t):
        if ',' in t: return cell(*ll(*map(float, t.split(','))))
        g = [t] if t in now else sorted(set(by.get(t, []))); assert len(g) == 1, (t, g); return C[now[g[0]]]
    used = np.zeros((NY, NX), bool); out = []; seaway = []; pool = Pool(5)
    legs = [(n, y, a, b_) for n, y, L in ROADS for a, b_ in zip([pt(t) for t in L.split()], [pt(t) for t in L.split()][1:])]
    path = pool.map(job, [(a, b_, max(30, int(math.hypot(a[0] - b_[0], a[1] - b_[1]) * .3))) for _, _, a, b_ in legs], chunksize=4); print('대로', len(legs), f'{time.time() - t0:.0f}s')
    rid = {n: i for i, (n, _, _) in enumerate(ROADS)}
    def put(P, sea, c, y0, y1, r, dedupe):
        i = 0
        while i < len(P):  # 좁은 바다는 나루로 건넌다
            if not sea[i]: i += 1; continue
            j = i
            while j + 1 < len(P) and sea[j + 1]: j += 1
            if j - i < 2: sea[i:j + 1] = False  # 강어귀는 강처럼 건넌다
            elif i and j < len(P) - 1 and not used[P[(i + j) // 2][1], P[(i + j) // 2][0]] and math.hypot(*(P[j + 1] - P[i - 1])) * 122 < 9000: seaway.append((P[i - 1], P[j + 1], y0, y1, c))
            i = j + 1
        k = ~sea
        if dedupe: k &= ~used[P[:, 1], P[:, 0]]
        i = 0
        while i < len(P):
            if not k[i]: i += 1; continue
            j = i
            while j + 1 < len(P) and k[j + 1]: j += 1
            a, b_ = max(0, i - 1), min(len(P) - 1, j + 1)
            if b_ - a >= 2 and (j - i > 1 or a == 0 or b_ == len(P) - 1): out.append((c, y0, y1, r, P[a:b_ + 1]))
            i = j + 1
        used[P[:, 1], P[:, 0]] = True
        for a, b_ in zip(P[:-1], P[1:]): m = (a + b_) // 2; used[m[1], m[0]] = True
    for (n, y, _, _), (p, s) in zip(legs, path): put(p, s, 0, y, 1911, rid[n], True)
    pool.close(); pool = Pool(5, init, (used,))
    # 고을 사이 길: 가까운 이웃끼리 잇는다(가브리엘 그래프)
    K = sorted(set(now.values())); X = np.array([C[i] for i in K], float); E = set()
    for t in Delaunay(X).simplices:
        for a, b_ in ((0, 1), (1, 2), (0, 2)): E.add((min(t[a], t[b_]), max(t[a], t[b_])))
    tr = cKDTree(X); E = [(a, b_) for a, b_ in sorted(E) if np.hypot(*(X[a] - X[b_])) < 620 and len(tr.query_ball_point((X[a] + X[b_]) / 2, np.hypot(*(X[a] - X[b_])) / 2 * .985)) <= 0 + sum(np.hypot(*(X[q] - (X[a] + X[b_]) / 2)) < np.hypot(*(X[a] - X[b_])) / 2 * .985 for q in (a, b_))]
    path = pool.map(job, [(C[K[a]], C[K[b_]]) for a, b_ in E], chunksize=6); print('고을 사이', len(E), f'{time.time() - t0:.0f}s')
    # 북쪽 고을은 조선 땅이 된 해부터
    F = json.load(open(ROOT + '/data/joseon.json', encoding='utf8')); A = []
    for s in F['a']:
        v = k = 0; q = []
        for ch in s:
            c = ord(ch) - 63; v |= (c & 31) << k; k += 5
            if c < 32: q.append(~(v >> 1) if v & 1 else v >> 1); v = k = 0
        A.append((np.cumsum(np.array(q).reshape(-1, 2), 0) + F['ref']) / 2 ** B)
    bb = [(np.min([A[i if i >= 0 else ~i].min(0) for r in f[6] for i in r], 0), np.max([A[i if i >= 0 else ~i].max(0) for r in f[6] for i in r], 0)) for f in F['f']]
    def inside(f, u, v):
        c = False
        for r in f[6]:
            for i in r:
                p = A[i if i >= 0 else ~i]; a, b_ = p[:-1], p[1:]; m = (a[:, 1] > v) != (b_[:, 1] > v); c ^= bool((u < (b_[m, 0] - a[m, 0]) * (v - a[m, 1]) / (b_[m, 1] - a[m, 1]) + a[m, 0]).sum() & 1)
        return c
    beg = {}
    for i, (u, v) in enumerate(uv):
        S = sorted([f[1], f[2]] for f, (l, h) in zip(F['f'], bb) if l[0] <= u <= h[0] and l[1] <= v <= h[1] and inside(f, u, v)); y = 1911
        for a, b_ in reversed(S):
            if b_ >= y: y = min(y, a)
        beg[i] = y if y < 1911 else 1392
    print('늦게 들어온 자리', sum(v > 1392 for v in beg.values()))
    for (a, b_), (p, s) in zip(E, path): put(p, s, 1, max(beg[K[a]], beg[K[b_]]), 1911, -1, True)
    # 옮기기 전 읍치: 그때만 쓰던 길로 가까운 길에 잇는다
    q = np.argwhere(used); tu = cKDTree(q[:, ::-1]); L = []
    for i in range(len(sites)):
        if i in K or used[C[i][1], C[i][0]]: continue
        a = min([r[1] for r in rec if r[3] == i] + [r[1] for r in gam if r[3] == i]); b_ = max([r[2] for r in rec if r[3] == i] + [r[2] for r in gam if r[3] == i]); d, j = tu.query(C[i]); L.append((i, a, b_, tuple(int(x) for x in q[j][::-1]), d))
    L = [l for l in L if 1.5 < l[4] < 260]
    for (i, a, b_, _, _), (p, s) in zip(L, pool.map(job, [(C[l[0]], l[3], 40) for l in L], chunksize=6)): put(p, s, 1, max(a, beg[i]), b_, -1, True)
    print('옛 읍치', len(L), f'{time.time() - t0:.0f}s'); pool.close()
    # 매끈하게: 칸 중심을 잇고 두 번 깎은 뒤 40m로 단순화
    def dp(P, tol):
        keep = np.zeros(len(P), bool); keep[[0, -1]] = True; S = [(0, len(P) - 1)]
        while S:
            i, j = S.pop()
            if j - i < 2: continue
            d = P[j] - P[i]; w = P[i + 1:j] - P[i]; l = np.hypot(*d); k = np.abs(w[:, 0] * d[1] - w[:, 1] * d[0]) / l if l > 0 else np.hypot(w[:, 0], w[:, 1]); m = int(np.argmax(k))
            if k[m] > tol: m += i + 1; keep[m] = True; S += [(i, m), (m, j)]
        return P[keep]
    exact = {}
    for i, c in enumerate(C): exact.setdefault(c, uv[i])
    ref = [round(U0 * 2 ** B), round(V0 * 2 ** B)]
    def enc(P):
        o = []
        for v in np.diff(P, axis=0, prepend=[[0, 0]]).ravel().tolist():
            v = v << 1 if v >= 0 else ~(v << 1)
            while v >= 32: o.append(chr((32 | v & 31) + 63)); v >>= 5
            o.append(chr(v + 63))
        return ''.join(o)
    J = []; n = 0; km = [0, 0]; X9 = []; RP = []; q2 = lambda p: [round(p[0] * 2 ** B) - ref[0], round(p[1] * 2 ** B) - ref[1]]
    for t in STREET.split(' / '): X = np.array([ll(*map(float, a.split(','))) for a in t.split()]); J.append([0, 1392, 1911, -1, enc(np.array([q2(p) for p in X]))])
    for c, y0, y1, r, P in out:
        X = np.c_[U0 + (P[:, 0] + .5) * DU, V0 + (P[:, 1] + .5) * DU]
        for e in (0, -1):
            if tuple(int(v) for v in P[e]) in exact: X[e] = exact[tuple(int(v) for v in P[e])]
        if len(X) > 4: M = X.copy(); M[1:-1] = (X[:-2] + 2 * X[1:-1] + X[2:]) / 4; X = M.copy(); X[1:-1] = (M[:-2] + 2 * M[1:-1] + M[2:]) / 4
        X = dp(X, 38 / 40075016.7 / .8); q = np.round(X * 2 ** B).astype(np.int64) - ref; q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, axis=1)]]
        if len(q) < 2: continue
        n += len(q); km[c] += np.hypot(*np.diff(X, axis=0).T).sum() * 40075 * .8; X9 += [(a, b_, w, int(y0), int(y1), c) for a, b_, w in fords(X)]; RP += [(X[i, 0] + (X[i + 1, 0] - X[i, 0]) * t / 8, X[i, 1] + (X[i + 1, 1] - X[i, 1]) * t / 8) for i in range(len(X) - 1) for t in range(8)] if y1 == 1911 else []; J.append([c, int(y0), int(y1), r, enc(q)])
    W = []
    for t in WALL.replace('\n', ' / ').split(' / '):
        t = t.split(); assert t[0] in gi, t[0]; W.append([gi[t[0]], int(t[1]), int(t[2]), int(t[3]), int(t[4]) if len(t) > 4 else 1911])
    q = lambda u, v: [round(u * 2 ** B) - ref[0], round(v * 2 ** B) - ref[1]]
    # 나루: 130m보다 넓은 물과 좁은 바다. 가까운 것끼리는 하나만 남긴다
    X9 += [((U0 + (a[0] + .5) * DU, V0 + (a[1] + .5) * DU), (U0 + (b_[0] + .5) * DU, V0 + (b_[1] + .5) * DU), 0, int(y0), int(y1), c) for a, b_, y0, y1, c in seaway]; F_ = []; mid = lambda f: ((f[0][0] + f[1][0]) / 2, (f[0][1] + f[1][1]) / 2); gap = lambda p, q: math.hypot(p[0] - q[0], p[1] - q[1]) * 32060
    nm = [(t.split()[0], ll(*map(float, t.split()[1].split(',')))) for t in FERRY.split(' / ')]; C_ = [f for f in X9 if f[2] >= 130 or not f[2]]; tag = {}
    for t, p in nm:
        i = min(range(len(C_)), key=lambda i: gap(mid(C_[i]), p)); d = gap(mid(C_[i]), p); print('나루', t, f'{d:.2f}km', '' if d < 4 else '없음'); 
        if d < 4: tag[i] = t
    for i, f in sorted(enumerate(C_), key=lambda e: (e[0] not in tag, e[1][5], -e[1][2])):
        if i in tag or f[2] == 0 or all(gap(mid(f), mid(g)) > 1.6 for g in F_): F_.append(f + (tag.get(i, ''),))
    Fe = [[*q2(f[0]), *q2(f[1]), f[3], f[4], f[5], int(f[2] == 0), f[6]] for f in F_]; Br = []
    for t, a, c, k, y in BRIDGE:
        p = ll(a, c); f = min([f for f in X9 if 0 < f[2] < 130], key=lambda f: gap(mid(f), p)); d = gap(mid(f), p); e, m = min((gap(v, p), v) for v in RP); print('다리', t, f'물 {d:.2f}km 폭 {f[2]} / 길 {e:.2f}km'); w = d < 1.2; Br.append([*q2(mid(f) if w else m), k, y, t, int(w)])
    cw, cg = city(); print('도성', len(cw), f'{sum(gap(a, b_) for a, b_ in zip(cw, cw[1:] + cw[:1])):.1f}km', cg); print('건너는 곳', len(X9), '나루', len(Fe), '바다', len(seaway))
    json.dump({'city': {'w': [q2(p) for p in cw], 'g': cg, 's': [[q2(ll(*map(float, a.split(',')))) for a in t.split()] for t in STREET.split(' / ')], 'c': [q2(ll(*map(float, a.split(',')))) for a in STREAM.split()]}, 'fe': Fe, 'br': Br, 'bits': B, 'ref': ref, 's': [q(*p) for p in uv], 'seat': rec, 'gam': gam, 'wall': W, 'road': [[n, y] for n, y, _ in ROADS], 'r': J}, open(ROOT + '/data/roads.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print('길', len(J), '점', n, 'km 대로/소로', [round(k) for k in km], 'KB', os.path.getsize(ROOT + '/data/roads.json') // 1024, f'{time.time() - t0:.0f}s')
if __name__ == '__main__': main()
