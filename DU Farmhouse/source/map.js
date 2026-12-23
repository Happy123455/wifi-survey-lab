import {aerial} from './aerial.js';
let photos;
import {layers, campus, house} from './layers.js';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import data from './view.json';
import F from './terrain.json';
import csv from '../results/Named points.csv';
const $=s=>document.getElementById(s), {phone,dgps,stats,bias,origin}=data;
const matched=phone.filter(p=>p.j!=null), names=new Set(matched.map(p=>p.j));
const extra=[...phone.filter(p=>p.j==null),...dgps.filter((p,j)=>!names.has(j))];
const D=p=>dgps[p.j],diff=(a,b)=>a.map((v,i)=>v-b[i]),len=(a,b)=>Math.hypot(...diff(a,b)),f=(x,n=2)=>x.toFixed(n),signed=(x,n=2)=>(x>0?'+':'')+f(x,n);
let shifted=false,mode='points',a=matched[0],b=matched[1],other=extra[0],view='site';
const show={dg:true,ph:true,ln:true,trace:true,ex:false},XY=p=>shifted && p.j!=null?diff(p.xy,bias):p.xy,err=p=>len(XY(p),D(p).xy);
const ink=$('ink'),ctx=ink.getContext('2d'),canvas=$('scene'),scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.1,5000);
let web,controls,model,W,H,scale,targets=[],hover,dirty=true;
const layer=layers(()=>{dirty=true});
let fall=false,pan=new T.Vector3();
const at=([x,y])=>new T.Vector3(x-origin[0],.16,origin[1]-y);
const projection=v=>{v=v.clone().project(cam);return [(1+v.x)*W/2,(1-v.y)*H/2]};
const pos=p=>{
 const v=at(XY(p));
 if(!planar()){v.y=layer.lift((F.heights[p.time?D(p)?.id:p.id]??63)-62);layer.transform(v)}
 return projection(v)
};
const special=()=>['farm','terrain','relief'].includes(view);
const planar=()=>view==='terrain'||view==='plan';
const groundPoint=([x,y],h=0)=>{const v=new T.Vector3(x,h,-y);if(!planar()){v.y=layer.lift(h);layer.transform(v)}return projection(v)};
const station=(id)=>groundPoint(F.pts[id],planar()?0:(F.heights[id]-62));
let probe=null;
const terrainCanvas=document.createElement('canvas');
terrainCanvas.width=F.grid[0].length;terrainCanvas.height=F.grid.length;
const pixel=terrainCanvas.getContext('2d'),ramp=F.colors.map(c=>[1,3,5].map(k=>parseInt(c.slice(k,k+2),16)));
F.grid.forEach((row,i)=>row.forEach((h,j)=>{
 if(h===null)return;
 const f=6*(h-F.low)/(F.high-F.low),k=Math.max(0,Math.min(5,Math.floor(f)));
 pixel.fillStyle='rgb('+ramp[k].map((v,n)=>Math.round(v+(f-k)*(ramp[k+1][n]-v))).join(',')+')';
 pixel.fillRect(j,terrainCanvas.height-1-i,1,1);
}));
function terrainLayers(){layer.visibility(view)}
function setPanel(){
 $('surfaceControls').hidden=planar();
 $(special()?'terrainPanel':'comparison').prepend($('surfaceControls'));
 $('comparison').hidden=special();$('terrainPanel').hidden=!special();$('legend').hidden=special();$('badge').hidden=!special();
 $('levelTools').hidden=view!=='terrain';
 $('layerTitle').textContent=view==='farm'?'Farmhouse & fences':view==='relief'?'Terrain relief':'Ground levels';
 for(const [key,val] of Object.entries({flat:'terrain',structures:'farm',relief:'relief'}))$(key).classList.toggle('active',view===val);
 $('badge').textContent=view==='farm'?'DGPS layout · Illustrative heights':view==='relief'?'DGPS surface · Adjustable height':'47 samples · Select a point or tap the surface';
 $('inspect').textContent=view==='farm'?'Choose a structure below to orbit it. Use Levels to inspect ground samples.':view==='relief'?'Height is exaggerated for clarity. Use Contours for a level at any grid location.':'Tap a white dot for a measured Z or the colour surface for an estimate.';
 probe=null;terrainLayers()
}
function locationAt(e){
 const rec=canvas.getBoundingClientRect();
 const u=new T.Vector3((e.clientX-rec.left)/W*2-1,1-2*(e.clientY-rec.top)/H,0).unproject(cam);
 const x=Math.round(u.x),y=Math.round(-u.z);
 const h=F.grid[y+70]?.[x+70];
 if(h!=null){probe=[x,y];$('inspect').innerHTML='<b>Estimated '+f(h,2)+' m</b><br>Grid E '+(x+683900)+' · N '+(y+2481600)}
 else{probe=null;$('inspect').textContent='Outside the sampled surface.'}
 dirty=true
}
function drawField(){
 const flat=view==='terrain',farm=view==='farm',height=1;
 if(flat){
   const [x,y]=groundPoint([-70.5,143.5]);
   ctx.drawImage(terrainCanvas,x,y,terrainCanvas.width*scale,terrainCanvas.height*scale)
 }
 if(flat){
  const used=[];
  for(const [level,coords] of F.contours){
   if(flat&&Math.round(10*level)%Number($('interval').value))continue;
   const major=Math.round(10*level)%5===0;
   ctx.beginPath();
   coords.forEach((p,i)=>{const q=groundPoint(p,flat?0:(level-62)*height);i?ctx.lineTo(...q):ctx.moveTo(...q)});
   ctx.strokeStyle=major?'#103338c9':'#0d303789';ctx.lineWidth=major?1.7:.9;ctx.stroke();
   if(flat&&coords.length>24){
    for(const i of [.5,.25,.75,.1,.9]){
     const [u,v]=groundPoint(coords[Math.floor(i*coords.length)]);
     if(u<34||v<75||u>W-45||v>H-76||used.some(p=>Math.hypot(u-p[0],v-p[1])<55))continue;
     used.push([u,v]);ctx.font='600 11px sans-serif';ctx.lineWidth=3;ctx.strokeStyle='#fffef1ca';ctx.strokeText(f(level,1),u-9,v);ctx.fillStyle='#18393d';ctx.fillText(f(level,1),u-9,v);break
    }
   }
  }
 }
 if(flat){
  const chain=(ns,c,w,d=[])=>ns.slice(1).forEach((q,i)=>line(station(ns[i]),station(q),c,w,d));
  for(const ns of F.fences)chain(ns,'#193541',1.5,[4,3]);
  for(const ns of F.walls)chain(ns,'#006b64',3);
  for(const ns of F.gates)chain(ns,'#d12d39',4);
  ctx.beginPath();house.forEach((v,i)=>i?ctx.lineTo(...groundPoint(v)):ctx.moveTo(...groundPoint(v)));ctx.fillStyle='#fffbefda';ctx.fill();
  ctx.strokeStyle='#562e24';ctx.stroke();
 }
 for(const id of [...F.control,...(flat?F.poles:[])]){
  const pole=F.poles.includes(id),[x,y]=station(id);
  if(!farm){
   ctx.beginPath();if(pole){ctx.moveTo(x,y-6);ctx.lineTo(x+6,y);ctx.lineTo(x,y+6);ctx.lineTo(x-6,y);ctx.closePath()}else ctx.arc(x,y,3,0,7);
   ctx.fillStyle=pole?'#ffcb38':'white';ctx.fill();ctx.lineWidth=1.4;ctx.strokeStyle='#143438';ctx.stroke()
   targets.push({x,y,id,title:id+' · '+f(F.pts[id][2],3)+' m'})
  }
 }
 if(farm||flat){
  const used=[];
  const tags=[['Farmhouse',F.building.slice(0,4)],...F.gates.map((g,i)=>['G'+(i+1),g]),...(farm?[['PGVCL', ['PGVCL1']],['Panel fence',['FWO1']]]:[])];
  for(const [label,ids] of tags){
    const u=ids.map(station),[x,y]=[0,1].map(k=>u.reduce((s,p)=>s+p[k],0)/u.length);
    if(x<5||x>W-10||y<65||y>H-40)continue;
    const width=label.length>3?84:34;
    const q=[[5,-26],[9,6],[-width-9,-24],[-width/2,-49],[-width-6,10]].find(([dx,dy])=>
       !used.some(([X,Y,w])=>x+dx<X+w+2&&x+dx+width>X-2&&Math.abs(Y-y-dy)<25));
    if(!q)continue;
    const [dx,dy]=q;
    used.push([x+dx,y+dy,width]);text(x+dx,y+dy,label,'white',label.startsWith('G')?'#a63a35ed':'#153842eb')
  }
 }
 if(probe){const [u,v]=groundPoint(probe,probe[2]||0);ctx.beginPath();ctx.arc(u,v,8,0,7);ctx.strokeStyle='#112d31';ctx.lineWidth=2;ctx.stroke()}
}
$('interval').onchange=()=>dirty=true;
$('flat').onclick=()=>frame('terrain');$('structures').onclick=()=>frame('farm');$('relief').onclick=()=>frame('relief');
for(const [label,ids,width] of [['House',F.building.slice(0,4),48],...F.gates.map((g,i)=>['Gate '+(i+1),g,29]),['Panel fence',['FW17'],40],['PGVCL',['PGVCL1'],36]]){
 const button=document.createElement('button');button.textContent=label;
 button.onclick=()=>{
   frame(fall?'terrain':'farm');
   const [x,y]=[0,1].map(k=>ids.reduce((s,id)=>s+F.pts[id][k],0)/ids.length);
   const target=new T.Vector3(x,fall?0:layer.lift((F.heights[ids[0]]||63)-62)+(label==='PGVCL'?4:2),-y);if(!fall)layer.transform(target);
   if(controls){cam.position.copy(target).addScaledVector(new T.Vector3(.68,.7,1).normalize(),850);controls.target.copy(target);controls.update()}
   else{cam.position.x=x;cam.position.z=-y}
   cam.zoom=Math.min(W,H)/width;cam.updateProjectionMatrix();dirty=true;
   $('inspect').textContent=label+' · '+ids.join(' / ')+(ids.length===2?' · '+f(len(F.pts[ids[0]].slice(0,2),F.pts[ids[1]].slice(0,2)))+' m span':'');
 };$('tour').append(button)
}

