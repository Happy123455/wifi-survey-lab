"""A 1:500 tabletop preview with fixed 5x vertical exaggeration for Quick Look."""
import json,struct,subprocess,tempfile
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation
from terrain import ramp
g=Path('DU Farmhouse - Campus.glb').read_bytes()
n=struct.unpack_from('<I',g,12)[0]
m=json.loads(g[20:20+n]);F=json.loads(Path('source/terrain.json').read_text())
fit=json.loads(Path('source/registration.json').read_text())['campus']
def read(idx):
    a=m['accessors'][idx];v=m['bufferViews'][a['bufferView']]
    dtype={5126:'<f4',5125:'<u4',5123:'<u2',5121:'u1'}[a['componentType']]
    count=a['count'];stride={'VEC3':3,'SCALAR':1}[a['type']]
    assert 'byteStride' not in v
    return np.frombuffer(g,dtype,count*stride,28+n+v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(count,stride)
def local(xy,z):
    R=Rotation.from_euler('y',-fit['angle'])
    x,y=(np.array(xy)-fit['xy']).T
    return R.apply(np.column_stack((x,np.broadcast_to(.453+5*(z-62.453),len(x)),-y)))
colours={};num=0
def render(P,T,c):
    global num
    if not len(T):return
    key=tuple(round(float(i),5) for i in c[:3])
    mat=colours.setdefault(key,'M%d'%len(colours))
    num+=1
    P=(P+np.array([0,4.,0]))*.002
    points=','.join('(%.7f,%.7f,%.7f)'%tuple(x) for x in P)
    faces=','.join(map(str,T.ravel().tolist()))
    counts='3,'*(len(T)-1)+'3'
    print(f'''def Mesh "Part{num}" (
 prepend apiSchemas = ["MaterialBindingAPI"]
)
{{
 uniform bool doubleSided = true
 uniform token subdivisionScheme = "none"
 int[] faceVertexCounts = [{counts}]
 int[] faceVertexIndices = [{faces}]
 point3f[] points = [{points}]
 rel material:binding = </DU/{mat}>
}}''',file=out)
with tempfile.TemporaryDirectory() as d:
    target=Path('Share/DU-Farmhouse-iPhone.usdz').resolve()
    with open(Path(d)/'model.usda','w') as out:
        print('''#usda 1.0
(
 defaultPrim = "DU"
 metersPerUnit = 1
 upAxis = "Y"
)
def Xform "DU"
{''',file=out)
        pins=0
        for o in m['nodes']:
            if 'mesh' not in o or o.get('extras',{}).get('feature')=='cover':continue
            assert 'matrix' not in o
            xform=Rotation.from_quat(o.get('rotation',[0,0,0,1]))
            for prim in m['meshes'][o['mesh']]['primitives']:
                attrs=prim['attributes'];P=read(attrs['POSITION']).astype(float)
                T=(read(prim['indices']) if 'indices' in prim else np.arange(len(P))).reshape(-1,3)
                P=xform.apply(P*o.get('scale',[1,1,1]))+o.get('translation',[0,0,0])
                if o.get('extras',{}).get('feature')=='terrain':
                    levels=P[:,1]+62
                    P[:,1]=.453+5*(P[:,1]-.453)
                    if 'COLOR_0' in attrs:
                        bands=np.round((levels[T].mean(axis=1)-F['low'])*24).astype(int)
                        for k in np.unique(bands):
                            indices,t=np.unique(T[bands==k].ravel(),return_inverse=True)
                            render(P[indices],t.reshape(-1,3),ramp(F['low']+k/24))
                        continue
                if '_LIFT' in attrs:P[:,1]+=4*read(attrs['_LIFT']).ravel()
                if 'DGPS_Z_m' in o.get('extras',{}):
                    pins+=1
                    P[:,1]+=local([[0,0]],F['heights'][o['name'][7:]])[0,1]-1.70
                mat=m['materials'][prim['material']]['pbrMetallicRoughness']
                render(P,T,mat.get('baseColorFactor',[1,1,1]))
        assert pins==65
        for z,points in F['contours']:
            xyz=local(points,z);xyz[:,1]+=.07
            dxyz=np.gradient(xyz,axis=0);offset=np.cross(dxyz,[0.,1.,0.])
            offset*=.115/np.maximum(1e-6,np.linalg.norm(offset,axis=1)[:,None])
            vertices=np.stack([xyz-offset,xyz+offset],axis=1).reshape(-1,3)
            faces=2*np.arange(len(points)-1)[:,None]+[0,1,2,1,3,2]
            render(vertices,faces.reshape(-1,3),[.008,.04,.05])
        for rgb,name in colours.items():
            print(f'''def Material "{name}"
{{
 token outputs:surface.connect = </DU/{name}/Surface.outputs:surface>
 def Shader "Surface"
 {{
  uniform token info:id = "UsdPreviewSurface"
  color3f inputs:diffuseColor = {rgb}
  float inputs:roughness = 0.84
  token outputs:surface
 }}
}}''',file=out)
        print('}',file=out)
    subprocess.run(['usdcat','model.usda','-o','model.usdc'],cwd=d,check=True)
    subprocess.run(['usdzip','model.usdz','model.usdc'],cwd=d,check=True)
    subprocess.run(['usdchecker','--arkit','model.usdz'],cwd=d,check=True)
    target.write_bytes((Path(d)/'model.usdz').read_bytes())
    print(num,target.stat().st_size)
