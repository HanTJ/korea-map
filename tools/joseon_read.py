"""역지사지 「조선시대 행정구역 DB」의 dbf·shp·xlsx를 외부 패키지 없이 읽는다."""
import struct, zipfile, re
from xml.etree import ElementTree as T

def dbf(p):
    b = open(p, 'rb').read(); n, hl, rl = struct.unpack('<IHH', b[4:12]); F = []; o = 32
    while b[o] != 13: F.append((b[o:o + 11].split(b'\0')[0].decode('utf8', 'replace'), b[o + 16])); o += 32
    R = []
    for i in range(n):
        q = hl + i * rl + 1; d = {}
        for f, l in F: d[f] = b[q:q + l].decode('utf8', 'replace').strip('\0 '); q += l
        R.append(d)
    return R

def shp(p):
    b = open(p, 'rb').read(); o = 100; out = []
    while o < len(b):
        l = struct.unpack('>I', b[o + 4:o + 8])[0] * 2; r = b[o + 8:o + 8 + l]; o += 8 + l; t = struct.unpack('<I', r[:4])[0]
        if t == 0: out.append(None); continue
        np_, nv = struct.unpack('<2I', r[36:44]); out.append((list(struct.unpack(f'<{np_}I', r[44:44 + 4 * np_])) + [nv], r[44 + 4 * np_:44 + 4 * np_ + 16 * nv]))
    return out

N = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
def xlsx(p):
    z = zipfile.ZipFile(p); tx = lambda e: ''.join(t.text or '' for t in e.iter(N + 't'))
    ss = [tx(s) for s in T.fromstring(z.read('xl/sharedStrings.xml'))] if 'xl/sharedStrings.xml' in z.namelist() else []
    rows = []
    for r in T.fromstring(z.read('xl/worksheets/sheet1.xml')).iter(N + 'row'):
        d = {}
        for c in r.iter(N + 'c'):
            v = c.find(N + 'v'); d[re.match('[A-Z]+', c.get('r'))[0]] = (ss[int(v.text)] if c.get('t') == 's' else v.text) if v is not None else tx(c)
        rows.append(d)
    H = rows[0]; return [{H[k]: v for k, v in r.items() if k in H} for r in rows[1:]]
