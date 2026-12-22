"""이름표 봉우리 좌표 검증: 명소·이름표 좌표를 DEM 국지 최고점과 비교. 사용: python -I check_peaks.py <cache> <labels.json>"""
import sys, json, math, numpy as np
from PIL import Image
C = sys.argv[1]; T = {}
def tl(x, y):
    if (x, y) not in T:
        try: a = np.asarray(Image.open(f'{C}/h/11/{x}_{y}').convert('RGB')).astype(np.float32); T[x, y] = a[..., 0]*256+a[..., 1]+a[..., 2]/256-32768
        except Exception: T[x, y] = np.full((256, 256), -1, np.float32)
    return T[x, y]
N = 2048
for n, la, lo, h in json.load(open(sys.argv[2], encoding='utf8')):
    r = math.radians(la); X = (lo+180)/360*N*256; Y = (1-math.log(math.tan(r)+1/math.cos(r))/math.pi)/2*N*256; m = 76.4*math.cos(r); R = int(3500/m); b = (-1, 0, 0, 0)
    x0, y0 = int(X)-R, int(Y)-R; A = np.zeros((2*R, 2*R), np.float32)
    for j in range(y0//256, (y0+2*R)//256+1):
        for i in range(x0//256, (x0+2*R)//256+1):
            a, c = max(x0, i*256), max(y0, j*256); a1, c1 = min(x0+2*R, i*256+256), min(y0+2*R, j*256+256)
            if a1 > a and c1 > c: A[c-y0:c1-y0, a-x0:a1-x0] = tl(i, j)[c-j*256:c1-j*256, a-i*256:a1-i*256]
    yy, xx = np.mgrid[:2*R, :2*R]; d = np.hypot(xx-R, yy-R)*m; o = []
    for rad in (500, 1500, 3000):
        B = np.where(d < rad, A, -1); k = B.argmax(); j, i = divmod(k, 2*R); o.append((round(float(B.max())), round(d[j, i])))
    k = np.where(d < 3000, A, -1).argmax(); j, i = divmod(k, 2*R); u = (x0+i+.5)/(N*256); v = (y0+j+.5)/(N*256); ok = abs(o[0][0]-h) < 45
    print('  ' if ok else '!!', n, h, o, '' if ok else f'-> {math.degrees(math.atan(math.sinh(math.pi*(1-2*v)))):.4f},{u*360-180:.4f}')
