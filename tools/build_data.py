"""캐시 타일 -> 웹용 지형 데이터(data/). 사용: python -I tools/build_data.py <cache> <out> <stage> 
stage: base | l8 | l9 | spots | manifest
고도 PNG: R,G=16bit (h+off)*scale, B=토지피복 코드. 격자는 타일 모서리 정렬(n+1)."""
import sys, os, json, math, warnings
warnings.filterwarnings('ignore', module='PIL')
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
CACHE, OUT, STAGE = sys.argv[1:4]
CFG = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'region.json'), encoding='utf8'))
R = CFG['z7']; OFF = 5000
# 0 바다 1 담수 2 숲 3 초지·관목 4 농지 5 시가지 6 나지·암석 7 습지
LUT = np.zeros(256, np.uint8)
for k, v in {0:0, 80:1, 10:2, 20:3, 30:3, 40:4, 50:5, 60:6, 70:6, 90:7, 95:7, 100:3}.items(): LUT[k] = v

def tile(kind, z, x, y):
    p = f'{CACHE}/{kind}/{z}/{x}_{y}'
    try: return np.asarray(Image.open(p).convert('RGB'))
    except Exception: return None

def heights(z, x0, y0, nx, ny, fallback=None):
    """tile 좌표 x0..x0+nx 를 덮고 1px 테두리를 더한 고도 배열"""
    H = np.full(((ny+2)*256, (nx+2)*256), np.nan, np.float32)
    for j in range(-1, ny+1):
        for i in range(-1, nx+1):
            t = tile('h', z, x0+i, y0+j)
            if t is None: continue
            t = t.astype(np.float32); H[(j+1)*256:(j+2)*256, (i+1)*256:(i+2)*256] = t[..., 0]*256+t[..., 1]+t[..., 2]/256-32768
    H = H[255:-255, 255:-255]
    m = np.isnan(H)
    if m.any():
        fz = {13: 11, 11: 9, 9: 8, 8: 7, 7: None}[z]
        if fz:
            k = 2**(z-fz); h, w = H.shape
            fx0, fy0 = x0//k-1, y0//k-1; fn = nx//k+3; fm = ny//k+3
            F = np.zeros((fm*256, fn*256), np.float32)
            for j in range(fm):
                for i in range(fn):
                    t = tile('h', fz, fx0+i, fy0+j)
                    if t is not None:
                        t = t.astype(np.float32); F[j*256:j*256+256, i*256:i*256+256] = t[..., 0]*256+t[..., 1]+t[..., 2]/256-32768
            yy = ((np.arange(h)-0.5)/k + (y0/k-fy0)*256 - .5); xx = ((np.arange(w)-0.5)/k + (x0/k-fx0)*256 - .5)
            G = ndi.map_coordinates(F, np.meshgrid(yy, xx, indexing='ij'), order=1, mode='nearest')
            H[m] = G[m]
        else: H[m] = -50
    for n, thr in ((5, 180), (17, 520)):  # SRTM 결측 보간에서 생긴 뾰족한 이상값 제거
        if H.max() > 400:
            d = ndi.median_filter(H[::1, ::1], n) if n < 9 else np.asarray(Image.fromarray(ndi.median_filter(H[::3, ::3], 9)).resize(H.shape[::-1], Image.BILINEAR))
            H = np.where(np.abs(H-d) > thr, d, H)
    H = np.minimum(H, 2752)
    return H  # shape (ny*256+2, nx*256+2); 모서리 k 는 px k-1..k 평균

