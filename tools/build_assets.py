"""식생 임포스터 아틀라스와 지표 텍스처 스트립 생성. 사용: python -I build_assets.py <bakeOut> <texDir> <assets>"""
import sys, os, numpy as np
from PIL import Image, ImageFilter
B, T, O = sys.argv[1:4]; os.makedirs(O, exist_ok=True)
C = 512; col = Image.new('RGBA', (2048, 2048)); nor = Image.new('RGB', (2048, 2048), (128, 160, 230))
GAIN = {'pine': 1.0, 'oak': 1.0, 'fir': 1.0, 'maple': 1.0}; TGT = {'pine': (.215, .285, .125), 'oak': (.245, .345, .110), 'fir': (.165, .255, .150), 'maple': (.290, .375, .125)}
def box(x, r):
    for ax in (0, 1):
        p = [(0, 0), (0, 0)]; p[ax] = (r+1, r+1); c = np.cumsum(np.pad(x, p, mode='wrap' if box.wrap else 'constant').astype(np.float64), ax); n = x.shape[ax]; k = 2*r+1
        x = (np.take(c, range(k, n+k), ax)-np.take(c, range(0, n), ax))/k
    return x
box.wrap = False
def bleed(a, m):  # 투명부로 색을 번지게 해 밉맵 테두리를 없앤다
    acc = a*m; w = m.copy(); out = a.copy(); fill = m > .5
    for r in (2, 6, 18, 60):
        f = lambda x: box(x, r)
        W = f(w[..., 0]); S = np.dstack([f(acc[..., i]) for i in range(3)]); g = (~fill[..., 0]) & (W > 1e-3)
        out[g] = S[g]/W[g][:, None]; fill[..., 0] |= g
    return out
for r, n in enumerate(['pine', 'oak', 'fir', 'maple']):
    for v in range(4):
        c = Image.open(f'{B}/{n}_{v}_0.png').convert('RGBA'); N = Image.open(f'{B}/{n}_{v}_1.png').convert('RGB')
        a = np.asarray(c).astype(np.float32)/255; m = a[..., 3:4]; hard = (m > .5).astype(np.float32); rgb = a[..., :3]
        if v == 0:
            top = hard[..., 0].copy(); top[620:] = 0; mean = (rgb*top[..., None]).sum((0, 1))/top.sum(); k = np.array(TGT[n])/mean
        fol = np.clip((rgb[..., 1:2]-rgb[..., 0:1])*14+.6, 0, 1)
        rgb = rgb*(k*fol+(1-fol)*(1.1 if n != 'pine' else .62)); rgb = rgb if n != 'pine' else np.where(fol < .5, rgb*.62+rgb.mean(2, keepdims=True)*.38, rgb); rgb = np.clip(rgb, 0, 1)
        rgb = bleed(rgb, hard); nn = bleed(np.asarray(N).astype(np.float32)/255, hard)
        im = Image.fromarray((np.dstack([np.clip(rgb, 0, 1), m])*255+.5).astype(np.uint8), 'RGBA').resize((C, C), Image.BOX); al = np.asarray(im.getchannel('A')).astype(np.float32); im.putalpha(Image.fromarray(np.clip(al*1.35, 0, 255).astype(np.uint8)))
        col.paste(im, (v*C, r*C)); nor.paste(Image.fromarray((np.clip(nn, 0, 1)*255).astype(np.uint8)).resize((C, C), Image.BOX), (v*C, r*C))
col.save(O+'/trees.webp', quality=82, alpha_quality=80, method=5, exact=True); nor.save(O+'/trees_n.webp', quality=80, method=5)
bg = Image.new('RGBA', col.size, (150, 170, 190, 255)); bg.alpha_composite(col); bg.convert('RGB').resize((1024, 1024)).save(sys.argv[4])
S = 512; L = [('forest_leaves_03', (.33, .275, .18), .85), ('sparse_grass', (.37, .38, .20), .8), ('rock_face_03', (.55, .52, .48), .45), ('rocks_ground_01', (.55, .53, .50), .9), ('coast_sand_01', (.74, .68, .56), .8)]
G = Image.new('RGB', (S, S*len(L)))
for i, (n, t, sat) in enumerate(L):
    a = np.asarray(Image.open(f'{T}/{n}_diff.jpg').convert('RGB').resize((S, S), Image.LANCZOS)).astype(np.float32)/255
    box.wrap = True; lo = np.stack([box(box(a[..., c], 90), 90) for c in range(3)], -1); a = a/(lo*.75+a.mean((0, 1))*.25)*a.mean((0, 1))  # 큰 얼룩 제거 → 반복 무늬 완화
    l = a.mean(2, keepdims=True); a = l+(a-l)*sat
    if n == 'sparse_grass': l0 = l/l.mean(); a = a*.5+l0*np.array(t)*.5
    a = a/a.mean((0, 1))*np.array(t); G.paste(Image.fromarray((np.clip(a, 0, 1)*255).astype(np.uint8)), (0, i*S))
G.save(O+'/ground.webp', quality=84, method=5)
for f in os.listdir(O): print(f, os.path.getsize(O+'/'+f)//1000, 'KB')
