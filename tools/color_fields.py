"""위성 영상 보정장: 구름·결측 구간 마스크(WELD로 대체)와 저주파 색 보정 이득. z8 격자(약 490m). 사용: python -I color_fields.py <cache> <preview.jpg>"""
import sys, os, json, numpy as np
from PIL import Image
from scipy import ndimage as ndi
C = sys.argv[1]; R = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'region.json'), encoding='utf8'))['z7']
nx, ny = (R['x1']-R['x0']+1), (R['y1']-R['y0']+1); W, H = nx*512, ny*512
def rd(p):
    try: return np.asarray(Image.open(p).convert('RGB'))
    except Exception: return None
def mos(d, z):
    k = 2**(z-7); s = 512//k; A = np.zeros((H, W, 3), np.float32)
    for j in range(ny*k):
        for i in range(nx*k):
            t = rd(f'{C}/{d}/{z}/{R["x0"]*k+i}_{R["y0"]*k+j}')
            if t is not None: A[j*s:j*s+s, i*s:i*s+s] = np.asarray(Image.fromarray(t).resize((s, s), Image.BOX))
    return A/255
E = mos('i', 9); B = mos('bm', 8); W0 = mos('w1999', 9); W1 = mos('w2000', 9)
h = np.zeros((H, W), np.float32)
for j in range(ny*2):
    for i in range(nx*2):
        t = rd(f'{C}/h/8/{R["x0"]*2+i}_{R["y0"]*2+j}').astype(np.float32); h[j*256:j*256+256, i*256:i*256+256] = t[..., 0]*256+t[..., 1]+t[..., 2]/256-32768
land = ndi.binary_opening(h > 0) | (h > 3); L = land.astype(np.float32)
def mb(x, s, m=L): # 육지만 평균
    w = ndi.gaussian_filter(m, s)+1e-4; return np.dstack([ndi.gaussian_filter(x[..., c]*m, s) for c in range(x.shape[2])])/w[..., None]
mn = E.min(2); low = ndi.percentile_filter(np.where(land, mn, .05)[::2, ::2], 15, size=9); low = np.asarray(Image.fromarray(low.astype(np.float32)).resize((W, H), Image.BILINEAR))
lum = E.mean(2); blow = ndi.uniform_filter((lum > .62).astype(np.float32)*L, 7)
M = np.clip((low-.15)/.045, 0, 1); M = np.maximum(M, np.clip((blow-.12)*6, 0, 1))*L
def q(w): # WELD 품질: 결측/구름 벌점
    l = w.mean(2); return ndi.gaussian_filter(((l < .02)*3+np.clip(w.min(2)-.22, 0, 1)*8+np.clip(w[..., 0]-w[..., 1]-.01, 0, 1)*10).astype(np.float32), 6)
q0, q1 = q(W0), q(W1); has = ndi.minimum_filter(np.maximum(W0, W1).max(2), 5) > .02
Y = ndi.gaussian_filter((q1 < q0).astype(np.float32), 3); Y = (Y > .5).astype(np.float32); Y = ndi.gaussian_filter(Y, 2)
M = ndi.binary_dilation(ndi.binary_opening(M > .45, iterations=2), iterations=5).astype(np.float32); M = np.clip(ndi.gaussian_filter(M, 3), 0, 1)*has
X = W0*(1-Y[..., None])+W1*Y[..., None]
if os.path.isdir(C+'/wfill/9'): F = mos('wfill', 9); X = np.where(F.max(2, keepdims=True) > 0, F, X)  # fill_weld.py 를 돌린 뒤 다시 실행하면 메운 영상 기준으로 색을 맞춘다
def gain(S, s, clip): # 저주파를 Blue Marble 색으로 맞춘다
    r = np.log(np.maximum(mb(B, s), .012))-np.log(np.maximum(mb(S, s), .012)); r -= 0; return np.exp(np.clip(r, *clip))
gE = gain(E, 14, (-1.8, 1.4)); 
gX = gain(X, 14, (-1.8, 1.4))
np.savez_compressed(C+'/fields.npz', M=M.astype(np.float16), Y=Y.astype(np.float16), gE=gE.astype(np.float16), gX=gX.astype(np.float16), B=(B*255).astype(np.uint8))
m = M[..., None]; O = E*gE*(1-m)+X*gX*m; O = np.where(L[..., None] > 0, O, B)
json.dump([], open(C+'/weld_need.json', 'w')); l11 = json.load(open(C+'/land11.json')); need = set()
for x, y in l11:
    a, b = (x-R['x0']*16)*32, (y-R['y0']*16)*32; c = M[b:b+32, a:a+32]
    if c.size and c.max() > .02:
        yy = Y[b:b+32, a:a+32][c > .02]
        for yr, on in ((1999, yy.min() < .98), (2000, yy.max() > .02)):
            if on:
                need.add((yr, 10, x >> 1, y >> 1)); need.update((yr, 12, x*2+i, y*2+j) for i in (0, 1) for j in (0, 1))
json.dump(sorted(need), open(C+'/weld_need.json', 'w')); print('mask', M[land].mean().round(3), 'weld tiles', len(need))
f = lambda a: Image.fromarray((np.clip(a*1.9, 0, 1)**.8*255).astype(np.uint8)).resize((W//4, H//4), Image.BOX).crop((60, 90, 620, 700))
P = Image.new('RGB', (1680, 610)); P.paste(f(E), (0, 0)); P.paste(Image.fromarray((M*255).astype(np.uint8)).resize((W//4, H//4)).crop((60, 90, 620, 700)), (560, 0)); P.paste(f(O), (1120, 0)); P.save(sys.argv[2])