function size(){
 W=canvas.clientWidth;H=canvas.clientHeight;const dpr=Math.min(2,devicePixelRatio||1);
 ink.width=W*dpr;ink.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);
 if(web){web.setPixelRatio(Math.min(1.6,dpr));web.setSize(W,H,false)}
 Object.assign(cam,{left:-W/2,right:W/2,top:H/2,bottom:-H/2});frame(view)
}
function frame(id,focus=false){
 photos?.reset();
 if(fall&&id!=='terrain')id='plan';
 view=id;setPanel();
 for(const k of ['plan','site','campus','farm','terrain'])$(k).classList.toggle('on',id===k)
 const top=planar(),all=id==='campus';
 let aim=all?new T.Vector3(-190,0,-43):new T.Vector3(0,0,-38);
 let dir=top?new T.Vector3(0,1,.00001):all?new T.Vector3(.28,.96,1):new T.Vector3(.77,1.25,.68);
 if(id==='relief')dir=new T.Vector3(.85,.52,.65);
 cam.zoom=all?Math.min(W/605,H/465):top?Math.min(W/188,H/285):Math.min(W/315,H/259);
 if(focus){
  const pts=mode==='other'?[other]:mode==='dist'?[a,b,D(a),D(b)]:[a,D(a)];
  const box=new T.Box3().setFromPoints(pts.map(p=>at(XY(p))));
  const span=box.getSize(new T.Vector3()).length();
  aim=box.getCenter(new T.Vector3());
  cam.zoom=Math.min(30, Math.min(W,H)/(1.65*span+6));
 }
 cam.position.copy(aim).addScaledVector(dir.normalize(),850);cam.lookAt(aim);cam.updateProjectionMatrix();pan.copy(aim)
 if(controls){
  controls.target.copy(aim);controls.enableRotate=!top;
  controls.mouseButtons.LEFT=top?T.MOUSE.PAN:T.MOUSE.ROTATE;
  controls.touches.ONE=top?T.TOUCH.PAN:T.TOUCH.ROTATE;controls.update()
 }
 // A transparent surface still receives pan and zoom events in plan mode.
 canvas.style.opacity=top?0:1;
 
 dirty=true;hover=null;
}
function zoom(k){cam.zoom=T.MathUtils.clamp(cam.zoom*k,.2,75);cam.updateProjectionMatrix();dirty=true}
function line(a,b,color,w=1,dash=[]){
 ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();ctx.setLineDash([])
}
function text(x,y,title,color='#18363b',fill='white'){
 ctx.font='600 12px -apple-system, sans-serif';let w=ctx.measureText(title).width+16;
 x=Math.max(5,Math.min(x,W-w-5));y=Math.max(5,Math.min(y,H-29));
 ctx.beginPath();ctx.roundRect(x,y,w,23,6);ctx.fillStyle=fill;ctx.fill();
 ctx.textAlign='left';ctx.fillStyle=color;ctx.fillText(title,x+8,y+16)
}
function draw(){
 cam.updateMatrixWorld();const top=planar();
 if(web&&!top)web.render(scene,cam);
 ctx.clearRect(0,0,W,H);
 const o=projection(new T.Vector3()),e=projection(new T.Vector3(1,0,0)),n=projection(new T.Vector3(0,0,-1));
 const north=diff(n,o);$('arrow').style.transform='rotate('+Math.atan2(north[0],-north[1])+'rad)';
 if(photos?.hidden()){targets=[];return}
 scale=len(e,o);$('scale').hidden=!top;
 if(top){
  const step=[.5,1,2,5,10,20,50,100,200,500].find(k=>k*scale>=46)||500;
  const w=scale*step;
  for(let x=o[0]%w;x<W;x+=w)line([x,0],[x,H],'#cdd8d4');
  for(let y=o[1]%w;y<H;y+=w)line([0,y],[W,y],'#cdd8d4');
  $('scale').style.width=w+'px';$('scale').textContent=step+' m';
 }else{
  ctx.fillStyle='rgba(238,245,243,.16)';ctx.fillRect(0,0,W,H)
 }
 targets=[];const wide=view==='campus',selected=mode==='other'?[other]:mode==='dist'?[a,b]:[a];
 if(special()){drawField();return}
 const active=p=>selected.some(q=>p===q||p===D(q));
 if(show.trace){
  // Numbered reference series only. No assumed closed boundary.
  function trace(points,color,dash){
   for(let i=1;i<points.length;i++){
    const u=pos(points[i-1]),v=pos(points[i]);
    line(u,v,'#ffffff9e',3.6,dash);line(u,v,color,1.7,dash)
   }
  }
  for(const ns of [...F.fences,...F.walls]){
   const group=ns.map(id=>dgps.findIndex(p=>p.id===id));
   for(let k=1;k<group.length;k++){
    const l=group[k-1],r=group[k],m=matched.find(p=>p.j===l),n=matched.find(p=>p.j===r);
    if(show.dg&&(show.ex||(m&&n)))trace([dgps[l],dgps[r]],'#006b62bf',[]);
    if(show.ph&&m&&n)trace([m,n],'#d7570ada',[5,4])
   }
  }
 }
 if(show.ln&&show.dg&&show.ph)for(const p of matched){
  const x=pos(D(p)),y=pos(p);line(x,y,'#ffffffde',3.3);line(x,y,active(p)?'#0d2731':'#365259',active(p)?2:1.2)
 }
 if(mode==='dist'){
  for(const [u,v,col,vis,dash] of [[D(a),D(b),'#007568',show.dg,[]],[a,b,'#c44600',show.ph,[6,3]]]){
   if(!vis)continue;
   line(pos(u),pos(v),'#fff9',5);line(pos(u),pos(v),col,2.5,dash)
  }
 }
 function marker(p,isPhone,isExtra){
  const [x,y]=pos(p); if(x< -10||x>W+10||y< -10||y>H+10)return;
  const sel=active(p),r=(sel?6:wide?3:cam.zoom>5?5:4)+(shifted&&!isPhone?1.8:0);
  const c=isPhone?'#e95c11':'#006e63';
  if(sel){ctx.beginPath();ctx.arc(x,y,11,0,7);ctx.fillStyle='#ffffff66';ctx.fill();ctx.strokeStyle='#102b37';ctx.lineWidth=1.5;ctx.stroke()}
  ctx.beginPath();if(isPhone)ctx.roundRect(x-r,y-r,r*2,r*2,1.7);else ctx.arc(x,y,r,0,7);
  ctx.fillStyle=isExtra?'#ffffffef':c;ctx.fill();ctx.strokeStyle=isExtra?c:'white';ctx.lineWidth=isExtra?2:1.4;ctx.stroke();
  targets.push({x,y,p,isExtra,title:isExtra?p.id+' · unmatched':(isPhone?p:matched.find(q=>D(q)===p)).id+' / '+(isPhone?D(p):p).id})
 }
 for(let sel of [false,true]){
  if(show.ex)for(const p of extra)if(active(p)===sel&&(p.time?show.ph:show.dg))marker(p,!!p.time,true)
  for(const p of matched){
   if(active(p)!==sel)continue;
   if(show.dg)marker(D(p),false,false);
   if(show.ph)marker(p,true,false);
  }
 }
 if(wide&&!fall){
  const C=campus.xy,theta=campus.angle;
  for(const [label,x,y,h] of [['Main gate',-95,-94,8],['Library',2,173,20],['Block A',25,-3,18],['Hostels',180,190,36]]){
   const v=new T.Vector3(x,h,-y).applyAxisAngle(new T.Vector3(0,1,0),theta).add(new T.Vector3(C[0],0,-C[1]));
   const [i,j]=projection(v);if(i>0&&j>45&&i<W-60&&j<H-45)text(i-24,j-18,label,'#fff','#173637d9')
  }
 }
 const used=[];
 for(const p of [...selected,...(cam.zoom>4?matched:[])]){
  if(!show.ph&&!show.dg) continue;
  if(mode==='other'&&p===other&&(!show.ex||!(p.time?show.ph:show.dg)))continue;
  const [x,y]=pos(show.ph||D(p)==null?p:D(p));
  if(x<0||x>W||y<0||y>H||used.some(([u,v])=>Math.abs(x-u)<90&&Math.abs(y-v)<27))continue;
  used.push([x,y]);const label=p.j==null?p.id:p.id+' / '+D(p).id;
  text(x+11,y-31,label,active(p)?'white':'#264146',active(p)?'#142f37':'#ffffffdf')
 }
}
function mark(){if(dirty){dirty=false;draw()}requestAnimationFrame(mark)}
function nearest(e){
 const r=canvas.getBoundingClientRect(),x=e.clientX-r.x,y=e.clientY-r.y;
 let t=null,m=14;
 for(const v of targets){const l=Math.hypot(x-v.x,y-v.y);if(l<=m){t=v;m=l}}
 return t
}
let start;
canvas.onpointerdown=e=>start=[e.clientX,e.clientY];
canvas.onpointermove=e=>{
 if(fall&&start&&e.buttons){cam.position.x-=e.movementX/cam.zoom;cam.position.z-=e.movementY/cam.zoom;dirty=true}
 hover=e.buttons?null:nearest(e);
 canvas.style.cursor=hover?'pointer':e.buttons?'grabbing':'grab';
 $('hint').hidden=!hover;if(hover)$('hint').textContent=hover.title;
}
canvas.onpointerleave=()=>{$('hint').hidden=true};
canvas.onclick=e=>{
 if(!start||len(start,[e.clientX,e.clientY])>6)return;
 const v=nearest(e);
 if(special()){
  if(v?.id){
   const id=v.id,t=F.pts[id];probe=[t[0],t[1],planar()?0:F.heights[id]-62];
   $('inspect').innerHTML='<b>'+id+' · DGPS '+f(t[2],3)+' m</b><br>'+(F.control.includes(id)?'Fitted surface '+f(F.heights[id],2)+' m':'Pole record excluded from terrain');dirty=true;
  } else if(view==='terrain')locationAt(e);
  return;
 }
 if(!v)return;
 const p=v.p.time?v.p:matched.find(q=>D(q)===v.p);
 if(v.isExtra){other=v.p;setMode('other')}
 else if(mode==='dist'&&a!==p){b=p;update()}
 else{a=p;setMode('points')}
}
for(const k of ['dg','ph','ln','trace','ex'])$(k).onclick=()=>{
 show[k]=!show[k];$(k).classList.toggle('off',!show[k]);dirty=true
}
for(const id of ['campus','site','plan','farm','terrain'])$(id).onclick=()=>frame(id);
$('plus').onclick=()=>zoom(1.5);$('minus').onclick=()=>zoom(1/1.5);
$('focus').onclick=()=>frame('plan',true);
$('raw').onclick=()=>{shifted=false;update()};
$('aligned').onclick=()=>{shifted=true;update()};
const list=()=>mode==='other'?extra:matched;
function setMode(k){
 mode=k;
 if(k==='other'){show.ex=true;show.ph=true;show.dg=true}
 else if(k==='dist'){show.ph=true;show.dg=true}
 for(const l in show)$(l).classList.toggle('off',!show[l]);
 update()
}
for(const k of ['points','dist','other'])$(k).onclick=()=>setMode(k);
function choose(p){if(mode==='other')other=p;else a=p;update()}
$('point').onchange=e=>choose(list()[+e.target.value]);
$('end').onchange=e=>{b=matched[+e.target.value];update()};
function step(n){const l=list();choose(l[(l.indexOf(mode==='other'?other:a)+n+l.length)%l.length])}
$('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1);
function options(id,l,sel){
 const s=$(id);s.replaceChildren();
 l.forEach((p,i)=>{
  const opt=new Option(p.j!=null?p.id+'  ·  '+D(p).id:(p.time?'Phone  ·  ':'DGPS  ·  ')+p.id,i,false,p===sel);
  opt.disabled=id==='end'&&p===a;s.add(opt)
 })
}
const values=(...l)=>'<div class="read">'+l.map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('')+'</div>';
function update(){
 const st=stats[shifted?'shifted':'original'];
 $('aligned').classList.toggle('on',shifted);$('raw').classList.toggle('on',!shifted)
 $('summary').innerHTML=[['Median',st.median],['RMS',st.rms],['Largest',st.worst]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+f(v)+' <b>m</b></strong></div>').join('');
 $('alignment').textContent=shifted?'DGPS fit on the 32 named points only. Shifted 1.26 m west and 4.72 m south. The held-out median is 0.72 m.':'On average the phone plots 1.26 m east and 4.72 m north of DGPS. No named point was within 1 m.';
 for(const k of ['points','dist','other'])$(k).classList.toggle('on',mode===k)
 const isD=mode==='dist',isO=mode==='other';
 $('pair').hidden=!isD;$('profile').hidden=isO;
 if(b===a)b=matched[(matched.indexOf(a)+1)%matched.length];
 options('point',list(),isO?other:a);
 options('end',matched,b);
 const xyrow=(k,p,icon)=>'<tr><td><i class="dot '+icon+'"></i> '+k+'</td><td>'+f(p[0],3)+'</td><td>'+f(p[1],3)+'</td></tr>';
 const xytable='<table><tr><th>Source</th><th>East (m)</th><th>North (m)</th></tr>';
 if(isO){
  $('detail').innerHTML='<p>30 unlabelled phone points and 33 DGPS records have no named partner. They are excluded from all scores.</p>'+xytable+xyrow(other.time?'Phone':'DGPS',other.xy,other.time?'phone':'')+'</table>'+
   (other.time?'<p class="quiet">Nearest raw DGPS records, for review only</p><table>'+other.near.map(j=>'<tr><td>'+dgps[j].id+'</td><td>'+f(len(other.xy,dgps[j].xy))+' m</td></tr>').join('')+'</table>':'')+
   '<p class="quiet">Hollow markers show the original coordinates, even in the aligned view.</p>'
 }else if(isD){
  const d=len(a.xy,b.xy),r=len(D(a).xy,D(b).xy);
  $('detail').innerHTML='<div class="distnote">Signed length difference</div><div class="num">'+signed((d-r)*100,1)+' cm</div><br>'+values(['DGPS',f(r,3)+' m'],['Phone',f(d,3)+' m'],['Relative',signed(100*(d/r-1))+'%'])+
   '<p class="quiet">A common shift preserves length. Select another endpoint on the map or use the menus.</p><p>Median absolute difference was <b>21 cm</b> across 31 consecutive distances and <b>63 cm</b> across all 496 pairs.</p>'
 }else{
  const [x,y]=diff(XY(a),D(a).xy)
  $('detail').innerHTML=values(['XY difference',f(err(a),3)+' m'],['Δ East',signed(x)+' m'],['Δ North',signed(y)+' m'])+xytable+xyrow('DGPS',D(a).xy,'')+xyrow(shifted?'Aligned':'Phone',XY(a),'phone')+'</table><p class="quiet">Aim camera · '+a.time+' IST · Note “'+a.note+'”</p>'
 }
 const v=matched.map(p=>isD?Math.abs(len(p.xy,a.xy)-len(D(p).xy,D(a).xy)):err(p)),max=Math.max(...v)
 $('chartTitle').textContent=isD?'Length error from '+a.id:'XY difference by point';
 $('range').textContent='0 – '+f(max)+' m';
 $('bars').replaceChildren();matched.forEach((p,i)=>{
  const bar=document.createElement('button');bar.style.setProperty('--h',100*v[i]/max+'%');bar.classList.toggle('on',p===(isD?b:a));bar.title=p.id+' · '+f(v[i],3)+' m';bar.setAttribute('aria-label',bar.title);
  bar.onclick=()=>{if(isD){if(p!==a)b=p}else a=p;update()};$('bars').append(bar)
 });
 dirty=true
}
$('method').onclick=()=>$('report').showModal();$('close').onclick=()=>$('report').close();
for(const [name,key] of [['As recorded','original'],['Fitted shift','shifted'],['Held out','held_out']]){
 const s=stats[key];$('reportRows').insertAdjacentHTML('beforeend','<tr><td>'+name+'</td><td>32</td><td>'+f(s.median)+'</td><td>'+f(s.rms)+'</td><td>'+f(s.worst)+'</td></tr>')
}
for(const [i,u] of matched.entries())for(const v of matched.slice(i+1)){
 const L=len(D(u).xy,D(v).xy),F=len(u.xy,v.xy);if(L<8||L>12)continue;
 const row=$('short').insertRow();row.innerHTML='<td><button>'+u.id+' – '+v.id+'</button></td><td>'+f(L,3)+'</td><td>'+f(F,3)+'</td><td>'+signed((F-L)*100,1)+'</td>';
 row.querySelector('button').onclick=()=>{a=u;b=v;setMode('dist');$('report').close();frame('plan',true)}
}
$('download').onclick=()=>{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));link.download='DU Farmhouse - Named points.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)}
async function build(){
 try{
  web=new T.WebGLRenderer({canvas,antialias:true});scene.background=new T.Color(0xe5ebe6)
  controls=new OrbitControls(cam,canvas);controls.maxPolarAngle=1.28;controls.minZoom=.2;controls.maxZoom=75;controls.screenSpacePanning=false;controls.addEventListener('change',()=>dirty=true);
  const c=campus.xy;
  scene.add(new T.HemisphereLight(0xf2f7ff,0xf3deca,1.85))
  const sun=new T.DirectionalLight(0xffedd9,2.12);
  sun.position.set(c[0]-265,434,175-c[1]);sun.target.position.set(c[0]+37,0,-c[1]-46);scene.add(sun,sun.target)
  web.shadowMap.enabled=true;web.shadowMap.type=T.PCFShadowMap;web.shadowMap.autoUpdate=false;sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-320,right:320,bottom:-310,top:310,near:50,far:1100});sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.105;sun.shadow.bias=-.00024;
  size();
  const raw=Uint8Array.from(atob($('model').textContent),ch=>ch.charCodeAt(0));$('model').remove();
  const glb=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  model=(await new GLTFLoader().parseAsync(glb,'')).scene;
  model.position.set(c[0],0,-c[1]);model.rotation.y=campus.angle;model.scale.setScalar(campus.scale);
  model.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;o.material.shadowSide=T.DoubleSide}});
  scene.add(model);layer.connect(scene,web,model);terrainLayers();
  const grid=new T.GridHelper(240,12,0xa3b3b2,0xa3b3b2);
  grid.position.set(0,-.46,-40);grid.material.transparent=true;grid.material.opacity=.43;scene.add(grid);
  const floor=new T.Mesh(new T.PlaneGeometry(4000,4000),new T.ShadowMaterial({opacity:.15}));floor.rotation.x=-Math.PI/2;floor.position.y=-3.075;floor.receiveShadow=true;scene.add(floor);
  photos=aerial({scene,web,cam,controls,layer,canvas,frame,view:()=>view,invalidate:()=>dirty=true});
  $('loading').hidden=true;
 }catch(e){
  console.warn(e);fall=true;controls?.dispose();controls=null;web=null;$('loading').hidden=true;
  $('site').disabled=$('campus').disabled=$('farm').disabled=$('relief').disabled=$('structures').disabled=true;
  $('site').title=$('campus').title='Open in a WebGL 2 browser for 3D';
  canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY<0?1.12:1/1.12)}
  size()
 }
 dirty=true
}
update();size();new ResizeObserver(size).observe($('map'));build();mark();
