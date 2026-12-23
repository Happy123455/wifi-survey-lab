import cv2,numpy as np
s=cv2.SIFT_create(contrastThreshold=.012)
d={}
for i in [4036,4041,4046,4127,4150,4203,4217]:
 m=cv2.imread('source/maps/%s.jpg'%i,0);m[:185]=0;m[1100:]=0;m[:310,606:]=0
 d[i]=s.detectAndCompute(m,None)
for i,j in [(4036,4041),(4041,4046),(4036,4127),(4036,4217),(4217,4150),(4150,4203),(4036,4203)]:
 a,b=d[i];c,e=d[j];pairs=[x for x,y in cv2.FlannBasedMatcher(dict(algorithm=1,trees=4),dict(checks=60)).knnMatch(b,e,k=2) if x.distance<.79*y.distance]
 p=np.float32([a[x.queryIdx].pt for x in pairs]);q=np.float32([c[x.trainIdx].pt for x in pairs])
 if len(p)>2:
  M,u=cv2.estimateAffinePartial2D(p,q)
  print(i,j,len(p),sum(u)[0],np.round(M,4))
import json
f=json.load(open('source/terrain.json'))['pts']
def mat(a,b,c,d):return np.array([[a,b,c],[-b,a,d],[0,0,1]])
M={4036:np.eye(3),4041:mat(.4586,0,366,426.18),4127:mat(1.7925,0,-313.2,-210.1),4217:mat(2.29,.0249,-465.12,-1477.91),4203:mat(3.4027,.037,-1540.81,-2438.19)}
M[4150]=mat(2.3472,0,-984.54,-669.43)@M[4217];M[4046]=mat(.3274,-.0005,233.59,476.86)@M[4041]
anchors={'Wall':(4150,30,558),'Wall3':(4150,511,474),'Wall5':(4150,632,930),'FW4':(4203,397,1178),'FW18':(4203,586,1028),'FW15':(4203,342,390),'FWO6':(4036,455,550),'FWO8':(4036,293,588),'FWO12':(4036,329,726)}
p=np.float32([[f[k][0],-f[k][1]] for k in anchors]);q=np.float32([(np.linalg.inv(M[i])@[x,y,1])[:2] for i,x,y in anchors.values()])
A=cv2.estimateAffinePartial2D(p,q,ransacReprojThreshold=8)[0];print(A, (np.c_[p,np.ones(len(p))]@A.T-q).round(2))
print('red',[(np.linalg.inv(np.vstack([A,[0,0,1]]))@[x,y,1]).round(1) for x,y in [(425,428),(457,552),(518,744),(618,1016)]])
json.dump({k:np.linalg.inv(m@np.vstack([A,[0,0,1]])).tolist() for k,m in M.items()},open('source/maps/fit.json','w'))
