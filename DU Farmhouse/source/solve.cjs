// Reconstruct the same aim offsets and UTM positions that the app exports.
const S=require('./phone.json'),M=require('../../android/app/src/main/assets/survey-math.js'),sol=M.solve(S);
const origin=M.utm(S.lat0,S.lon0);
const rows=S.pts.slice().sort((a,b)=>a.t-b.t).map(p=>{
 const i=p.k, o=S.obs[i], a=sol.at(i),t=sol.th[i], c=Math.cos(t),s=Math.sin(t),[u,_,v]=p.off;
 const coord=(x,z)=> {const {e,n}=M.utm(...M.m2ll(S,x,z),origin.zone,origin.hemi);return [e,n]};
 const target=coord(a.x+c*u-s*v,a.z+s*u+c*v);
 return {id:p.n,note:p.note||'',t:p.t,k:i,seg:o.s,xy:target,fix:o.g?coord(...o.g):null,gacc:o.g?.[2],cam:!!o.a,aim:Math.hypot(u,v),fixes:p.fixes};
});
console.log(JSON.stringify(rows,null,2))
