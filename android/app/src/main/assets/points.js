/* Measure points: a phone as a small survey instrument.
   Every second the phone's camera position, GPS fix and air pressure go into S.obs; survey-math.js works out the most
   likely path from all of it. A measured point is one of those observations, averaged while the phone is held still.
   Saved as Rooms.file 'surveys' (index) and 'survey_pts_<id>'. */
(function () {
  'use strict';
  const N = window.Native || null, M = window.SM, F = window.Rooms.file, $ = s => document.querySelector(s), D2R = Math.PI / 180;
  const openId = new URLSearchParams(location.search).get('id');
  let toastT; const say = (m, ms) => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms || 2800); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const r3 = v => Math.round(v * 1000) / 1000, wait = ms => new Promise(r => setTimeout(r, ms));
  const LENS = 0.127; // metres from the main camera down to the phone's bottom edge (Galaxy S23 Ultra); cancels out while the phone is upright
  const prefs = Object.assign({ base: 'sat' }, F.load('pointprefs') || {});

  let S = null, sol = null, phase = 'setup', mode = 'hp', how = 'touch', kind = 'corner', busy = null, map3 = null, cstep = 0, contours = [];
  const gps = { state: 'off', fix: null, at: 0 }, ar = { state: 'off', pose: null, at: 0, ok: false, why: '', msg: '' }, baro = { h: null, at: 0, none: false };
  const HP = window.HP;
  let firstSight = null, calibration = null, lastFrame = 0, lastGpsTime = 0;
  const profile = () => F.load('ground_calibration_v1');
  const newPrecision = () => ({holds: [], calibration: profile()});
  const precision = () => mode === 'hp' && !!S?.precision;
  let seg = null, sess = null, match = null, lostCam = false, fresh = null;
  const Srv = {
    list() { const l = F.load('surveys'); return Array.isArray(l) ? l : []; },
    save() {
      if (!S) return false;
      const saved = F.save('survey_pts_' + S.id, S);
      const V = view(), B = V.filter(p => p.corner).map(p => [p.x, p.z]);
      const l = Srv.list().filter(w => w.id !== S.id); l.push({ id: S.id, name: S.name, created: S.created, n: S.pts.length, area: B.length > 2 && !M.crosses(B) ? M.area(B) : 0, shape: B.map(p => p.map(r3)) });
      const ok = saved && F.save('surveys', l);
      $('#save-error').hidden = ok;
      return ok;
    },
    remove() { S.pts.forEach(p => (p.photos || []).forEach(f => N && N.deletePhoto && N.deletePhoto(f))); F.save('surveys', Srv.list().filter(w => w.id !== S.id)); F.remove('survey_pts_' + S.id); }
  };

  /* ---------- sensors ---------- */
  window.__gpsState = (s, m) => { gps.state = s; gps.msg = m; };
  window.__gps = f => {
    if (phase !== 'on' || !S.gps || !(f.acc > 0) || f.age > 3500 ||
        !Number.isFinite(f.lat) || !Number.isFinite(f.lon) || (f.t && gps.fix && f.t <= gps.fix.t)) return;
    gps.fix = f; gps.at = Date.now() - Math.max(0, f.age || 0);
    if (S.lat0 == null && f.acc <= 25) { S.lat0 = f.lat; S.lon0 = f.lon; }
    if (cur.gps) cur.gps.push(f);
  };
  window.__baro = b => { if (b.none) { baro.none = true; return; } baro.h = M.pressureHeight(b.p); baro.at = Date.now(); if (cur.b) cur.b.push(baro.h); tickB.push(baro.h); };
  window.__arState = (s, m) => {
    firstSight = null;
    ar.state = s; ar.msg = m; if (s !== 'running') { ar.ok = false; return; }
    const id = N && N.arSessionId ? N.arSessionId() : 1;
    if (sess !== id || seg == null) { sess = id; seg = S ? S.nseg++ : 0; match = Compass.matcher(); if (S) S.segs[seg] = { north: null }; fresh = S && S.pts.some(p => p.k != null) ? seg : null; }
    if (S && S.pts.some(p => p.k != null) && !(S.gps && gpsFresh())) fresh = seg;
    lostCam = true; placeCam();
  };
  function trackingGap() {
    firstSight = null;
    if (S && S.pts.some(p => p.k != null) && (precision() || !(S.gps && gpsFresh() && gps.fix.acc <= 25))) fresh = seg;
    if (cur.a && cur.requireCamera) cur.interrupted = true;
    if (calibration) calibration.broken = true;
    ar.ok = false; lostCam = true;
  }
  window.__arPose = p => {
    const now = Date.now();
    if (p.tracking !== 'TRACKING') {
      if (ar.ok || cur.requireCamera) trackingGap();
      ar.why = p.reason || ''; return;
    }
    if (precision()) {
      if (p.t && p.t === lastFrame) return;
      if (p.t && now - p.t > 500) { trackingGap(); return; }
      if (ar.ok && (p.epoch !== ar.pose.epoch || now - ar.at > 650)) trackingGap();
      if (p.anchored === false) { trackingGap(); ar.why = 'NONE'; return; }
      lastFrame = p.t;
    }
    ar.at = now; ar.pose = p; ar.ok = true;
    if (calibration) calibration.samples.push(p);
    if (cur.a) {
      const a = foot(p), t = tilt(p) || 0;
      cur.a.push(a); cur.tilt = Math.max(cur.tilt, t);
      if (cur.frames) cur.frames.push({a, tilt:t, ms:now-cur.start, anchored:p.anchored});
    }
    if (cur.sights) cur.sights.push({eye:[p.x,p.y,p.z],hit:p.hit,ms:now-cur.start});
    if (cur.hit && p.hit) cur.hit.push(p.hit);
    if (match && Math.hypot(p.fx, p.fz) > 0.5) { match.add(Math.atan2(p.fx, -p.fz) / D2R); const n = match.north(); if (n != null && S && S.segs[seg]) S.segs[seg].north = Math.round(n * 10) / 10; }
  };
  const cur = { a: null, gps: null, b: null, hit: null }; let tickB = [];
  const foot = p => precision() && S.precision.calibration && p.dx != null
    ? HP.foot(p, S.precision.calibration.offset)
    : (p.uy == null ? [p.x, p.y - LENS, p.z] : [p.x - LENS * p.ux, p.y - LENS * p.uy, p.z - LENS * p.uz]); // the spot under the phone
  // Relative to the current AR session, so this cue never depends on magnetic north.
  const facing = p => Math.atan2(p.dx ?? p.fx, -(p.dz ?? p.fz)) / D2R;
  const tilt = p => (p && p.uy != null ? Math.acos(Math.max(-1, Math.min(1, p.uy))) / D2R : null);
  const camOn = () => mode !== 'gps', gpsOn = () => mode !== 'cam', gpsFresh = () => gps.fix && Date.now() - gps.at < 3500, camOk = () => ar.ok && Date.now() - ar.at < (precision() ? 550 : 1500);
  const WHY = { INSUFFICIENT_LIGHT: 'too dark', EXCESSIVE_MOTION: 'moving too fast', INSUFFICIENT_FEATURES: 'nothing to look at — aim at something with detail', CAMERA_UNAVAILABLE: 'camera busy', BAD_STATE: 'restarting', NONE: 'starting — move the phone slowly' };
  function startSensors() {
    lastFrame = lastGpsTime = 0; seg = null; sess = null; match = null; fresh = null; tickB = [];
    gps.fix = null; gps.state = 'starting'; ar.ok = false; ar.state = 'starting'; baro.h = null;
    if (!N) { demo(); return; }
    N.surveyMode(true); if (N.precisionMode) N.precisionMode(precision()); N.startSurvey(camOn(), gpsOn()); N.baroStart();
    $('#camwrap').hidden = !camOn(); placeCam();
  }
  function stopSensors() { wake(); firstSight = null; if (N) { N.gpsStop(); N.baroStop(); N.arCrosshair(false); if (camOn()) N.arStop(); N.surveyMode(false); } clearInterval(demoT); $('#camwrap').hidden = true; }
  $('#camwrap').onclick = () => {
    if (how === 'aim' || shot) return;
    $('#camwrap').classList.toggle('wide'); placeCam();
  };
  function placeCam() {
    const el = $('#camwrap'); el.classList.toggle('aim', how === 'aim'); if (how === 'aim') el.classList.remove('wide'); if (!N || !N.arPreview) return; N.arCrosshair(how === 'aim' && !document.body.classList.contains('shoot'));
    if (el.hidden || document.querySelector('.modal') || (document.body.classList.contains('d3') && !document.body.classList.contains('shoot'))) return N.arPreview(0, 0, 1, 1);
    const r = el.getBoundingClientRect(); N.arPreview(r.left, r.top, r.width, r.height);
  }

  /* ---------- observations ---------- */
  function gOf(f) { const [x, z] = M.ll2m(S, f.lat, f.lon); return [r3(x), r3(z), Math.max(1.5, Math.round(f.acc * 10) / 10)]; }
  function addObs(extra) {
    const o = Object.assign({ s: seg == null ? -1 : seg, t: Date.now() }, extra);
    if (camOn() && o.a === undefined && camOk()) o.a = foot(ar.pose).map(r3);
    if (precision()) o.hp = true;
    const newFix = !precision() || !gps.fix?.t || gps.fix.t !== lastGpsTime;
    if (o.g === undefined && newFix && gpsOn() && gpsFresh() && S.lat0 != null && gps.fix.acc <= 25) o.g = gOf(gps.fix);
    if (o.v === undefined && newFix && gpsOn() && gpsFresh() && gps.fix.msl != null && (gps.fix.mslAcc || gps.fix.vacc)) o.v = [r3(gps.fix.msl), Math.max(3, gps.fix.mslAcc || gps.fix.vacc)];
    if (precision() && (o.g || o.v)) lastGpsTime = gps.fix?.t || 0;
    if (precision() && o.a && !o.quality) o.baroSigma = .6;
    if (o.b === undefined && tickB.length && Date.now() - baro.at < 2000) o.b = r3(tickB.reduce((a, b) => a + b, 0) / tickB.length); tickB = [];
    if (!o.a) delete o.a; if (!o.g) delete o.g; if (lostCam && o.a) { o.gap = 1; lostCam = false; }
    if (!o.a && !o.g && o.b == null) return -1; S.obs.push(o); return S.obs.length - 1;
  }
  // UI work runs independently of sensor acquisition and sampling.
  let saveN=0, idleAt=Date.now(), dimmed=false, lastPanel=0;
  function wake(){
    idleAt=Date.now();
    if(dimmed){N?.dimSurvey?.(false);dimmed=false}
  }
  document.addEventListener('pointerdown',wake,true);
  document.addEventListener('keydown',wake,true);
  document.addEventListener('visibilitychange',wake);
  $('#saver').checked=!!prefs.dim;
  $('#saver').onchange=()=>{prefs.dim=$('#saver').checked; F.save('pointprefs',prefs)};
  function mapVisible(){return !document.hidden && !document.querySelector('.modal') && !shot && !d3()}
  function tick() {
    if(phase!=='on'||document.hidden)return;
    if(!busy && !calibration && !shot && prefs.dim && !dimmed && Date.now()-idleAt>45000){
      dimmed=true; N?.dimSurvey?.(true);
    }
    if (phase === 'on' && !busy && !calibration && !document.hidden) {
      if (precision() && ar.ok && !camOk()) trackingGap();
      const L = S.obs[S.obs.length - 1], p = camOk() ? foot(ar.pose) : null, n = S.obs.length, far = n > 2500 ? 4 : n > 1200 ? 2 : 0.25; // thin out on long surveys
      const moved = !L || !p || !L.a || L.s !== seg || Math.hypot(p[0] - L.a[0], p[2] - L.a[2], p[1] - L.a[1]) > far;
      if ((moved || Date.now() - L.t > (n > 1200 ? 15000 : 4000)) && addObs() >= 0) {
        solve();
        // A newly acquired GPS fix or compass heading can move all previous
        // points. Keep dimensions and contours in the same frame as the map.
        if (S.pts.length && mapVisible() && Date.now()-lastPanel>=(dimmed?15000:4500)) {
          lastPanel=Date.now(); refreshAll();
        }
        if (S.pts.length && ++saveN % 15 === 0) Srv.save();
      }
    }
    if(dimmed && mapVisible()){render();reqDraw()}
  }
  function solve() { sol = S && S.obs.length ? M.solve(S) : null; }

  /** Every measured point in map metres, with levels and coordinates. */
  function projected(lat, lon) {
    const origin = M.utm(S.lat0, S.lon0);
    return M.utm(lat, lon, origin.zone, origin.hemi);
  }
  function view() {
    if (!S) return [];
    const P = S.pts.map(p => {
      const q = Object.assign({}, p); if (p.k == null || !sol) { q.h = null; return q; }
      const o = sol.at(p.k); q.x = o.x; q.z = o.z; q.h = sol.hasH ? o.h : null;
      if (p.off) { const c = Math.cos(sol.th[p.k]), k = Math.sin(sol.th[p.k]); q.x += p.off[0] * c - p.off[2] * k; q.z += p.off[0] * k + p.off[2] * c; if (q.h != null) q.h += p.off[1]; }
      return q;
    });
    if (!S.gps && P.length) { const [x, z] = [P[0].x, P[0].z]; P.forEach(p => { p.x -= x; p.z -= z; }); view.shift = [x, z]; } else view.shift = [0, 0];
    const D = (S.datum && P.find(p => p.id === S.datum.id && p.h != null)) || P.filter(p => p.h != null).sort((a,b) => a.t - b.t)[0], at = S.datum && D && D.id === S.datum.id ? S.datum.v : 0, F0 = P[0];
    P.forEach(p => {
      p.level = p.h != null && D ? p.h - D.h + at : null; p.e = 1000 + p.x - (F0 ? F0.x : 0); p.no = 1000 - (p.z - (F0 ? F0.z : 0));
      if (S.lat0 != null) { [p.lat, p.lon] = M.m2ll(S, p.x, p.z); const u = projected(p.lat, p.lon); p.ue = u.e; p.uno = u.n; p.zone = u.zone + u.hemi; if (p.h != null && sol.msl) p.msl = p.h + sol.msl.off; }
    });
    view.datum = D; return P;
  }
  const kOf = p => (p.k == null ? null : p.k);
  const errOf = (a, b) => { const i = kOf(a), j = kOf(b); return i == null || j == null || !sol ? null : Math.hypot(sol.sigmaH(i, j), a.err || 0, b.err || 0); };
  const lvErr = (a, b) => { const i = kOf(a), j = kOf(b); return i == null || j == null || !sol || i === j ? null : Math.hypot(sol.sigmaV(i, j), a.err || 0, b.err || 0, 0.01); };
  const pm = v => (v == null ? '' : ' ±' + (v < 1 ? v.toFixed(2) : v.toFixed(1)) + ' m');
  const L0 = v => Sheet.lens(v)[0];
  function refresh(P) {
    P = P || view(); const Q = P.filter(p => p.level != null), B = P.filter(p => p.corner).map(p => [p.x, p.z]);
    contours = []; if (Q.length < 3) return P;
    const X = Q.map(p => [p.x, p.z, p.level]), span = Math.max(...X.map(p => p[2])) - Math.min(...X.map(p => p[2])); if (span < 0.02) return P;
    const T = M.tin(X), st = cstep || M.niceStep(span); contours = M.contours(X, T, st, B.length > 2 && !M.crosses(B) ? B : null).map(c => Object.assign(c, { label: c.h.toFixed(st < 0.1 ? 2 : st < 1 ? 2 : 1) })); contours.step = st; return P;
  }

  /* ---------- measuring ---------- */
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length, avg3 = A => [0, 1, 2].map(i => mean(A.map(p => p[i])));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || phase !== 'on') return;
    if (busy) cur.interrupted = true;
    if (precision() && ar.ok) trackingGap();
    if (S.pts.length) Srv.save();
    gps.fix = null;
    ar.ok = false;
    tickB = [];
  });
  async function sample(secs, aim, camera) {
    cur.requireCamera = camera;
    cur.interrupted = false; cur.tilt = 0;
    $('#work').querySelectorAll('button:not(#big),select').forEach(b => b.disabled = true);
    $('#back').disabled = true;
    cur.a = []; cur.gps = []; cur.b = []; cur.hit = aim ? [] : null;
    const t0 = cur.start = Date.now();
    cur.sights = precision() && aim ? [] : null;
    cur.frames = precision() && camera && !aim ? [] : null;

    while (!cur.interrupted && Date.now() - t0 < secs * 1000) { busy = cur.sights ? `Steady aim · ${Math.min(3,Math.max(1,1+Math.floor((Date.now()-t0-350)/900)))} of 3` : cur.frames ? `Hold still · ${Math.min(3,Math.max(1,1+Math.floor((Date.now()-t0-500)/1400)))} of 3` : `Hold still… ${Math.ceil(secs - (Date.now() - t0) / 1000)}`; render(); await wait(120); }
    const R = { sights:cur.sights, frames:cur.frames, interrupted: cur.interrupted, tilt: cur.tilt, a: cur.a, g: cur.gps, b: cur.b, hit: cur.hit || [] }; cur.requireCamera = false; cur.sights = cur.frames = cur.a = cur.gps = cur.b = cur.hit = null; return R;
  }
  /** Averages the phone's place while it is held still and stores it. Returns { k, off, err } or null (having said why). */
  async function reading(aim, recheck=false) {
    if (busy) return null; const cam = camOn() && camOk();
    if (mode === 'cam' && !cam) { say('Camera is not tracking: ' + (WHY[ar.why] || 'move the phone slowly') + '.', 3500); return null; }
    if (aim && !cam) { say('Aiming needs the camera to be tracking.', 3000); return null; }
    if (!cam && !(gpsFresh() && S.lat0 != null)) { say('Waiting for GPS…', 2500); return null; }
    if (precision() && !aim && cam && (tilt(ar.pose) == null || tilt(ar.pose) > 2)) {
      say('Centre the bubble. Keep the phone within 2° of upright.'); return null;
    }
    if (!aim && cam && tilt(ar.pose) > 15) { say('Stand the phone upright, with its bottom edge on the point.', 3500); return null; }
    if (!cam && mode === 'hp' && !confirm('Camera tracking is unavailable. Use a 15-second GPS reading instead? Position errors may be several metres.')) return null;
    try {
      const R = await sample(cam ? (aim ? (precision()?3.15:2) : precision() ? 4.8 : 4) : 15, aim, cam), e = { a: null };
      if (R.interrupted || phase !== 'on') { say('Measurement interrupted. Hold still and try again.'); return null; }
      if (!aim && cam && R.tilt > 15) { say('Keep the phone within 15° of upright throughout the reading.'); return null; }
      if (R.frames) {
        const hold = HP.station(R.frames);
        if (hold.error || !camOk()) { say(hold.error || 'Tracking stopped. Try again.',4000); return null; }
        e.a = hold.a.map(v => +v.toFixed(5)); e.quality = hold.quality;
        e.quality.heading = r3(facing(ar.pose));
        const pressure = HP.pressure(R.b);
        if (pressure) Object.assign(e,pressure);
        else e.b = null;
      } else if (cam) {
        if (R.a.length < 8 || !camOk()) { say('Camera lost its place. Try again.', 3000); return null; }
        e.a = avg3(R.a); const sd = Math.sqrt(mean(R.a.map(p => (p[0] - e.a[0]) ** 2 + (p[1] - e.a[1]) ** 2 + (p[2] - e.a[2]) ** 2)));
        if (!aim && sd > 0.025) { say('The phone moved while measuring. Hold it still and try again.', 3500); return null; } e.a = e.a.map(r3);
      }
      const G = R.g.filter(f => f.acc <= 25);
      if (!cam && (G.length < 4 || !gpsFresh() || gps.fix.acc > 25)) {
        say('Too few recent GPS fixes. Move into open sky and try again.', 3800); return null;
      }
      let fixes = G.length && S.lat0 != null ? G.map(gOf) : [];
      if (precision()) fixes = HP.gps(fixes);
      if (fixes.length && (cam || fixes.length >= 4)) {
        const w = fixes.map(f => 1 / f[2] ** 2), W = w.reduce((a,b) => a+b, 0);
        const [x,z] = [0,1].map(k => r3(fixes.reduce((sum,f,i) => sum + w[i]*f[k],0)/W));
        const scatter = Math.sqrt(mean(fixes.map(f => (x-f[0])**2 + (z-f[1])**2)));
        e.g = [x,z,Math.max(Math.sqrt(fixes.length / W), precision() ? scatter : 0)];
      } else if (!cam) { say('GPS is too rough here. Go into the open and try again.', 3500); return null; }
      else e.g = null;
      if (!R.frames && R.b.length) e.b = r3(mean(R.b));
      let off = null, err = 0;
      if (R.sights) {
        const shot=HP.sight(R.sights);
        if (shot.error) { say(shot.error,4200); return null; }
        const two=!recheck && $('#dual').checked;
        if(two && !firstSight){
          firstSight=shot; say('First view saved. Step sideways and aim at the same mark.'); return null;
        }
        const result=two ? HP.intersect(firstSight,shot) : shot;
        if(result.error){ say(result.error,4000); return null; }
        firstSight=null;
        off=result.hit.map((v,i)=>+(v-e.a[i]).toFixed(5));
        err=r3(Math.hypot(.01+.01*result.range,result.noise,result.miss||0));
        e.target=off;
        e.sight={views:two?2:1,frames:result.count,spread:result.spread,range:result.range,
          noise:result.noise,angle:result.angle,miss:result.miss};
        const pressure=HP.pressure(R.b);
        if(pressure) Object.assign(e,pressure); else e.b=null;
      } else if (aim) {
        if (R.hit.length < 5) { say('Could not see the surface. Move closer, or aim at something with texture.', 3500); return null; }
        const h = avg3(R.hit), sp = Math.sqrt(mean(R.hit.map(p => (p[0] - h[0]) ** 2 + (p[1] - h[1]) ** 2 + (p[2] - h[2]) ** 2))), d = Math.hypot(h[0] - e.a[0], h[1] - e.a[1], h[2] - e.a[2]);
        if (d > 10 || sp > 0.15) { say(d > 10 ? 'That is too far away. Walk closer.' : 'Aim wobbled too much. Hold steadier or move closer.', 3500); return null; }
        off = h.map((v, i) => r3(v - e.a[i])); err = Math.round(Math.hypot(0.01 * d + 0.01, sp) * 1000) / 1000;
      }
      const k = addObs(e); if (k < 0) { say('No reading. Try again.'); return null; }
      solve();
      return { k, off, err, sensors: [cam && "Camera", e.g && "GPS", e.b != null && "Pressure"].filter(Boolean), fixes: fixes.length };
    } finally {
      busy = null;
      $('#work').querySelectorAll('button,select').forEach(b => b.disabled = false);
      $('#back').disabled = false; refreshAll();
    }
  }
  const nextName = () => { let i = 1; while (S.pts.some(p => p.n === 'P' + i)) i++; return 'P' + i; };
  function recordHold(p,k) {
    if (!precision() || !S.obs[k]?.quality || !S.obs[k]?.a) return;
    S.precision.holds.push({id:p.id,k});
    if (N?.pinMark) N.pinMark(sess,p.n,...S.obs[k].a);
  }
  function pushPoint(p) { p.id = 'q' + Date.now().toString(36) + S.pts.length; p.n = nextName(); p.corner = kind === 'corner'; p.t = Date.now(); S.pts.push(p); recordHold(p,p.k); Srv.save(); refreshAll(); if (navigator.vibrate) navigator.vibrate(60); }
  $('#big').onclick = async () => {
    if (busy || calibration) return; if (fresh!=null && precision() && how==='aim' && camOk() && S.pts.some(p=>p.src==='aim')) {openCheck(true);return;}
    if (fresh != null && S.pts.some(p => p.k != null) && camOn() && (mode === 'cam' || (precision() && camOk() && S.pts.some(p => p.src === 'touch')) || !gpsFresh() || gps.fix.acc > 25)) {
      if (S.pts.some(p => p.src === 'touch')) { openCheck(true); return; }
      say('No ground reference for this session. Start a new survey or wait for GPS.'); return;
    }
    const aim = how === 'aim', q = await reading(aim); render(); if (!q) return;
    const p = { k: q.k, src: aim ? 'aim' : 'touch', sensors: q.sensors, fixes: q.fixes }; if (q.off) { p.off = q.off; p.err = q.err; } pushPoint(p);
    const V = view(), a = V[V.length - 2], b = V[V.length - 1]; const warning=precision() && HP.review(S,a,b); if(warning){say(b.n+' saved · '+warning,5000);return} say(a ? `${b.n} saved · ${L0(Math.hypot(a.x - b.x, a.z - b.z))} from ${a.n}` : `${b.n} saved`, 3200);
  };
  /** Measure a known point again: shows how far off the survey is, and spreads that error over the path. */
  async function revisit(p, repeat = false) {
    if (!p || busy) return;
    if (repeat && (fresh != null || !camOk())) { say('Restore camera tracking and use Check error first.'); return; }
    const aiming=p.src==='aim';
    firstSight=null;
    const q = await reading(aiming,true);
    if (!q) return;
    const target = shot => {
      const a=sol.at(shot.k),t=sol.th[shot.k], [x,y,z]=shot.off||[0,0,0];
      return {x:a.x+x*Math.cos(t)-z*Math.sin(t),z:a.z+x*Math.sin(t)+z*Math.cos(t),h:a.h+y};
    };
    const A=target(p),B=target(q),linked=fresh!=null;
    const dx = Math.hypot(A.x - B.x, A.z - B.z), dh = sol.hasH ? B.h - A.h : null;
    // Bound the drift allowance by the latest visit, even after many passes.
    const holds = S.precision?.holds || [];
    const previous = holds.findLast(h=>h.id===p.id);
    let len = 0;
    for (let i=(previous?.k ?? p.k)+1; i<=q.k; i++) if (sol.steps[i]) len += sol.steps[i].d;
    const leg = precision() && HP.leg(S, holds.at(-1), {id:p.id,k:q.k});
    const reject = message => {
      // This hold was provisional. Do not let it influence the adjusted values.
      if (q.k === S.obs.length-1) {
        if (S.obs.pop().gap) lostCam = true;
        solve(); refreshAll();
      }
      say(message,4000);
    };
    if (repeat && !leg) { reject('Tracking was interrupted. Use Check error to find your place again.'); return; }
    if (precision() && !linked && S.obs[q.k].a && S.obs[p.k].a &&
        Math.hypot(dx,dh || 0) > Math.max(.25,.035*len)) {
      reject(`Too far from ${p.n} to combine this reading. Check the mark and try again.`); return;
    }
    if (precision() && !S.obs[q.k].a && S.obs[p.k].a) {
      reject('Use a tracked camera reading to revisit a camera point.'); return;
    }
    if(aiming) {
      if(linked && dx>Math.max(12,3*(S.obs[q.k].g?.[2]||5)) && !confirm('Large GPS discrepancy. Is the cross on the original '+p.n+' mark?')){
        reject('Recheck cancelled.');return;
      }
      S.obs[p.k].target=p.off;
    }
    S.links.push([q.k,p.k]);
    if (!linked) S.checks.push({id:p.id,n:p.n,dx:r3(dx),dh:dh == null ? null : r3(dh),len:Math.round(len),t:Date.now()});
    recordHold(p,q.k);
    fresh = null;
    solve(); Srv.save(); refreshAll();
    const stats = leg && HP.compare(S,leg.from,leg.to);
    if (stats) {
      say(`${stats.n} passes · Distance spread ${cm(stats.lengthRange)} · Rise spread ${cm(stats.riseRange)}`,5000);
    } else if (linked) say(`Position restored at ${p.n}.`);
    else say(`Before adjustment at ${p.n} · ${cm(dx)} sideways${dh == null ? '' : ' · ' + cm(dh) + ' vertical'}`,5000);
  }
  $('#again').onclick = () => revisit(S.pts.find(p => p.id === $('#again').dataset.target),true);

  function openCheck(must) {
    firstSight=null;
    const aim=precision() && how==='aim';
    const V = view().filter(p => p.k != null && (aim ? p.src==='aim' : p.src!=='aim'));
    if (!V.length) { say(aim?'Switch to Touch ground to check a ground point.':'Switch to Aim camera to check an aimed point.', 3000); return; }
    modal(`<div class="cardh"><b>${must ? 'Find your place again' : 'Check error'}</b><button class="btn" data-x>Close</button></div>
      <div class="note">${must ? 'The camera restarted, so it does not know where the old points are. ' : ''}${aim?'Centre the cross on a previously aimed mark. Tap its name and hold for 3 seconds.':'Go back to a ground point, stand the phone on it the same way, then tap its name.'} The app estimates the difference before adjusting the survey to match that point.</div>
      <div class="cks">${V.map(p => `<button class="btn" data-p="${p.id}">${esc(p.n)} ${esc(p.note || '')}</button>`).join('')}</div>`, async (e, close) => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      close(); await revisit(S.pts.find(q => q.id === b.dataset.p));
    });
  }

  /* ---------- map ---------- */
  const cv = $('#map'), g = cv.getContext('2d'), vw = { cx: 0, cz: 0, s: 20, rot: 0, follow: true }; let CW = 0, CH = 0, dpr = 1, queued = false;
  const sheetH = () => $('#sheet').offsetHeight, midY = () => (54 + CH - sheetH()) / 2;
  const toS0 = (x, z) => [(x - vw.cx) * vw.s + CW / 2, (z - vw.cz) * vw.s + midY()];
  const toS = (x, z) => { const a = -vw.rot * D2R, c = Math.cos(a), n = Math.sin(a), X = (x - vw.cx) * vw.s, Y = (z - vw.cz) * vw.s; return [X * c - Y * n + CW / 2, X * n + Y * c + midY()]; };
  const toM = (X, Y) => { const a = vw.rot * D2R, c = Math.cos(a), n = Math.sin(a), x = (X - CW / 2) / vw.s, z = (Y - midY()) / vw.s; return [x * c - z * n + vw.cx, x * n + z * c + vw.cz]; };
  const reqDraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };
  const geo = () => ({ ll2m: (a, b) => M.ll2m(S, a, b), m2ll: (x, z) => M.m2ll(S, x, z) });
  Tiles.changed = () => { reqDraw(); };
  function resize() { dpr = devicePixelRatio || 1; CW = innerWidth; CH = innerHeight; cv.width = CW * dpr; cv.height = CH * dpr; if (map3) map3.resize(); draw(); placeCam(); }
  addEventListener('resize', resize); new ResizeObserver(() => { reqDraw(); if (map3) map3.resize(); }).observe($('#sheet'));
  /** Where you are now, in the same metres as the points. */
  function me() {
    if (!sol || phase !== 'on' || !S.obs.length) return null; const i = S.obs.length - 1, o = S.obs[i], p = sol.at(i), sh = view.shift || [0, 0]; let x = p.x, z = p.z, h = p.h, f = null;
    if (camOk() && o.a && o.s === seg) { const q = foot(ar.pose), c = Math.cos(sol.th[i]), k = Math.sin(sol.th[i]), dx = q[0] - o.a[0], dz = q[2] - o.a[2]; x += dx * c - dz * k; z += dx * k + dz * c; h += q[1] - o.a[1]; f = Math.atan2(ar.pose.fx, -ar.pose.fz) / D2R + sol.th[i] / D2R; }
    else if (Compass.live()) f = Compass.heading; return { x: x - sh[0], z: z - sh[1], h, f };
  }
  function halo(t, x, y, c, s) { g.font = `700 ${s || 13}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(t, x, y); g.fillStyle = c || '#1f2226'; g.fillText(t, x, y); }
  let cachedPoints=null;
  function livePoints() {
    if(!cachedPoints || cachedPoints.sol!==sol || cachedPoints.s!==S){
      cachedPoints={sol,s:S,points:view()};
    }
    return cachedPoints.points;
  }
  function lastVisited(points) {
    const last = points.at(-1), recent = S.precision?.holds.at(-1);
    return recent && recent.k > (last?.k ?? Infinity) ? points.find(p=>p.id===recent.id) : last;
  }
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#eceae4'; g.fillRect(0, 0, CW, CH); if (!S) return;
    const P = livePoints(), u = me(); if (vw.follow && u) { vw.cx = u.x; vw.cz = u.z; }
    const c = [[0, 0], [CW, 0], [0, CH], [CW, CH]].map(q => toM(q[0], q[1])), x0 = Math.min(...c.map(q => q[0])), x1 = Math.max(...c.map(q => q[0])), z0 = Math.min(...c.map(q => q[1])), z1 = Math.max(...c.map(q => q[1]));
    if (S.lat0 != null) { g.save(); g.translate(CW / 2, midY()); g.rotate(-vw.rot * D2R); g.translate(-CW / 2, -midY()); Tiles.draw(g, geo(), S.lat0, prefs.base, x0, z0, x1, z1, vw.s, toS0, dpr >= 2 ? 2 : 1); g.restore(); }
    else { const st = [0.5, 1, 2, 5, 10, 25, 50, 100].find(v => v * vw.s > 34) || 250; g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 1; g.beginPath(); for (let x = Math.floor(x0 / st) * st; x < x1; x += st) { g.moveTo(...toS(x, z0)); g.lineTo(...toS(x, z1)); } for (let z = Math.floor(z0 / st) * st; z < z1; z += st) { g.moveTo(...toS(x0, z)); g.lineTo(...toS(x1, z)); } g.stroke(); }
    const B = P.filter(p => p.corner).map(p => ({ p, s: toS(p.x, p.z) }));
    if (B.length > 2) { g.beginPath(); B.forEach((q, i) => (i ? g.lineTo(...q.s) : g.moveTo(...q.s))); g.closePath(); g.fillStyle = 'rgba(43,108,255,.16)'; g.fill(); }
    contours.forEach(k => { g.beginPath(); k.segs.forEach(([a, b]) => { g.moveTo(...toS(a[0], a[1])); g.lineTo(...toS(b[0], b[1])); }); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.7)'; g.stroke(); g.lineWidth = 1.6; g.strokeStyle = '#b4541a'; g.stroke(); });
    const labels = P.map(p => toS(p.x, p.z));
    B.forEach(({s}, i) => {
      const t = B[(i + 1) % B.length].s;
      labels.push([(s[0] + t[0]) / 2, (s[1] + t[1]) / 2]);
    });
    contours.forEach(k => {
      const pos = M.contourLabel(k, toS, labels, 32);
      if (pos) { labels.push(pos); halo(k.label, ...pos, '#8a3a0a', 11); }
    });
    const line = (a, b, dash) => { g.setLineDash(dash || []); [['#fff', 5], ['#1553e0', 2.5]].forEach(([k, w]) => { g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineWidth = w; g.strokeStyle = k; g.stroke(); }); g.setLineDash([]); };
    const n = B.length; for (let i = 0; i < (n > 2 ? n : n - 1); i++) { const a = B[i], b = B[(i + 1) % n]; line(a.s, b.s, i === n - 1 && phase === 'on' ? [7, 6] : null); }
    for (let i = 0; i < (n > 2 ? n : n - 1); i++) { const a = B[i], b = B[(i + 1) % n]; if (Math.hypot(a.s[0] - b.s[0], a.s[1] - b.s[1]) > 44) halo(L0(Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z)), (a.s[0] + b.s[0]) / 2, (a.s[1] + b.s[1]) / 2, '#0b2f86'); }
    if (u) {
      const s = toS(u.x, u.z), L = lastVisited(P); if (L) { const q = toS(L.x, L.z); g.beginPath(); g.moveTo(...q); g.lineTo(...s); g.setLineDash([3, 5]); g.lineWidth = 2; g.strokeStyle = '#e07a00'; g.stroke(); g.setLineDash([]); }
      if (u.f != null) { const a = (u.f - vw.rot - 90) * D2R; g.fillStyle = 'rgba(43,108,255,.35)'; g.beginPath(); g.moveTo(...s); g.arc(s[0], s[1], 32, a - .5, a + .5); g.closePath(); g.fill(); }
      g.beginPath(); g.arc(s[0], s[1], 7, 0, 7); g.fillStyle = '#2b6cff'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
    }
    P.forEach(p => { const s = toS(p.x, p.z); g.beginPath(); g.arc(s[0], s[1], 8, 0, 7); g.fillStyle = p.corner ? '#1553e0' : '#e07a00'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke(); halo(p.n, s[0], s[1] - 19); if (p.level != null) halo(p.level.toFixed(2), s[0], s[1] + 19, '#8a3a0a', 11); });
    const A = $('#attr'); A.hidden = S.lat0 == null || document.body.classList.contains('d3'); if (A.dataset.b !== prefs.base) { A.dataset.b = prefs.base; A.innerHTML = Tiles.BASES[prefs.base].attr; } A.style.bottom = sheetH() + 4 + 'px';
  }
  function fit() {
    const P = view(), u = me(); if (u && P.length < 2) P.push(u); if (!P.length) return; const xs = P.map(p => p.x), zs = P.map(p => p.z), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs), pad = Math.max(1, 0.12 * Math.max(w, h));
    vw.rot = 0; vw.cx = (Math.max(...xs) + Math.min(...xs)) / 2; vw.cz = (Math.max(...zs) + Math.min(...zs)) / 2; vw.s = Math.min(200, (CW - 60) / (w + 2 * pad), (CH - sheetH() - 110) / (h + 2 * pad)); vw.follow = false; draw();
  }
  const ptr = new Map(); let ge = null;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); ge = { m: 0, t: Date.now(), n: ptr.size }; });
  cv.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) return; const q = [e.clientX, e.clientY]; ge.m += Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (ptr.size === 1) { const a = toM(...p), b = toM(...q); vw.cx += a[0] - b[0]; vw.cz += a[1] - b[1]; }
    else { const o = [...ptr.entries()].find(([k]) => k !== e.pointerId)[1], d0 = Math.hypot(p[0] - o[0], p[1] - o[1]), d1 = Math.hypot(q[0] - o[0], q[1] - o[1]); if (d0 > 10) zoom((q[0] + o[0]) / 2, (q[1] + o[1]) / 2, d1 / d0); }
    if (ge.m > 8) vw.follow = false; ptr.set(e.pointerId, q); reqDraw();
  });
  const up = e => { const p = ptr.get(e.pointerId); ptr.delete(e.pointerId); if (p && ge && ge.n === 1 && ge.m < 8 && Date.now() - ge.t < 500 && e.type === 'pointerup') tap(p[0], p[1]); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); zoom(e.clientX, e.clientY, Math.exp(-e.deltaY / 300)); reqDraw(); }, { passive: false });
  function zoom(X, Y, k) { const a = toM(X, Y); vw.s = Math.max(0.05, Math.min(600, vw.s * k)); const b = toM(X, Y); vw.cx += a[0] - b[0]; vw.cz += a[1] - b[1]; }
  function tap(X, Y) {
    if (!S || busy) return; const P = view(); let b = null, bd = 26; P.forEach(p => { const s = toS(p.x, p.z), d = Math.hypot(s[0] - X, s[1] - Y); if (d < bd) { bd = d; b = p; } });
    if (b) return openPoint(b.id); if (phase !== 'on' || how !== 'map') return; if (S.lat0 == null) { say(S.gps ? 'Waiting for GPS to place the map.' : 'Tapping the map needs a GPS survey.', 3000); return; }
    const [x, z] = toM(X, Y); pushPoint({ src: 'map', x: r3(x), z: r3(z) }); say(`${S.pts[S.pts.length - 1].n} placed on the map (no level)`, 2500);
  }

  /* ---------- 3D ground ---------- */
  const RAMP = [[46, 110, 78], [122, 170, 88], [226, 208, 128], [188, 132, 78], [240, 236, 228]];
  function build3() {
    const THREE = window.THREE, P = view().filter(p => p.level != null); if (P.length < 3) { say('The 3D ground needs at least 3 points with levels.', 3500); return false; }
    if (!map3) {
      const canvas = $('#three'), r = new THREE.WebGLRenderer({ canvas, antialias: true }); r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); r.outputEncoding = THREE.sRGBEncoding;
      const sc = new THREE.Scene(); sc.background = new THREE.Color(0xf3f1ec); const cam = new THREE.PerspectiveCamera(45, 1, 0.05, 1e5), orbit = new THREE.OrbitControls(cam, canvas); orbit.maxPolarAngle = Math.PI * 0.49;
      sc.add(new THREE.HemisphereLight(0xffffff, 0x777766, 0.8)); const sun = new THREE.DirectionalLight(0xffffff, 0.7); sun.position.set(-1, 1.4, -0.8); sc.add(sun); const G = new THREE.Group(); sc.add(G);
      map3 = { G, cam, orbit, on: false, resize() { r.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight / 2 - midY(), innerWidth, innerHeight); cam.updateProjectionMatrix(); }, loop() { if (!map3.on) return; orbit.update(); r.render(sc, cam); requestAnimationFrame(map3.loop); } };
      canvas.addEventListener('pointerdown', e => { map3.drag = e.clientX; }); canvas.addEventListener('pointermove', e => { if (map3.drag != null && Math.abs(e.clientX - map3.drag) > 24) { map3.drag = null; dial.stop('Compass off — you turned the view by hand'); } });
    }
    const G = map3.G; while (G.children.length) { const o = G.children.pop(); Compass.dispose(o); }
    const X = P.map(p => [p.x, p.z, p.level]), xs = X.map(p => p[0]), zs = X.map(p => p[1]), hs = X.map(p => p[2]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, lo = Math.min(...hs), rise = Math.max(...hs) - lo, span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 0.5);
    const want = rise > 0.01 ? 0.16 * span / rise : 1, ex = want <= 1 ? 1 : [1, 2, 5, 10, 20, 50, 100].filter(v => v <= want).pop(); map3.ex = ex; const y = h => (h - lo) * ex + span * 0.03, B = view().filter(p => p.corner).map(p => [p.x, p.z]), T = M.tin(X);
    const lin = c => Math.pow(c / 255, 2.2), colr = h => { const t = rise > 0.01 ? (h - lo) / rise * 4 : 1, i = Math.min(3, Math.floor(t)), f = t - i; return RAMP[i].map((c, k) => lin(c + (RAMP[i + 1][k] - c) * f)); };
    // cut each triangle finer so the colours follow the height, and drop what lies outside the boundary
    const pos = [], col = [], use = B.length > 2 && !M.crosses(B), n = 12;
    T.forEach(t => { const [a, b, c] = t.map(i => X[i]), at = (i, j) => { const u = i / n, v = j / n; return [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * u + (c[k] - a[k]) * v); };
      for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) [[at(i, j), at(i + 1, j), at(i, j + 1)], ...(i + j < n - 1 ? [[at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]] : [])].forEach(f => { const m = [mean(f.map(p => p[0])), mean(f.map(p => p[1]))]; if (use && !M.inPoly(B, m[0], m[1])) return; f.forEach(p => { pos.push(p[0] - cx, y(p[2]), p[1] - cz); col.push(...colr(p[2])); }); }); });
    const ge3 = new THREE.BufferGeometry(); ge3.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge3.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); ge3.computeVertexNormals();
    G.add(new THREE.Mesh(ge3, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })));
    const lines = (seg, color) => { if (!seg.length) return; const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)); G.add(new THREE.LineSegments(q, new THREE.LineBasicMaterial({ color }))); }, lift = span * 0.002;
    const cs = []; contours.forEach(k => k.segs.forEach(([a, b]) => cs.push(a[0] - cx, y(k.h) + lift, a[1] - cz, b[0] - cx, y(k.h) + lift, b[1] - cz))); lines(cs, 0x5a2a08);
    const lab = (t, p, s, color) => { const c = document.createElement('canvas'); c.width = 320; c.height = 80; const k = c.getContext('2d'); k.font = '700 44px sans-serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.lineWidth = 12; k.lineJoin = 'round'; k.strokeStyle = '#fff'; k.strokeText(t, 160, 42); k.fillStyle = color; k.fillText(t, 160, 42); const x = new THREE.CanvasTexture(c); x.encoding = THREE.sRGBEncoding; const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: x, depthTest: false, toneMapped: false })); o.scale.set(s, s / 4, 1); o.position.set(...p); o.renderOrder = 9; G.add(o); };
    const posts = []; P.forEach(p => { const a = [p.x - cx, y(p.level), p.z - cz]; posts.push(...a, a[0], a[1] + span * .05, a[2]); lab(`${p.n}  ${p.level.toFixed(2)}`, [a[0], a[1] + span * .075, a[2]], span * .3, '#1f2226'); }); lines(posts, 0x1553e0);
    if (topNorth() != null) { const r = Compass.ring(THREE, span * 0.78, topNorth()); G.add(r); }
    const tan = Math.tan(22.5 * D2R), d = Math.max(span * 1.75 / (2 * tan * innerWidth / innerHeight), span * 1.5 / (2 * tan * Math.max(.3, (innerHeight - sheetH() - 60) / innerHeight))); map3.cam.near = span / 100; map3.cam.far = span * 60;
    map3.orbit.target.set(0, span * .05, 0); map3.cam.position.set(-0.1 * d, 0.62 * d, 0.78 * d); map3.resize(); map3.orbit.update(); return true;
  }
  function setView(v) {
    const on = v === 'd3'; if (on && !build3()) return setView('map');
    document.querySelectorAll('#viewseg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === v)); document.body.classList.toggle('d3', on); if (map3 && map3.on !== on) { map3.on = on; if (on) map3.loop(); }
    if (on) say(map3.ex > 1 ? `Heights are drawn ${map3.ex} times taller so you can see them.` : 'Heights are true to scale.', 4000); placeCam(); draw();
  }
  document.querySelectorAll('#viewseg button').forEach(b => b.onclick = () => setView(b.dataset.view));
  const topNorth = () => (S && (S.lat0 != null || (sol && sol.northKnown)) ? 0 : null), d3 = () => document.body.classList.contains('d3');
  const dial = Compass.dial({
    say, rest: true, bearing: () => (topNorth() == null ? null : Compass.norm(d3() ? Compass.orbitHeading(map3.orbit) : vw.rot)),
    turnTo: b => { if (d3()) Compass.orbitTurn(map3.cam, map3.orbit, b); else { vw.rot = b; reqDraw(); } }, unknown: () => say('Finding north — walk a few steps with the camera on.', 3000)
  });

  /* ---------- panel ---------- */
  function modal(html, on) {
    const el = document.createElement('div'); el.className = 'modal'; el.innerHTML = `<div class="card">${html}</div>`; document.body.appendChild(el); const close = () => { el.remove(); placeCam(); };
    el.addEventListener('click', e => { if (e.target === el || e.target.closest('[data-x]')) return close(); if (on) on(e, close, el); }); placeCam(); return el;
  }
  const cm = value => (value * 100).toFixed(1) + ' cm';
  const mm = value => (value * 1000).toFixed(1) + ' mm';

  $('#calibrate').onclick = () => {
    if (!precision() || S.pts.length || busy) return;
    const previous = S.precision.calibration;
    const el = modal(`<div class="cardh"><b>Camera calibration</b><button class="btn" data-x>Close</button></div>
      <div class="note">This estimates the camera’s offset from the centre of the bottom edge. Keep that centre on one fixed spot, with the camera facing a detailed scene.</div>
      <div class="metric" id="cal-instruction">First turn left and right. Then lean the top of the phone forward and back. Keep the base in place.</div>
      <progress id="cal-progress" value="0" max="10" hidden></progress>
      <div id="cal-values" class="note">${previous ? 'Saved fit residual · ' + mm(previous.residual) : 'Using a 127 mm default offset.'} Calibration cannot establish absolute scale.</div>
      <button class="btn primary" id="cal-action">Start 10-second calibration</button>
      ${previous ? '<button class="btn" id="cal-default">Use default offset</button>' : ''}`,async (e, close, card) => {
      const instruction = card.querySelector('#cal-instruction'), button = card.querySelector('#cal-action');
      const bar = card.querySelector('#cal-progress'), details = card.querySelector('#cal-values');
      if (e.target.id === 'cal-default') {
        F.remove('ground_calibration_v1'); S.precision.calibration = null;
        S.obs = []; sol = null; tickB = []; close(); render(); return;
      }
      if (e.target !== button || calibration) return;
      if (!camOk()) { instruction.textContent = 'Move the phone slowly until tracking starts. Then try again.'; return; }
      const trial = calibration = {samples:[],broken:false}, start = Date.now();
      button.disabled = true; bar.hidden = false;
      if (card.querySelector('#cal-default')) card.querySelector('#cal-default').disabled = true;
      while (card.isConnected && !trial.broken && Date.now()-start < 10000) {
        const t = (Date.now()-start)/1000;
        bar.value = t;
        instruction.textContent = t < 5 ? 'Turn 40° left, then right and back to centre. Keep the phone upright.' :
          'Lean 25° forward, then back towards you. Pivot on the bottom edge.';
        details.textContent = `${Math.ceil(10-t)} seconds left · ${trial.samples.length} frames`;
        await wait(100);
      }
      calibration = null;
      if (!el.isConnected) return;
      const result = trial.broken || !camOk() ? {error:'Tracking was interrupted. Face a textured scene and repeat.'} : HP.calibrate(trial.samples);
      bar.hidden = true;
      button.disabled = false;
      if (card.querySelector('#cal-default')) card.querySelector('#cal-default').disabled = false;
      if (result.error) {
        button.textContent = 'Try calibration again';
        instruction.textContent = result.error;
        details.textContent = 'No change to the current offset.'; return;
      }
      S.precision.calibration = result;
      const saved = F.save('ground_calibration_v1',result);
      S.obs = []; sol = null; tickB = []; lostCam = true;
      close(); render();
      say(`Offset calibrated · ${mm(result.residual)} fit residual. ${saved ? 'Saved for future surveys.' : 'This survey only.'}`,5000);
    });
  };

  function showPrecision() {
    const panel = $('#precision'), active = precision() && phase === 'on' && how === 'touch';
    panel.hidden = !active;
    const holds = S.precision?.holds || [], a = holds.at(-2), b = holds.at(-1);
    const from = a && S.pts.find(p=>p.id === a.id), to = b && S.pts.find(p=>p.id === b.id);
    const canRepeat = active && from && to && !busy && fresh == null && HP.leg(S,a,b);
    $('#repeat').hidden = !canRepeat;
    if (canRepeat) {
      $('#again').dataset.target = from.id;
      $('#again').textContent = `Repeat ${to.n} → ${from.n}`;
      $('#repeat-guide').textContent = `Walk back to ${from.n}, place the phone on the original mark, then tap Repeat.`;
    }
    if (!active) return;
    const p = ar.pose, t = camOk() ? tilt(p) : null;
    const good = t != null && t <= 2;
    $('#calibrate').hidden = !!S.pts.length;
    $('#bubble').classList.toggle('good',good);
    const bubble = $('#bubble i');
    bubble.hidden = t == null;
    if (t != null) {
      // Top edge lean in the handset's right/forward axes.
      const x = p.ux*(p.dz || 0) - p.uz*(p.dx || 0), y = p.dy || 0;
      const k = Math.min(145,12/(Math.hypot(x,y)||1));
      bubble.style.transform = `translate(${x*k}px,${-y*k}px)`;
    }
    $('#ready').textContent = t == null ? 'Waiting for tracking' :
      (good ? 'Upright' : 'Centre the bubble') + ' · ' + t.toFixed(1) + '°';
    const quality = b && S.obs[b.k].quality;
    $('#station').textContent = quality && to ? `${to.n} · ${mm(quality.spread)} hold spread` :
      S.precision.calibration ? 'Calibrated · ' + mm(S.precision.calibration.residual) + ' fit residual' : 'Default camera offset';
    if (good && !busy && fresh == null && holds.length) {
      const start = holds.find(h => S.obs[h.k].s === seg && S.obs[h.k].quality?.heading != null);
      if (start) {
        const turn = Compass.diff(S.obs[start.k].quality.heading,facing(p));
        const mark = S.pts.find(q=>q.id===start.id);
        if (mark && Math.abs(turn)>5)
          $('#station').textContent = `Turn ${Math.round(Math.abs(turn))}° ${turn>0?'right':'left'} to match ${mark.n}’s direction`;
      }
    }
    $('#sample-bars').hidden = !cur.frames;
    if (cur.frames) $('#sample-bars').querySelectorAll('i').forEach((bar,i) => {
      bar.style.setProperty('--progress',Math.min(100,Math.max(0,(Date.now()-cur.start-500-1400*i)/14)) + '%');
    });
  }

  function chips() {
    const dot = c => `<i style="background:${c}"></i>`, G = '#1a9850', Y = '#e0a800', R = '#d7301f', o = [];
    if (phase !== 'on') return '';
    if (gpsOn()) { const f = gpsFresh() ? gps.fix : null; o.push(!f ? dot(R) + 'GPS searching' : dot(f.acc <= 5 ? G : f.acc <= 12 ? Y : R) + `GPS ±${Math.round(f.acc)} m · ${f.sats} sats${f.l5 ? ` · ${f.l5} L5` : ''}`); }
    if (camOn()) o.push(camOk() ? dot(G) + 'Camera tracking' : dot(R) + 'Camera ' + (ar.state === 'error' ? 'problem' : WHY[ar.why] || 'starting'));
    o.push(baro.none ? dot(R) + 'No barometer' : baro.h != null && Date.now() - baro.at < 2000 ? dot(G) + 'Air pressure' : dot(Y) + 'Air pressure…');
    if (precision() && camOk() && ar.pose.anchored) {
      o.push(dot(G) + 'AR reference');
      if (ar.pose.features >= 0 && ar.pose.features < 12) o.push(dot(Y) + 'Low detail');
    }
    if (!precision() && camOk() && how === 'touch') { const t = tilt(ar.pose); if (t != null) o.push(dot(t < 4 ? G : t < 12 ? Y : R) + `Tilt ${t.toFixed(0)}°`); }
    return o.map(t => `<span>${t}</span>`).join('');
  }
  $('#dual').onchange=()=>render();
  $('#restart-aim').onclick=e=>{e.preventDefault();firstSight=null;render()};
  let lastLive = '', cachedStatus=null,statusTime=0;
  function render() {
    if (phase === 'setup' || !S) return;
    showPrecision();
    const aimOn=precision() && phase==='on' && how==='aim';
    $('#aim-panel').hidden=!aimOn;
    if(aimOn){
      const p=ar.pose, hit=camOk() && p.hit;
      const range=hit && Math.hypot(hit[0]-p.x,hit[1]-p.y,hit[2]-p.z);
      $('#dual').disabled=!!busy || !!firstSight;
      $('#restart-aim').hidden=!firstSight;
      const message=firstSight?'Step sideways about 0.5–1 m. Aim at the same detail again.':
        !hit?'Move slowly to find a surface with visible detail.':
        `Target ${range.toFixed(2)} m away · ${range>2?'Move closer if possible.':'Hold the cross steady for 3 seconds.'}`;
      if($('#aim-help').textContent!==message)$('#aim-help').textContent=message;
    }
    const h = chips(); if (chips.last !== h) { chips.last = h; $('#chips').innerHTML = h; } $('#chips').hidden = !h;
    if(N?.status && Date.now()-statusTime>4000){cachedStatus=JSON.parse(N.status());statusTime=Date.now()}
    const st = cachedStatus, w = [];
    if (phase === 'on') {
      if (gpsOn() && st && !st.location) w.push('GPS needs precise Location permission. <button class="btn" data-act="perm">Allow</button>'); else if (gpsOn() && (gps.state === 'off' && N)) w.push('Location is off. <button class="btn" data-act="loc">Turn on</button>');
      if (gpsOn() && gps.state === 'error' && st?.location) w.push('GPS is unavailable. <button class="btn" data-act="perm">Retry</button>');
      if (ar.state === 'error') w.push(esc(ar.msg) + ' <button class="btn" data-act="perm">Retry</button>'); if (fresh != null && S.pts.some(p=>p.src === 'touch' || (precision() && p.src==='aim'))) {
        const aim=precision() && how==='aim' && S.pts.some(p=>p.src==='aim');
        w.push(`Tracking interrupted. ${aim?'Aim at a known mark.':S.pts.some(p=>p.src==='touch')?'Stand on a known ground mark.':'Switch to Aim camera to restore a mark.'} <button class="btn" data-act="link">Choose point</button>${precision() && gpsFresh() && gps.fix.acc<=25 ? ' <button class="btn" data-act="coarse">Use GPS bridge</button>':''}`);
      }
    }
    const wh = w.join('<br>'); if (render.w !== wh) { render.w = wh; $('#warn').innerHTML = wh; $('#warn').hidden = !wh; }
    if (phase !== 'on') return;
    const L = lastVisited(livePoints());
    const u = me(); let t;
    if (how === 'map') t = 'Tap the map<small>Map taps are estimates with no measured level.</small>';
    else {
      let q = u; if (how === 'aim' && u && camOk() && ar.pose.hit && sol) { const i = S.obs.length - 1, f = foot(ar.pose), c = Math.cos(sol.th[i]), k = Math.sin(sol.th[i]), H = ar.pose.hit, a = [H[0] - f[0], H[1] - f[1], H[2] - f[2]]; q = { x: u.x + a[0] * c - a[2] * k, z: u.z + a[0] * k + a[2] * c, h: u.h + a[1] }; }
      const d = L && q ? Math.hypot(q.x - L.x, q.z - L.z) : null, dh = d != null && L.h != null && q.h != null ? q.h - L.h : null;
      t = (d == null ? (how === 'aim' ? 'Aim the cross at the point' : 'Stand the phone on the first point') : `${L0(d)} from ${esc(L.n)}${dh != null ? ` · ${Math.abs(dh).toFixed(2)} m ${dh < 0 ? 'down' : 'up'}` : ''}`)
        + `<small>${how === 'aim' ? (precision()?'Aim at the base of the post or corner, away from edges.':'For spots you cannot touch, up to 10 m away. Closer is better.') : camOk() && precision() ? 'Keep the bottom centre on the mark for 5 seconds. Face a scene with visible detail.' : camOk() ? 'Stand the bottom edge on the point. Keep upright and still for 4 seconds.' : mode === 'cam' ? 'Move slowly until the camera starts tracking.' : 'GPS needs 15 seconds. Hold the phone upright on the point.'}</small>`;
    }
    if (t !== lastLive) { lastLive = t; $('#live').innerHTML = t; } $('#big').hidden = how === 'map'; $('#big').disabled = !!busy; $('#big').textContent = busy || (aimOn && $('#dual').checked ? (firstSight?'Capture second view':'Capture first view') : null) || (mode === 'hp' && !camOk() && how === 'touch' && gpsFresh() ? 'Measure with GPS only' : 'Measure point');
  }
  function lastPair() {
    if (!precision()) return null;
    const h = S.precision.holds, a = h.at(-2), b = h.at(-1);
    if (!a || !b) return null;
    const earlier = a.k < b.k && S.pts.find(p=>p.id===a.id);
    const later = S.pts.find(p=>p.id===b.id);
    if (!earlier || !later) return null;
    const [from,to] = earlier.k < later.k ? [earlier,later] : [later,earlier];
    const stats = HP.compare(S,from.id,to.id);
    return stats && {from,to,stats};
  }
  function passSummary({from,to,stats}) {
    return `<b>${esc(from.n)} → ${esc(to.n)} · ${stats.n} passes before adjustment</b>
      Distance spread ${cm(stats.lengthRange)} · Rise spread ${cm(stats.riseRange)}
      <div class="note">This shows repeatability. Both passes can share an error.</div>`;
  }
  const signed = (v, digits = 3) => (v > 0 ? '+' : '') + v.toFixed(digits);
  const cornerIndices = P => P.map((p, i) => p.corner ? i : -1).filter(i => i >= 0);
  function refreshAll() {
    cachedPoints=null;
    const P = refresh(); render.w = null; lastLive = '';
    const border = cornerIndices(P), plan = M.plan(P, border), sum = $('#sum');
    sum.hidden = !plan.sides.length;
    if (plan.invalid) {
      sum.innerHTML = '<b>Check the boundary</b><div>Remove duplicate corners or fix the order before using the area. <button class="btn" id="order">Sort corners</button></div>';
    } else if (plan.closed) {
      const areas = Sheet.areas(plan.area).map(a => a[1]);
      sum.innerHTML = `<b>${areas.slice(0, 2).join(' · ')}</b><div>${areas.slice(2).join(' · ')}</div><div>Perimeter ${Sheet.lens(plan.perimeter).join(' · ')}</div>`;
    } else if (plan.sides.length) {
      const a = P[P.length - 2], b = P[P.length - 1], d = M.measure(a, b);
      sum.innerHTML = `<b>${a.n} → ${b.n} · ${precision() ? cm(d.length) : L0(d.length)}</b><div>${d.rise == null ? 'No measured rise' : 'Rise ' + (precision() ? signed(d.rise*100,1) + ' cm' : signed(d.rise) + ' m')}${d.grade == null ? '' : ' · Grade ' + signed(d.grade, 2) + '%'}</div>`;
    }
    $('#compare-row').hidden = P.length < 2;
    const pair = lastPair();
    $('#pass-summary').hidden = !pair;
    if (pair) $('#pass-summary').innerHTML = passSummary(pair);
    const meta = [], last = S.checks && S.checks.at(-1);
    if (view.datum) meta.push(`Level reference ${view.datum.n} = ${view.datum.level.toFixed(2)} m`);
    if (last) meta.push(`Last check at ${last.n} before adjustment · ${last.dx.toFixed(2)} m horizontal${last.dh == null ? '' : ', ' + signed(last.dh) + ' m vertical'}`);
    if (P.length) meta.push('Tap a point for photos and coordinates. ± values are estimates.');
    $('#measure-meta').textContent = meta.join(' · ');
    $('#list').innerHTML = P.map((p, i) => { const a = P[i - 1], e = a && errOf(a, p), v = view.datum && p.h != null ? lvErr(view.datum, p) : null; return `<button class="pt" data-id="${p.id}"><b>${esc(p.n)}</b><div class="m">${esc(p.note || (p.corner ? 'Corner' : 'Level point'))}${p.photos && p.photos.length ? ` · ${p.photos.length} photo${p.photos.length > 1 ? 's' : ''}` : ''}<span>${a ? `${L0(Math.hypot(a.x - p.x, a.z - p.z))}${pm(e)} from ${esc(a.n)}` : p.lat != null ? `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}` : 'Start point'}</span></div><div class="r">${p.level == null ? '–' : p.level.toFixed(2) + ' m'}<br><small style="color:var(--muted)">${v != null ? '±' + v.toFixed(2) : p.level == null ? 'no level' : 'level'}</small></div></button>`; }).join('');
    $('#undo').hidden = phase !== 'on'; $('#undo').disabled = !P.length; $('#check').hidden = phase !== 'on'; $('#check').disabled = !P.length; $('#exp').disabled = !P.length; $('#ctl').hidden = P.length < 1; $('#viewseg').hidden = P.filter(p => p.level != null).length < 3; $('#bg').hidden = S.lat0 == null;
    $('#meas').hidden = phase !== 'on'; $('#fin').hidden = phase !== 'on'; $('#resume').hidden = phase === 'on'; const st = contours.step;
    $('#cstep').innerHTML = [0, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10].map(v => `<option value="${v}" ${v === cstep ? 'selected' : ''}>${v ? `Contours every ${v} m` : `Contours: auto${st ? ` (${st} m)` : ''}`}</option>`).join(''); $('#cstep').hidden = P.filter(p => p.level != null).length < 3;
    if (d3() && !build3()) setView('map'); render(); draw();
  }
  $('#list').onclick = e => { const b = e.target.closest('[data-id]'); if (b) openPoint(b.dataset.id); };
  $('#sum').onclick = e => { if (e.target.id !== 'order' || !confirm('Sort the corners around the centre? Check the new outline carefully, especially for an irregular plot.')) return; const P = view().filter(p => p.corner), cx = mean(P.map(p => p.x)), cz = mean(P.map(p => p.z)), o = {}; P.forEach(p => { o[p.id] = Math.atan2(p.z - cz, p.x - cx); }); S.pts.sort((a, b) => (a.corner && b.corner ? o[a.id] - o[b.id] : a.corner ? -1 : b.corner ? 1 : 0)); Srv.save(); refreshAll(); };
  $('#warn').onclick = e => { const a = e.target.dataset.act; if (a === 'perm') N.startSurvey(camOn(), gpsOn()); if (a === 'loc') N.openLocationSettings(); if (a === 'link') openCheck(true);
    if(a==='coarse' && gpsFresh() && confirm('Continue across this gap with GPS? The two parts may differ by metres.')){
      fresh=null; render();
    } };
  document.querySelectorAll('[data-how]').forEach(b => b.onclick = () => { firstSight=null; how = b.dataset.how; document.querySelectorAll('[data-how]').forEach(x => x.setAttribute('aria-pressed', x === b)); placeCam(); render(); });
  document.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { kind = b.dataset.kind; document.querySelectorAll('[data-kind]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('#undo').onclick = () => { const p = S.pts[S.pts.length - 1]; if (p) removePoint(p.id); };
  function removePoint(id) {
    const p = S.pts.find(q => q.id === id);
    (p.photos || []).forEach(f => N?.deletePhoto?.(f));
    S.pts = S.pts.filter(q => q.id !== id);
    if (S.datum?.id === id) delete S.datum;
    if (precision()) {
      N?.removeMark?.(p.n);
      S.precision.holds = S.precision.holds.filter(h=>h.id !== id);
      S.checks = S.checks.filter(c=>c.id !== id);
      if (p.k != null) S.links = S.links.filter(link=>!link.includes(p.k));
      if (!S.pts.length) fresh = null;
      solve();
    }
    Srv.save(); refreshAll(); say(p.n + ' removed');
  }
  $('#check').onclick = () => openCheck(false); $('#fit').onclick = () => d3() ? build3() : fit(); $('#cstep').onchange = e => { cstep = S.contourStep = +e.target.value; Srv.save(); refreshAll(); };
  $('#bg').value = prefs.base; $('#bg').onchange = e => { prefs.base = e.target.value; F.save('pointprefs', prefs); draw(); };

  // Use the same solved snapshot for both selectors, even while GPS is updating.
  $('#compare').onclick = () => {
    const P = view();
    if (P.length < 2) return;
    const options = P.map((p, i) => `<option value="${i}">${esc(p.n)}${p.note ? ' · ' + esc(p.note) : ''}</option>`).join('');
    const el = modal(`<div class="cardh"><b>Compare points</b><button class="btn" data-x>Close</button></div>
      <div class="compare-select">
        <label>From<select id="from">${options}</select></label>
        <button class="btn" id="swap" aria-label="Swap points">⇄</button>
        <label>To<select id="to">${options}</select></label>
      </div>
      <div id="distance" class="metric"></div><div id="rise" class="metric"></div>
      <div id="review" class="warn" hidden></div>
      <div id="repeat-detail" class="passes" hidden></div>
      <div id="details" class="kv"></div>
      <div class="note">The ± values estimate uncertainty from the sensors and the tracking model. For a field check, return to the same mark and tap Check error. A small difference there cannot verify the entire plot.</div>`);
    const from = el.querySelector('#from'), to = el.querySelector('#to');
    from.value = P.length - 2; to.value = P.length - 1;
    function update() {
      const a = P[from.value], b = P[to.value], d = M.measure(a, b);
      const metric = (title, value, uncertainty) => `<div class="note">${title}</div><b>${value}</b>${uncertainty == null ? '' : precision() ? 'Model estimate ±' + cm(uncertainty) : 'Estimated uncertainty' + pm(uncertainty)}`;
      $('#distance').innerHTML = a === b ? 'Select two different points.' :
        metric('Horizontal distance', precision() ? cm(d.length) : Sheet.lens(d.length).join(' · '), errOf(a, b));
      $('#rise').hidden = a === b;
      $('#rise').innerHTML = d.rise == null ? 'Elevation requires measured levels at both points.' :
        metric('Elevation change', precision() ? signed(d.rise*100,1) + ' cm' : signed(d.rise) + ' m', lvErr(a, b));
      const stats = precision() && HP.compare(S,a.id,b.id);
      const review=precision() && a!==b && HP.review(S,a,b);
      $('#review').hidden=!review;
      $('#review').textContent=review||'';
      const repeat = $('#repeat-detail');
      repeat.hidden = !stats;
      if (stats) {
        repeat.innerHTML = passSummary({from:a,to:b,stats}) + '<div class="kv">' +
          stats.lengths.map((d,i)=>`<span>Pass ${i+1}</span><b>${cm(d)} · ${signed(stats.rises[i]*100,1)} cm rise</b>`).join('') + '</div>';
      }
      const details = [];
      if (a !== b) {
        if (precision()) details.push(['Selected units',Sheet.lens(d.length).join(' · ')]);
        if (d.slopeLength != null) details.push(['Slope distance', Sheet.lens(d.slopeLength).join(' · ')]);
        if (d.grade != null) details.push(['Grade', signed(d.grade, 2) + '%']);
        if (d.bearing != null && topNorth() != null) details.push(['Bearing ≈', M.dms(d.bearing)]);
        details.push(['East difference', signed(b.x - a.x) + ' m'], ['North difference', signed(a.z - b.z) + ' m']);
      }
      $('#details').innerHTML = details.map(([label, value]) => `<span>${label}</span><b>${value}</b>`).join('');
    }
    from.onchange = to.onchange = update;
    $('#swap').onclick = () => { [from.value, to.value] = [to.value, from.value]; update(); };
    update();
  };
  $('#units').onclick = () => {
    Sheet.dialog({ say, unitsOnly: true, closed: () => { placeCam(); refreshAll(); } });
    placeCam();
  };

  /* one point: name, every coordinate, level, photos */
  function openPoint(id) {
    const p = view().find(q => q.id === id), i = S.pts.findIndex(q => q.id === id), raw = S.pts[i]; if (!p) return; const kv = [];
    const quality = S.obs[p.k]?.quality;
    if (quality) {
      kv.push(['Hold spread', mm(quality.spread)],['Fresh frames', quality.frames],['Peak tilt',quality.tilt.toFixed(1)+'°'],
        ['AR reference',quality.anchored ? 'Active' : 'Unavailable'],
        ['Camera offset',S.precision.calibration ? 'Calibrated' : 'Default']);
    }
    const sight=S.obs[p.k]?.sight;
    if(sight) {
      kv.push(['Aim views',sight.views],['Target spread',mm(sight.spread)],['Frames used',sight.frames]);
      if(sight.angle!=null)kv.push(['View angle',sight.angle.toFixed(1)+'°'],['Ray separation',mm(sight.miss)]);
    }
    if (p.sensors) kv.push(['Sensors', esc(p.sensors.join(' · '))]);
    if (p.fixes) kv.push(['GPS fixes', p.fixes]);
    if (p.k != null && S.obs[p.k].g) kv.push(['GPS radius ≈', S.obs[p.k].g[2].toFixed(1) + ' m']);
    if (p.lat != null) kv.push(['Latitude', p.lat.toFixed(7)], ['Longitude', p.lon.toFixed(7)], [`UTM ${p.zone} East`, p.ue.toFixed(2)], ['UTM North', p.uno.toFixed(2)]); kv.push(['Site east, north', `${p.e.toFixed(2)}, ${p.no.toFixed(2)}`]);
    if (p.level != null) { const v = lvErr(view.datum, p); kv.push(['Level', p.level.toFixed(3) + ' m' + (v ? ' ±' + v.toFixed(2) : '')]); } if (p.msl != null) kv.push(['Above sea level ≈', `${p.msl.toFixed(1)} m ±${sol.msl.sigma.toFixed(0)}`]); kv.push(['Taken by', { touch: 'touching the ground', aim: 'aiming the camera', map: 'tapping the map' }[p.src]]);
    const el = modal(`<div class="cardh"><b>${esc(p.n)}</b><button class="btn" data-x>Close</button></div>
      <input type="text" id="pnote" maxlength="40" placeholder="Note, e.g. gate, tree, pole" value="${esc(p.note)}"><div class="kv">${kv.map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join('')}</div>
      <div class="ph">${(p.photos || []).map(f => `<button data-photo="${f}" aria-label="Open photo"><img src="${N ? N.photoData(f, 200) : ''}" alt=""></button>`).join('')}</div>
      <div class="row"><button class="btn" data-do="photo">Add photo</button><button class="btn" data-do="kind">${p.corner ? 'Make level only' : 'Make corner'}</button>${p.level != null ? '<button class="btn" data-do="datum">Set its level</button>' : ''}</div><button class="btn danger" data-do="del">Delete point</button>`, (e, close) => {
      const f = e.target.closest('[data-photo]'); if (f) { const m = modal(`<div class="cardh"><b>${esc(p.n)}</b><button class="btn" data-x>Close</button></div><img style="width:100%;height:auto" src="${N ? N.photoData(f.dataset.photo, 1400) : ''}" alt="Photo of the point"><button class="btn danger" data-rm>Delete photo</button>`, (ev, cl) => { if (!ev.target.closest('[data-rm]')) return; N.deletePhoto(f.dataset.photo); raw.photos = raw.photos.filter(q => q !== f.dataset.photo); Srv.save(); cl(); close(); refreshAll(); }); return m; }
      const b = e.target.closest('[data-do]'); if (!b) return; const d = b.dataset.do;
      if (d === 'photo') { close(); shoot(raw); } if (d === 'kind') { raw.corner = !raw.corner; Srv.save(); close(); refreshAll(); } if (d === 'del') { if (confirm(`Delete ${p.n}?`)) { close(); removePoint(id); } }
      if (d === 'datum') { const v = prompt(`Known level of ${p.n} in metres (for example 0, 100, or its height above sea level):`, p.level.toFixed(3)); if (v == null) return; const n = v.trim() ? Number(v) : NaN; if (!isFinite(n) || Math.abs(n) > 100000) { say('Type a number.'); return; } S.datum = { id, v: n }; Srv.save(); close(); refreshAll(); say(`All levels now start from ${p.n} = ${n} m`, 3500); }
    }); el.querySelector('#pnote').onchange = e => { raw.note = e.target.value.trim(); Srv.save(); refreshAll(); };
  }
  let shot = null;
  function shoot(p) {
    if (!N || !N.takePhoto) { say('Photos need the phone app.'); return; } shot = { p, name: 'ph_' + Date.now().toString(36) };
    if (phase === 'on' && camOn() && ar.state === 'running') { document.body.classList.add('shoot'); $('#shoot').hidden = false; placeCam(); } else N.takePhoto(shot.name); // opens the phone's camera
  }
  const endShoot = () => { document.body.classList.remove('shoot'); $('#shoot').hidden = true; placeCam(); };
  $('#shyes').onclick = () => { if (shot) N.takePhoto(shot.name); }; $('#shno').onclick = () => { shot = null; endShoot(); };
  window.__photo = (name, ok) => { if (shot && shot.name === name) { if (ok) { (shot.p.photos = shot.p.photos || []).push(name); Srv.save(); say('Photo saved with ' + shot.p.n); } else say('No photo taken.'); shot = null; endShoot(); refreshAll(); } };

  /* ---------- export ---------- */
  function rows(utm) { return view().map(p => Object.assign(p, utm && p.ue != null ? { e: p.ue, no: p.uno } : { zone: null })); }
  function foot2() {
    const D = view.datum, c = (S.checks || []).at(-1), out = [];
    if (D) out.push(`Levels in metres from ${D.n} = ${D.level.toFixed(3)}.${contours.step ? ' Interpolated contours every ' + contours.step + ' m.' : ''}${sol && sol.msl ? ' GPS sea level estimate ±' + sol.msl.sigma.toFixed(1) + ' m.' : ''}`);
    const pair = lastPair();
    if (pair) out.push(`${pair.from.n} to ${pair.to.n} over ${pair.stats.n} passes before adjustment. Distance spread ${cm(pair.stats.lengthRange)}, rise spread ${cm(pair.stats.riseRange)}. Spreads show repeatability only.`);
    if (c) out.push(`Check at ${c.n} before adjustment · horizontal ${c.dx.toFixed(2)} m${c.dh == null ? '' : ', vertical ' + signed(c.dh) + ' m'}.`);
    if (S.pts.some(p => p.src === 'map')) out.push('Map taps are estimates without measured elevations.');
    out.push('Phone estimates only. Verify dimensions and levels with survey equipment before relying on them.');
    return out;
  }
  async function photo(includePhotos = true) {
    const P = rows(Sheet.prefs.utm), bg = S.lat0 != null && Sheet.prefs.bg !== 'none' ? Sheet.prefs.bg : null; refresh();
    if (includePhotos && N) {
      P.filter(p => p.photos?.length).slice(0,12).forEach(p => { p.photo = N.photoData(p.photos[0], 700); });
    }
    const c = await Sheet.render({ title: S.name, sub: `${new Date(S.created).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })} · ${P.length} points · ${{ hp: 'High precision mode', cam: 'Local grid', gps: 'GPS mode' }[S.mode]}`, pts: P, border: cornerIndices(P), north: topNorth(), contours, credit: bg ? Tiles.BASES[bg].plain : '', ground: bg ? (k, a, b, d, e, s, map) => Tiles.draw(k, geo(), S.lat0, bg, a, b, d, e, s, map, 1) : null, foot: foot2() });
    return Sheet.savePng(`${Sheet.safe(S.name)} ${Date.now().toString(36)}.png`, c);
  }
  function cad() {
    const utm = Sheet.prefs.utm && S.lat0 != null, P = rows(utm), border = cornerIndices(P);
    refresh();
    const plan = M.plan(P, border);
    const at = (x, z) => {
      if (!utm) return [1000 + x - P[0].x, 1000 - z + P[0].z];
      const u = projected(...M.m2ll(S, x, z));
      return [u.e, u.n];
    };
    const notes = [S.name, utm ? `UTM zone ${P[0].zone}, WGS84` : 'Site grid, metres'];
    if (plan.closed) {
      notes.push(...Sheet.areas(plan.area).map(a => a[1]), 'Perimeter ' + Sheet.lens(plan.perimeter).join(' / '));
    } else if (plan.invalid) notes.push('Invalid boundary. Area omitted.');
    if (P.some(p => p.level == null)) notes.push('Points without a level use Z=0 as a placeholder.');
    return Sheet.saveText(Sheet.safe(S.name) + '.dxf', M.dxf({
      pts: P.map(p => ({ ...p, h: p.level })), border, closed: plan.closed, contours, map: at,
      dims: plan.sides.map(({a, b, length}) => ({ a, b, text: Sheet.lens(length).join(' / ') })),
      notes: notes.concat(foot2())
    }), 'application/dxf');
  }
  function csv() {
    const q = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
    const f = (v, d = 3) => v == null ? '' : v.toFixed(d);
    const P = view(), plan = M.plan(P, cornerIndices(P));
    const out = ['point,note,type,site_east_m,site_north_m,level_m,sea_level_m_approx,latitude,longitude,utm_zone,utm_east_m,utm_north_m,distance_from_previous_m,distance_error_m,taken,source,sensors,gps_fixes,gps_radius_m,level_error_m,sea_level_error_m,photo_count'];
    P.forEach((p, i) => {
      const a = P[i - 1], gps = S.obs[p.k]?.g;
      out.push([p.n, q(p.note), p.corner ? 'corner' : 'level', f(p.e), f(p.no), f(p.level), f(p.msl, 1), f(p.lat, 7), f(p.lon, 7), p.zone || '', f(p.ue), f(p.uno),
        a ? f(M.measure(a, p).length) : '', a ? f(errOf(a, p), 2) : '', new Date(p.t).toISOString(), p.src, q(p.sensors?.join(' + ')), p.fixes ?? '', f(gps?.[2], 1), p.level == null ? '' : f(lvErr(view.datum, p)), p.msl == null ? '' : f(sol.msl.sigma, 1), p.photos?.length || 0].join(','));
    });
    if (plan.sides.length) {
      out.push('', 'from,to,horizontal_m,rise_m,slope_length_m,grade_percent,bearing_degrees,horizontal_error_m,rise_error_m');
      plan.sides.forEach(s => {
        const a = P[s.a], b = P[s.b];
        out.push([a.n, b.n, f(s.length), f(s.rise), f(s.slopeLength), f(s.grade), topNorth() == null ? '' : f(s.bearing), f(errOf(a, b)), s.rise == null ? '' : f(lvErr(a, b))].join(','));
      });
    }
    if (plan.closed) {
      out.push('', 'perimeter_m', f(plan.perimeter), '', 'unit,area');
      Object.values(M.AREA).forEach(u => out.push(`${q(u.name)},${(plan.area / u.k).toPrecision(8)}`));
    } else if (plan.invalid) out.push('', 'Invalid boundary. Area omitted.');
    if(S.pts.some(p=>S.obs[p.k]?.sight)){
      out.push('','point,aim_views,frames,target_spread_mm,range_m,angle_deg,ray_separation_mm');
      for(const p of S.pts){
        const a=S.obs[p.k]?.sight;
        if(a)out.push([p.n,a.views,a.frames,f(a.spread*1000),f(a.range),f(a.angle),a.miss==null?'':f(a.miss*1000)].join(','));
      }
    }
    if (precision() && S.precision.holds.length) {
      const name = id => S.pts.find(p => p.id === id)?.n;
      out.push('', 'point,observation,hold_spread_mm,frames,peak_tilt_deg,ar_reference,offset_calibrated');
      for (const h of S.precision.holds) {
        const quality = S.obs[h.k].quality;
        out.push([name(h.id),h.k,f(quality.spread*1000,2),quality.frames,f(quality.tilt,2),quality.anchored,!!S.precision.calibration].join(','));
      }
      const legs = HP.legs(S);
      if (legs.length) {
        out.push('', 'from,to,unadjusted_camera_distance_m,unadjusted_camera_rise_m');
        legs.forEach(l => out.push([name(l.from),name(l.to),f(l.length,5),f(l.rise,5)].join(',')));
      }
    }
    return Sheet.saveText(Sheet.safe(S.name) + ' points.csv', out.join('\r\n') + '\r\n', 'text/csv');
  }
  $('#exp').onclick = () => { Sheet.dialog({ say, photos: S.pts.some(p => p.photos?.length), hasMap: S.lat0 != null, hasUtm: S.lat0 != null, photo, cad, data: csv, closed: () => { placeCam(); refreshAll(); } }); placeCam(); };

  /* ---------- phases ---------- */
  document.querySelectorAll('.mode').forEach(b => b.onclick = () => { mode = b.dataset.mode; document.querySelectorAll('.mode').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  function work(on) {
    document.body.classList.remove('start');
    document.body.appendChild($('.top'));
    $('#sheet').scrollTop = 0;
    if (on && mode === 'hp' && !S.precision) S.precision = newPrecision();
    cstep = S.contourStep || 0;
    phase = on ? 'on' : 'done'; $('#setup').hidden = true; $('#work').hidden = false; $('#title').textContent = S.name; document.querySelector('[data-how=aim]').hidden = mode === 'gps'; document.querySelector('[data-how=map]').hidden = !S.gps; if (on) { vw.follow = true; startSensors(); } solve(); refreshAll(); resize(); }
  $('#go').onclick = () => {
    const d = new Date(); S = { v: 1, id: 's' + Date.now().toString(36), name: $('#name').value.trim() || 'Survey ' + d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), created: Date.now(), mode, gps: mode !== 'cam', lat0: null, lon0: null, nseg: 0, segs: {}, obs: [], links: [], checks: [], pts: [] };
    if (mode === 'hp') S.precision = newPrecision();
    vw.s = mode === 'gps' ? 4 : 25; work(true);
  };
  function finish() {
    if (S && phase === 'on') {
      if (S.pts.length && !Srv.save()) { $('#sheet').scrollTop = 0; return false; }
      stopSensors();
      if (!S.pts.length) Srv.remove();
    }
    return true;
  }
  $('#fin').onclick = () => { if (!finish()) return; if (!S.pts.length) { say('Nothing measured, so nothing saved.'); location.href = 'rooms.html'; return; } work(false); fit(); };
  $('#resume').onclick = () => { setView('map'); mode = S.mode; work(true); };
  $('#del').onclick = () => { if (confirm(`Delete “${S.name}” with all its points and photos? This can't be undone.`)) { if (phase === 'on') stopSensors(); phase = 'gone'; Srv.remove(); location.href = 'rooms.html'; } };
  $('#back').onclick = () => { if (finish()) location.href = 'rooms.html'; };

  /* ---------- desktop demo ---------- */
  let demoT = null; const dm = { x: 0, z: 0, h: 0, up: 1.3 };
  function demo() { clearInterval(demoT); $('#camwrap').hidden = !camOn(); Compass.hold = true; const yaw = 0.7; if (camOn()) window.__arState('running', ''); let i = 0;
    demoT = setInterval(() => { i++; const c = Math.cos(-yaw), k = Math.sin(-yaw); window.__heading({ h: Compass.norm(20 + yaw / D2R), level: 3, acc: 5 }); if (camOn()) window.__arPose({ tracking: 'TRACKING', x: dm.x * c - dm.z * k, y: dm.h + dm.up + LENS, z: dm.x * k + dm.z * c, fx: Math.sin(20 * D2R), fz: -Math.cos(20 * D2R), ux: 0, uy: 1, uz: 0, dx: Math.sin(20*D2R), dy: 0, dz: -Math.cos(20*D2R) }); if (i % 3 === 0) window.__baro({ p: 1013.25 - (dm.h + dm.up) * 0.12 + Math.random() * .01 });
      if (gpsOn() && i % 10 === 0) { const o = { lat0: 23.0225, lon0: 72.5714 }, q = M.m2ll(o, dm.x + 2 * Math.random(), dm.z + 2 * Math.random()); window.__gps({ lat: q[0], lon: q[1], acc: 4, sats: 20, l5: 7, msl: 53 + dm.h, vacc: 5 }); } }, 100); window.__gpsState('running', ''); }
  setInterval(tick, 1000); setInterval(() => {
    if(phase!=='on'||dimmed||busy||calibration||!mapVisible())return;
    render();
    const p=camOk()?ar.pose:null, prev=draw.prev;
    if(!p || !prev || Date.now()-draw.at>950 || Math.hypot(p.x-prev.x,p.y-prev.y,p.z-prev.z)>.018 ||
      Math.hypot(p.fx-prev.fx,p.fz-prev.fz)>.025) {
      draw.prev=p; draw.at=Date.now(); reqDraw();
    }
  }, 200);
  if (openId) { S = F.load('survey_pts_' + openId); if (S) { mode = S.mode; work(false); fit(); } else { say('That survey could not be found.'); $('#setup').hidden = false; } } else $('#setup').hidden = false;
  resize(); window.__pts = { get S() { return S; }, get sol() { return sol; }, view, dm, vw, setView, photo, cad, csv, reading };
})();
