import * as T from 'three';
import F from './terrain.json';
import alignment from './registration.json';

export const {campus,house,pivot}=alignment;
const $=id=>document.getElementById(id);
const pivot3=new T.Vector3(pivot[0],0,-pivot[1]);
export function layers(invalidate){
  const state = {east:0,north:0,turn:0,ratio:5,interval:1,lines:true};
  const moving = new T.Group(), models=[], stripes=[];
  let world,web,base,active=true;
  const preset=document.documentElement.dataset.fit||'';
  const storage='du-survey-fit-v3-'+location.pathname+preset;
  try{
    const initial=JSON.parse(decodeURIComponent(preset||'%7B%7D'));
    for(const k of ['east','north','turn','ratio'])if(Number.isFinite(initial[k]))state[k]=initial[k];
    if([1,2,5].includes(initial.interval))$('lineStep').value=initial.interval;
    if(typeof initial.lines==='boolean')$('linesOn').checked=initial.lines;
  }catch{}
  try{const prev=JSON.parse(localStorage.getItem(storage)||'{}');
    for(const k of ['east','north','turn','ratio'])if(Number.isFinite(prev[k]))state[k]=prev[k]
  }catch{}
  const transform=v=>v.sub(pivot3).applyQuaternion(moving.quaternion).add(moving.position);
  const lift=h=>.453+(h-.453)*state.ratio;
  function place(){
    moving.position.copy(pivot3);moving.position.x+=state.east;moving.position.z-=state.north;
    moving.rotation.y=T.MathUtils.degToRad(state.turn);
    if(web)web.shadowMap.needsUpdate=true;
    invalidate();
  }
  let photo=false,filled=true,current='site';
  function display(map,levels){
    photo=map;filled=levels;
    moving.visible=!photo;
    if(base)base.visible=!photo&&current!=='farm'&&current!=='relief';
    for(const item of models){
      const k=item.kind;
      item.mesh.visible=(current!=='relief'||k==='terrain')&&(k!=='cover'||!filled)&&(k!=='terrain'||filled||current==='relief')
    }
  }
  function visibility(kind){
    current=kind;
    active=!['plan','terrain'].includes(kind);
    display(photo,filled);
    for(const st of stripes)st.visible=active&&state.lines&&Math.round(st.level*10)%state.interval===0;
    if(web)web.shadowMap.needsUpdate=true;
    invalidate()
  }
  function exaggerate(){
    for(const {mesh,kind,original} of models){
      if(kind==='terrain'){mesh.scale.y=state.ratio;mesh.position.y=.453*(1-state.ratio);continue}
      const attrs=mesh.geometry.attributes;
      if(!attrs._lift)continue;
      const v=attrs.position;
      for(let i=0;i<v.count;i++)v.setY(i,original[3*i+1]+(state.ratio-1)*attrs._lift.getX(i));
      v.needsUpdate=true;mesh.geometry.computeBoundingSphere();
    }
    for(const st of stripes)st.position.y=lift(st.level-62)+.036;
    if(web)web.shadowMap.needsUpdate=true;
    invalidate()
  }
  function connect(scene,renderer,model){
    web=renderer;world=scene;base=model;
    let root;model.traverse(o=>{if(o.userData.surveyRoot)root=o});
    if(!root)throw Error('Missing survey group');
    model.updateMatrixWorld(true);
    const fixed=new T.Group();fixed.position.copy(pivot3).multiplyScalar(-1);
    fixed.add(root);fixed.position.add(model.position);fixed.rotation.copy(model.rotation);fixed.scale.copy(model.scale);
    moving.add(fixed);world.add(moving);
    root.traverse(o=>{
      const kind=o.userData.feature||o.parent?.userData.feature;
      if(kind==='survey'){o.visible=false;return}
      if(!o.isMesh)return;
      if(kind==='terrain'){o.castShadow=false;o.receiveShadow=true}
      models.push({mesh:o,kind,original:o.geometry.attributes.position.array.slice()})
    });
    for(const [level,coords] of F.contours){
      const major=Math.round(level*10)%5===0;
      const geom=new T.BufferGeometry().setFromPoints(coords.map(([x,y])=>new T.Vector3(x-pivot[0],0,pivot[1]-y)));
      const line=new T.Line(geom,new T.LineBasicMaterial({color:major?0x082d36:0x174049,transparent:true,opacity:major?1:.83}));
      moving.add(line);line.level=level;stripes.push(line)
    }
    place();exaggerate()
  }
  function sync(){
    for(const k of ['east','north','turn','ratio']){
      $(k).value=state[k];state[k]=Number($(k).value);
      $(k+'Value').textContent=k==='ratio'?state[k]+'×':(state[k]>0?'+':'')+state[k].toFixed(1)+(k==='turn'?'°':' m');
    }
    try{localStorage.setItem(storage,JSON.stringify(state))}catch{}
    place()
  }
  for(const k of ['east','north','turn','ratio']){
    $(k).oninput=()=>{state[k]=Number($(k).value);sync();if(k==='ratio')exaggerate()};
  }
  $('restoreFit').onclick=()=>{state.east=state.north=state.turn=0;sync()};
  $('trueScale').onclick=()=>{state.ratio=1;sync();exaggerate()};
  function filters(){
    state.interval=Number($('lineStep').value);state.lines=$('linesOn').checked;
    for(const st of stripes)st.visible=active&&state.lines&&Math.round(st.level*10)%state.interval===0;
    invalidate()
  }
  $('lineStep').onchange=filters;$('linesOn').onchange=filters;
  sync();filters();
  return {display,connect,visibility,lift,transform,state}
}
