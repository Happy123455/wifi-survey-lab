const {test} = require('node:test');
const assert = require('node:assert/strict');
const M = require('../app/src/main/assets/survey-math.js');
const near = (x, y, tol = 1e-6) => assert.ok(Math.abs(x - y) < tol, x + ' != ' + y);

test('signed height and grade, including vertical and unlevelled shots', () => {
  const a = {x: 0, z: 0, level: 2}, b = {x: 3, z: -4, level: 3};
  const m = M.measure(a,b);
  near(m.length,5); near(m.slopeLength,Math.sqrt(26)); near(m.grade,20);
  near(M.measure(b,a).rise,-1); near(M.measure(b,a).grade,-20);
  assert.equal(M.measure(a,{...a, level: 4}).grade,null);
  assert.equal(M.measure(a,{...b, level: null}).rise,null);
});
test('valid, crossed, degenerate, open and irregular plots', () => {
  const pts = [[0,0],[4,0],[4,3],[0,3],[1,1],[0,0]].map(([x,z])=>({x,z}));
  const rect = M.plan(pts,[0,1,2,3]);
  near(rect.area,12); near(rect.perimeter,14);
  near(M.plan(pts,[0,1,2,4,3]).area,8);
  for (const b of [[0,2,1,3],[0,1,2,3,5],[0,1,5]]) {
    const p = M.plan(pts,b);
    assert.ok(p.invalid); assert.equal(p.area,null); assert.equal(p.perimeter,null);
  }
  const line = M.plan(pts,[0,2]);
  assert.equal(line.sides.length,1); near(line.sides[0].length,5);
  assert.equal(line.area,null);
  near(4046.8564224 / M.AREA.guntha.k,40);
  assert.equal(M.LEN.ftin.f(0.3048),'1\'-0"');
});
test('site grid and fixed UTM zone remain continuous across a zone edge', () => {
  const o = {lat0:23,lon0:71.99999};
  const [x,z] = M.ll2m(o,...M.m2ll(o,50,80));
  near(x,50); near(z,80);
  const u = M.utm(0,75);
  near(u.e,500000); near(u.n,0);
  const a=M.utm(o.lat0,o.lon0), b=M.utm(...M.m2ll(o,50,0),a.zone,a.hemi);
  near(Math.hypot(a.e-b.e,a.n-b.n),50,0.05);
});
test('hybrid tracking, height datum, sea level and return to a known mark', () => {
  const obs = Array.from({length:101}, (_,i) =>
    ({s:0, t:i*1000, a:[i,i/10,0], g:[i,0,4], v:[50+i/10,5], b:i/10}));
  const S = {gps:true, segs:{0:{north:0}}, obs};
  const sol = M.solve(S);
  near(sol.at(100).x-sol.at(0).x,100,0.01);
  near(sol.at(100).h-sol.at(0).h,10,0.01);
  near(sol.msl.off + sol.at(100).h,60,0.01);
  assert.ok(sol.sigmaH(0,100) > sol.sigmaH(0,5));
  assert.ok(sol.sigmaV(0,100) > sol.sigmaV(0,5));
  obs.push({s:0,t:110000,a:[0.2,0.1,0],b:0,g:[0,0,4]});
  const corrected = M.solve({...S,links:[[101,0]]});
  near(corrected.at(101).x,corrected.at(0).x,0.01);
  near(corrected.at(101).h,corrected.at(0).h,0.01);
});
test('GPS alone combines repeated marks without inventing a height', () => {
  const obs=[0,200,2].map((x,i)=>({t:i*15000,s:-1,g:[x,0,4]}));
  const sol=M.solve({gps:true,obs,links:[[2,0]]});
  near(sol.at(0).x,1); near(sol.at(1).x,200);
  assert.equal(sol.hasH,false); assert.equal(sol.msl,null);
});
test('linear terrain gives clipped contours and no slivers on a line', () => {
  const points = [[0,0,0],[4,0,4],[4,4,4],[0,4,0]];
  const c = M.contours(points,M.tin(points),1,[[0,0],[4,0],[4,2],[0,2]]);
  assert.ok(c.length>=3);
  for (const contour of c) for (const seg of contour.segs) for (const [x,z] of seg) {
    near(x,contour.h); assert.ok(z>=0 && z<=2);
  }
  assert.equal(M.tin([[0,0,0],[1,0,1],[2,0,0]]).length,0);
});
