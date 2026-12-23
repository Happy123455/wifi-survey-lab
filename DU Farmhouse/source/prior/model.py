"""Extend the original portable campus GLB with separate named survey layers."""
from pathlib import Path
from math import sin,cos,pi,hypot,atan2
import json, struct
base=Path('../../3d model of collage campus/Darshan University.glb').read_bytes()
n=struct.unpack_from('<I',base,12)[0]
m=json.loads(base[20:20+n]);data=bytearray(base[28+n:])
d=json.loads(Path('source/view.json').read_text()); camp=d['campus'];ang=camp['angle']
def local(p):
 x,y=[v-o-c for v,o,c in zip(p['xy'],d['origin'],camp['xy'])]
 return [(x*cos(ang)+y*sin(ang))/camp['scale'],1.70,(x*sin(ang)-y*cos(ang))/camp['scale']]
def add(key,value):
 n=len(m[key]);m[key].append(value);return n
def material(name,c):
 return add('materials',dict(name=name,doubleSided=True,pbrMetallicRoughness=dict(baseColorFactor=[*c,1],metallicFactor=0,roughnessFactor=.8)))
def post(name,k,mat):
 pos=[]; normals=[]
 def ring(i,h):return (cos(i*pi*2/k),h,sin(i*pi*2/k))
 for i in range(k):
  normal=ring(i+.5,0)
  for rad,h in [(i,0),(i,1),(i+1,1),(i,0),(i+1,1),(i+1,0)]:
   pos.append(ring(rad,h));normals.append(normal)
  for h,j,l in [(1,i+1,i),(0,i,i+1)]:
   pos.extend([(0,h,0),ring(j,h),ring(l,h)]);normals.extend([(0,2*h-1,0)]*3)
 def verts(rows):
  start=len(data)
  for row in rows:data.extend(struct.pack('<fff',*row))
  view=add('bufferViews',dict(buffer=0,byteOffset=start,byteLength=len(data)-start,target=34962))
  return add('accessors',dict(bufferView=view,count=len(rows),componentType=5126,type='VEC3',min=list(map(min,zip(*rows))),max=list(map(max,zip(*rows)))))
 return add('meshes',dict(name=name,primitives=[dict(attributes={'POSITION':verts(pos),'NORMAL':verts(normals)},material=mat)]))
layers=[]
from site_geometry import extend
extend(m,data,d,add,material,layers)
def layer(name,items):
 children=[add('nodes',item) for item in items]
 layers.append(add('nodes',dict(name=name,children=children,extras=dict(feature="survey"))))
def pins(name,points,k,c,r):
 mesh=post(name,k,material(name,c));nodes=[]
 for p in points:
  meta={'E_m':p['xy'][0],'N_m':p['xy'][1],'height':'symbol only'}
  if p.get('j')!=None:meta['DGPS']=d['dgps'][p['j']]['id']
  nodes.append(dict(mesh=mesh,name=name+' | '+p['id'],translation=local(p),scale=[r,1.4,r],extras=meta))
 layer(name,nodes)
pins('DGPS',d['dgps'],20,[.005,.36,.28],.34)
pins('Phone',d['phone'],4,[1,.18,.005],.44)
mesh=post('Displacement',4,material('Link',[.06,.1,.14]));links=[]
for p in d['phone']:
 if 'j' not in p:continue
 q=d['dgps'][p['j']];x,y,z=local(q);u,v,w=local(p);t=atan2(z-w,u-x)/2
 links.append(dict(mesh=mesh,name=p['id']+' to '+q['id'],translation=[(x+u)/2,2.22,(z+w)/2],scale=[hypot(u-x,w-z)/2,.06,.12],rotation=[0,sin(t),0,cos(t)]))
layer('Named XY offsets',links)
m['scenes'][m['scene']]['nodes'].append(add('nodes',dict(name='DU Farmhouse | 23 Dec 2026 | DGPS terrain',children=layers,extras=dict(grid='Assumed UTM 42N',campus='Approximate visual reconstruction. Pin heights are symbolic.'))))
m['buffers'][0]['byteLength']=len(data)
h=json.dumps(m,separators=(',',':')).encode();h+=b' '*(-len(h)%4)
assert data[:len(base)-28-n]==base[n+28:] and len(data)%4==0
target=Path('DU Farmhouse - Campus.glb')
target.write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(h)+len(data),len(h),b'JSON')+h+struct.pack('<I4s',len(data),b'BIN\0')+data)
print(target,target.stat().st_size)
