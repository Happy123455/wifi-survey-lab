"""Reference-only surface fitted on wall and fence stations. No phone Z is read."""
from pathlib import Path
import json,csv,math
import numpy as np
from scipy.interpolate import RBFInterpolator
from scipy.spatial import Delaunay
import contourpy
import matplotlib as mpl
mpl.use('Agg')
from matplotlib import pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.lines import Line2D
import ezdxf
rows=list(csv.reader(open('source/DU Farm House.csv')))
pts={n.strip():[float(e)-683900,float(y)-2481600,float(z)] for n,y,e,z,*_ in rows}
control={k:v for k,v in pts.items() if k.startswith(('FW','Wall'))}
a=np.array(list(control.values()));xy=a[:,:2];z=a[:,2]
# Light smoothing on metre coordinates. Restrict to the convex hull.
hull=Delaunay(xy)
fit=RBFInterpolator(xy,z,kernel='thin_plate_spline',smoothing=3)
low,high=z.min(),z.max()
def heights(x):
 return np.clip(fit(np.array(x)),low,high)
x=np.arange(-70.,66.1,.5);y=np.arange(-70.,143.1,.5)
X,Y=np.meshgrid(x,y);grid=np.c_[X.ravel(),Y.ravel()]
ok=hull.find_simplex(grid)>=0
H=np.full(len(grid),np.nan);H[ok]=heights(grid[ok]);H=H.reshape(X.shape)
cg=contourpy.contour_generator(x,y,H)
curves=[(round(level,2),line) for level in np.arange(62.5,63.61,.10) for line in cg.lines(level) if len(line)>2]
def seq(k,l):return [k]+[k+str(i) for i in range(l+1)]
building=['BD','BD0','BD1','BD3','BD']
walls=[['Wall','Wall0'],['Wall1','Wall2','Wall3','Wall4','Wall5']]
# FW1/2 lie within the specified gate opening and remain visible as survey points.
fences=[['FW','FW0','FW3','FW4','FW5','FW6']+['FW'+str(i) for i in range(7,21)],seq('FWO',15)]
gates=[['Wall0','Wall1'],['FW0','FW10'],['FWO15','FWO16']]
poles=seq('PGVCL',7)
colors=['#174c78','#138892','#64bc99','#c1dc95','#f7e590','#efac59','#c76343']
cmap=LinearSegmentedColormap.from_list('ridge',colors)
def linepts(ns):return np.array([pts[n][:2] for n in ns])
def ramp(v):return cmap(np.clip((v-low)/(high-low),0,1))
# Use the same fitted levels for the GLB, interactive map, preview and contour CAD.
if __name__=='__main__':
 report={k:float(t) for k,t in zip(pts,heights([v[:2] for v in pts.values()]))}
 with open('results/Reference levels.csv','w',newline='') as f:
  w=csv.writer(f);w.writerow(['station','east_m','north_m','DGPS_Z_m','used_for_surface','smoothed_Z_at_input_m'])
  for k,(xx,yy,zz) in pts.items():w.writerow([k,round(xx+683900,3),round(yy+2481600,3),zz,int(k in control),round(report[k],4) if k in control else ''])
 doc=ezdxf.new('R2010');doc.header['$INSUNITS']=6
 for name,col in [('LEVEL',4),('INDEX',5),('WALL',7),('FENCE',3),('GATE',1),('HOUSE',6),('PGVCL',2),('STATION',8)]:
  doc.layers.add(name,color=col)
 m=doc.modelspace()
 for level,line in curves:m.add_polyline3d([(u+683900,v+2481600,level) for u,v in line],dxfattribs={'layer':'INDEX' if round(level*10)%5==0 else 'LEVEL'})
 for key,lines in [('HOUSE',[building]),('GATE',gates),('WALL',walls),('FENCE',fences)]:
  for ns in lines:m.add_polyline3d([(pts[n][0]+683900,pts[n][1]+2481600,pts[n][2]) for n in ns],dxfattribs={'layer':key})
 for n,(u,v,w) in pts.items():
  m.add_point((u+683900,v+2481600,w),dxfattribs={'layer':'STATION'})
  if n in poles:m.add_circle((u+683900,v+2481600,w),.25,dxfattribs={'layer':'PGVCL'})
  m.add_text(n+'  %.3f'%w,dxfattribs={'layer':'STATION','height':.27}).set_placement((u+683900+.35,v+2481600,w))
 doc.saveas('results/DGPS contours.dxf')
 terrain=dict(pts=pts,control=list(control),heights=report,colors=colors,low=low,high=high,building=building,walls=walls,gates=gates,poles=poles,fences=fences,
   contours=[[l,line.round(3).tolist()] for l,line in curves],grid=[[None if not np.isfinite(i) else round(i,3) for i in row] for row in H[::2,::2]])
 Path('source/terrain.json').write_text(json.dumps(terrain,separators=(',',':')))
 fig=plt.figure(figsize=(11,12),facecolor='#fafaf5')
 ax=fig.add_axes([.09,.104,.56,.789]);ax.set_aspect('equal');ax.set_facecolor('#f0f3ef');ink='#153842'
 im=ax.pcolormesh(X,Y,H,shading='auto',cmap=cmap,vmin=low,vmax=high,rasterized=True)
 cs=ax.contour(X,Y,H,levels=np.arange(62.5,63.61,.1),colors='#143c46',linewidths=.65,alpha=.78)
 ax.clabel(cs,fmt='%.1f',fontsize=8,inline_spacing=4)
 ax.scatter(*xy.T,s=10,edgecolors=ink,linewidths=.55,color='white',zorder=5)
 for ns in fences:ax.plot(*linepts(ns).T,c=ink,ls='--',lw=1.15)
 for ns in walls:ax.plot(*linepts(ns).T,c=ink,lw=2.4)
 from registration import registration
 ax.fill(*np.array(registration()['house']).T,color='#fffcf2',ec=ink,lw=1.6)
 for i,ns in enumerate(gates):
  uv=linepts(ns);ax.plot(*uv.T,color='#d72f43',lw=3.5)
  ax.annotate('G'+str(i+1),uv.mean(0),xytext=[(-12,-14),(-9,7),(7,4)][i],textcoords='offset points',fontsize=8,fontweight='bold',color='#ac183a',bbox=dict(fc='white',ec='none',pad=1.6))
 ax.scatter(*linepts(poles).T,s=43,color='#ffc72c',edgecolors=ink,marker='D',zorder=6)
 ax.set_xlim(-76,74);ax.set_ylim(-75,148)
 ax.set_xticks(np.arange(-60,70,20));ax.set_yticks(np.arange(-60,141,20));ax.tick_params(labelsize=9,colors=ink)
 ax.set_xlabel('Easting offset from 683,900 m',labelpad=9);ax.set_ylabel('Northing offset from 2,481,600 m',labelpad=9)
 ax.spines[:].set_color('#c9d1ce')
 ax.plot([-66,-46],[-64,-64],c=ink,lw=2);ax.text(-56,-62,'20 m',ha='center',fontsize=9)
 ax.annotate('N',(59,138),(59,122),ha='center',arrowprops=dict(arrowstyle='-|>',color=ink),color=ink,weight='bold')
 def txt(x,y,t,s=11,w='normal',c=ink):fig.text(x,y,t,fontsize=s,fontweight=w,color=c,va='top',linespacing=1.55)
 txt(.075,.968,'DU Farmhouse   /   Ground levels',25,'bold')
 txt(.075,.921,'Darshan University     •     23 December 2026     /     DGPS survey     /     Assumed UTM 42N',11)
 txt(.69,.868,'Elevation  /  m',16,'bold')
 bar=fig.colorbar(im,cax=fig.add_axes([.695,.799,.247,.022]),orientation='horizontal',ticks=np.arange(62.5,63.61,.25));bar.outline.set_visible(False)
 txt(.69,.747,'%.3f to %.3f m'%(low,high),15,'bold')
 txt(.69,.709,'%.3f m sampled relief\n0.10 m contour interval'%(high-low))
 txt(.69,.626,'Survey features',15,'bold')
 for i,(lab,col,ls,mark) in enumerate([('Ground sample',ink,'','o'),('Boundary wall',ink,'-',None),('Panel fence',ink,'--',None),('Gate opening','#d72f43','-',None),('PGVCL pole','#e3ac0e','','D')]):
  yy=.575-.030*i;fig.add_artist(Line2D([.695,.729] if not mark else [.713],[yy,yy] if not mark else [yy],color=col,ls=ls,marker=mark,markeredgecolor=ink,markerfacecolor='white' if mark=='o' else col,transform=fig.transFigure));txt(.75,yy+.008,lab)
 for i,ns in enumerate(gates):txt(.69,.406-.028*i,'G%d    %s – %s     %.2f m'%(i+1,*ns,math.dist(*linepts(ns))),10,'bold')
 txt(.69,.286,'Reading the surface',14,'bold')
 txt(.69,.249,'Fit to 47 wall and fence stations.\nZ follows the supplied survey.\nBuilding, pole and base heights\nare excluded. Terrain between\nmarks is estimated, especially\nwhere samples are far apart.',10.2)
 txt(.075,.039,'The shaded extent follows sample coverage. Confirm grades with ground shots before design.',10)
 fig.savefig('DGPS elevation.png',dpi=180);plt.close(fig)
 print(len(control),low,high,len(curves),[math.dist(*linepts(ns)) for ns in gates])
