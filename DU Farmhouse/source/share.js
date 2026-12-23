import {aerial} from './aerial.js';
let photos;
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {layers, campus, house, pivot} from './layers.js';
import F from './terrain.json';
import csv from '../results/Reference levels.csv';
const embedded=navigator.userAgent.includes('DUOffline');
const template=embedded?null:'<!DOCTYPE html>'+document.documentElement.outerHTML;
const $=id=>document.getElementById(id), canvas=$('gl'), ink=$('ink'),ctx=ink.getContext('2d');
const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.1,5000);
const modes=['site','over','plan','campus'], ids=Object.keys(F.pts);
let focusHeight,web,W,H,view='site',queued=false,targets=[],probe,selection,ready=false,flatOnly=false;
const controls=new OrbitControls(cam,canvas);
controls.maxPolarAngle=1.34;controls.minZoom=.2;controls.maxZoom=105;controls.screenSpacePanning=false;
controls.addEventListener('change',invalidate);
function invalidate(){
 if(!queued&&ready){queued=true;requestAnimationFrame(()=>{queued=false;draw()})}
}
const layer=layers(invalidate), state=layer.state;
const flat=()=>view==='plan',fixed=()=>flat()||view==='over';
const point=([x,y],z)=>flat()?new T.Vector3(x,0,-y):layer.transform(new T.Vector3(x,layer.lift(z-62),-y));
function project(p){p=p.clone().project(cam);return [(1+p.x)*W/2,(1-p.y)*H/2]}
const at=(p,h)=>project(point(p,h)), mark=id=>at(F.pts[id],F.heights[id]);
const f=(x,n=3)=>x.toFixed(n);
const terrainCanvas=document.createElement('canvas');
terrainCanvas.width=F.grid[0].length;terrainCanvas.height=F.grid.length;
const pixel=terrainCanvas.getContext('2d'),ramp=F.colors.map(c=>[1,3,5].map(k=>parseInt(c.slice(k,k+2),16)));
F.grid.forEach((row,i)=>row.forEach((h,j)=>{
 if(h===null)return;
 const f=6*(h-F.low)/(F.high-F.low),k=Math.max(0,Math.min(5,Math.floor(f)));
 pixel.fillStyle='rgb('+ramp[k].map((v,n)=>Math.round(v+(f-k)*(ramp[k+1][n]-v))).join(',')+')';
 pixel.fillRect(j,terrainCanvas.height-1-i,1,1);
}));
function path(points,color,width,dash=[]){
 ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
 ctx.lineWidth=width;ctx.strokeStyle=color;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([]);
}
function label(x,y,title){
 ctx.font='600 12px system-ui';
 const w=ctx.measureText(title).width+20;
 x=Math.max(4,Math.min(W-w-4,x+10));y=Math.max(58,Math.min(H-36,y-32));
 ctx.fillStyle='#143b37f5';ctx.beginPath();ctx.roundRect(x,y,w,25,7);ctx.fill();
 ctx.fillStyle='#fff';ctx.fillText(title,x+10,y+17)
}
function draw(){
 cam.updateMatrixWorld();
 ctx.clearRect(0,0,W,H);targets=[];
 const [ox,oy]=project(new T.Vector3()),[nx,ny]=project(new T.Vector3(0,0,-1));
 $('arrow').style.transform='rotate('+Math.atan2(nx-ox,oy-ny)+'rad)';
 $('factor').textContent=flat()?'Plan':state.ratio+'× relief';
 if(photos?.hidden()){web.render(scene,cam);return}
 if(!flat())web.render(scene,cam);
 else{
  const [x,y]=at([-70.5,143.5]);
  ctx.drawImage(terrainCanvas,x,y,terrainCanvas.width*cam.zoom,terrainCanvas.height*cam.zoom);
  const m=[.5,1,2,5,10,20,50,100,200,500].filter(v=>v*cam.zoom<=105).pop();
  $('scale').style.width=m*cam.zoom+'px';$('scale').textContent=m+' m'
 }
 const used=[], avoid=$('marks').checked?ids.map(mark):[];
 const [hx,hy]=at(pivot,62.99);
 if(state.lines)for(const [z,coords] of F.contours){
  if(Math.round(z*10)%state.interval)continue;
  const major=Math.round(z*10)%5===0;
  if(flat())path(coords.map(p=>at(p,z)),major?'#103338cd':'#0d30378a',major?1.8:1);
  if(coords.length<22||view==='campus'&&cam.zoom<3)continue;
  for(const k of [.48,.28,.7,.12,.86,.36,.6,.18,.95]){
   const [x,y]=at(coords[Math.floor(k*coords.length)],z+.0001);
   if(avoid.some(([a,b])=>Math.abs(a-x)<20&&Math.abs(b-y)<12))continue;
   if(Math.abs(hx-x)<cam.zoom*7+10&&Math.abs(hy-y)<cam.zoom*8+6)continue;
   if(x<22||y<70||x>W-35||y>H-75||used.some(p=>Math.abs(x-p[0])<49&&Math.abs(y-p[1])<25))continue;
   used.push([x,y]);ctx.font='bold 11px system-ui';ctx.lineWidth=3;
   ctx.strokeStyle='#fffef1e8';ctx.strokeText(f(z,1),x-11,y);
   ctx.fillStyle='#133d3f';ctx.fillText(f(z,1),x-11,y);break
  }
 }
 if(flat()){
  F.fences.forEach(ns=>path(ns.map(mark),'#153741',1.6,[4,3]));
  F.walls.forEach(ns=>path(ns.map(mark),'#006b64',3));
  F.gates.forEach(ns=>path(ns.map(mark),'#c63140',4));
  path(house.map(p=>at(p)),'#562e24',2);ctx.fillStyle='#fffef2';ctx.fill()
 }
 const selected=$('station').value,other=$('second').value, measuring=$('distance').open;
 if(measuring)path([mark(selected),mark(other)],'#bd2343',2.5,[5,3]);
 for(const id of ids){
  const active=selection===id||measuring&&(selected===id||other===id);
  if(!active&&(!$('marks').checked||view==='campus'&&cam.zoom<2))continue;
  const [x,y]=mark(id),pole=F.poles.includes(id),r=active?6:cam.zoom<2?2.5:3.6;
  if(x<-10||x>W+10||y<-10||y>H+10)continue;
  ctx.beginPath();
  if(pole){ctx.moveTo(x,y-r-1);ctx.lineTo(x+r+1,y);ctx.lineTo(x,y+r+1);ctx.lineTo(x-r-1,y);ctx.closePath()}
  else ctx.arc(x,y,r,0,7);
  ctx.fillStyle=active?'#cf244b':pole?'#ffca30':F.control.includes(id)?'#fff':'#89d9c6';
  ctx.fill();ctx.lineWidth=active?2:1.4;ctx.strokeStyle=active?'white':'#143438';ctx.stroke();
  targets.push({id,x,y})
 }
 if(selection){
  const [x,y]=mark(selection);
  if(x>=0&&x<W&&y>=0&&y<H)label(x,y,selection+' · '+f(F.pts[selection][2])+' m');
 }
 if(flat()&&probe){
  const [x,y]=at(probe);ctx.beginPath();ctx.arc(x,y,6,0,7);ctx.strokeStyle='#153738';ctx.lineWidth=2;ctx.stroke();
  label(x,y,'Est. '+f(probe[2],2)+' m')
 }
}
function aim(target,dir,zoom){
 cam.position.copy(target).addScaledVector(new T.Vector3(...dir).normalize(),850);
 cam.zoom=zoom;cam.lookAt(target);cam.updateProjectionMatrix();
 controls.target.copy(target);controls.enableRotate=!fixed();
 controls.mouseButtons.LEFT=fixed()?T.MOUSE.PAN:T.MOUSE.ROTATE;
 controls.touches.ONE=fixed()?T.TOUCH.PAN:T.TOUCH.ROTATE;controls.update();invalidate()
}
function frame(id){
 photos?.reset();
 focusHeight=null;view=flatOnly?'plan':id;probe=null;
 layer.visibility(view);canvas.style.opacity=flat()?0:1;
 for(const k of modes)$(k).classList.toggle('selected',k===view);
 $('scale').hidden=!flat();
 $('registration').hidden=flat();$('ratio').hidden=flat();$('trueScale').parentElement.hidden=flat();
 $('hint').hidden=!flatOnly;
 if(flatOnly)$('hint').textContent='Plan only · Open in a WebGL 2 browser for 3D';
 if(view==='campus')aim(new T.Vector3(-190,0,-43),[.28,.96,1],Math.min(W/605,H/465));
 else aim(new T.Vector3(0,0,-38),fixed()?[0,1,.00001]:[.77,1.25,.68],
   fixed()?Math.min(W/174,H/285):Math.min(W/278,H/250))
}
function size(){
 W=canvas.clientWidth;H=canvas.clientHeight;
 const dpr=Math.min(2,devicePixelRatio||1);
 ink.width=W*dpr;ink.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);
 if(web){web.setPixelRatio(Math.min(1.5,dpr));web.setSize(W,H,false)}
 Object.assign(cam,{left:-W/2,right:W/2,top:H/2,bottom:-H/2});frame(view)
}
for(const id of modes)$(id).onclick=()=>{selection=null;frame(id)};
function zoom(k){cam.zoom=T.MathUtils.clamp(cam.zoom*k,.2,105);cam.updateProjectionMatrix();invalidate()}
$('zoomIn').onclick=()=>zoom(1.45);$('zoomOut').onclick=()=>zoom(1/1.45);
function focus(ns,width,feature){
 frame(flat()?'plan':'site');
 if(!flat()&&feature==='House')layer.visibility('farm');
 const p=feature==='House'?pivot:[0,1].map(k=>ns.reduce((s,id)=>s+F.pts[id][k],0)/ns.length);
 const level=feature==='House'?63.0791:ns.reduce((s,id)=>s+F.heights[id],0)/ns.length;
 const t=point(p,level);
 if(!flat()){
  focusHeight={level,ratio:state.ratio};
  t.y+=feature==='PGVCL'?4:2
 }
 aim(t,flat()?[0,1,.00001]:feature==='House'?[-.27,.66,1]:[.68,.7,1],Math.min(W,H)/width)
}
function trackHeight(){
 if(!focusHeight)return;
 const dy=(state.ratio-focusHeight.ratio)*(focusHeight.level-F.low);
 cam.position.y+=dy;controls.target.y+=dy;focusHeight.ratio=state.ratio;controls.update()
}
$('ratio').addEventListener('input',trackHeight);
$('trueScale').addEventListener('click',trackHeight);
for(const [name,ns,width] of [['House',F.building.slice(0,4),30],['Trees',['FW10','FW13'],82],...F.gates.map((g,i)=>['Gate '+(i+1),g,26]),['PGVCL',['PGVCL1'],29]]){
 const button=document.createElement('button');button.textContent=name;
 button.onclick=()=>{selection=null;focus(ns,width,name);$('hint').hidden=false;$('hint').textContent=name+' · '+ns.join(' / ')};
 $('dest').append(button)
}
for(const id of ids)for(const key of ['station','second'])$(key).add(new Option(id+'   ·   '+f(F.pts[id][2])+' m',id));
$('station').value='FW6';$('second').value='FWO6';
function detail(){
 const id=$('station').value,[x,y,z]=F.pts[id],[u,v,h]=F.pts[$('second').value];
 $('spot').innerHTML='<strong>'+id+' · '+f(z)+' m</strong><p>E '+f(x+683900)+' &nbsp; N '+f(y+2481600)+'</p><small>'+(F.control.includes(id)?'Ground sample':F.poles.includes(id)?'PGVCL post':'Reference station')+' · DGPS</small>';
 $('measure').textContent=f(Math.hypot(x-u,y-v))+' m horizontal · '+(h>z?'+':'')+f(h-z)+' m ΔZ';
 invalidate()
}
function select(id){
 $('station').value=selection=id;probe=null;$('hint').hidden=true;detail()
}
$('station').onchange=()=>select($('station').value);
$('second').onchange=detail;$('distance').ontoggle=invalidate;$('marks').onchange=()=>{selection=null;invalidate()};
$('locate').onclick=()=>{select($('station').value);focus([selection],33)};
let down;
canvas.addEventListener('pointerdown',e=>down=e.isPrimary?[e.clientX,e.clientY]:null);
canvas.addEventListener('pointerup',e=>{
 if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)return;
 const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
 const dist=p=>Math.hypot(x-p.x,y-p.y);
 const hit=targets.filter(p=>dist(p)<(e.pointerType==='touch'?14:9)).sort((a,b)=>dist(a)-dist(b))[0];
 if(hit){select(hit.id);return}
 selection=probe=null;$('hint').hidden=true;
 if(flat()){
  const u=new T.Vector3(x/W*2-1,1-y/H*2,0).unproject(cam);
  const i=Math.round(u.x),j=Math.round(-u.z),z=F.grid[j+70]?.[i+70];if(z!=null)probe=[i,j,z]
 }
 invalidate()
});
$('csv').hidden=$('saveFit').hidden=embedded;
$('saveFit').onclick=()=>{
 const {east,north,turn,ratio,interval,lines}=state;
 const defaults=encodeURIComponent(JSON.stringify({east,north,turn,ratio,interval,lines}));
 const html=template.replace(/data-fit="[^"]*"/,'data-fit="'+defaults+'"');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([html],{type:'text/html'}));
 a.download='DU-Farmhouse-Aligned.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
};
$('csv').onclick=()=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='DU-Farmhouse-DGPS.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
};
async function build(){
 try{
  web=new T.WebGLRenderer({canvas,antialias:true});scene.background=new T.Color(0xe5ebe6)
  const c=campus.xy;
  scene.add(new T.HemisphereLight(0xf2f7ff,0xf3deca,1.85))
  const sun=new T.DirectionalLight(0xffedd9,2.12);
  sun.position.set(c[0]-265,434,175-c[1]);sun.target.position.set(c[0]+37,0,-c[1]-46);scene.add(sun,sun.target)
  web.shadowMap.enabled=true;web.shadowMap.type=T.PCFShadowMap;web.shadowMap.autoUpdate=false;sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-320,right:320,bottom:-310,top:310,near:50,far:1100});sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(Math.min(W,H)<600?1024:2048);sun.shadow.normalBias=.105;sun.shadow.bias=-.00024;
  size();
  const raw=Uint8Array.from(atob($('model').textContent),ch=>ch.charCodeAt(0));$('model').remove();
  const glb=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const model=(await new GLTFLoader().parseAsync(glb,'')).scene;
  model.position.set(c[0],0,-c[1]);model.rotation.y=campus.angle;model.scale.setScalar(campus.scale);
  model.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;o.material.shadowSide=T.DoubleSide}});
  scene.add(model);layer.connect(scene,web,model);layer.visibility(view);
  const grid=new T.GridHelper(240,12,0xa3b3b2,0xa3b3b2);
  grid.position.set(0,-.46,-40);grid.material.transparent=true;grid.material.opacity=.43;scene.add(grid);
  const floor=new T.Mesh(new T.PlaneGeometry(4000,4000),new T.ShadowMaterial({opacity:.15}));floor.rotation.x=-Math.PI/2;floor.position.y=-3.075;floor.receiveShadow=true;scene.add(floor);
  photos=aerial({scene,web,cam,controls,layer,canvas,frame,view:()=>view,invalidate:invalidate});
  frame(view);draw()
 }catch(e){
  console.warn(e);web?.dispose();web=null;flatOnly=true;
  $('site').disabled=$('over').disabled=$('campus').disabled=true;
  size()
 }
 ready=true;$('status').hidden=true;invalidate()
}
detail();size();new ResizeObserver(size).observe($('stage'));build();
