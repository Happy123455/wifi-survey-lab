"""Package only public deliverables. Keep private comparisons out of this tree."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import json,csv,base64,gzip,re,struct
s=Path('Share')
viewer=(s/'DU-Farmhouse-DGPS.html').read_bytes()
model=Path('DU Farmhouse - Campus.glb').read_bytes()
assert gzip.decompress(base64.b64decode(re.search(b'application/octet-stream">([^<]+)</script>',viewer)[1]))==model
glb=json.loads(model[20:20+struct.unpack_from('<I',model,12)[0]])
stations={o['name'][7:]:o['extras'] for o in glb['nodes'] if 'DGPS_Z_m' in o.get('extras',{})}
orig=list(csv.reader(open('source/DU Farm House.csv')))
rows=list(csv.DictReader(open('results/Reference levels.csv')))
assert len(stations)==len(orig)==len(rows)==65
for (name,y,x,z,*_),r in zip(orig,rows):
    k=name.strip();e=stations[k]
    assert r['station']==k and all(float(r[col])==float(val)==e[meta] for col,val,meta in [('east_m',x,'E_m'),('north_m',y,'N_m'),('DGPS_Z_m',z,'DGPS_Z_m')])
assert sum(int(r['used_for_surface']) for r in rows)==47
with ZipFile(s/'DU-Farmhouse-Offline.apk') as apk:
    assert [n for n in apk.namelist() if n.startswith('assets/')]==['assets/index.html']
    assert apk.read('assets/index.html')==viewer
files={'Read me.txt':'source/Share-guide.txt',
       'DU-Farmhouse-DGPS.html':s/'DU-Farmhouse-DGPS.html',
       'DU-Farmhouse-Campus.glb':'DU Farmhouse - Campus.glb',
       'DGPS-original.csv':'source/DU Farm House.csv',
       'DGPS-levels.csv':'results/Reference levels.csv',
       'DGPS-contours.dxf':'results/DGPS contours.dxf',
       'DGPS-elevation.png':'DGPS elevation.png'}
target=s/'DU-Farmhouse-DGPS.zip'
with ZipFile(target,'w',compression=ZIP_DEFLATED,compresslevel=7) as zf:
    for name,src in files.items():zf.write(src,name)
with ZipFile(target) as zf:
    assert not zf.testzip() and set(zf.namelist())==set(files)
print('65 DGPS stations verified against source in model, HTML and APK. Archive verified.')
