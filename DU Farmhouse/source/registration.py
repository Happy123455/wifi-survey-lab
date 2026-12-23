"""Fit only the display transform. Original instrument coordinates remain unchanged."""
import numpy as np,json
from pathlib import Path
def registration():
 f=json.loads(Path('source/terrain.json').read_text())
 points={k:np.array(v[:2]) for k,v in f['pts'].items()}
 centre=np.mean([points[k] for k in f['building'][:-1]],axis=0)
 vec=points['FW13']-points['FW10']
 angle=np.arctan2(vec[1],vec[0])-np.arctan2(197,-5)
 c,s=np.cos(angle),np.sin(angle)
 rot=np.array([[c,-s],[s,c]])
 offset=centre-rot@np.array([215.,-45.])
 def at(x,y):return (centre+rot@np.array([x,y])).tolist()
 outline=[at(x,y) for x,y in [(-5.5,5.5),(-5.5,-2.4),(-2.4,-2.4),(-2.4,-5.5),(5.5,-5.5),(5.5,5.5),(-5.5,5.5)]]
 d={'campus':dict(xy=offset.tolist(),angle=angle,scale=1.),'origin':[683900,2481600],'pivot':centre.tolist(),'house':outline}
 for key in ['FW10','FW11','FW12','FW13']:
  x,y=(points[key]-offset)@rot
  print(key,'campus',x,y,'offset from old row',x-(230+(91-y)*5/197))
 return d
