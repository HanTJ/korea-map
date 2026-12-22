"""암봉 정밀 지형(약 2.5m 격자) 만들기. SRTM(30m)이 뭉갠 바위벽을 위성영상의 바위 범위와 봉우리 실측 높이로 복원한다.
사용: python -I crags.py <cache> <data> [id,...]  ->  <cache>/crag/<id>.npz, <data>/crag/<id>.png (R,G=(h+200)*20, B=바위 0..255)"""
import sys, os, json, math, numpy as np
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
C, OUT = sys.argv[1:3]; HERE = os.path.dirname(os.path.abspath(__file__))
PK = json.load(open(HERE+'/peaks.json', encoding='utf8'))
# 중심 위도·경도, 한 변(m), 바위 탑 크기(m), 밝기 기준(숲보다 밝은 정도), 최대 보정(m)
CR = {'ulsan': (38.1970, 128.4705, 2600, 34, 14), 'seorak': (38.1500, 128.4560, 2900, 40, 11), 'bukhan': (37.6575, 126.9785, 2500, 80, 16), 'wolchul': (34.7650, 126.7060, 2700, 38, 9), 'geumgang': (38.6577, 128.1440, 2900, 36, 11)}
N = 1024; S = lambda t: (lambda t: t*t*(3-2*t))(np.clip(t, 0, 1))
def uv(la, lo): r = np.radians(la); return (np.asarray(lo)+180)/360, (1-np.log(np.tan(r)+1/np.cos(r))/math.pi)/2
def samp(kind, z, U, V, order):
    n = 2**z; x, y = U*n, V*n; x0, y0, x1, y1 = int(x.min())-1, int(y.min())-1, int(x.max())+1, int(y.max())+1
    A = np.zeros(((y1-y0+1)*256, (x1-x0+1)*256, 3), np.float32); w = np.zeros(A.shape[:2], bool)
    for j in range(y0, y1+1):
        for i in range(x0, x1+1):
            try: A[(j-y0)*256:(j-y0)*256+256, (i-x0)*256:(i-x0)*256+256] = np.asarray(Image.open(f'{C}/{kind}/{z}/{i}_{j}').convert('RGB')); w[(j-y0)*256:(j-y0)*256+256, (i-x0)*256:(i-x0)*256+256] = 1
            except Exception: pass
    if kind == 'h': A = (A[..., 0]*256+A[..., 1]+A[..., 2]/256-32768)[..., None]
    if not w.all(): i = ndi.distance_transform_edt(~w, return_distances=False, return_indices=True); A = A[tuple(i)]
    g = [(y-y0)*256-.5, (x-x0)*256-.5]; return np.dstack([ndi.map_coordinates(A[..., c], g, order=order, mode='nearest') for c in range(A.shape[2])]).astype(np.float32)
def lift(H, X, Y, cell, pk, win=90, cap=80, core=30):
    """봉우리 최고점을 실측 높이로. 아래로 갈수록 보정이 줄어 모양이 유지된다"""
    for px, py, e in pk:
        m = np.hypot(X-px, Y-py) < win
        if not m.any(): continue
        k = np.argmax(np.where(m, H, -1e9)); k = np.unravel_index(k, H.shape); h0 = H[k]; d = e-h0
        if d < .5 or d > cap: continue
        D = core*.7+.9*d; R = 40+1.5*d; r = np.hypot(X-X[k], Y-Y[k]); H = H+d*S((H-(h0-D))/D)*S(1.35*(1-r/R))
    return H
# 울산바위 능선(위도·경도·높이): 서봉 873, 본봉 837, 동봉 780, 통천문 742, 돌림계단 707은 실측, 나머지는 영상과 원자료로 잇는다. px: z14 화소
UL = [(400, 508, 585), (402, 530, 640), (406, 552, 745), (410, 565, 838), (415.5, 575, 873), (420, 584, 846), (428, 595, 812), (441, 600, 837), (451, 616, 792), (467, 624, 786), (485, 636, 768), (501, 645, 764), (516, 651, 780), (527, 661, 744), (535, 664, 728), (555, 670, 694), (569, 681, 612), (575, 687, 545)]
def towers(H, X, Y, w, size, seed, amp, crack, sl):
    """세로 절리로 갈라진 화강암 탑: 칸마다 꼭대기를 고르게 하고 경계를 수직 벽과 틈으로 만든다"""
    rng = np.random.default_rng(seed); a = X.max()+size; k = int(2*a/size); g = (np.arange(k)+.5)/k*2*a-a
    P = np.stack(np.meshgrid(g, g), -1).reshape(-1, 2)+rng.uniform(-.46, .46, (k*k, 2))*size
    wx = ndi.gaussian_filter(rng.standard_normal(X.shape), 5)*60; wy = ndi.gaussian_filter(rng.standard_normal(X.shape), 5)*60
    d, i = cKDTree(P).query(np.stack([X+wx*size*.03, Y+wy*size*.03], -1).reshape(-1, 2), k=2, workers=1); d1, d2 = (d[:, q].reshape(X.shape) for q in (0, 1)); i = i[:, 0].reshape(X.shape)
    cell = X[0, 1]-X[0, 0]; Hc = ndi.map_coordinates(H, [(P[:, 1]-Y[0, 0])/(Y[1, 0]-Y[0, 0]), (P[:, 0]-X[0, 0])/cell], order=1, mode='nearest')[i]; rnd = rng.uniform(-1, 1, len(P))[i]; tilt = rng.uniform(.18, .42, len(P))[i]
    b = np.clip((d2-d1)/size, 0, 1); dome = -np.clip(d1/size, 0, 1)**2*size*.45
    T = Hc+(H-Hc)*tilt+(rnd*.55+.10)*amp*size+dome+size*.12; q = w*S(sl*1.6-.25); T = T-crack*size*np.exp(-b*size/2.6)
    return H+np.clip(T-H, -.9*size, .75*size)*q