_P = None
def rocks(H, z, x0, y0, n):
    """암봉: 정밀 복원 지형(tools/crags.py)을 덮고, SRTM(30m)이 뭉갠 봉우리 최고점을 실측 높이(tools/peaks.json)로 올린다"""
    global _P
    k = 2**z; m = H.shape[0]; t = np.arange(m)/(m-1)*n/k; u0, v0 = x0/k, y0/k; w = n/k; S = lambda t: (lambda t: t*t*(3-2*t))(np.clip(t, 0, 1))
    if _P is None:
        _P = [], []
        for nm, la, lo, e in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'peaks.json'), encoding='utf8')):
            r = math.radians(la); _P[0].append(((lo+180)/360, (1-math.log(math.tan(r)+1/math.cos(r))/math.pi)/2, e, math.cos(r)))
        d = CACHE+'/crag'
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if f.endswith('.npz'): q = np.load(d+'/'+f); _P[1].append((q['H'], q['r']))
    H = H.copy()
    for A, (cu, cv, cd) in _P[1]:
        ix = np.where((u0+t > cu) & (u0+t < cu+cd))[0]; iy = np.where((v0+t > cv) & (v0+t < cv+cd))[0]
        if len(ix) < 2 or len(iy) < 2: continue
        g = A.shape[0]-1; r = w/(m-1)/cd*g; B = ndi.gaussian_filter(A, r*.33) if r > 1.2 else A; fx = (u0+t[ix]-cu)/cd; fy = (v0+t[iy]-cv)/cd
        ed = np.minimum(np.minimum(fx, 1-fx)[None], np.minimum(fy, 1-fy)[:, None]); q = S(ed/.06); s = np.ix_(iy, ix)
        H[s] = H[s]*(1-q)+ndi.map_coordinates(B, np.meshgrid(fy*g, fx*g, indexing='ij'), order=1)*q
    for pu, pv, e, c in _P[0]:
        s0 = 40075016.7*c; cell = w/(m-1)*s0; R = 900+4*cell
        if not (u0-R/s0 < pu < u0+w+R/s0 and v0-R/s0 < pv < v0+w+R/s0): continue
        i0, i1 = max(0, int((pu-u0)*s0/cell-R/cell)), min(m, int((pu-u0)*s0/cell+R/cell)+2); j0, j1 = max(0, int((pv-v0)*s0/cell-R/cell)), min(m, int((pv-v0)*s0/cell+R/cell)+2)
        if i1-i0 < 3 or j1-j0 < 3: continue
        h = H[j0:j1, i0:i1]; X = ((u0+t[i0:i1])-pu)*s0; Y = ((v0+t[j0:j1])-pv)*s0; X, Y = np.meshgrid(X, Y); o = np.where(np.hypot(X, Y) < max(110, .9*cell), h, -1e9); q = np.unravel_index(o.argmax(), o.shape)
        if o[q] < -1e8: continue
        d = e-h[q]
        if d < .5 or d > min(90+.8*cell, 170): continue
        D = 30+1.5*d; r = np.hypot(X-X[q], Y-Y[q]); H[j0:j1, i0:i1] = np.minimum(h+d*S((h-(h[q]-D))/D)*S(1.35*(1-r/max(50+3*d, 2.2*cell))), np.maximum(h, e))
    return H

def dokdo(H, z, x0, y0, n):
    """SRTM(30m)은 독도의 첨봉을 뭉갠다. 최고점을 공식 표고(서도 168.5m, 동도 98.6m)에 맞춘다"""
    k = 2**z; out = H
    for la, lo, f in ((37.2419, 131.8652, 168.5), (37.2397, 131.8697, 98.6)):
        r = math.radians(la); u, v = (lo+180)/360, (1-math.log(math.tan(r)+1/math.cos(r))/math.pi)/2
        h, w = H.shape; yy = (y0+np.arange(h)/(h-1)*n)/k-v; xx = (x0+np.arange(w)/(w-1)*n)/k-u; d = np.hypot(*np.meshgrid(yy, xx, indexing='ij'))*40075017*.796
        m = (d < 230) & (H > 2)
        if m.any(): out = np.where(m, 2+(H-2)*(f-2)/max(H[m].max()-2, 8), out)
    return out

def corners(H): return (H[:-1, :-1]+H[1:, :-1]+H[:-1, 1:]+H[1:, 1:])/4

def lonlat(u, v): return u*360-180, np.degrees(np.arctan(np.sinh(math.pi*(1-2*v))))

_wc = {}
def wcfile(nm):
    if nm not in _wc:
        import glob
        fs = sorted(glob.glob(f'{CACHE}/wcov/{nm}_*.npy'))
        if len(_wc) > 3: _wc.pop(next(iter(_wc)))
        _wc[nm] = np.concatenate([np.load(f, mmap_mode='r') for f in fs]) if fs else None
    return _wc[nm]

