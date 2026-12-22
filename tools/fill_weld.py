"""구름을 메울 Landsat WELD 영상 만들기: 촬영 경계의 빗금 결측을 다른 해 영상으로 채우고 색을 맞춘다.
사용: python -I fill_weld.py <cache>  ->  <cache>/wfill/{12,11,10,9}/x_y (PNG)"""
import sys, os, json, numpy as np
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
from scipy import ndimage as ndi
C = sys.argv[1]; YR = (1999, 2000, 1998)
def rd(q, x, y):
    try: return np.asarray(Image.open(f'{C}/w{q}/12/{x}_{y}').convert('RGB')).astype(np.float32)
    except Exception: return np.zeros((256, 256, 3), np.float32)
def block(q, x, y, n, p):  # 테두리 p타일을 포함
    return np.concatenate([np.concatenate([rd(q, x+i, y+j) for i in range(-p, n+p)], 1) for j in range(-p, n+p)])
def bl(a, s): return ndi.gaussian_filter(a, s, mode='nearest', truncate=2.5)
def one(k):  # z9 타일 하나 = z12 8x8
    X, Y = k; x, y = X*8, Y*8; A = [block(q, x, y, 8, 1) for q in YR]; V = []; Q = []
    for a in A:
        lo = a.min(2); bad = lo < 7; bad = ndi.binary_opening(bad, np.ones((2, 2))) | (lo < 3)
        cov = ndi.uniform_filter(bad.astype(np.float32), 9); bad = ndi.binary_dilation(bad & (cov > .12), iterations=3)  # 흩어진 어두운 화소(그늘·물)는 남긴다
        v = 1-bad.astype(np.float32); V.append(v)
        s = a[::4, ::4]/255; w = v[::4, ::4]; W = bl(w, 12)+1e-3; mn = bl(s.min(2)*w, 12)/W; rg = bl((s[..., 0]-s[..., 1])*w, 12)/W
        Q.append((1-W)*2.5+np.clip(mn-.16, 0, 1)*10+np.clip(rg-.004, 0, 1)*12)
    Q[2] = Q[2]+.35  # 1998은 예비
    q = np.stack([bl(z, 24) for z in Q]); w = np.exp(-(q-q.min(0))*14); w /= w.sum(0)
    w = [np.asarray(Image.fromarray(z.astype(np.float32)).resize(A[0].shape[1::-1], Image.BILINEAR)) for z in w]
    # 저주파 색을 공통 기준에 맞춘 뒤 섞는다
    L = [np.dstack([bl(a[::4, ::4, c]*v[::4, ::4], 16) for c in range(3)])/(bl(v[::4, ::4], 16)+1e-3)[..., None] for a, v in zip(A, V)]
    vw = np.stack([bl(v[::4, ::4], 16)*z[::4, ::4]+1e-4 for v, z in zip(V, w)]); ref = sum(l*z[..., None] for l, z in zip(L, vw))/vw.sum(0)[..., None]
    up = lambda g: np.dstack([np.asarray(Image.fromarray(g[..., c].astype(np.float32)).resize(A[0].shape[1::-1], Image.BILINEAR)) for c in range(3)])
    N = [a*up(np.clip((ref+2)/(l+2), .4, 2.5)) for a, l in zip(A, L)]
    e = [bl(v, 1.2)*v*(z+.004) for v, z in zip(V, w)]; t = sum(e); O = sum(n*z[..., None] for n, z in zip(N, e))/(t+1e-6)[..., None]
    hole = t < 1e-3
    if hole.any() and not hole.all():  # 세 해 모두 없으면 둘레 값으로
        i = ndi.distance_transform_edt(hole, return_distances=False, return_indices=True); O = np.where(hole[..., None], np.dstack([ndi.gaussian_filter(O[..., c][tuple(i)], 2) for c in range(3)]), O)
    left = float(hole[256:-256, 256:-256].mean()); O = np.clip(O[256:-256, 256:-256], 0, 255); have = {tuple(t) for t in NEED}
    for z in (12, 11, 10, 9):
        n = 2**(z-9); d = f'{C}/wfill/{z}'
        for j in range(n):
            for i in range(n): Image.fromarray((O[j*256:j*256+256, i*256:i*256+256]+.5).astype(np.uint8)).save(f'{d}/{X*n+i}_{Y*n+j}', 'PNG', compress_level=1)
        if n > 1: O = O.reshape(n*128, 2, n*128, 2, 3).mean((1, 3))
    return k, round(1-float(V[1][256:-256, 256:-256].mean()), 3), round(left, 4)
NEED = [(a[2], a[3]) for a in json.load(open(C+'/weld_need.json')) if a[1] == 12]
if __name__ == '__main__':
    for z in (9, 10, 11, 12): os.makedirs(f'{C}/wfill/{z}', exist_ok=True)
    K = sorted({(x >> 3, y >> 3) for x, y in NEED}); print('z9', len(K))
    if len(sys.argv) > 2: K = [k for k in K if f'{k[0]}_{k[1]}' in sys.argv[2].split(',')]
    with ProcessPoolExecutor(5) as ex:
        for r in ex.map(one, K): print(*r, end=' | ')
