/* High precision ground measurements. Positions use ARCore's gravity-aligned
 * local frame in metres. Repeat diagnostics never use the adjusted solution. */
(function (root) {
  'use strict';
  const HP = {};
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
  const median = a => {
    const x = a.slice().sort((a,b) => a-b), i = x.length >> 1;
    return x.length % 2 ? x[i] : (x[i-1] + x[i]) / 2;
  };
  const axes = [0,1,2], minus = (a,b) => axes.map(i => a[i] - b[i]);
  const distance = (a,b) => Math.hypot(...minus(a,b));
  const dot = (a,b) => a.reduce((s, x, i) => s + x*b[i], 0);
  const centre = (a, stat = median) => axes.map(i => stat(a.map(x => x[i])));
  const range = a => Math.max(...a) - Math.min(...a);
  const rms = a => Math.sqrt(avg(a.map(x => x*x)));

  // Columns of the camera-to-world rotation in portrait orientation.
  function basis(p) {
    const u = [p.ux,p.uy,p.uz], z = [-p.dx,-p.dy,-p.dz];
    const r = [u[1]*z[2]-u[2]*z[1],u[2]*z[0]-u[0]*z[2],u[0]*z[1]-u[1]*z[0]];
    return [r,u,z];
  }
  HP.foot = (p, offset) => {
    const b = basis(p);
    return [p.x,p.y,p.z].map((v,k) => v - axes.reduce((s,i) => s + b[i][k]*offset[i], 0));
  };

  // Pivot calibration: camera_i = fixed contact + rotation_i * offset.
  // Subtract the means to eliminate the unknown contact position.
  function fit(samples) {
    const p = samples.map(a => [a.x,a.y,a.z]), b = samples.map(basis);
    const pm = centre(p,avg), bm = axes.map(i => centre(b.map(m => m[i]),avg));
    const normal = axes.map(() => [0,0,0,0]);
    for (let k=0; k<p.length; k++) {
      const dp = minus(p[k],pm), db = axes.map(i => minus(b[k][i],bm[i]));
      axes.forEach(i => {
        axes.forEach(j => normal[i][j] += dot(db[i],db[j]));
        normal[i][3] += dot(db[i],dp);
      });
    }
    for (const i of axes) {
      const pivot = normal[i][i];
      if (!(pivot > samples.length * 0.012)) return null;
      normal[i] = normal[i].map(x => x / pivot);
      for (const j of axes) if (j !== i) {
        const f = normal[j][i];
        normal[j] = normal[j].map((v,k) => v - f*normal[i][k]);
      }
    }
    const offset = normal.map(row => row[3]);
    const positions = samples.map(p => HP.foot(p,offset)), mid = centre(positions);
    return {offset, errors: positions.map(p => distance(p,mid))};
  }
  HP.calibrate = samples => {
    const retry = 'Keep the bottom centre fixed. Turn left and right, then tilt forward and back.';
    if (samples.length < 50) return {error:'Too few camera frames. Try in brighter light.'};
    const first = fit(samples);
    if (!first) return {error:retry};
    const limit = Math.max(.004, median(first.errors)*2.8);
    const kept = samples.filter((_,i) => first.errors[i] <= limit);
    const result = fit(kept);
    if (!result || kept.length < samples.length * .9) return {error:retry};
    const [x,y,z] = result.offset, residual = rms(result.errors);
    if (residual > .004 || Math.abs(x) > .05 || y < .08 || y > .19 || Math.abs(z) > .025)
      return {error:'The contact point may have slipped. Repeat on a firm surface.'};
    return {offset: result.offset, residual, frames: kept.length};
  };

  // Three non-overlapping holds, rejecting isolated bad poses before combining
  // windows. Frame scatter is a stability check, not absolute precision.
  HP.station = frames => {
    const windows = [], samples = [];
    let last = 0;
    for (const f of frames) {
      if (f.ms <= last) continue;
      if (f.ms-last > 450) return {error:'Camera stalled. Reacquire tracking and retry.'};
      last = f.ms;
      if (f.ms < 500 || f.ms >= 4700) continue; // let the tap settle
      if (f.tilt > 2) return {error:'Keep the phone within 2° of upright for all three readings.'};
      samples.push(f);
    }
    if (last < 4450) return {error:'Camera frames stopped. Retry the measurement.'};
    let count = 0;
    for (let i=0; i<3; i++) {
      const group = samples.filter(f => Math.floor((f.ms-500)/1400) === i);
      if (group.length < 8) return {error:'Too few fresh camera frames. Hold still and retry.'};
      const a = group.map(f => f.a), m = centre(a);
      const good = a.filter(v => distance(v,m) < .012);
      if (good.length < a.length*.85 || rms(good.map(v => distance(v,m))) > .005)
        return {error:'The phone moved during a reading. Keep the bottom edge on the mark.'};
      windows.push(centre(good,avg)); count += good.length;
    }
    const spread = Math.max(...windows.flatMap(a => windows.map(b => distance(a,b))));
    if (spread > .01) return {error:'The three readings differ by over 1 cm. Hold still and retry.'};
    return {a:centre(windows,avg), quality:{frames:count, spread, tilt:Math.max(...samples.map(f=>f.tilt)),
      anchored:samples.every(f => f.anchored === true), offsets:windows.map(w => minus(w,windows[0]))}};
  };

  // Per-frame hit vectors share the displayed centre pixel, even on cameras
  // with an off-centre principal point. Average directions separately from depth.
  const unit = a => a.map(x=>x/Math.hypot(...a));
  HP.sight = frames => {
    const valid=frames.filter(f=>f.ms>=350 && f.ms<3050 && f.hit?.every(Number.isFinite) &&
      distance(f.eye,f.hit)>.1);
    const retry={error:'Keep the cross on one visible detail. Move closer and hold for 3 seconds.'};
    if(valid.length<15 || valid.length<frames.length*.53 || valid[0].ms>720 ||
       valid.at(-1).ms<2690 || valid.some((f,i)=>i && f.ms-valid[i-1].ms>420)) return retry;
    const mid=centre(valid.map(f=>f.hit)), dist=median(valid.map(f=>distance(f.hit,f.eye)));
    if(dist>10)return {error:'Move to within 10 m. For best results aim from 1–2 m.'};
    const tol=.012+.009*dist;
    const good=valid.filter(f=>distance(mid,f.hit)<3*tol);
    if(good.length<.8*valid.length) return retry;
    const windows=[0,1,2].map(i=>good.filter(f=>Math.floor((f.ms-350)/900)===i));
    if(windows.some(w=>w.length<4))return retry;
    const means=windows.map(w=>centre(w.map(f=>f.hit)));
    const spread=Math.max(...means.flatMap(a=>means.map(b=>distance(a,b))));
    const hit=centre(means,avg), noise=rms(good.map(f=>distance(hit,f.hit)));
    if(spread>1.5*tol || noise>1.65*tol)return retry;
    const eye=centre(good.map(f=>f.eye),avg);
    const ray=unit(centre(good.map(f=>unit(minus(f.hit,f.eye))),avg));
    if(!ray.every(Number.isFinite))return retry;
    return {hit,eye,ray,noise,spread,range:dist,count:good.length};
  };
  HP.intersect = (a,b) => {
    const u=a.ray,v=b.ray,d=minus(b.eye,a.eye),c=dot(u,v),den=1-c*c;
    if(Math.hypot(...d)<.25 || den<.065) return {error:'Step farther sideways for a wider angle, then aim again.'};
    const t=(dot(u,d)-c*dot(v,d))/den, s=c*t-dot(v,d);
    const p=u.map((x,i)=>a.eye[i]+x*t),q=v.map((x,i)=>b.eye[i]+x*s);
    const hit=centre([p,q],avg), miss=distance(p,q);
    if(!(t>0&&s>0) || miss>Math.min(.05,.012+.006*Math.max(t,s)) ||
       [a,b].some(o=>distance(o.hit,hit)>.045+.03*o.range))
      return {error:'The views disagree. Aim at the same detail again or restart.'};
    return {hit,miss,angle:Math.acos(c)*180/Math.PI,spread:Math.max(a.spread,b.spread),
      count:a.count+b.count,range:Math.max(a.range,b.range),noise:Math.max(a.noise,b.noise)};
  };

  // The field replay showed large disagreements across tracking interruptions
  // and near unstable hits. Flag these for review without moving the coordinates.
  HP.review = (S,a,b) => {
    if(a?.k==null || b?.k==null || !(a.src==='aim'||b.src==='aim'))return '';
    const l=Math.min(a.k,b.k),h=Math.max(a.k,b.k);
    for(let i=l+1;i<=h;i++){
      const o=S.obs[i];
      if(!o.a || o.gap || o.s!==S.obs[i-1].s)
        return 'Tracking gap between points. Check the same mark from both sides of the gap.';
    }
    if(Math.max(a.err||0,b.err||0)>=.08)
      return 'A target was distant or unstable. Move closer and use two views.';
    return '';
  };
  HP.gps = fixes => {
    if (fixes.length < 3) return fixes;
    const a = median(fixes.map(g=>g[0])), b = median(fixes.map(g=>g[1]));
    return fixes.filter(g => Math.hypot(g[0]-a, g[1]-b) <= Math.max(4, 2.5*g[2]));
  };

  HP.pressure = heights => {
    if (heights.length < 4) return null;
    const b = median(heights), noise = 1.4826 * median(heights.map(h=>Math.abs(h-b)));
    if (noise > .35) return null;
    return {b, baroSigma:Math.max(.12, noise)};
  };

  HP.leg = (S, from, to) => {
    if (!from || !to || from.id === to.id || to.k <= from.k) return null;
    const a = S.obs[from.k], b = S.obs[to.k];
    if (!a?.a || !b?.a || !a.quality || !b.quality) return null;
    for (let i=from.k+1; i<=to.k; i++) {
      const o = S.obs[i];
      if (!o.a || o.gap || o.s !== a.s) return null;
    }
    const [x,rise,z] = minus(b.a,a.a);
    return {from:from.id, to:to.id, length:Math.hypot(x,z), rise};
  };
  HP.legs = S => {
    const h = S.precision?.holds || [];
    return h.slice(1).map((to,i) => HP.leg(S,h[i],to)).filter(Boolean);
  };
  HP.compare = (S, a, b) => {
    const legs = HP.legs(S).filter(l => (l.from === a && l.to === b) || (l.from === b && l.to === a));
    if (legs.length < 2) return null;
    const lengths = legs.map(l => l.length), rises = legs.map(l => l.from === a ? l.rise : -l.rise);
    return {n:legs.length, lengths, rises, lengthRange:range(lengths), riseRange:range(rises)};
  };
  root.HP = HP;
  if (typeof module !== 'undefined') module.exports = HP;
})(typeof window === 'undefined' ? globalThis : window);