def landcover(u0, v0, du, dv, w, h, key, H=None):
    """(h,w) 격자의 피복 코드와 육지 비율"""
    if os.environ.get('FAKE_LC'): return np.where(H > .5, 2, 0).astype(np.uint8), (H > .5).astype(np.float32)
    f = f'{CACHE}/wc/{key}.npz'
    if os.path.exists(f):
        d = np.load(f); return d['c'], d['l']
    u = u0+np.arange(w)/(w-1)*du; v = v0+np.arange(h)/(h-1)*dv
    lo, la = lonlat(u, v)
    ss = 2; px = (lo[1]-lo[0])/ss; py = abs(la[1]-la[0])/ss
    C = np.zeros((h*ss, w*ss), np.uint8)
    lof = lo[0]+(np.arange(w*ss)-.5)*px; vf = v0+(np.arange(h*ss)-.5)/(ss*(h-1))*dv; laf = lonlat(0, vf)[1]
    for la3 in range(int(math.floor(la.min()/3)*3), int(math.floor(la.max()/3)*3)+3, 3):
        for lo3 in range(int(math.floor(lo.min()/3)*3), int(math.floor(lo.max()/3)*3)+3, 3):
            ix = np.where((lof >= lo3) & (lof < lo3+3))[0]; iy = np.where((laf >= la3) & (laf < la3+3))[0]
            if not len(ix) or not len(iy): continue
            nm = f'N{la3:02d}E{lo3:03d}'
            A = wcfile(nm)
            if A is None: continue
            k = A.shape[0]/3
            X = np.clip(((lof[ix]-lo3)*k).astype(int), 0, A.shape[1]-1); Y = np.clip(((la3+3-laf[iy])*k).astype(int), 0, A.shape[0]-1)
            C[np.ix_(iy, ix)] = A[np.ix_(Y, X)]
    L = LUT[C]; land = (L > 1).astype(np.float32).reshape(h, ss, w, ss).mean((1, 3))
    c4 = L.reshape(h, ss, w, ss).transpose(0, 2, 1, 3).reshape(h, w, 4)
    c = c4[..., 0]
    os.makedirs(os.path.dirname(f), exist_ok=True); np.savez_compressed(f, c=c, l=land)
    return c, land

_B = None
def bathy(u0, v0, du, w, h):
    """모든 확대 단계가 같은 수심을 쓰도록 z8 수심과 해안 거리를 공통으로 쓴다"""
    global _B
    f = CACHE+'/bathy8.npz'
    if _B is None:
        if not os.path.exists(f):
            nx, ny = (R['x1']-R['x0']+1)*2, (R['y1']-R['y0']+1)*2; H = heights(8, R['x0']*2, R['y0']*2, nx, ny)[1:-1, 1:-1]
            land = H > .5; D = ndi.distance_transform_edt(~land)*490; i = ndi.distance_transform_edt(land | (H > -1), return_distances=False, return_indices=True)
            z = np.minimum(H, 0); z = np.where(land | (H > -1), z[tuple(i)]*.4, z); np.savez(f, z=ndi.gaussian_filter(z, 2.2).astype(np.float32), d=D.astype(np.float32))
        d = np.load(f); _B = d['z'], d['d']
    x = (u0+np.arange(w)/(w-1)*du-R['x0']/128)*65536-.5; y = (v0+np.arange(h)/(h-1)*du*(h-1)/(w-1)-R['y0']/128)*65536-.5; g = np.meshgrid(y, x, indexing='ij')
    return [ndi.map_coordinates(a, g, order=1, mode='nearest') for a in _B]

def finish(H, c, land, cell, scale, path, pos):
    """바다/육지 정리 후 PNG 저장"""
    c = c.copy(); land = land.copy(); isl = (c == 0) & (H > 3); c[isl] = 6; land[isl] = 1
    water = land < .5
    sea = water & (H <= 3)
    # 바다: 연안에서 완만하게 깊어지도록
    z, D = bathy(*pos, H.shape[1], H.shape[0]); d = np.minimum(ndi.distance_transform_edt(water)*cell if water.any() and not water.all() else 1e9, D+400)
    near = np.minimum(d*.006, 14); t = np.clip(d/3000, 0, 1); t = t*t*(3-2*t)
    hs = -(near*(1-t)+np.maximum(-z, near)*t)-.5-(.5-land)*3
    hl = np.maximum(H, 1+(land-.5)*3)
    out = np.where(sea, hs, np.where(water, np.maximum(H, 3), hl))
    c[sea] = 0; c[~sea & water] = 1; c[~water & (c < 2)] = 6
    v = np.clip(np.round((out+OFF)*scale), 0, 65535).astype(np.uint32)
    img = np.dstack([v >> 8, v & 255, c]).astype(np.uint8)
    os.makedirs(os.path.dirname(path), exist_ok=True); Image.fromarray(img).save(path, optimize=False, compress_level=9)
    return out, sea

def grade(x):
    x = np.clip(x*1.85, 0, 1)**.80
    l = x.mean(2, keepdims=True); x = l+(x-l)*.92; t = np.clip((l-.42)/.35, 0, 1)*.7
    return np.clip(x*(1-t)+l*np.array([1.04, 1., .92])*t, 0, 1)

_F = None
def fields():
    global _F
    if _F is None:
        d = np.load(CACHE+'/fields.npz'); _F = {k: d[k].astype(np.float32) for k in d.files}
    return _F
