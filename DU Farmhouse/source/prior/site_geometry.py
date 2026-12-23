# Build in the DGPS grid. Local vertical origin is a visual placement choice.
import numpy as np
from terrain import pts,heights,xy,hull,control,building,walls,gates,poles,fences,ramp,curves
from scipy.spatial import Delaunay
from math import hypot,cos,sin,pi,ceil
def extend(m,blob,d,add,material,layers):
    camp=d['campus'];a=camp['angle'];cx,cy=camp['xy']
    def transform(P):
        u,v,h=P.T;u=u-cx;v=v-cy
        return np.array([(u*cos(a)+v*sin(a))/camp['scale'],h, (u*sin(a)-v*cos(a))/camp['scale']]).T
    def pack(arr,typ='VEC3'):
        arr=np.ascontiguousarray(arr,dtype='<f4' if typ=='VEC3' else '<u4')
        start=len(blob);blob.extend(arr.tobytes());vs=typ=='VEC3'
        view=add('bufferViews',dict(buffer=0,byteOffset=start,byteLength=len(blob)-start,target=34962 if vs else 34963))
        acc=dict(bufferView=view,count=len(arr),componentType=5126 if vs else 5125,type=typ)
        if vs:acc.update(min=arr.min(0).tolist(),max=arr.max(0).tolist())
        return add('accessors',acc)
    def geom(name,primitives,kind):
        mesh=add('meshes',dict(name=name,primitives=primitives))
        layers.append(add('nodes',dict(name=name,mesh=mesh,extras={'feature':kind})))
    grid=np.mgrid[-70:67:1,-70:143:1].reshape(2,-1).T
    samples=np.unique(np.vstack((grid[hull.find_simplex(grid)>=0],xy)),axis=0)
    z=heights(samples);tri=Delaunay(samples).simplices
    xyz=transform(np.c_[samples,z-62.0])
    col=ramp(z)[:,:3]**2.2
    attrs={'POSITION':pack(xyz),'NORMAL':pack(np.tile([0,1,0],(len(z),1))),'COLOR_0':pack(col)}
    geom('DGPS ground | smoothed levels',[dict(attributes=attrs,material=material('Ground levels',[1,1,1]),indices=pack(tri.flatten(),'SCALAR'))],'terrain')
    mat={};parts={}
    def paint(name,color):
        mat[name]=material(name,[float(t)**2.2 for t in color])
    paint('post',[.8,.81,.79]);paint('panel',[.68,.71,.72]);paint('seam',[.35,.41,.42])
    paint('wall',[.79,.64,.49]);paint('gate',[.68,.22,.12]);paint('iron',[.16,.23,.25])
    paint('pole',[.83,.72,.48]);paint('warning',[1,.61,.04]);paint('house',[.96,.87,.69]);paint('roof',[.7,.29,.16])
    def quad(c,A,B,C,D):
        parts.setdefault(c,[]).extend([A,B,C,A,C,D])
    def rail(c,p,q,width,h):
        x,y,z=p;u,v,w=q;k=width*.5/(hypot(u-x,v-y) or 1);dx=-(v-y)*k;dy=(u-x)*k
        bottom=[(x+dx,y+dy,z),(x-dx,y-dy,z),(u-dx,v-dy,w),(u+dx,v+dy,w)]
        top=[(i,j,l+h) for i,j,l in bottom]
        for i in range(4):quad(c,bottom[i-1],bottom[i],top[i],top[i-1])
        quad(c,*top);quad(c,*bottom[::-1])
    def pillar(c,p,w,h):
        x,y,z=p;rail(c,(x-w/2,y,z),(x+w/2,y,z),w,h)
    def flush(name):
        prim=[]
        for c,verts in parts.items():
            P=transform(np.array(verts));T=P.reshape(-1,3,3)
            N=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]);N/=np.linalg.norm(N,axis=1,keepdims=True)
            assert np.isfinite(N).all()
            prim.append(dict(attributes={'POSITION':pack(P),'NORMAL':pack(np.repeat(N,3,axis=0))},material=mat[c]))
        geom(name,prim,'farm');parts.clear()
    def ground(ns):
        p=np.array([pts[k][:2] for k in ns]);return np.c_[p,heights(p)-62.]
    def up(p,h):return p+[0,0,h]
    for k,paths in [('Wall',walls),('Fence',fences)]:
        for ns in paths:
            Q=ground(ns)
            for p,q in zip(Q,Q[1:]):
                if k=='Wall':
                    rail('wall',up(p,-.1),up(q,-.1),.24,1.95)
                    rail('post',up(p,1.85),up(q,1.85),.32,.1)
                else:
                    n=ceil(np.linalg.norm(q-p)/2.55)
                    for i in range(n):
                        u=p+(q-p)*i/n;v=p+(q-p)*(i+1)/n
                        pillar('post',up(u,-.1),.2,2.1)
                        rail('panel',up(u,-.1),up(v,-.1),.10,1.92)
                        for h in [.32,.62,.92,1.22,1.52,1.81]:rail('seam',up(u,h),up(v,h),.112,.016)
            if k=='Fence':pillar('post',Q[-1],.2,2.)
        flush('Boundary masonry' if k=='Wall' else 'Concrete panel fencing')
    for i,ns in enumerate(gates):
        p,q=ground(ns)
        for v in [p,q]:pillar('iron',v,.26,2.2)
        for h in [.12,.94,1.75]:rail('gate',up(p,h),up(q,h),.10,.105)
        n=ceil(np.linalg.norm(q-p)/.22)
        for j in range(1,n):pillar('gate',up(p+(q-p)*j/n,.16),.04,1.6)
        pillar('iron',up((p+q)/2,.12),.12,1.73)
        flush('Gate %d | '%(i+1)+' to '.join(ns))
    for name,p in zip(poles,ground(poles)):
        pillar('pole',up(p,-.1),.27,8.4)
        for h in [.25,.65,1.05]:pillar('warning',up(p,h),.29,.22)
        rail('iron',p+[-1.25,0,7.7],p+[1.25,0,7.7],.16,.13)
        for x in [-1.,0.,1.]:pillar('iron',p+[x,0,7.82],.15,.28)
        flush('PGVCL pole | '+name)
    P=ground(building);h=max(P[:,2])
    for i,(p,q) in enumerate(zip(P,P[1:])):
        rail('house',up(p,-.3),up(q,-.3),.25,3.8)
        for t in [.26,.73]:
            r=p+(q-p)*t;w=(q-p)*.052
            rail('iron',up(r-w,1.15),up(r+w,1.15),.275,1.25)
        if i==0:
            r=(p+q)*.5;w=(q-p)*.05;rail('iron',r-w,r+w,.275,2.45)
    P[:,2]=h+3.46;A,B,C,E,_=P
    u=up((A+E)/2,1.35);v=up((B+C)/2,1.35)
    quad('roof',A,B,v,u);quad('roof',u,v,C,E)
    for p,q in zip(P,P[1:]):rail('roof',up(p,-.4),up(q,-.4),.32,.4)
    for p,q,r in [(A,E,u),(B,C,v)]:
        parts.setdefault('house',[]).extend([p,q,r])
    flush('Farmhouse | BD BD0 BD1 BD3')
