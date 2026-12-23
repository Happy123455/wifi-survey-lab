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
    z=heights(samples);mesh=Delaunay(samples);tri=mesh.simplices
    xyz=transform(np.c_[samples,z-62.0])
    col=ramp(z)[:,:3]**2.2
    attrs={'POSITION':pack(xyz),'NORMAL':pack(np.tile([0,1,0],(len(z),1))),'COLOR_0':pack(col)}
    geom('DGPS ground | smoothed levels',[dict(attributes=attrs,material=material('Ground levels',[1,1,1]),indices=pack(tri.flatten(),'SCALAR'))],'terrain')
    # A narrow vertical edge keeps the exaggerated relief connected to the campus.
    edges=[]
    for i,j in mesh.convex_hull:
        u,v=xyz[i],xyz[j];a0=u.copy();b0=v.copy()
        a0[1]=b0[1]=.453
        edges.extend([u,v,b0,u,b0,a0])
    sides=np.array(edges);vectors=sides.reshape(-1,3,3)
    normals=np.cross(vectors[:,1]-vectors[:,0],vectors[:,2]-vectors[:,0])
    normals/=np.maximum(1e-10,np.linalg.norm(normals,axis=1,keepdims=True))
    geom('Ground section',[dict(attributes={'POSITION':pack(sides),'NORMAL':pack(np.repeat(normals,3,axis=0))},material=material('Soil section',[.39,.30,.19]))],'terrain')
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
    def flush(name,kind='farm'):
        prim=[]
        for c,verts in parts.items():
            P=transform(np.array(verts));T=P.reshape(-1,3,3)
            N=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]);N/=np.linalg.norm(N,axis=1,keepdims=True)
            assert np.isfinite(N).all()
            if kind=='house':
                # Rigid upper storey on a plinth that extends down to the low corner.
                base=np.where(P[:,1]<support-.3,house_low,support)
            elif kind in ['tree','pole']:
                base=np.full(len(P),float(support))
            else:
                unique,inv=np.unique(np.round(np.array(verts)[:,:2],3),axis=0,return_inverse=True)
                base=heights(unique)[inv]-62
            # Custom scalar in glTF, consumed by the display-only relief control.
            st=len(blob);blob.extend(np.ascontiguousarray(base-.453,dtype='<f4').tobytes())
            bv=add('bufferViews',dict(buffer=0,byteOffset=st,byteLength=len(blob)-st,target=34962))
            idx=add('accessors',dict(bufferView=bv,count=len(P),componentType=5126,type='SCALAR'))
            prim.append(dict(attributes={'POSITION':pack(P),'NORMAL':pack(np.repeat(N,3,axis=0)),'_LIFT':idx},material=mat[c]))
        geom(name,prim,kind);parts.clear()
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
        support=p[2];flush('PGVCL pole | '+name,'pole')
    # Fixed square envelope centred on the four observations. South-west porch recess.
    pivot=np.array(d['pivot']);corners=heights(d['house'])-62;support=float(max(corners));house_low=float(min(corners))
    X=np.array([cos(a),sin(a),0]);Y=np.array([-sin(a),cos(a),0])
    def pt(x,y,z):return np.r_[pivot,support]+x*X+y*Y+[0,0,z]
    def box(c,x,y,z,w,l,h):rail(c,pt(x-w*.5,y,z),pt(x+w*.5,y,z),l,h)
    paint('lime',[.974,.953,.886]);paint('stone',[.68,.59,.44]);paint('wood',[.38,.20,.107])
    paint('clay',[.78,.36,.2]);paint('shade',[.13,.23,.23]);paint('ochre',[.85,.65,.375])
    def shell(c,z,h,r=0):
        box(c,0,1.55,z,11+2*r,7.9+2*r,h)
        box(c,1.55,-3.95-r/2,z,7.9+2*r,3.1+r,h)
    shell('stone',-.45,.78,.08);shell('lime',.33,3.58)
    shell('ochre',3.87,.09,.11);shell('lime',3.96,.18,.25);shell('house',4.14,.07,.12)
    for i,j in zip(d['house'],d['house'][1:]):
        p,q=[np.r_[v,support+4.2] for v in (i,j)]
        rail('lime',p,q,.2,.43);rail('stone',up(p,.43),up(q,.43),.24,.06)
    box('stone',-4,-4,-.45,3.16,3.16,.63)
    box('stone',-3.96,-2.92,.18,3.08,.92,.15)
    box('wood',-3.94,-2.423,.30,1.49,.1,2.51)
    for x in [-4.25,-3.63]:
        for z in [.52,1.51]:box('ochre',x,-2.49,z,.49,.045,.82)
    for x in [-5.25,-2.6]:
        box('wood',x,-3.65,.16,.17,.17,2.63)
        for z in [.16,2.52]:box('stone',x,-3.65,z,.32,.32,.23)
    def window(x,y,dx,dy):
        U=X*dx+Y*dy;V=X*dy-Y*dx
        def bar(c,u,v,z,w,t,h):
            centre=pt(x,y,z)+u*U+v*V
            rail(c,centre-U*w/2,centre+U*w/2,t,h)
        bar('wood',0,.025,1.09,1.46,.15,1.96)
        bar('shade',0,.11,1.21,1.24,.04,1.72)
        for u in [-.31,0,.31]:bar('wood',u,.15,1.21,.045,.06,1.75)
        for z in [1.75,2.42]:bar('wood',0,.15,z,1.3,.05,.05)
        bar('stone',0,.12,1.04,1.66,.35,.11)
        for u in [-.89,.89]:
            bar('wood',u,.10,1.21,.34,.08,1.75)
            for z in np.arange(1.26,2.92,.13):bar('ochre',u,.15,z,.29,.045,.032)
        bar('clay',0,.29,3.06,2.25,.65,.11)
    for u in [-.55,3.36]:window(u,-5.5,1,0);window(-5.5,u,0,-1)
    for u in [-3.45,0,3.45]:window(5.5,u,0,1);window(u,5.5,-1,0)
    for j in range(7):
        box('roof' if j%2 else 'clay',-3.96,-2.51-.215*j,3.15-j*.067,3.04,.245,.11)
    flush('Ivory farmhouse | 11 m square with recessed veranda','house')
    # A single row, ending at the gate and bend. The continuation north is gone.
    paint('bark',[.39,.29,.17])
    for i,v in enumerate([[.16,.34,.17],[.25,.43,.21],[.34,.49,.22],[.45,.55,.24]]):paint('leaf'+str(i),v)
    rng=np.random.default_rng(84)
    from scipy.spatial import ConvexHull
    route=ground(['FW10','FW11','FW12','FW13']);dist=np.r_[0,np.cumsum(np.linalg.norm(np.diff(route[:,:2],axis=0),axis=1))]
    for i,t in enumerate(np.linspace(2,dist[-1]-2,13)):
        root=np.array([np.interp(t,dist,q) for q in route.T])-X*.86
        support=float(heights([root[:2]])[0]-62);root[2]=support
        radius=rng.uniform(1.75,2.23);pillar('bark',up(root,-.12),.38,4.48)
        for j in range(4):
            b=2*pi*j/3;cen=root+([0,0,5.67] if j==3 else [cos(b),sin(b),4.4])
            cloud=rng.normal(size=(19,3));cloud/=np.linalg.norm(cloud,axis=1)[:,None]
            cloud=cen+cloud*radius*[.76,.78,.93]
            colour='leaf'+str(int(rng.integers(0,4)))
            for face,eq in zip((ch:=ConvexHull(cloud)).simplices,ch.equations):
                A,B,C=cloud[face]
                if np.dot(np.cross(B-A,C-A),eq[:3])<0:B,C=C,B
                parts.setdefault(colour,[]).extend([A,B,C])
        flush('Trees | FW10 to FW13 | %02d'%(i+1),'tree')