def crop(A, z, x0, y0, nx, ny, order=1):
    """z8 격자 보정장을 타일 영역 해상도로 확대"""
    k = 2**8/2**z*256; ox, oy = (x0/2**z-R['x0']/128)*65536, (y0/2**z-R['y0']/128)*65536
    yy = oy+(np.arange(ny*32)+.5)/32*k-.5; xx = ox+(np.arange(nx*32)+.5)/32*k-.5; g = np.meshgrid(yy, xx, indexing='ij')
    A = A if A.ndim == 3 else A[..., None]
    r = [ndi.map_coordinates(A[..., c], g, order=1, mode='nearest') for c in range(A.shape[2])]
    return np.dstack([np.asarray(Image.fromarray(c.astype(np.float32)).resize((nx*256, ny*256), Image.BILINEAR)) for c in r])

def mosaic(kind, z, x0, y0, nx, ny, ups=4):
    A = np.zeros((ny*256, nx*256, 3), np.uint8)
    for j in range(ny):
        for i in range(nx):
            t = tile(kind, z, x0+i, y0+j)
            for up in range(1, ups+1):
                if t is not None: break
                p = tile(kind, z-up, (x0+i) >> up, (y0+j) >> up)
                if p is not None:
                    s = 256 >> up; ox, oy = ((x0+i) & (2**up-1))*s, ((y0+j) & (2**up-1))*s
                    t = np.asarray(Image.fromarray(p[oy:oy+s, ox:ox+s]).resize((256, 256), Image.BICUBIC))
            if t is not None: A[j*256:j*256+256, i*256:i*256+256] = t
    return A.astype(np.float32)/255

ISLES = {'ulleung': (37.505, 130.865), 'dokdo': (37.2415, 131.866), 'hongdo': (34.69, 125.2), 'heuksan': (34.68, 125.43), 'jeju': (33.375, 126.55, .46, .34)}
def image(z, x0, y0, nx, ny, sea, path, q):
    if os.environ.get('ONLY_H'): return
    F = fields(); X = mosaic('i', z, x0, y0, nx, ny)*crop(F['gE'], z, x0, y0, nx, ny)
    m = crop(F['M'], z, x0, y0, nx, ny)
    if os.environ.get('ONLY_M') and m.max() <= .01 and os.path.exists(path): return  # 구름 대체 구간이 있는 영상만 다시 만들 때
    if m.max() > .01:
        w = mosaic('wfill', z, x0, y0, nx, ny)  # 줄무늬 결측을 메운 영상(tools/fill_weld.py)
        X = X*(1-m)+w*crop(F['gX'], z, x0, y0, nx, ny)*m
    for n, (la, lo, *ex) in ISLES.items():  # 맑은 날 HLS 영상으로 교체
        k = 2**z; r = math.radians(la); ix, iy = (lo+180)/360*k, (1-math.log(math.tan(r)+1/math.cos(r))/math.pi)/2*k; e, ev = (ex or (.06, .06)); e *= k/360; ev *= k/360
        if ix+e < x0 or ix-e > x0+nx or iy+ev < y0 or iy-ev > y0+ny: continue
        f = 2**max(0, 12-z); ax, ay = max(x0, int(ix-e)), max(y0, int(iy-ev)); bx, by = min(x0+nx, int(ix+e)+1), min(y0+ny, int(iy+ev)+1); w, h = bx-ax, by-ay
        H = mosaic('hls12/'+n, max(z, 12), ax*f, ay*f, w*f, h*f, 1 if z > 12 else 0)
        if f > 1: H = H.reshape(h*256, f, w*256, f, 3).mean((1, 3))
        V = X[(ay-y0)*256:(by-y0)*256, (ax-x0)*256:(bx-x0)*256]; ok = H.max(2) > .02
        if ok.any(): V[ok] = H[ok]*np.array([.58, .55, .52])
    Bm = crop(F['B'], z, x0, y0, nx, ny)/255
    S = Image.fromarray((sea*255).astype(np.uint8)).resize((nx*256, ny*256), Image.BILINEAR); S = (np.asarray(S).astype(np.float32)/255)[..., None]
    X = X*(1-S)+Bm*S
    im = Image.fromarray((grade(X)*255+.5).astype(np.uint8))
    d = Image.fromarray((ndi.binary_erosion(sea, iterations=10 if z > 9 else 5, border_value=1)*255).astype(np.uint8)).resize(im.size, Image.BILINEAR)
    im.paste((38, 66, 84), mask=d)  # 먼바다는 셰이더가 칠한다
    os.makedirs(os.path.dirname(path), exist_ok=True); im.convert('RGB').save(path, quality=q, method=5)

