"""Run in DU Farmhouse after node source/solve.cjs > source/xy.json."""
from pathlib import Path
import numpy as np, json, csv, math, re, sys
from datetime import datetime,timezone,timedelta
sys.path.insert(0,'source/lib')
import pyproj,ezdxf
out=Path('results'); out.mkdir(exist_ok=True)
rows=list(csv.reader(open('source/DU Farm House.csv')))
labels=[p[0].strip() for p in rows]
phone=json.load(open('source/xy.json'));S=json.load(open('source/phone.json'))
ref=np.array([[float(p[2]),float(p[1])] for p in rows])
ph=np.array([p['xy'] for p in phone])
cad=ezdxf.readfile('source/survey.dxf')
assert cad.header['$INSUNITS']==6
# One insert and two point entities per record. Verify multiplicity as well as XY.
for name,mul,attr in [('INSERT',1,'insert'),('POINT',2,'location')]:
 xy=[list(getattr(a.dxf,attr))[:2] for a in cad.modelspace().query(name)]
 assert np.allclose(xy,np.repeat(ref,mul,axis=0),rtol=0,atol=1e-7),name
origin=[683900,2481600]
T=pyproj.Transformer.from_crs(4326,32642,always_xy=True)
g=pyproj.Geod(ellps='WGS84')
lon,lat=70.78447,22.43061
center=np.array(T.transform(lon,lat))
e=np.array(T.transform(*g.fwd(lon,lat,90-11.6,100)[:2]))-center
campus=dict(xy=(center-origin).tolist(),angle=math.atan2(e[1],e[0]),scale=float(np.linalg.norm(e)/100))
def norm(v):return np.linalg.norm(v,axis=-1)
def summary(v):
 v=np.asarray(v)
 return dict(n=len(v),median=float(np.median(v)),mean=float(np.mean(v)),rms=float(np.mean(v*v)**.5),p90=float(np.percentile(v,90)),p95=float(np.percentile(v,95)),worst=float(max(v)),best=float(min(v)),within1m=int(sum(v<=1)),within1cm=int(sum(v<=.01)))
def save(file,head,rows):
 with open(out/(file+'.csv'),'w',newline='',encoding='utf-8-sig') as f:
  w=csv.writer(f); w.writerow(head.split())
  for row in rows:w.writerow([round(float(x),5) if isinstance(x,(np.floating,float)) else x for x in row])
matches=[]; obs=S['obs']
for i,p in enumerate(phone):
 assert p['id']=='P'+str(i+1)
 p['time']=datetime.fromtimestamp(p['t']/1000,timezone(timedelta(hours=5,minutes=30))).strftime('%H:%M:%S')
 p['gap']=sum(1 for o in obs[(phone[i-1]['k']+1 if i else 0):p['k']+1] if o.get('gap'))
 n=re.sub(r'\s','',p['note'].upper())
 if not n:continue
 n=re.sub('^PG(?=[0-9])','PGVCL',n)
 n=re.sub('^O(?=[0-9])','FWO',n)
 j=labels.index(n); matches.append((i,j)); p['j']=j
I,J=np.array(matches).T
assert len(set(J))==len(J)==32 and list(I)==list(range(30,62))
R=ref[J];P=ph[I]; E=P-R; bias=E.mean(0);res=E-bias
# Each left-out point uses translation fitted on the other 31.
loo=np.array([d-np.delete(E,k,axis=0).mean(0) for k,d in enumerate(E)])
stats={'original':summary(norm(E)),'shifted':summary(norm(res)),'held_out':summary(norm(loo)),'first_only':summary(norm(E[1:]-E[0]))}
print('bias',bias)
records=[]
for k,(i,j) in enumerate(matches):
 records.append([phone[i]['id'],phone[i]['note'],labels[j],phone[i]['time'],*ph[i],*ref[j],*E[k],norm(E[k]),*res[k],norm(res[k]),norm(loo[k]),phone[i]['gap'],phone[i]['seg']+1])
save('Named points','phone note dgps time_IST phone_E_m phone_N_m dgps_E_m dgps_N_m delta_E_m delta_N_m XY_error_m shifted_dE_m shifted_dN_m shifted_XY_m held_out_XY_m gap_flags_since_previous_phone camera_session',records)
pairs=[]
for u,v in zip(*np.triu_indices(len(P),1)):
 i,j=I[u],I[v];L=norm(R[v]-R[u]);F=norm(P[v]-P[u])
 a,b=phone[i],phone[j]
 gaps=sum(p['gap'] for p in phone[i+1:j+1])
 pairs.append([a['id'],b['id'],labels[J[u]],labels[J[v]],L,F,F-L,abs(F-L),100*(F/L-1),int(v-u==1),gaps,int(a['seg']!=b['seg'])])
head='from_phone to_phone from_dgps to_dgps DGPS_m phone_m phone_minus_DGPS_m absolute_difference_m signed_percent consecutive gap_flags session_changed'
save('All distances',head,pairs)
steps=[p for p in pairs if p[9]]
save('Consecutive distances',head,steps)
for name,v in [('all_pairs',pairs),('consecutive',steps),('8_to_12m',[p for p in pairs if 8<=p[4]<=12]),('continuous',[p for p in steps if not (p[10] or p[11])]),('interrupted',[p for p in steps if p[10] or p[11]])]:
 stats[name]=summary([p[7] for p in v])
 print(name,'within 10cm',sum(p[7]<=.1 for p in v))
for name,st in stats.items():print(name,{k:round(v,4) for k,v in st.items()})
save('Statistics','test n median_m mean_m RMS_m P90_m P95_m max_m min_m within_1m within_1cm',([k,*st.values()] for k,st in stats.items()))
# Unlabelled points have NO scored pair. Offer inspection hints, allowing duplicates.
candidates=[]
for i in range(30):
 p=phone[i];dist=norm(ph[i]-ref);order=np.argsort(dist)[:3]
 p['near']=[int(x) for x in order]
 candidates.append([p['id'],p['time'],*ph[i],*[x for j in order for x in [labels[j],dist[j]]]])
save('Unlabelled - proximity only','phone time_IST E_m N_m closest_DGPS distance_m second_DGPS distance2_m third_DGPS distance3_m',candidates)
save('DGPS inventory','reference E_m N_m named_phone_match',([n,*ref[j],next((phone[i]['id'] for i,l in matches if l==j),'')] for j,n in enumerate(labels)))
save('Phone inventory','phone time_IST note E_m N_m camera_session gap_flags_since_previous mode',([p['id'],p['time'],p['note'],*ph[i],p['seg']+1,p['gap'],'aim'] for i,p in enumerate(phone)))
for p in phone:
 for key in ['t','k','fix','gacc','fixes','cam','aim']:p.pop(key,None)
data=dict(campus=campus,stats=stats,bias=bias.tolist(),phone=phone,dgps=[dict(id=n,xy=xy.tolist()) for n,xy in zip(labels,ref)],origin=origin)
Path('source/view.json').write_text(json.dumps(data))
print(campus,'interruptions',[(p[0],p[1],round(p[7],3)) for p in steps if p[10] or p[11]])
