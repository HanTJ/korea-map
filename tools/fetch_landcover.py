"""ESA WorldCover 2021(CC BY 4.0) 오버뷰를 3도 파일별 배열로 캐시. 재실행하면 이어받는다. 사용: python -I fetch_landcover.py <cache>"""
import sys, os, time
from concurrent.futures import ThreadPoolExecutor, as_completed
import numpy as np, rasterio
from rasterio.windows import Window
C = sys.argv[1]+'/wcov'; os.makedirs(C, exist_ok=True)
U = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_%s_Map.tif'
KR = {(33,126),(33,123),(33,129),(36,123),(36,126),(36,129),(39,123),(39,126),(39,129),(42,129),(42,126)}
jobs = []
for la in range(30, 45, 3):
    for lo in range(120, 135, 3):
        lv, n, k = (1, 9000, 8) if (la, lo) in KR else (3, 2250, 1)
        for i in range(k): jobs.append((f'N{la:02d}E{lo:03d}', lv, n, k, i, (la, lo) not in KR))
jobs.sort(key=lambda j: j[5])
def go(j):
    nm, lv, n, k, i, _ = j; f = f'{C}/{nm}_{lv}_{i}.npy'
    if os.path.exists(f): return
    for t in range(4):
        try:
            with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='90', CPL_VSIL_CURL_CHUNK_SIZE='524288', GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES'):
                with rasterio.open(U % nm, overview_level=lv) as d: a = d.read(1, window=Window(0, i*n//k, n, n//k))
            np.save(f, a); return
        except rasterio.errors.RasterioIOError as e:
            if '404' in str(e): np.save(f, np.zeros((n//k, n), np.uint8)); return
            err = e; time.sleep(1)
    print('FAIL', j, err, flush=True)
t0 = time.time()
with ThreadPoolExecutor(20) as ex:
    fs = [ex.submit(go, j) for j in jobs]
    for i, f in enumerate(as_completed(fs)):
        f.result()
        if i % 10 == 9: print(i+1, len(jobs), round(time.time()-t0), flush=True)
print('done', round(time.time()-t0))