def do_file(a):
    kind, z, x, y = a[:4]
    n = 2**z; cell = 40075016.7/n*.8
    if kind == 'L':
        hz, m, iz, q = {7: (8, 512, 9, 80), 8: (9, 512, 10, 78), 9: (11, 1024, 12, 62)}[z]
        k = 2**(hz-z); H = corners(heights(hz, x*k, y*k, k, k))
        if z == 9: H = ndi.gaussian_filter(H, .6, mode='nearest')
        H = rocks(dokdo(H, z, x, y, 1), z, x, y, 1)
        c, l = landcover(x/n, y/n, 1/n, 1/n, m+1, m+1, f'{z}_{x}_{y}', H)
        _, sea = finish(H, c, l, cell/m, 1, f'{OUT}/h{z}/{x}_{y}.png', (x/n, y/n, 1/n))
        k = 2**(iz-z); image(iz, x*k, y*k, k, k, sea, f'{OUT}/i{z}/{x}_{y}.webp', q)
    else:
        sid = a[4]; n = 2**13
        H = rocks(dokdo(corners(heights(13, x, y, 4, 4)), 13, x, y, 4), 13, x, y, 4)
        c, l = landcover(x/n, y/n, 4/n, 4/n, 1025, 1025, 'spot_'+sid, H)
        _, sea = finish(H, c, l, 15., 2, f'{OUT}/spots/{sid}.png', (x/n, y/n, 4/n))
        image(13, x, y, 4, 4, sea, f'{OUT}/spots/{sid}.webp', 82)
    return a

def over():
    nx, ny = R['x1']-R['x0']+1, R['y1']-R['y0']+1; n = 2**7
    H = corners(heights(7, R['x0'], R['y0'], nx, ny))
    c, l = landcover(R['x0']/n, R['y0']/n, nx/n, ny/n, nx*256+1, ny*256+1, 'over', H)
    _, sea = finish(H, c, l, 980., 1, f'{OUT}/over.png', (R['x0']/n, R['y0']/n, nx/n))
    image(9, R['x0']*4, R['y0']*4, nx*4, ny*4, sea, f'{OUT}/_over.png', 90)
    if not os.environ.get('ONLY_H'): Image.open(f'{OUT}/_over.png').resize((nx*512, ny*512), Image.LANCZOS).save(f'{OUT}/over.webp', quality=80, method=5); os.remove(f'{OUT}/_over.png')

def lists():
    l11 = json.load(open(CACHE+'/land11.json'))
    z7 = [(x, y) for x in range(R['x0'], R['x1']+1) for y in range(R['y0'], R['y1']+1)]
    f = lambda k: sorted({(x >> k, y >> k) for x, y in l11})
    sp = []
    for s in CFG['spots']:
        r = math.radians(s['lat']); n = 2**13
        sp.append((round((s['lon']+180)/360*n)-2, round((1-math.log(math.tan(r)+1/math.cos(r))/math.pi)/2*n)-2, s['id']))
    return z7, f(3), f(2), sp

if __name__ == '__main__':
    z7, z8, z9, sp = lists()
    J = {'base': [('L', 7, x, y) for x, y in z7], 'l8': [('L', 8, x, y) for x, y in z8], 'l9': [('L', 9, x, y) for x, y in z9], 'spots': [('S', 13, x, y, i) for x, y, i in sp]}
    if STAGE == 'manifest':
        json.dump({'z7': R, 'off': OFF, 'l8': z8, 'l9': z9, 'spots': {i: [x, y] for x, y, i in sp}, 'crags': {f[:-4]: [round(float(a), 11) for a in np.load(f'{CACHE}/crag/{f}')['r']] for f in sorted(os.listdir(CACHE+'/crag')) if f.endswith('.npz')}}, open(OUT+'/manifest.json', 'w'), separators=(',', ':'))
    else:
        bathy(R['x0']/128, R['y0']/128, 1/128, 3, 3)
        if STAGE == 'base': over()
        with ProcessPoolExecutor(5) as ex:
            for a in ex.map(do_file, [j for j in J[STAGE] if len(sys.argv) < 5 or (j[4] if j[0] == 'S' else f'{j[2]}_{j[3]}') in sys.argv[4].split(',')]): pass
        t = 0
        for d, _, fs in os.walk(OUT):
            s = sum(os.path.getsize(os.path.join(d, f)) for f in fs); t += s; print(d, len(fs), round(s/1e6, 1), 'MB')
        print('total', round(t/1e6, 1))
