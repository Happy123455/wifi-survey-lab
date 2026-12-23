// Replay the recorded targets, respecting the recorded camera session boundaries.
// No coordinates are packaged with the app.
const M=require('../../android/app/src/main/assets/survey-math.js'),S=require('./phone.json'),D=require('./view.json'),s=M.solve(S)
const pts=S.pts.slice().sort((a,b)=>a.t-b.t).slice(30);
function vec(p){let a=s.at(p.k),t=s.th[p.k],[x,,z]=p.off;return [a.x+x*Math.cos(t)-z*Math.sin(t),a.z+x*Math.sin(t)+z*Math.cos(t)]}
let a=[]
for(let k=1;k<pts.length;k++){
 let i=pts[k-1],j=pts[k],R=D.dgps[D.phone[k+29].j].xy,T=D.dgps[D.phone[k+30].j].xy
 const meas=Math.hypot(...vec(i).map((x,l)=>x-vec(j)[l])),ref=Math.hypot(R[0]-T[0],R[1]-T[1]);
 a.push({from:i.n,to:j.n,gap:s.steps.slice(i.k+1,j.k+1).some(x=>!x),error:Math.abs(meas-ref),sigma:Math.hypot(s.sigmaH(i.k,j.k),i.err,j.err),aim:Math.hypot(i.err,j.err)})
}
for(let g of [false,true]){
 const q=a.filter(p=>p.gap===g);
 console.log(g,q.length,'model under by >2x',q.filter(p=>p.error>2*p.sigma).length);
 console.table(q.map(p=>[p.from, ...[p.error,p.sigma,p.aim].map(x=>x.toFixed(2))]))
}
const HP=require('../../android/app/src/main/assets/precision.js')
const flagged=a.filter((p,k)=>HP.review(S,pts[k],pts[k+1]))
console.log('flags',flagged.length,'of',a.length,'over half metre',flagged.filter(p=>p.error>.5).length,'out of',a.filter(p=>p.error>.5).length)