def one(id):
    la, lo, L, size, thr = CR[id]; u, v = uv(la, lo); s = 40075016.7*math.cos(math.radians(la)); du = L/s; u0, v0 = float(u-du/2), float(v-du/2); t = np.arange(N+1)/N*du
    U, V = np.meshgrid(u0+t, v0+t); X, Y = (U-u)*s, (V-v)*s; cell = L/N; H = ndi.gaussian_filter(samp('h', 13, U, V, 3)[..., 0], 2.5); I = samp('i', 14, U, V, 1)
    pk = [(float((a-u)*s), float((b-v)*s), e) for a, b, e in ((*uv(p[1], p[2]), p[3]) for p in PK) if abs(a-u) < du*.47 and abs(b-v) < du*.47]
    l = ndi.gaussian_filter(I.mean(2), 1.5); rg = ndi.gaussian_filter((I[..., 0]-I[..., 1])/(I.sum(2)+1), 1.5); sl = lambda H, k: np.hypot(*np.gradient(ndi.gaussian_filter(H, k), cell)); s0 = sl(H, 6)
    f = np.percentile(l, 35); rk = S((l-f-thr*.6)/thr)*S((rg-np.percentile(rg, 40)-.004)/.03)*S((ndi.maximum_filter(s0, 25)-.35)/.3); H0 = H.copy()
    if id == 'ulsan':
        n = 2**14; q = np.array(UL, float); xy = np.stack([((14037+q[:, 0]/256)/n-u)*s, ((6306+q[:, 1]/256)/n-v)*s], 1); ds = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]; k = np.arange(0, ds[-1], 2.); cx, cy, cz = (np.interp(k, ds, a) for a in (xy[:, 0], xy[:, 1], q[:, 2]))
        rng = np.random.default_rng(7); j = np.arange(0, ds[-1]+30, 27)+rng.uniform(-8, 8, len(np.arange(0, ds[-1]+30, 27))); saw = np.abs(k[:, None]-j[None]).min(1); jag = -np.clip(1-saw/7, 0, 1)*rng.uniform(12, 34, len(j))[np.abs(k[:, None]-j[None]).argmin(1)]  # 톱니 능선: 27m마다 갈라진 틈
        j2 = np.cumsum(rng.uniform(60, 170, 24)); a2 = np.abs(k[:, None]-j2[None]); jag = jag-np.clip(1-a2.min(1)/16, 0, 1)**.7*rng.uniform(22, 62, 24)[a2.argmin(1)]*(np.abs(cz-873) > 25)  # 봉우리 무리 사이의 깊은 안부
        side = np.stack([np.gradient(cy), -np.gradient(cx)], 1); wob = ndi.gaussian_filter1d(rng.standard_normal(len(k)), 6)*16; cx, cy = cx+side[:, 0]/2*wob, cy+side[:, 1]/2*wob
        dc, i = cKDTree(np.stack([cx, cy], 1)).query(np.stack([X, Y], -1).reshape(-1, 2), workers=1); dc = dc.reshape(X.shape); i = i.reshape(X.shape); half = np.interp(k, ds, np.interp(np.arange(len(q)), [0, 2, 4, 11, 14, 17], [10, 20, 32, 27, 38, 14]))[i]
        F = (dc < half) | ((rk > .35) & (dc < 1.9*half+12)); F = ndi.binary_opening(ndi.binary_closing(F, iterations=5), iterations=4); lab, _ = ndi.label(F); F = lab == lab[tuple(np.argwhere(dc < 3)[len(np.argwhere(dc < 3))//2])]
        F = ndi.gaussian_filter(F.astype(np.float32), 3) > .5; far = ndi.distance_transform_edt(~F)*cell; hole = far < 34; w0 = (~hole).astype(np.float32); G = H.copy()  # 바위에 눌린 자료를 걷어내고 둘레 지면을 잇는다
        for sg in (60, 30, 14, 7): b = ndi.gaussian_filter(w0, sg); g = ndi.gaussian_filter(H*w0, sg)/(b+1e-4); m = S(b/.12) if sg < 60 else np.ones_like(b); G = np.where(hole, G*(1-m)+g*m if sg < 60 else g, H)
        for _ in range(25): G = np.where(hole, ndi.gaussian_filter(G, 5), H)
        G = H+(ndi.gaussian_filter(G, 3)-H)*S((75-far)/40)
        di = ndi.distance_transform_edt(F)*cell; tt = di/(di+dc+1e-3); top = np.maximum(cz[i]+jag[i]*np.exp(-(dc/22)**2), G+4); P = 1-(1-tt)**2.6; P = .25*S(tt*1.2)+.75*P
        W = G+(top-G)*P; H = np.where(F, W, G); rk = np.maximum(rk*S(1-far/200), ndi.gaussian_filter(F.astype(np.float32), 2)); s0 = np.maximum(sl(H, 3), .7*F); pk = [p for p in pk if p[2] in (873, 837.34, 780)]
        apron = np.exp(-(far/28)**2)*~F*10; H = H+apron*.6  # 벽 아래 너덜
        print('ulsan: footprint', round(F.sum()*cell*cell/1e4, 1), 'ha, ground', G[F].min().round(), G[F].max().round())
    H = lift(H, X, Y, cell, pk); w = ndi.gaussian_filter(np.maximum(rk, 0), 1.5)
    if id != 'ulsan':  # 정상부 능선도 바위로
        cv = H-ndi.gaussian_filter(H, 26); w = np.maximum(w, S((cv-9)/14)*S((s0-.45)/.35)*S((ndi.gaussian_filter(rk, 25)-.02)/.10)); H = H+np.clip(cv, -8, 30)*.55*w; w = np.clip(w, 0, 1)
    k = .45 if id == 'bukhan' else 1  # 북한산은 매끈한 돔
    H = towers(H, X, Y, w*k, size, 11, .42*k, .34*k, s0); H = towers(H, X, Y, w*k**2, size*.38, 12, .30, .30*k, np.maximum(sl(H, 3), .4*w))
    H = ndi.gaussian_filter(H, .7); H = lift(H, X, Y, cell, pk, 60, 90, 18)
    for px, py, e in pk:  # 바위 기복이 실측 최고점을 넘지 않게
        r = np.hypot(X-px, Y-py)
        if H0[r < 110].max() < e+3: H = np.where((r < 110) & (H > e), e-(1-np.exp(-(H-e)/6))*2, H)
    for px, py, e in pk:  # 정상은 평평한 마루가 아니라 돔·첨봉으로
        r = np.hypot(X-px, Y-py)
        if H0[r < 110].max() < e+3: k = np.argmax(np.where(r < 60, H, -1e9)); k = np.unravel_index(k, H.shape); r = np.hypot(X-X[k], Y-Y[k]); H = H-np.maximum(H-(e-r*r/150), 0)*S((135-r)/70)*.92
    ed = np.minimum(np.minimum(np.arange(N+1), N-np.arange(N+1))[None], np.minimum(np.arange(N+1), N-np.arange(N+1))[:, None]); t = S(ed/90); H = H0*(1-t)+H*t; w = w*t
    for px, py, e in pk: m = np.hypot(X-px, Y-py) < 60; print(id, int(e), '->', H[m].max().round(1), '(was', H0[m].max().round(1), ')', end='; ')
    print(id, 'rock', round(float((w > .5).mean()*100), 1), '%', 'slope99', np.percentile(np.degrees(np.arctan(sl(H, .1)))[w > .5], [50, 90, 99]).round())
    os.makedirs(C+'/crag', exist_ok=True); os.makedirs(OUT+'/crag', exist_ok=True); np.savez_compressed(f'{C}/crag/{id}.npz', H=H.astype(np.float32), W=w.astype(np.float32), r=np.array([u0, v0, du]))
    q = np.clip(np.round((H+200)*20), 0, 65535).astype(np.uint32); Image.fromarray(np.dstack([q >> 8, q & 255, (w*255).astype(np.uint32)]).astype(np.uint8)).save(f'{OUT}/crag/{id}.png', compress_level=9)
    gy, gx = np.gradient(H, cell); sh = np.clip((1+gx*.7+gy*.7)/np.sqrt(1+gx*gx+gy*gy)/1.6, 0, 1); Image.fromarray((np.dstack([sh]*3)*255*(1-.0*w[..., None])).astype(np.uint8)).save(f'{C}/crag/{id}_sh.png')
    return id, [round(x, 11) for x in (u0, v0, du)]
if __name__ == '__main__':
    ids = sys.argv[3].split(',') if len(sys.argv) > 3 else list(CR)
    with ProcessPoolExecutor(3) as ex: print(dict(ex.map(one, ids)))
