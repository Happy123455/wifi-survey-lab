const {test} = require('node:test');
const assert = require('node:assert/strict');
const HP = require('../app/src/main/assets/precision.js');
const SM = require('../app/src/main/assets/survey-math.js');
const close = (v,w,tol) => assert.ok(Math.abs(v-w)<tol, v+' differs from '+w);

// Synthetic motion around a fixed mark with a laterally displaced camera.
const offset = [-.021,.137,-.006];
function pose(yaw, pitch, i) {
  const a=Math.cos(yaw), b=Math.sin(yaw), c=Math.cos(pitch), d=Math.sin(pitch);
  const [r,u,z]=offset;
  return {x:2+r*a+u*b*d+z*b*c + .0005*Math.sin(i*3), y:1+u*c-z*d,
    z:-1-r*b+u*a*d+z*a*c + .0005*Math.cos(i*7), ux:b*d, uy:c, uz:a*d, dx:-b*c,dy:d,dz:-a*c};
}
const frames = Array.from({length:150},(_,i) => pose(i<75?.75*Math.sin(i/12):0,i<75?0:.44*Math.sin(i/12),i));
test('pivot solves all three camera offsets and rejects one-axis motion and slips',()=>{
  const solved=HP.calibrate(frames);
  assert.ok(!solved.error,solved.error);
  solved.offset.forEach((v,i)=>close(v,offset[i],.001));
  HP.foot(frames[17],solved.offset).forEach((v,i)=>close(v,[2,1,-1][i],.001));
  assert.ok(HP.calibrate(frames.slice(0,75)).error);
  assert.ok(HP.calibrate(frames.map((p,i)=>({...p,y:p.y+.04*(i%2)}))).error);
});
test('hold filters tap, jitter and isolated jumps, rejects drift, tilt and stale poses',()=>{
  const f=Array.from({length:47},(_,i)=>({a:[i<4 || i===15 ? 2:.001*Math.sin(i),0,0],ms:(i+1)*100,tilt:.3,anchored:true}));
  const good=HP.station(f);
  close(good.a[0],0,.0005);
  assert.ok(good.quality.frames>=38 && good.quality.anchored);
  assert.ok(HP.station(f.map((v,i)=>({...v,a:[i>32?.014:0,0,0]}))).error);
  assert.ok(HP.station(f.map((v,i)=>({...v,tilt:i===20?2.2:0}))).error);
  assert.ok(HP.station(f.filter((_,i)=>i<19||i>25)).error);
  assert.ok(HP.station(f.map(v=>({...v,ms:500}))).error);
});
test('step out and back keeps unadjusted repeat evidence after loop correction',()=>{
  const obs = [[0,0,0],[10,.2,0],[.04,.012,0]].map((a,k)=>({s:0,a,t:10000*k,hp:true,quality:{},b:a[1]}));
  const S={precision:{holds:['a','b','a'].map((id,k)=>({id,k}))},obs,links:[[2,0]],segs:{0:{north:0}}};
  const sol=SM.solve(S), stats=HP.compare(S,'a','b');
  close(stats.lengthRange,.04,1e-6); close(stats.riseRange,.012,1e-6);
  assert.ok(sol.at(1).x-sol.at(0).x < 10 && sol.at(1).x-sol.at(0).x > 9.96);
  assert.ok(sol.at(1).h-sol.at(0).h < .2 && sol.at(1).h-sol.at(0).h > .188);
  assert.ok(HP.compare(S,'b','a').rises.every(x=>x<0));
  obs[2].gap=1;
  assert.equal(HP.compare(S,'a','b'),null);
});
test('pressure and GPS extremes lose influence',()=>{
  assert.equal(HP.pressure([0,2,0,2]),null);
  close(HP.pressure([20,20.1,20,50,19.9]).b,20,1e-6);
  assert.equal(HP.gps([[0,0,3],[0,1,3],[1,1,3],[65,0,2]]).length,3);
  const S={obs:[{a:[0,0,0],b:0},{a:[10,.2,0],b:2}].map((o,i)=>({...o,t:10000*i,s:0,hp:true,quality:{}}))};
  const sol=SM.solve(S);
  close(sol.at(1).h-sol.at(0).h,.2,.01);
});
test('reject broken aims and recover target from two differently biased views',()=>{
  const sample=(x,z)=>Array.from({length:46},(_,i)=>({ms:(i+1)*67,eye:[x,1,0],hit:[-.02*x,0,z]}));
  const f=sample(-.55,-1.02),g=sample(.55,-1.02);
  f[12].hit=[23,5,9];
  const a=HP.sight(f),b=HP.sight(g);
  assert.ok(!a.error&&!b.error);
  const v=HP.intersect(a,b);close(v.hit[0],0,.001);close(v.hit[2],-1,.001);
  assert.ok(HP.intersect(a,a).error);
  assert.ok(HP.sight(f.slice(0,26)).error);
  assert.ok(HP.sight(f.map((o,i)=>i<20?{...o,hit:[1,2,3]}:o)).error);
  assert.ok(HP.intersect(a,HP.sight(sample(.55,-2))).error)
});
test('camera recheck ties the sighted mark without forcing both camera positions together',()=>{
  const obs=[{a:[0,1,0],target:[2,-1,0]},{a:[3,2,0],target:[-1,-2,0],gap:1}]
    .map((v,i)=>({...v,s:0,t:i*5000,hp:true}));
  const S={obs,links:[[1,0]],segs:{0:{north:0}}};
  const s=SM.solve(S);
  close(s.at(1).x-s.at(0).x,3,.002);
  close(s.at(1).h-s.at(0).h,1,.002);
  assert.match(HP.review(S,{src:'aim',k:0},{src:'aim',k:1}),/gap/);
});
