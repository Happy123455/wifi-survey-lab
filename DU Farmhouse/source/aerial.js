import * as T from 'three';
import textures from './maps/textures.json';
const $=id=>document.getElementById(id);
export function aerial({scene,web,cam,controls,layer,canvas,frame,view,invalidate}){
 const group=new T.Group();scene.add(group);
 const stage=canvas.parentElement;
 const credit=document.createElement('div');credit.className='credit';credit.textContent='Google Maps · © 2026 Google · approximate fit';stage.append(credit);
 const ground=scene.children.filter(x=>x.isGridHelper||x.type==='GridHelper'||x.material?.isShadowMaterial);
 const sat=$('satImage'),map=$('photoMap'),mode=$('photo3d'),terrain=$('terrainFill'),guide=$('edgeTrace');
 const covers=[];
 const loader=new T.TextureLoader();
 for(const [i,[x,z,w,h]] of [[-472,-381,580,586],[-100,-207,190,287]].entries()){
  const tex=loader.load(textures[i],invalidate);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  const mesh=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex}));
  mesh.rotation.x=-Math.PI/2;mesh.position.set(x+w/2,-.11+i*.055,z+h/2);group.add(mesh);
  const cover=new T.Mesh(mesh.geometry,new T.MeshBasicMaterial({map:tex,depthTest:false,depthWrite:false,transparent:true}));
  cover.renderOrder=80+i;cover.position.copy(mesh.position);cover.rotation.copy(mesh.rotation);
  cover.visible=false;group.add(cover);covers.push(cover)
 }
 let flat=false,playing=false,serial=0,resetting=false;
 // Upper section read from the annotated image, lower section along the marked field edge.
 const edge=[[-24,-215],[-16,-186],[-3.45,-137.46],[4,-119],[16,-84],[21,-62],[31,-35],[44,-5],[53,20],[62,44]];
 const trace=new T.Line(new T.BufferGeometry().setFromPoints(edge.map(([x,z])=>new T.Vector3(x,.22,z))),new T.LineDashedMaterial({color:0xff3025,dashSize:3,gapSize:2,depthTest:false,transparent:true}));
 trace.computeLineDistances();trace.renderOrder=100;scene.add(trace);
 function sync(){
  if(!playing)for(const cover of covers)cover.visible=false;
  group.visible=sat.checked||flat||playing;
  for(const o of ground)o.visible=!group.visible;
  trace.visible=guide.checked;
  credit.hidden=!group.visible||['plan','terrain'].includes(view());
  layer.display(flat&&!playing,terrain.checked);
  stage.classList.toggle('noFill',!terrain.checked&&view()!=='plan');
  for(const obj of [terrain,guide,sat,map,mode])obj.disabled=playing;
  terrain.disabled=flat||playing;
  $('ratio').disabled=flat||playing;
  for(const el of [map,mode])el.classList.toggle('chosen',el===map?flat:!flat);
  stage.classList.toggle('photoOnly',flat);
  web.shadowMap.needsUpdate=true;invalidate()
 }
 function reset(){
  if(resetting)return;
  serial++;flat=playing=false;controls.enabled=true;scene.scale.y=1;sync()
 }
 function switchTo(next){
  if(playing)return;
  const startView=view(),top=['plan','terrain'].includes(startView);
  const old=controls.target.clone(),zoom=cam.zoom,dir=cam.position.clone().sub(old).normalize();
  const wasFlat=flat;
  if(next)sat.checked=true;
  resetting=true;frame('site');resetting=false;
  if(!next&&!wasFlat){reset();return}
  flat=next;playing=true;
  const id=++serial;
  const target=top?controls.target.clone():old;
  if(!top)cam.zoom=zoom;
  const up=new T.Vector3(0,1,.00001);
  const from=wasFlat?up:dir,to=next?up:new T.Vector3(.66,1.22,.82).normalize();
  controls.target.copy(target);controls.enabled=false;
  controls.enableRotate=!next;
  controls.mouseButtons.LEFT=next?T.MOUSE.PAN:T.MOUSE.ROTATE;
  controls.touches.ONE=next?T.TOUCH.PAN:T.TOUCH.ROTATE;
  sync();
  const start=performance.now();
  function tick(now){
   if(id!==serial)return;
   const f=Math.min(1,(now-start)/(matchMedia('(prefers-reduced-motion: reduce)').matches?1:880)),e=f*f*(3-2*f);
   const amount=next?1-e:e;
   scene.scale.y=Math.max(.002,amount);
   for(const cover of covers){cover.visible=true;cover.material.opacity=1-amount}
   cam.position.copy(target).addScaledVector(from.clone().lerp(to,e).normalize(),850);
   cam.updateProjectionMatrix();controls.update();
   layer.display(amount<.035,terrain.checked);invalidate();
   if(f<1)requestAnimationFrame(tick);
   else {scene.scale.y=1;playing=false;controls.enabled=true;sync()}
  }
  tick(start)
 }
 map.onclick=()=>{if(!flat)switchTo(true)};
 mode.onclick=()=>switchTo(false);
 $('site').addEventListener('click',e=>{if(flat||playing){e.stopImmediatePropagation();switchTo(false)}},true);
 sat.onchange=()=>{if(flat&&!sat.checked)switchTo(false);else sync()};
 guide.onchange=terrain.onchange=sync;
 $('yard').onclick=()=>{
  frame('site');layer.visibility('farm');terrain.checked=false;
  const target=layer.transform(new T.Vector3(-10,layer.lift(1),5));
  cam.zoom=Math.min(canvas.clientWidth,canvas.clientHeight)/62;
  cam.position.copy(target).addScaledVector(new T.Vector3(.09,.98,.72).normalize(),850);
  controls.target.copy(target);cam.updateProjectionMatrix();controls.update();sync()
 };
 for(const el of [map,mode,sat,terrain,guide,$('yard')])el.disabled=false;
 sync();return {reset,hidden:()=>flat||playing}
}
