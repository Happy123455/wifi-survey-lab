/* Walk & map: record mobile-data (and Wi-Fi, if on) signal along the path you walk, then show it on a
   street map and as a 3D topographic map where strong signal = high ground.
   Two ways to know where you are:
     gps — satellites only (works with Wi-Fi off), for large areas like a campus. Coordinates are
           metres east (x) and south (z) of the first good fix; lat/lon are kept for each point.
     cam — ARCore camera tracking for small areas (house, hall), ~10 cm, no GPS or Wi-Fi.
   Saved as Rooms.file 'walks' (index) and 'walk_<id>' (all data).
   W.area = [[x, z], ...] is the border you marked: with one, the map and the 3D terrain fill the whole area
   inside it instead of a strip along the path. W.speeds = real mobile-data download tests in MB/s.
   W.north = true bearing of the top of a camera walk's map (GPS maps always have north at the top).
   A GPS walk can be reopened to add more points (same origin), shown over street or satellite tiles,
   and the tiles can be slid / turned / resized under the points (W.align) when they don't line up. */
(function () {
  'use strict';
  const N = window.Native || null;
  const $ = s => document.querySelector(s);
  const F = window.Rooms.file;
  const openId = new URLSearchParams(location.search).get('id');
  let toastT; const say = (m, ms) => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms || 2600); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- colour scale ---------- */
  const STOPS = ['#d7301f', '#fc8d59', '#fee08b', '#91cf60', '#1a9850'];
  const WORDS = ['Very weak', 'Weak', 'Fair', 'Good', 'Excellent'];
  const LAYERS = { cell: { name: 'Mobile', dbm: [-120, -110, -100, -90, -80] }, wifi: { name: 'Wi-Fi', dbm: [-90, -80, -70, -60, -50] }, speed: { name: 'Speed', dbm: Speed.STOPS } };
  const fmtV = (L, v) => (L === 'speed' ? Speed.fmt(v) : `${Math.round(v)} dBm`);
  const RGB = STOPS.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
  function rgbOf(layer, v) {
    const s = LAYERS[layer].dbm; let t;
    if (v <= s[0]) t = 0; else if (v >= s[4]) t = 4; else { let i = 0; while (v > s[i + 1]) i++; t = i + (v - s[i]) / (s[i + 1] - s[i]); }
    const i = Math.min(3, Math.floor(t)), f = t - i, a = RGB[i], b = RGB[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`;
  function quality(layer, v) {
    if (v == null) return { word: 'No signal', color: '#888' };
    if (layer === 'speed') { let i = 0; while (i < 4 && v >= Speed.STOPS[i + 1] * 0.75) i++; return { word: Speed.WORDS[i], color: STOPS[i] }; }
    const s = LAYERS[layer].dbm; let i = 0;
    for (let k = 0; k < 5; k++) if (v >= s[k] - 5) i = k;
    if (v < s[0]) i = 0;
    return { word: WORDS[i], color: STOPS[i] };
  }
  const okW = w => (w && w.rssi > -127 && w.rssi < 0 ? w.rssi : null);
  const okC = c => (c && typeof c.dbm === 'number' && c.dbm < 0 && c.dbm > -150 ? c.dbm : null);

  /* ---------- geo ---------- */
  const RE = 6378137, D2R = Math.PI / 180;
  const ll2m = SM.ll2m, m2ll = SM.m2ll;
  /** Walks saved before geo 2 measured on a round earth, about 0.5 % too long north-south. Same places, true metres. */
  function trueMetres(W) {
    if (W.mode !== 'gps' || W.lat0 == null || W.geo === 2) return W;
    const kx = SM.kE(W.lat0), kz = SM.kN(W.lat0), two = v => Math.round(v * 100) / 100, fix = o => { o.x = two(o.x * kx); o.z = two(o.z * kz); };
    W.samples.forEach(fix); (W.speeds || []).forEach(fix);
    W.track = W.track.map(t => t && [two(t[0] * kx), two(t[1] * kz)]); W.area = (W.area || []).map(t => [two(t[0] * kx), two(t[1] * kz)]);
    if (W.align) { W.align.dx *= kx; W.align.dz *= kz; }
    W.geo = 2; return W;
  }

  /* ---------- demo readings when opened in a desktop browser ---------- */
  const demo = { x: 0, z: 0 };
  function readCell() {
    if (N) { try { return JSON.parse(N.cell()); } catch (e) { return null; } }
    const v = -100 + 13 * Math.sin(demo.x / (W && W.mode === 'cam' ? 1.5 : 45)) + 9 * Math.cos(demo.z / (W && W.mode === 'cam' ? 1.2 : 35)) + (Math.random() * 4 - 2);
    return { dbm: Math.round(v), type: '4G', op: 'Demo', level: 2 };
  }
  function readWifi() {
    if (N) { try { return JSON.parse(N.wifi()); } catch (e) { return null; } }
    return { rssi: -127, off: true };
  }
  function status() { try { return N && N.status ? JSON.parse(N.status()) : null; } catch (e) { return null; } }

  /* ---------- storage ---------- */
  const Walks = {
    list() { const l = F.load('walks'); return Array.isArray(l) ? l : []; },
    save(W) {
      F.save('walk_' + W.id, W);
      const l = Walks.list().filter(w => w.id !== W.id);
      l.push({ id: W.id, name: W.name, mode: W.mode, created: W.created, n: W.samples.length, dist: Math.round(W.dist), dur: W.dur, lat0: W.lat0, lon0: W.lon0, area: W.area && W.area.length > 2 ? Math.round(Rooms.area(W.area)) : 0 });
      F.save('walks', l);
    },
    remove(id) { F.save('walks', Walks.list().filter(w => w.id !== id)); F.remove('walk_' + id); }
  };

  /* ---------- state ---------- */
  let W = null;                 // the walk being recorded or viewed
  let phase = 'setup';          // setup | rec | paused | done
  let layer = 'speed';
  let mode = 'gps';
  const live = { cell: null, wifi: null };
  const gps = { state: 'off', msg: '', fix: null, at: 0, kf: null, rejects: 0 };
  const ar = { state: 'off', msg: '', pose: null, tracking: false, reason: '', floorY: null, at: 0 };
  let lastTrackAt = 0, gap = true, ticks = 0, recStart = 0;

  const MIN_STEP = { gps: 2.0, cam: 0.35 };   // metres between saved points; closer readings are averaged in
  function newWalk(name) {
    return { v: 1, geo: 2, id: 'w' + Date.now().toString(36), name, mode, created: Date.now(), accLimit: +$('#acc').value || 10,
      lat0: null, lon0: null, samples: [], speeds: [], speedBytes: 0, speedAuto: $('#spd').value, area: [], track: [], dist: 0, dur: 0 };
  }

  /* ---------- GPS: smooth fixes with a small Kalman filter and drop jumps ---------- */
  window.__gpsState = (s, msg) => { gps.state = s; gps.msg = msg; renderLive(); };
  window.__gps = f => {
    gps.fix = f; gps.at = Date.now();
    const target = W || pendingOrigin;
    if (target.lat0 == null && f.acc <= 50) { target.lat0 = f.lat; target.lon0 = f.lon; }
    if (target.lat0 == null) return;
    const [x, z] = ll2m(target, f.lat, f.lon), limit = W ? W.accLimit : +$('#acc').value || 10;
    f.x = x; f.z = z;
    if (f.acc > limit) return;
    const k = gps.kf, now = Date.now();
    if (!k) { gps.kf = { x, z, v: f.acc * f.acc, t: now }; return; }
    const dt = Math.max(0.2, (now - k.t) / 1000), d = Math.hypot(x - k.x, z - k.z);
    if (d > 7 * dt + 2 * f.acc && gps.rejects < 5) { gps.rejects++; return; }   // faster than running: a bad fix
    gps.rejects = 0;
    k.v += 2.5 * dt;                                // walking adds uncertainty over time
    const g = k.v / (k.v + f.acc * f.acc);
    k.x += g * (x - k.x); k.z += g * (z - k.z); k.v *= 1 - g; k.t = now;
  };
  const pendingOrigin = { lat0: null, lon0: null };

  /* ---------- camera tracking ---------- */
  window.__arState = (s, msg) => { ar.state = s; ar.msg = msg; if (s === 'running') placePreview(); renderLive(); };
  window.__arPose = p => {
    ar.pose = p; ar.at = Date.now(); ar.tracking = p.tracking === 'TRACKING';
    if (!ar.tracking) { ar.reason = p.reason || ''; return; }
    if (W && mode === 'cam' && phase !== 'done' && !W.northSet && !editor.open) {
      if (!ar.match) ar.match = Compass.matcher();
      if (Math.hypot(p.fx, p.fz) > 0.5) ar.match.add(Math.atan2(p.fx, -p.fz) / D2R);
      const n = ar.match.north(); if (n != null) W.north = Math.round(n * 10) / 10;
    }
    if (p.floor != null && p.y - p.floor > 0.6 && (ar.floorY == null || p.floor < ar.floorY)) ar.floorY = p.floor;
  };
  const AR_WHY = { INSUFFICIENT_LIGHT: 'too dark', EXCESSIVE_MOTION: 'moving too fast — slow down', INSUFFICIENT_FEATURES: 'camera sees a plain surface — aim at furniture',
    CAMERA_UNAVAILABLE: 'camera is busy', BAD_STATE: 'restarting', NONE: 'getting started — move slowly' };
  function placePreview() {
    if (!N || !N.arPreview) return;
    const el = $('#camwrap');
    if (el.hidden || document.body.classList.contains('topo')) { N.arPreview(0, 0, 1, 1); return; }
    const r = el.getBoundingClientRect(); N.arPreview(r.left, r.top, r.width, r.height);
  }

  /** Where you are now in walk metres, or why not. */
  function here() {
    const now = Date.now();
    if (mode === 'gps') {
      if (!N && !gps.fix) return { why: 'Waiting for GPS…' };
      if (gps.state === 'off') return { why: 'Location is off.' };
      if (!gps.fix || now - gps.at > 4000) return { why: 'Waiting for GPS…' };
      const lim = W ? W.accLimit : +$('#acc').value || 10;
      if (gps.fix.acc > lim) return { why: `GPS too rough (±${Math.round(gps.fix.acc)} m, need ±${lim} m) — go into the open and wait.` };
      if (!gps.kf || now - gps.kf.t > 4000) return { why: 'Settling GPS…' };
      return { x: gps.kf.x, z: gps.kf.z, acc: gps.fix.acc, lat: gps.fix.lat, lon: gps.fix.lon, alt: gps.fix.alt };
    }
    const p = ar.pose;
    if (ar.state !== 'running' || !p || now - ar.at > 2000) return { why: 'Starting the camera…' };
    if (!ar.tracking || p.x == null) return { why: 'Tracking paused: ' + (AR_WHY[ar.reason] || 'move the phone slowly') };
    return { x: p.x, z: p.z, h: ar.floorY != null ? p.y - ar.floorY : null, fx: p.fx, fz: p.fz };
  }

  /* ---------- recording, once a second ---------- */
  function tick() {
    live.cell = readCell(); live.wifi = readWifi();
    if (phase === 'rec') record();
    if (++ticks % 10 === 0 && phase === 'rec') { W.dur = Math.round((Date.now() - recStart) / 1000) + (W.durBefore || 0); Walks.save(W); }
    renderLive(); draw();
  }
  function record() {
    const p = here(); if (!p.x && p.x !== 0) { gap = true; return; }
    const r = v => Math.round(v * 100) / 100;
    const last = W.track[W.track.length - 1];
    if (gap || !last) W.track.push(null);
    if (gap || !last || Math.hypot(p.x - last[0], p.z - last[1]) > 0.1) {
      if (!gap && last) W.dist += Math.hypot(p.x - last[0], p.z - last[1]);
      W.track.push([r(p.x), r(p.z)]);
    }
    autoSpeed(p);
    const cv = okC(live.cell), wv = okW(live.wifi);
    if (cv == null && wv == null) { gap = false; return; }
    const s = W.samples[W.samples.length - 1];
    if (s && !gap && Math.hypot(p.x - s.x, p.z - s.z) < MIN_STEP[W.mode]) {
      // still near the last point: average this reading into it
      if (cv != null) { if (s.c) { s.c.dbm = r((s.c.dbm * s.c.n + cv) / (s.c.n + 1)); s.c.n++; } else s.c = cellOf(cv); }
      if (wv != null) { if (s.w) { s.w.rssi = r((s.w.rssi * s.w.n + wv) / (s.w.n + 1)); s.w.n++; } else s.w = wifiOf(wv); }
    } else {
      const n = { t: Date.now(), x: r(p.x), z: r(p.z) };
      if (p.lat != null) { n.lat = +p.lat.toFixed(7); n.lon = +p.lon.toFixed(7); n.acc = Math.round(p.acc * 10) / 10; if (p.alt != null) n.alt = Math.round(p.alt * 10) / 10; }
      if (p.h != null) n.h = r(p.h);
      if (cv != null) n.c = cellOf(cv);
      if (wv != null) n.w = wifiOf(wv);
      W.samples.push(n);
    }
    gap = false;
  }
  const cellOf = v => { const c = live.cell || {}, o = { dbm: v, n: 1, type: c.type || '', op: c.op || '' }; if (c.rsrq != null && c.rsrq !== 2147483647) o.rsrq = c.rsrq; if (c.sinr != null && c.sinr !== 2147483647) o.sinr = c.sinr; return o; };
  const wifiOf = v => ({ rssi: v, n: 1, ssid: (live.wifi && live.wifi.ssid) || '' });

  /* ---------- speed tests ---------- */
  const AUTO_CAP = 300e6;   // automatic tests stop after this much data in one walk; testing by hand still works
  const AUTO_STEP = { gps: { often: 15, normal: 30 }, cam: { often: 1.5, normal: 3 } };
  let speedLive = null, speedMsg = '', speedRetryAt = 0;
  const autoStep = () => AUTO_STEP[mode][W ? W.speedAuto : $('#spd').value] || 0;
  function autoSpeed(p) {
    const step = autoStep(); if (!step || Speed.busy || (W.speedBytes || 0) >= AUTO_CAP || Date.now() < speedRetryAt) return;
    if ((W.speeds || []).some(s => Math.hypot(s.x - p.x, s.z - p.z) < step)) return;
    testSpeed(true);
  }
  async function testSpeed(auto) {
    const Wt = W, a = here(); if (!Wt) return;
    if (a.x == null) { if (!auto) say(a.why, 3500); return; }
    if (Speed.busy) return;
    if (!auto) say('Testing speed — stand still for a few seconds', 3000);
    const q = Speed.test(mb => { speedLive = mb; renderLive(); }); speedLive = 0; renderLive();
    const res = await q; speedLive = null;
    if (W !== Wt) return;
    if (res.state !== 'done') { speedMsg = res.msg; speedRetryAt = Date.now() + 15000; if (!auto) say(res.msg, 4000); renderLive(); return; }
    const b = here(), c = live.cell || {}, e = b.x != null ? b : a, x = (a.x + e.x) / 2, z = (a.z + e.z) / 2, r2 = v => Math.round(v * 100) / 100;
    const n = { t: Date.now(), x: r2(x), z: r2(z), mb: res.mb, ms: res.ms, bytes: res.bytes, type: c.type || '', op: c.op || '' };
    if (Wt.mode === 'gps') { const [la, lo] = m2ll(Wt, x, z); n.lat = +la.toFixed(7); n.lon = +lo.toFixed(7); }
    (Wt.speeds = Wt.speeds || []).push(n); Wt.speedBytes = (Wt.speedBytes || 0) + res.bytes;
    speedMsg = res.msg || ''; Walks.save(Wt); renderLive(); requestDraw();
    if (!auto) say(`${Speed.fmt(res.mb)} here${res.msg ? ' — ' + res.msg : ''}`, 3500);
  }
  /** Every reading of a layer as [x, z, value]. */
  const readings = L => (L === 'speed' ? (W.speeds || []).map(s => [s.x, s.z, s.mb]) : W.samples.filter(s => val(s, L) != null).map(s => [s.x, s.z, val(s, L)]));
  const version = () => [layer, W.samples.length, (W.speeds || []).length, JSON.stringify(W.area || [])].join('|');

  /* ---------- the area inside your border ---------- */
  const hasArea = () => !!(W && W.area && W.area.length > 2);
  function inPoly(P, x, z) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; }
    return c;
  }
  /** Closest point on the border: [x, z, distance, index of the edge]. */
  function nearBorder(P, x, z) {
    let b = [x, z, Infinity, 0];
    for (let i = 0; i < P.length; i++) {
      const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      const px = ax + t * ex, pz = az + t * ez, d = Math.hypot(x - px, z - pz); if (d < b[2]) b = [px, pz, d, i];
    }
    return b;
  }
  function borderCrosses(P) {
    const o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let i = 0; i < P.length; i++) for (let j = i + 2; j < P.length; j++) {
      if (i === 0 && j === P.length - 1) continue;
      const a = P[i], b = P[i + 1], c = P[j], d = P[(j + 1) % P.length];
      if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;
    }
    return false;
  }
  const areaText = () => { const a = Rooms.area(W.area); return a >= 1e4 ? `${(a / 1e4).toFixed(2)} hectares` : `${a < 100 ? a.toFixed(1) : Math.round(a).toLocaleString()} m²`; };
  /** Readings used for the area: inside it, or only just outside. */
  function areaReadings(L) { const m = W.mode === 'gps' ? 15 : 0.6; return readings(L).filter(p => inPoly(W.area, p[0], p[1]) || nearBorder(W.area, p[0], p[1])[2] < m); }
  /** Smooth surface through readings: f(x, z) -> [value, metres to the nearest reading]. */
  function surface(P, gpsMode) {
    let Q = P, b = gpsMode ? 3 : 0.3;
    while (Q.length > 500) { // many readings: average neighbours together
      const m = new Map();
      P.forEach(p => { const k = Math.floor(p[0] / b) + ',' + Math.floor(p[1] / b), c = m.get(k) || [0, 0, 0, 0]; c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; c[3]++; m.set(k, c); });
      Q = [...m.values()].map(c => [c[0] / c[3], c[1] / c[3], c[2] / c[3]]); b *= 1.5;
    }
    const soft = (gpsMode ? 4 : 0.35) ** 3;
    return (x, z) => {
      let n = 0, d = 0, near = Infinity;
      for (const p of Q) { const d2 = (p[0] - x) ** 2 + (p[1] - z) ** 2, w = 1 / (d2 * Math.sqrt(d2) + soft); n += w * p[2]; d += w; if (d2 < near) near = d2; }
      return [n / d, Math.sqrt(near)];
    };
  }
  // Far from every reading the value is only a guess, so its colour fades to grey.
  const guess = near => { const a = W.mode === 'gps' ? 25 : 1.5, b = W.mode === 'gps' ? 90 : 5; return 0.75 * Math.max(0, Math.min(1, (near - a) / (b - a))); };
  function shade(L, v, near) { const c = rgbOf(L, v), k = guess(near); return c.map(q => q + (0.66 - q) * k); }
  let heat = null;
  function areaHeat() {
    const key = version(); if (heat && heat.key === key) return heat;
    heat = { key, img: null }; const P = areaReadings(layer); if (!P.length) return heat;
    const xs = W.area.map(p => p[0]), zs = W.area.map(p => p[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, h = Math.max(...zs) - z0;
    const k = 90 / Math.max(w, h), c = document.createElement('canvas'); c.width = Math.max(2, Math.ceil(w * k)); c.height = Math.max(2, Math.ceil(h * k));
    const q = c.getContext('2d'), im = q.createImageData(c.width, c.height), f = surface(P, W.mode === 'gps');
    for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) {
      const [v, near] = f(x0 + (i + .5) / c.width * w, z0 + (j + .5) / c.height * h), col = shade(layer, v, near), n = (j * c.width + i) * 4;
      im.data[n] = col[0] * 255; im.data[n + 1] = col[1] * 255; im.data[n + 2] = col[2] * 255; im.data[n + 3] = 255;
    }
    q.putImageData(im, 0, 0); Object.assign(heat, { img: c, x0, z0, w, h }); return heat;
  }

  const val = (s, L) => (L === 'cell' ? s.c && s.c.dbm : s.w && s.w.rssi);

  /* ---------- 2D map ---------- */
  const cv = $('#map'), g = cv.getContext('2d');
  const view = { cx: 0, cz: 0, s: 2, follow: true, rot: 0 }; // rot: map heading at the top of the screen, degrees
  let CW = 0, CH = 0, dpr = 1, drawQueued = false;
  function resize() {
    dpr = window.devicePixelRatio || 1; CW = innerWidth; CH = innerHeight;
    cv.width = CW * dpr; cv.height = CH * dpr; if (topo) topo.resize(); draw(); placePreview();
  }
  addEventListener('resize', resize);
  const sheetH = () => $('#sheet').offsetHeight;
  // the visible middle: between the top bar and the bottom sheet
  const midY = () => (54 + (CH - sheetH())) / 2;
  const toS0 = (x, z) => [(x - view.cx) * view.s + CW / 2, (z - view.cz) * view.s + midY()]; // before turning
  const toS = (x, z) => {
    const a = -view.rot * D2R, c = Math.cos(a), n = Math.sin(a), X = (x - view.cx) * view.s, Y = (z - view.cz) * view.s;
    return [X * c - Y * n + CW / 2, X * n + Y * c + midY()];
  };
  const toM = (X, Y) => {
    const a = view.rot * D2R, c = Math.cos(a), n = Math.sin(a), x = (X - CW / 2) / view.s, z = (Y - midY()) / view.s;
    return [x * c - z * n + view.cx, x * n + z * c + view.cz];
  };
  /** Draw with the map turned: inside, use toS0. */
  function turned(fn) { g.save(); g.translate(CW / 2, midY()); g.rotate(-view.rot * D2R); g.translate(-CW / 2, -midY()); fn(); g.restore(); }
  function requestDraw() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; draw(); }); }

  /* base maps: street (OpenStreetMap) or satellite (Esri World Imagery) */
  const BASES = Tiles.BASES;
  const prefs = F.load('walkprefs') || {};
  let base = BASES[prefs.base] ? prefs.base : 'street';
  function setBase(b) {
    if (!BASES[b]) return;
    base = b; prefs.base = b; F.save('walkprefs', prefs);
    if (W) { W.base = b; if (phase === 'done') Walks.save(W); }
    document.querySelectorAll('#baseseg button').forEach(x => x.setAttribute('aria-pressed', x.dataset.base === b));
    if (topo && topo.redrawGround) topo.redrawGround();
    draw();
  }
  document.querySelectorAll('#baseseg button').forEach(b => b.onclick = () => setBase(b.dataset.base));

  Tiles.changed = () => { requestDraw(); if (topo) topo.mapDirty = true; };
  /** Draw base-map tiles covering metres box [x0,z0]-[x1,z1] with a metres->pixels mapping. */
  function drawTiles(ctx, Wk, x0, z0, x1, z1, pxPerM, map) {
    const geo = { ll2m: (a, b) => ll2m(Wk, a, b), m2ll: (x, z) => m2ll(Wk, x, z) };
    return Tiles.draw(ctx, geo, Wk.lat0, base, x0, z0, x1, z1, pxPerM, map, ctx === g && dpr >= 2 ? 2 : 1);
  }

  /* ---------- lining the map up with the points ----------
     W.align = { dx, dz, rot, k }: a map point at metres m is shown at d + k·R(rot)·m, so the tiles
     move, turn (degrees, clockwise on screen) and resize under the recorded points, which stay put. */
  const AL0 = { dx: 0, dz: 0, rot: 0, k: 1 };
  const al = () => (W && W.align) || AL0;
  function invAlign(A, x, z) { // shown metres -> map metres
    const r = -A.rot * D2R, c = Math.cos(r), s = Math.sin(r), ux = (x - A.dx) / A.k, uz = (z - A.dz) / A.k;
    return [ux * c - uz * s, ux * s + uz * c];
  }
  /** Draw the base map with the alignment applied. map: metres -> pixels (uniform scale + shift). */
  function drawBase(ctx, Wk, x0, z0, x1, z1, pxPerM, map) {
    const A = al(), c = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => invAlign(A, x, z));
    const xs = c.map(p => p[0]), zs = c.map(p => p[1]);
    const [X1, Y1] = map(A.dx, A.dz), [X0, Y0] = map(0, 0);
    ctx.save(); ctx.translate(X1, Y1); ctx.rotate(A.rot * D2R); ctx.scale(A.k, A.k); ctx.translate(-X0, -Y0);
    const done = drawTiles(ctx, Wk, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), pxPerM * A.k, map);
    ctx.restore(); return done;
  }
  /** Turn by dRot degrees and resize by s around shown point (mx, mz). */
  function alignAbout(mx, mz, dRot, s) {
    const A = W.align || (W.align = { ...AL0 }), r = dRot * D2R, c = Math.cos(r) * s, n = Math.sin(r) * s;
    const ex = A.dx - mx, ez = A.dz - mz;
    A.dx = mx + ex * c - ez * n; A.dz = mz + ex * n + ez * c;
    A.rot = ((A.rot + dRot + 540) % 360) - 180; A.k = Math.max(0.5, Math.min(2, A.k * s));
  }
  function alignShift(x, z) { const A = W.align || (W.align = { ...AL0 }); A.dx += x; A.dz += z; }
  let aligning = false, alignSaveT = null;
  function alignChanged(final) {
    renderAlign(); requestDraw();
    clearTimeout(alignSaveT);
    alignSaveT = setTimeout(() => { if (W && phase !== 'rec') Walks.save(W); if (topo && topo.redrawGround) topo.redrawGround(); }, final ? 0 : 600);
  }
  function renderAlign() {
    const A = al(), r1 = v => Math.round(v * 10) / 10;
    // how far the map moved under the middle of the walk (not under the start point, which swings when turning)
    let cx = 0, cz = 0; const S = W ? W.samples : [];
    if (S.length) { cx = (Math.min(...S.map(s => s.x)) + Math.max(...S.map(s => s.x))) / 2; cz = (Math.min(...S.map(s => s.z)) + Math.max(...S.map(s => s.z))) / 2; }
    const r = A.rot * D2R, mx = A.dx + A.k * (cx * Math.cos(r) - cz * Math.sin(r)) - cx, mz = A.dz + A.k * (cx * Math.sin(r) + cz * Math.cos(r)) - cz;
    const ew = mx >= 0 ? `${r1(mx)} m E` : `${r1(-mx)} m W`, ns = mz <= 0 ? `${r1(-mz)} m N` : `${r1(mz)} m S`;
    $('#alignro').textContent = `Map moved ${ew}, ${ns} · turned ${r1(A.rot)}° · size ${Math.round(A.k * 1000) / 10}%`;
  }
  function setAligning(on) {
    aligning = on && !!W && mode === 'gps';
    if (aligning) { if (marking) setMarking(false); dial.stop(); view.rot = 0; } // the arrows mean north, south, east, west
    document.body.classList.toggle('aligning', aligning);
    $('#alignbox').hidden = !aligning; $('#alignbtn').hidden = aligning;
    if (phase === 'done') $('#donebtns').hidden = aligning;
    if (aligning) { if (document.body.classList.contains('topo')) setView('map'); view.follow = false; renderAlign(); }
    else if (W && phase !== 'rec') Walks.save(W);
    renderLive(); requestDraw();
  }
  $('#alignbtn').onclick = () => {
    if (!W) { say('Start the walk first, then line the map up with your points.'); return; }
    setAligning(true); say('Drag the map under your points', 2500);
  };
  $('#aligndone').onclick = () => { setAligning(false); alignChanged(true); };
  $('#alignreset').onclick = () => { if (W) { delete W.align; alignChanged(true); } };
  document.querySelectorAll('[data-al]').forEach(b => b.onclick = () => {
    if (!W) return;
    const st = Math.max(0.2, 8 / view.s), a = b.dataset.al;
    if (a === 'w') alignShift(-st, 0); else if (a === 'e') alignShift(st, 0);
    else if (a === 'n') alignShift(0, -st); else if (a === 's') alignShift(0, st);
    else if (a === 'cw') alignAbout(view.cx, view.cz, 0.5, 1); else if (a === 'ccw') alignAbout(view.cx, view.cz, -0.5, 1);
    else if (a === 'big') alignAbout(view.cx, view.cz, 0, 1.005); else if (a === 'small') alignAbout(view.cx, view.cz, 0, 1 / 1.005);
    alignChanged();
  });

  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    g.fillStyle = dark ? '#1b1c1f' : '#eceae4'; g.fillRect(0, 0, CW, CH);
    const Wk = W || pendingOrigin, p = phase === 'done' ? null : here();
    const me = mode === 'gps' && gps.kf ? { x: gps.kf.x, z: gps.kf.z } : p && p.x != null ? p : null;
    if (view.follow && me && (phase === 'rec' || phase === 'paused' || phase === 'setup')) { view.cx = me.x; view.cz = me.z; }
    const vc = [[0, 0], [CW, 0], [0, CH], [CW, CH]].map(c => toM(c[0], c[1])), vxs = vc.map(c => c[0]), vzs = vc.map(c => c[1]);
    const vx0 = Math.min(...vxs), vx1 = Math.max(...vxs), vz0 = Math.min(...vzs), vz1 = Math.max(...vzs);
    if (mode === 'gps' && Wk.lat0 != null) {
      turned(() => drawBase(g, Wk, vx0, vz0, vx1, vz1, view.s, toS0));
      if (base === 'street') { g.fillStyle = dark ? 'rgba(20,20,24,.25)' : 'rgba(255,255,255,.12)'; g.fillRect(0, 0, CW, CH); }
    } else {
      // metre grid
      const step = view.s > 60 ? 0.5 : view.s > 25 ? 1 : view.s > 6 ? 5 : view.s > 1.2 ? 25 : 100;
      g.strokeStyle = dark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.07)'; g.lineWidth = 1; g.beginPath();
      for (let x = Math.floor(vx0 / step) * step; x <= vx1; x += step) { g.moveTo(...toS(x, vz0)); g.lineTo(...toS(x, vz1)); }
      for (let z = Math.floor(vz0 / step) * step; z <= vz1; z += step) { g.moveTo(...toS(vx0, z)); g.lineTo(...toS(vx1, z)); }
      g.stroke();
      g.fillStyle = dark ? 'rgba(255,255,255,.4)' : 'rgba(0,0,0,.4)'; g.font = '11px ui-monospace, monospace';
      g.fillText(`grid ${step} m`, 10, CH - sheetH() - 10);
    }
    if (W) {
      if (W.area && W.area.length) drawArea();
      // path
      g.lineWidth = 3; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = mode === 'gps' && base === 'sat' ? 'rgba(255,255,255,.8)' : dark ? 'rgba(236,235,230,.55)' : 'rgba(31,34,38,.55)';
      g.beginPath(); let pen = false;
      for (const t of W.track) { if (!t) { pen = false; continue; } const [X, Y] = toS(t[0], t[1]); if (pen) g.lineTo(X, Y); else g.moveTo(X, Y); pen = true; }
      g.stroke();
      // readings
      const R = layer === 'speed' ? 8 : Math.max(4, Math.min(11, view.s * MIN_STEP[W.mode] * 0.55));
      for (const s of layer === 'speed' ? (W.speeds || []).map(q => ({ x: q.x, z: q.z, mb: q.mb })) : W.samples) {
        const v = layer === 'speed' ? s.mb : val(s, layer), [X, Y] = toS(s.x, s.z);
        if (X < -20 || Y < -20 || X > CW + 20 || Y > CH + 20) continue;
        g.beginPath(); g.arc(X, Y, R, 0, 7);
        g.fillStyle = v == null ? 'rgba(130,130,130,.6)' : css(rgbOf(layer, v)); g.fill();
        g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.35)'; g.stroke();
      }
    }
    // you
    if (me && phase !== 'done') {
      const [X, Y] = toS(me.x, me.z);
      if (mode === 'gps' && gps.fix && gps.fix.x != null) {
        g.beginPath(); g.arc(X, Y, Math.max(8, gps.fix.acc * view.s), 0, 7); g.fillStyle = 'rgba(43,108,255,.13)'; g.fill();
        g.strokeStyle = 'rgba(43,108,255,.5)'; g.lineWidth = 1; g.stroke();
      }
      const h = facing(p);
      if (h != null) {
        const a = (h - view.rot - 90) * D2R;
        g.fillStyle = 'rgba(43,108,255,.35)'; g.beginPath(); g.moveTo(X, Y); g.arc(X, Y, 34, a - .5, a + .5); g.closePath(); g.fill();
      }
      g.beginPath(); g.arc(X, Y, 8, 0, 7); g.fillStyle = '#2b6cff'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
    }
    $('#attr').hidden = !(mode === 'gps' && Wk.lat0 != null) || document.body.classList.contains('topo');
    if ($('#attr').dataset.base !== base) { $('#attr').dataset.base = base; $('#attr').innerHTML = BASES[base].attr; }
    $('#attr').style.bottom = sheetH() + 4 + 'px';
  }

  /** Which way you face, as a map heading (0 = top of the map). */
  function facing(p) {
    if (mode === 'cam') return p && p.fx != null ? Math.atan2(p.fx, -p.fz) / D2R : null;
    return Compass.live() ? Compass.heading : null;
  }
  function drawArea() {
    const P = W.area.map(p => toS(p[0], p[1]));
    const path = () => { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); if (P.length > 2) g.closePath(); };
    if (P.length > 2) {
      const H = areaHeat();
      g.save(); path(); g.clip(); // even-odd not needed: borders that cross are reported instead
      if (H.img) turned(() => { const [X, Y] = toS0(H.x0, H.z0); g.globalAlpha = marking ? .35 : .62; g.imageSmoothingEnabled = true; g.drawImage(H.img, X, Y, H.w * view.s, H.h * view.s); });
      else { g.fillStyle = 'rgba(43,108,255,.16)'; g.fill(); }
      g.restore();
    }
    g.lineJoin = 'round'; path(); g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke(); g.lineWidth = 2.5; g.strokeStyle = '#2b6cff'; g.stroke();
    if (marking) P.forEach((p, i) => {
      g.beginPath(); g.arc(p[0], p[1], i === sel ? 13 : 11, 0, 7); g.fillStyle = i === sel ? '#e07a00' : '#2b6cff'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#fff'; g.font = '700 12px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i + 1, p[0], p[1] + .5); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    });
  }

  /* ---------- marking the border ---------- */
  let marking = false, sel = -1, undo = [];
  const snap = () => { undo.push(JSON.stringify(W.area)); if (undo.length > 60) undo.shift(); };
  function areaChanged() { renderMark(); requestDraw(); }
  function setMarking(on) {
    if (on && !W) return;
    if (on) { if (aligning) setAligning(false); if (document.body.classList.contains('topo')) setView('map'); W.area = W.area || []; undo = []; view.follow = false; }
    marking = on; sel = -1; document.body.classList.toggle('marking', on); $('#areabox').hidden = !on;
    if (!on && W) {
      if (W.area.length && W.area.length < 3) say('An area needs at least 3 corners.', 3000);
      Walks.save(W);
    }
    if (phase === 'done') $('#donebtns').hidden = on;
    renderMark(); renderLive(); draw();
  }
  function renderMark() {
    if (!marking) return;
    const n = W.area.length, canStand = phase !== 'done';
    $('#areainfo').innerHTML = sel >= 0 ? `<b>Corner ${sel + 1}</b> selected. Drag it to move it, or remove it.`
      : n < 3 ? `<b>Tap each corner</b> of your area on the map, going round in order.${canStand ? ' Or walk to a corner and tap <b>I’m at a corner</b>.' : ''} ${n ? `${n} so far.` : ''}`
      : borderCrosses(W.area) ? '<b>The border crosses itself.</b> Drag the corners so the lines don’t cross.'
      : `<b>${n} corners · ${areaText()}.</b> Tap near a line to add a corner there. Drag a corner to move it.`;
    $('#areahere').hidden = !canStand; $('#arearemove').hidden = sel < 0; $('#areaundo').disabled = !undo.length; $('#areaclear').disabled = !n;
    $('#areahull').disabled = W.track.filter(Boolean).length < 3;
  }
  function cornerAt(X, Y) { let b = -1, bd = 26; W.area.forEach((p, i) => { const [x, y] = toS(p[0], p[1]), d = Math.hypot(x - X, y - Y); if (d < bd) { bd = d; b = i; } }); return b; }
  const rnd = v => Math.round(v * 100) / 100;
  function markTap(X, Y) {
    const c = cornerAt(X, Y); if (c >= 0) { sel = sel === c ? -1 : c; areaChanged(); return; }
    const [x, z] = toM(X, Y), A = W.area; snap(); sel = -1;
    const b = A.length > 2 ? nearBorder(A, x, z) : null;
    if (b && b[2] * view.s < 22) A.splice(b[3] + 1, 0, [rnd(x), rnd(z)]); else A.push([rnd(x), rnd(z)]);
    areaChanged();
  }
  /** Border around everywhere you walked, a little outside the path. */
  function hull() {
    const m = W.mode === 'gps' ? 6 : 0.4, pts = [];
    W.track.filter(Boolean).forEach(t => { for (let a = 0; a < 8; a++) pts.push([t[0] + m * Math.cos(a * Math.PI / 4), t[1] + m * Math.sin(a * Math.PI / 4)]); });
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = L => { const h = []; for (const p of L) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    let H = half(pts).concat(half(pts.slice().reverse()));
    // drop corners that barely change the shape, so there are few enough to drag about
    const tol = W.mode === 'gps' ? 3 : 0.2;
    for (let go = true; go && H.length > 4;) { go = false; for (let i = 0; i < H.length; i++) { const a = H[(i + H.length - 1) % H.length], b = H[(i + 1) % H.length]; if (nearBorder([a, b], H[i][0], H[i][1])[2] < tol) { H.splice(i, 1); go = true; break; } } }
    return H.map(p => [rnd(p[0]), rnd(p[1])]);
  }
  $('#areabtn').onclick = () => setMarking(true);
  $('#areadone').onclick = () => { setMarking(false); if (hasArea() && phase === 'done') fit(); };
  $('#areaundo').onclick = () => { if (undo.length) { W.area = JSON.parse(undo.pop()); sel = -1; areaChanged(); } };
  $('#areaclear').onclick = () => { snap(); W.area = []; sel = -1; areaChanged(); };
  $('#arearemove').onclick = () => { if (sel >= 0) { snap(); W.area.splice(sel, 1); sel = -1; areaChanged(); } };
  $('#areahull').onclick = () => { if (W.area.length && !confirm('Replace the corners you marked with a border around your path?')) return; snap(); W.area = hull(); sel = -1; areaChanged(); if (phase === 'done') fit(); };
  $('#areahere').onclick = () => {
    const p = here(); if (p.x == null) { say(p.why, 3500); return; }
    snap(); W.area.push([rnd(p.x), rnd(p.z)]); sel = -1; view.cx = p.x; view.cz = p.z; areaChanged();
    say(`Corner ${W.area.length} marked where you stand${p.acc != null ? ` (±${Math.round(p.acc)} m)` : ''}`, 2500);
  };

  /* pan / pinch / tap */
  const ptr = new Map(); let gest = null;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); gest = { moved: 0, t: Date.now(), x: e.clientX, y: e.clientY, corner: marking && ptr.size === 1 ? cornerAt(e.clientX, e.clientY) : -1 }; });
  cv.addEventListener('pointermove', e => {
    if (!ptr.has(e.pointerId)) return;
    const prev = ptr.get(e.pointerId), cur = [e.clientX, e.clientY];
    if (gest && gest.corner >= 0 && ptr.size === 1) {
      // drag a corner of the border
      gest.moved += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]); ptr.set(e.pointerId, cur);
      if (gest.moved > 8) { if (!gest.snapped) { snap(); gest.snapped = true; sel = -1; } W.area[gest.corner] = toM(cur[0], cur[1]).map(rnd); areaChanged(); }
      return;
    }
    if (aligning) {
      // move the map, not the view
      if (ptr.size === 1) { alignShift((cur[0] - prev[0]) / view.s, (cur[1] - prev[1]) / view.s); alignChanged(); }
      else if (ptr.size === 2) {
        const other = [...ptr.entries()].find(([k]) => k !== e.pointerId)[1];
        const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(cur[0] - other[0], cur[1] - other[1]);
        const a0 = Math.atan2(prev[1] - other[1], prev[0] - other[0]), a1 = Math.atan2(cur[1] - other[1], cur[0] - other[0]);
        let da = (a1 - a0) / D2R; da = ((da + 540) % 360) - 180;
        if (d0 > 10) { const [mx, mz] = toM(other[0], other[1]); alignAbout(mx, mz, da, d1 / d0); alignChanged(); }
      }
    }
    else if (ptr.size === 1) { const a = toM(prev[0], prev[1]), b = toM(cur[0], cur[1]); view.cx += a[0] - b[0]; view.cz += a[1] - b[1]; }
    else if (ptr.size === 2) {
      const other = [...ptr.entries()].find(([k]) => k !== e.pointerId)[1];
      const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(cur[0] - other[0], cur[1] - other[1]);
      if (d0 > 10) zoomAt((cur[0] + other[0]) / 2, (cur[1] + other[1]) / 2, d1 / d0);
    }
    if (gest) gest.moved += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    if (gest && gest.moved > 8) view.follow = false;
    ptr.set(e.pointerId, cur); requestDraw();
  });
  const up = e => {
    ptr.delete(e.pointerId);
    if (gest && ptr.size === 0 && gest.moved < 8 && Date.now() - gest.t < 400 && !aligning) { if (marking) markTap(gest.x, gest.y); else pick(gest.x, gest.y); }
    if (ptr.size === 0) gest = null;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY / 300)); view.follow = false; requestDraw(); }, { passive: false });
  function zoomAt(X, Y, k) {
    const [mx, mz] = toM(X, Y); view.s = Math.max(0.05, Math.min(400, view.s * k));
    const [nx, nz] = toM(X, Y); view.cx += mx - nx; view.cz += mz - nz;
  }
  function pick(X, Y) {
    if (!W) return;
    let best = null, bd = 24;
    if (layer === 'speed') {
      for (const s of W.speeds || []) { const [sx, sy] = toS(s.x, s.z), d = Math.hypot(sx - X, sy - Y); if (d < bd) { bd = d; best = s; } }
      if (best) { say(`${Speed.fmt(best.mb)} (${quality('speed', best.mb).word}) · ${best.type || 'mobile'}${best.ms ? ` · ${best.ms} ms to respond` : ''}`, 4500); return; }
    }
    if (hasArea() && !best) {
      const [x, z] = toM(X, Y), P = layer === 'speed' || !W.samples.some(s => { const [a, b] = toS(s.x, s.z); return Math.hypot(a - X, b - Y) < 24; }) ? areaReadings(layer) : [];
      if (P.length && inPoly(W.area, x, z)) { const [v, near] = surface(P, W.mode === 'gps')(x, z); say(`About ${fmtV(layer, v)} here — estimated, nearest reading ${near < 10 ? near.toFixed(1) : Math.round(near)} m away`, 4000); return; }
    }
    if (layer === 'speed') return;
    for (const s of W.samples) { const [sx, sy] = toS(s.x, s.z), d = Math.hypot(sx - X, sy - Y); if (d < bd) { bd = d; best = s; } }
    if (!best) return;
    const parts = [];
    parts.push(best.c ? `Mobile ${Math.round(best.c.dbm)} dBm ${best.c.type || ''} (${quality('cell', best.c.dbm).word})` : 'Mobile: none');
    if (best.w) parts.push(`Wi-Fi ${Math.round(best.w.rssi)} dBm`);
    if (best.acc != null) parts.push(`GPS ±${best.acc} m`);
    if (best.h != null) parts.push(`phone ${best.h.toFixed(1)} m up`);
    say(parts.join(' · '), 4500);
  }
  function fit() {
    const pts = W && [...(hasArea() ? W.area : W.track.filter(Boolean)).map(t => ({ x: t[0], z: t[1] })), ...W.samples];
    view.rot = 0;
    if (!pts || !pts.length) return;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    pts.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
    const pad = W.mode === 'gps' ? 15 : 0.8;
    view.cx = (x0 + x1) / 2; view.cz = (z0 + z1) / 2;
    view.s = Math.min((CW - 40) / (x1 - x0 + pad * 2), (CH - sheetH() - 80) / (z1 - z0 + pad * 2));
    view.follow = false; draw();
  }

  /* ---------- 3D topographic map ---------- */
  let topo = null;
  function makeTopo() {
    const THREE = window.THREE, canvas = $('#topo');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputEncoding = THREE.sRGBEncoding;
    const scene = new THREE.Scene();
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    scene.background = new THREE.Color(dark ? 0x17181b : 0xf3f1ec);
    const cam = new THREE.PerspectiveCamera(45, 1, 0.05, 50000);
    const orbit = new THREE.OrbitControls(cam, canvas); orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * 0.49;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x666655, 0.85));
    const sun = new THREE.DirectionalLight(0xffffff, 0.65); sun.position.set(-1, 2, -0.6); scene.add(sun);
    const group = new THREE.Group(); scene.add(group);
    const T = { renderer, scene, cam, orbit, group, mapDirty: false, built: null, on: false };
    T.resize = () => { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight / 2 - midY(), innerWidth, innerHeight); cam.updateProjectionMatrix(); }; // centred in the part above the panel
    T.resize();
    const lin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    function label(text, color) {
      const c = document.createElement('canvas'); c.width = 320; c.height = 96; const k = c.getContext('2d');
      k.fillStyle = 'rgba(31,34,38,.9)'; k.beginPath(); k.roundRect ? k.roundRect(6, 14, 308, 68, 34) : k.rect(6, 14, 308, 68); k.fill();
      k.fillStyle = color; k.beginPath(); k.arc(34, 48, 12, 0, 7); k.fill();
      k.fillStyle = '#f6f3ec'; k.font = '600 32px sans-serif'; k.textBaseline = 'middle'; k.fillText(text, 54, 50, 250);
      const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false })); s.renderOrder = 10; return s;
    }
    T.build = () => {
      while (group.children.length) { const o = group.children.pop(); o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } }); }
      const A = hasArea() ? W.area : null, P = A ? areaReadings(layer) : readings(layer), speedy = layer === 'speed';
      const gpsMode = W.mode === 'gps';
      if (P.length < 2) { T.built = null; return false; }
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      (A || P).forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); });
      const pad = A ? Math.max(x1 - x0, z1 - z0) * 0.08 : gpsMode ? 15 : 0.6; x0 -= pad; x1 += pad; z0 -= pad; z1 += pad;
      const span = Math.max(x1 - x0, z1 - z0), cell = Math.max(gpsMode ? 0.75 : 0.05, span / 150);
      const NX = Math.ceil((x1 - x0) / cell) + 1, NZ = Math.ceil((z1 - z0) / cell) + 1;
      const pos = new Float32Array(NX * NZ * 3), col = new Float32Array(NX * NZ * 3), idx = [];
      const vals = new Float32Array(NX * NZ), far = new Float32Array(NX * NZ), ok = new Uint8Array(NX * NZ), F = surface(P, gpsMode);
      let lo = Infinity, hi = -Infinity;
      // With a border: every spot inside it. Without one: only a strip close to the readings.
      const MASK = speedy ? Math.max(gpsMode ? 20 : 2, cell * 2.5) : gpsMode ? Math.max(10, cell * 2.5) : Math.max(0.7, cell * 2.5);
      const isIn = new Uint8Array(NX * NZ);
      if (A) for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) isIn[j * NX + i] = inPoly(A, x0 + i * cell, z0 + j * cell) ? 1 : 0;
      for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
        const n = j * NX + i; let x = x0 + i * cell, z = z0 + j * cell, use = !A || isIn[n];
        if (A && !use) { // just outside: pull this corner onto the border so the edge is clean, not stepped
          for (let a = -1; a <= 1 && !use; a++) for (let b = -1; b <= 1 && !use; b++) { const q = i + a, w = j + b; if (q >= 0 && w >= 0 && q < NX && w < NZ && isIn[w * NX + q]) use = true; }
          if (use) { const e = nearBorder(A, x, z); x = e[0]; z = e[1]; }
        }
        pos[n * 3] = x; pos[n * 3 + 2] = z; if (!use) continue;
        const [v, near] = F(x, z);
        if (A || near <= MASK) { vals[n] = v; far[n] = near; ok[n] = 1; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      }
      const RELIEF = span * (gpsMode ? 0.12 : 0.18);
      // Signal: stretched to the data, at least 10 dB tall. Speed: from 0, so twice as high is twice as fast.
      const dspan = speedy ? Math.max(0.5, hi) : Math.max(10, hi - lo), base = speedy ? 0 : lo - (dspan - (hi - lo)) / 2, elev = v => (v - base) / dspan * RELIEF;
      for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
        const n = j * NX + i; pos[n * 3 + 1] = ok[n] ? elev(vals[n]) : 0;
        if (ok[n]) { const c = A ? shade(layer, vals[n], far[n]) : rgbOf(layer, vals[n]); col[n * 3] = lin(c[0]); col[n * 3 + 1] = lin(c[1]); col[n * 3 + 2] = lin(c[2]); }
        if (i < NX - 1 && j < NZ - 1) {
          const a = n, b = n + 1, c = n + NX, d = n + NX + 1;
          if (ok[a] && ok[b] && ok[c] && ok[d] && (!A || isIn[a] || isIn[b] || isIn[c] || isIn[d])) idx.push(a, c, b, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })));
      // contour lines (marching squares)
      if (A) { // side walls and a line along the border
        const wp = [], wc = [], wi = [], edge = [];
        A.forEach((p, i) => {
          const q = A[(i + 1) % A.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), m = Math.max(1, Math.ceil(L / cell));
          for (let t = 0; t <= m; t++) {
            const x = p[0] + (q[0] - p[0]) * t / m, z = p[1] + (q[1] - p[1]) * t / m, [v, near] = F(x, z), y = elev(v), c = shade(layer, v, near).map(k => lin(k * 0.72)), o = wp.length / 3;
            wp.push(x, 0, z, x, y, z); wc.push(...c, ...c); edge.push(x, y + RELIEF * 0.006, z); if (t < m) wi.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
          }
        });
        const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3)); wg.setIndex(wi); wg.computeVertexNormals();
        group.add(new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })));
        const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
        group.add(new THREE.LineLoop(eg, new THREE.LineBasicMaterial({ color: 0x2b6cff })));
      }
      const step = speedy ? [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20].find(s => (hi - lo) / s <= 10) || 50 : hi - lo > 24 ? 5 : 2, seg = [];
      for (let L = Math.ceil(lo / step) * step; L <= hi; L += step) {
        const y = elev(L) + RELIEF * 0.004;
        for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
          const n = j * NX + i, c4 = [n, n + 1, n + NX + 1, n + NX];
          if (!c4.every(q => ok[q]) || (A && !c4.some(q => isIn[q]))) continue;
          const v = c4.map(q => vals[q]), hits = [];
          for (let e = 0; e < 4; e++) {
            const a = v[e], b = v[(e + 1) % 4];
            if ((a < L) !== (b < L)) { const t = (L - a) / (b - a), p = c4[e] * 3, q = c4[(e + 1) % 4] * 3; hits.push([pos[p] + (pos[q] - pos[p]) * t, pos[p + 2] + (pos[q + 2] - pos[p + 2]) * t]); }
          }
          for (let h = 0; h + 1 < hits.length; h += 2) seg.push(hits[h][0], y, hits[h][1], hits[h + 1][0], y, hits[h + 1][1]);
        }
      }
      if (seg.length) {
        const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
        group.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x1f2226, transparent: true, opacity: 0.45 })));
      }
      // walked path on the ground, and a dot over each reading
      const path = []; let prev = null;
      W.track.forEach(t => { if (!t) { prev = null; return; } if (prev) path.push(prev[0], RELIEF * 0.002, prev[1], t[0], RELIEF * 0.002, t[1]); prev = t; });
      if (path.length) { const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(path, 3)); group.add(new THREE.LineSegments(pg, new THREE.LineBasicMaterial({ color: 0x2b6cff }))); }
      // ground: the street map for GPS walks, a grid for camera walks
      const gw = x1 - x0, gd = z1 - z0;
      if (gpsMode) {
        const mc = document.createElement('canvas'), ppm = Math.min(4, 2048 / Math.max(gw, gd));
        mc.width = Math.ceil(gw * ppm); mc.height = Math.ceil(gd * ppm);
        const k = mc.getContext('2d');
        T.drawGround = () => {
          k.setTransform(1, 0, 0, 1, 0, 0); k.fillStyle = '#e8e6e0'; k.fillRect(0, 0, mc.width, mc.height);
          const done = drawBase(k, W, x0, z0, x1, z1, ppm, (x, z) => [(x - x0) * ppm, (z - z0) * ppm]); tex.needsUpdate = true; return done;
        };
        const tex = new THREE.CanvasTexture(mc); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(gw, gd), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
        plane.rotation.x = -Math.PI / 2; plane.position.set((x0 + x1) / 2, -RELIEF * 0.04, (z0 + z1) / 2); group.add(plane);
        T.groundDone = T.drawGround();
      } else {
        const div = Math.max(1, Math.round(span)), grid = new THREE.GridHelper(Math.ceil(span), div, 0x888888, 0xbbbbbb);
        grid.position.set((x0 + x1) / 2, -RELIEF * 0.01, (z0 + z1) / 2); group.add(grid); T.drawGround = null; T.groundDone = true;
      }
      // best and worst spots
      let iHi = 0, iLo = 0; P.forEach((p, i) => { if (p[2] > P[iHi][2]) iHi = i; if (p[2] < P[iLo][2]) iLo = i; });
      [[P[iHi], 'Best'], [P[iLo], 'Worst']].forEach(([p, w]) => {
        const s = label(`${w} ${fmtV(layer, p[2])}`, css(rgbOf(layer, p[2]))), sz = span * 0.22;
        s.scale.set(sz, sz * 0.3, 1); s.position.set(p[0], elev(F(p[0], p[1])[0]) + sz * 0.35, p[1]); group.add(s);
      });
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const top = gpsMode ? 0 : W.north;
      if (top != null) { const ring = Compass.ring(THREE, span * 0.58, top); ring.position.set(cx, RELIEF * 0.02, cz); group.add(ring); }
      cam.near = span / 100; cam.far = span * 60; cam.updateProjectionMatrix(); // a tight range keeps the ground from showing through low valleys
      // far enough back that the whole area fits across and between the top bar and the panel
      const tan = Math.tan(cam.fov / 2 * D2R), frac = Math.max(0.3, (innerHeight - sheetH() - 60) / innerHeight);
      const dist = Math.max(span * 1.3 / (2 * tan * cam.aspect), span * 1.15 / (2 * tan * frac)), dir = new THREE.Vector3(-0.12, 0.8, 0.8).normalize();
      orbit.target.set(cx, RELIEF * 0.3, cz); cam.position.copy(orbit.target).addScaledVector(dir, dist); orbit.update();
      T.built = { key: version() };
      return true;
    };
    T.redrawGround = () => { if (T.drawGround) T.groundDone = T.drawGround(); };
    T.loop = () => {
      if (!T.on) return;
      if (T.drawGround && !T.groundDone && T.mapDirty) { T.mapDirty = false; T.groundDone = T.drawGround(); }
      orbit.update(); renderer.render(scene, cam); requestAnimationFrame(T.loop);
    };
    return T;
  }
  function setView(v) {
    document.querySelectorAll('#viewseg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === v));
    const on = v === 'topo';
    if (on && marking) setMarking(false);
    if (on) {
      if (!window.THREE) { say('3D view could not load.'); return setView('map'); }
      if (!topo) topo = makeTopo();
      topo.resize();
      if (!topo.built || topo.built.key !== version()) {
        if (!topo.build()) { say(layer === 'speed' ? `Need at least 2 speed tests${hasArea() ? ' inside your area' : ''} for the 3D map. Tap Mobile to see signal instead.` : `Need at least 2 ${LAYERS[layer].name} readings${hasArea() ? ' inside your area' : ''} for the 3D map.`, 4500); return setView('map'); }
      }
    }
    document.body.classList.toggle('topo', on);
    if (topo) { topo.on = on; if (on) topo.loop(); }
    placePreview(); draw();
  }
  document.querySelectorAll('#viewseg button').forEach(b => b.onclick = () => setView(b.dataset.view));

  /* ---------- compass: which way the view looks, and turning it with the phone ---------- */
  const isTopo = () => document.body.classList.contains('topo') && topo;
  const topNorth = () => (mode === 'gps' ? 0 : W && W.north != null ? W.north : null); // true bearing of the top of the map
  const editor = Compass.editor({
    say, what: 'the top of this map', auto: null, get: () => topNorth(),
    preview: d => { if (d == null) delete W.north; else W.north = d; requestDraw(); },
    commit: d => { W.north = Math.round(d * 10) / 10; W.northSet = true; if (topo) topo.built = null; Walks.save(W); }
  });
  // GPS maps always have true north at the top, so only camera walks can be corrected.
  function editNorth() { dial.stop(); setView('map'); view.rot = 0; draw(); editor.show(); }
  const dial = Compass.dial({
    edit: editNorth, canEdit: () => !!W && mode === 'cam' && !editor.open,
    say, rest: true,
    bearing: () => { const n = topNorth(); return n == null ? null : Compass.norm(n + (isTopo() ? Compass.orbitHeading(topo.orbit) : view.rot)); },
    turnTo: b => { const h = Compass.norm(b - topNorth()); if (isTopo()) Compass.orbitTurn(topo.cam, topo.orbit, h); else if (!aligning) { view.rot = h; requestDraw(); } },
    unknown: () => phase === 'done' ? editNorth() : say( 'Finding north — start the walk and turn around slowly with the camera on.', 4000)
  });
  let topoDrag = null;
  $('#topo').addEventListener('pointerdown', e => { topoDrag = e.isPrimary ? [e.clientX, e.clientY] : null; });
  $('#topo').addEventListener('pointermove', e => { if (topoDrag && e.isPrimary && Math.abs(e.clientX - topoDrag[0]) > 24) { topoDrag = null; dial.stop('Compass off — you turned the view by hand'); } });
  setInterval(() => { if (phase !== 'done' && mode === 'gps' && Compass.live()) requestDraw(); }, 150); // keep your direction arrow fresh

  /* ---------- panel ---------- */
  function renderLive() {
    const c = live.cell, w = live.wifi, cvv = okC(c), wv = okW(w), viewing = phase === 'done';
    const showC = viewing ? stats('cell') : null, showW = viewing ? stats('wifi') : null;
    $('#ck').textContent = viewing ? 'Mobile · avg' : 'Mobile' + (c && c.type ? ' · ' + c.type : '') + (c && c.op ? ' · ' + c.op : '');
    const cval = viewing ? showC && showC.avg : cvv, wval = viewing ? showW && showW.avg : wv;
    $('#cv').innerHTML = cval == null ? 'None' : `${Math.round(cval)} <small>dBm</small>`;
    const cq = quality('cell', cval); $('#cq').innerHTML = `<span class="dot" style="background:${cq.color}"></span>${viewing && showC ? `${Math.round(showC.min)} to ${Math.round(showC.max)}` : cq.word}`;
    $('#wk').textContent = viewing ? 'Wi-Fi · avg' : 'Wi-Fi' + (w && w.ssid ? ' · ' + w.ssid : '');
    $('#wv').innerHTML = wval == null ? (viewing ? 'None' : 'Off') : `${Math.round(wval)} <small>dBm</small>`;
    const wq = quality('wifi', wval); $('#wq').innerHTML = `<span class="dot" style="background:${wq.color}"></span>${viewing && showW ? `${Math.round(showW.min)} to ${Math.round(showW.max)}` : wval == null ? 'not needed' : wq.word}`;
    const sp = W && W.speeds || [], ss = viewing ? stats('speed') : null, sv = viewing ? ss && ss.avg : speedLive != null ? speedLive : sp.length ? sp[sp.length - 1].mb : null;
    $('#sk').textContent = viewing ? 'Speed · avg' : speedLive != null ? 'Speed · testing' : 'Speed · last test';
    $('#sv').innerHTML = sv == null ? '–' : `${Speed.parts(sv)[0]} <small>${Speed.parts(sv)[1]}</small>`;
    const sq = quality('speed', sv); $('#sq').innerHTML = sv == null ? (viewing ? 'not tested' : 'no test yet') : `<span class="dot" style="background:${sq.color}"></span>${viewing ? `${Speed.fmt(ss.min)} to ${Speed.fmt(ss.max)}` : sq.word}`;
    $('#spdrow').hidden = viewing; $('#spdtest').hidden = phase === 'setup'; $('#spdtest').disabled = speedLive != null; $('#spdtest').textContent = speedLive != null ? 'Testing…' : 'Test speed here';
    const used = W ? W.speedBytes || 0 : 0, st0 = autoStep();
    $('#spdnote').innerHTML = (st0 ? `A speed test about every ${st0} m, up to 8 MB of mobile data each.` : 'Speed is tested only when you tap the button, up to 8 MB each time.')
      + (used ? ` <b>${(used / 1e6).toFixed(0)} MB</b> used in ${sp.length} tests.` : '') + (st0 && used >= AUTO_CAP ? ' <b>Automatic tests stopped at 300 MB.</b>' : '') + (speedMsg && phase !== 'setup' ? ` ${esc(speedMsg)}` : '');
    document.querySelectorAll('[data-layer]').forEach(b => b.style.outline = b.dataset.layer === layer ? '2px solid var(--accent)' : 'none');
    // position tile
    const p = viewing ? null : here();
    if (viewing) {
      $('#pk').textContent = 'Walked'; $('#pv').innerHTML = W.dist >= 1000 ? `${(W.dist / 1000).toFixed(2)} <small>km</small>` : `${Math.round(W.dist)} <small>m</small>`;
      $('#pq').textContent = `${W.samples.length} points · ${Math.round((W.dur || 0) / 60)} min`;
    } else if (mode === 'gps') {
      const f = gps.fix;
      $('#pk').textContent = 'GPS' + (f && f.sats ? ` · ${f.sats} sats` : '');
      $('#pv').innerHTML = f && Date.now() - gps.at < 5000 ? `±${Math.round(f.acc)} <small>m</small>` : '–';
      $('#pq').innerHTML = !f ? 'searching…' : f.acc <= 5 ? '<span class="dot" style="background:#1a9850"></span>precise' : f.acc <= 10 ? '<span class="dot" style="background:#91cf60"></span>good' : f.acc <= 20 ? '<span class="dot" style="background:#fee08b"></span>rough' : '<span class="dot" style="background:#d7301f"></span>poor';
    } else {
      $('#pk').textContent = 'Camera';
      $('#pv').innerHTML = p && p.x != null ? (p.h != null ? `${p.h.toFixed(1)} <small>m up</small>` : 'OK') : '–';
      $('#pq').textContent = p && p.x != null ? 'tracking' : ar.state === 'running' ? 'move slowly' : 'starting';
    }
    // warnings
    const st = status(), msgs = [];
    if (!viewing) {
      if (mode === 'gps' && st && !st.location) msgs.push('GPS needs <b>precise Location</b> permission. <button class="btn" data-act="perm">Allow</button>');
      else if (mode === 'gps' && (gps.state === 'off' || st && !st.locationOn)) msgs.push('Location is off — turn it on for GPS (Wi-Fi can stay off). <button class="btn" data-act="loc">Turn on</button>');
      if (st && !st.phone) msgs.push('Allow <b>Phone</b> permission to read mobile signal. <button class="btn" data-act="perm">Allow</button>');
      else if (cvv == null) msgs.push('No mobile signal reading right now (no SIM, airplane mode, or no coverage).');
      if (mode === 'cam' && ar.state === 'error') msgs.push('Camera problem: ' + esc(ar.msg));
      if (phase === 'rec' && p && p.why) msgs.push('Not recording this spot: ' + esc(p.why));
    }
    const wr = $('#warn'); wr.hidden = !msgs.length; wr.innerHTML = msgs.join('<br>');
    // info line
    const info = $('#info');
    if (phase === 'setup') info.innerHTML = mode === 'gps' ? 'Wait for <b>±5 m</b> or better before you start; open sky helps. Then just walk at a normal pace — readings are saved about every 2 m.' : 'Hold the phone up with the camera facing forward and walk slowly. Readings are saved every ~35 cm.';
    else if (phase === 'rec') info.innerHTML = `<b>Recording.</b> ${W.samples.length} points · ${W.dist >= 1000 ? (W.dist / 1000).toFixed(2) + ' km' : Math.round(W.dist) + ' m'} walked. Tap a dot to see its reading.`;
    else if (phase === 'paused') info.innerHTML = `<b>Paused.</b> ${W.samples.length} points. Moving now won't draw a line.`;
    else if (aligning) info.innerHTML = '';
    else info.innerHTML = 'Tap a dot to see its reading. ' + (hasArea() ? `Your area: <b>${areaText()}</b>. Grey means no reading close by, so it is only a guess. ` : '<b>Mark area</b> to fill your whole area instead of just the path. ') + `In <b>3D topo</b>, hills = ${layer === 'speed' ? 'fast, valleys = slow' : 'strong signal, valleys = weak'}.` + (W.mode === 'gps' ? ' <b>+ Add points</b> carries on this walk.' : '');
    $('#lgname').textContent = LAYERS[layer].name; $('#lglo').textContent = LAYERS[layer].dbm[0]; $('#lghi').textContent = LAYERS[layer].dbm[4] + (layer === 'speed' ? '+ MB/s' : ' dBm');
    $('#areabtn').hidden = !W || aligning; $('#areabtn').textContent = hasArea() ? 'Edit area' : 'Mark area';
    if (marking) renderMark();
    const tilesOn = mode === 'gps' && (W || pendingOrigin).lat0 != null;
    $('#maprow').hidden = aligning || (!tilesOn && !W); $('#baseseg').hidden = !tilesOn;
    $('#alignbtn').hidden = !W || aligning || mode !== 'gps';
    document.documentElement.style.setProperty('--sheet', sheetH() + 'px');
  }
  function stats(L) {
    const v = readings(L).map(p => p[2]); if (!v.length) return null;
    return { avg: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v) };
  }
  $('#warn').addEventListener('click', e => {
    const a = e.target.dataset.act; if (!a || !N) return;
    if (a === 'perm') N.requestPermissions(); if (a === 'loc') N.openLocationSettings();
  });
  document.querySelectorAll('[data-layer]').forEach(b => b.onclick = () => {
    layer = b.dataset.layer; renderLive(); draw();
    if (document.body.classList.contains('topo') && topo.built && topo.built.key !== version()) setView('topo');
  });

  /* ---------- phases ---------- */
  function startSensors() {
    if (mode === 'gps') { $('#camwrap').hidden = true; if (N && N.arRunning && N.arRunning()) N.arStop(); if (N && N.gpsStart) N.gpsStart(); else demoGps(); view.s = 2; }
    else { if (N && N.gpsStop) N.gpsStop(); $('#camwrap').hidden = false; if (N && N.arStart) { N.arStart(); placePreview(); } else { $('#camwrap').textContent = 'Camera needs the Android app (demo walk here)'; demoCam(); } view.s = 40; }
    view.follow = true;
  }
  function stopSensors() { try { if (N) { N.gpsStop(); if (N.arRunning && N.arRunning()) N.arStop(); } } catch (e) { } demoStop(); }
  function showSetup() {
    phase = 'setup'; $('#setup').hidden = false; $('#live').hidden = false; $('#recbtns').hidden = true; $('#donebtns').hidden = true; $('#viewseg').hidden = true;
    $('#title').textContent = 'Walk & map';
    $('#spd').value = AUTO_STEP.gps[prefs.spd] || prefs.spd === 'tap' ? prefs.spd : 'normal';
    startSensors(); renderLive(); resize();
  }
  $('#spd').onchange = () => { prefs.spd = $('#spd').value; F.save('walkprefs', prefs); if (W) { W.speedAuto = prefs.spd; Walks.save(W); } renderLive(); };
  $('#spdtest').onclick = () => testSpeed(false);
  // Mark the border before walking: same as starting, but paused.
  $('#goarea').onclick = () => {
    if (mode === 'gps' && pendingOrigin.lat0 == null) { say('Waiting for GPS, so the map knows where you are.', 3500); return; }
    $('#go').onclick(); $('#pause').onclick(); setMarking(true); $('#toast').hidden = true;
  };
  document.querySelectorAll('.mode').forEach(b => b.onclick = () => {
    mode = b.dataset.mode;
    document.querySelectorAll('.mode').forEach(x => x.setAttribute('aria-pressed', x === b));
    $('#gpsopt').hidden = mode !== 'gps'; gps.kf = null; startSensors(); renderLive(); resize();
  });
  $('#acc').onchange = () => { gps.kf = null; };
  $('#go').onclick = () => {
    const name = $('#name').value.trim() || (mode === 'gps' ? 'GPS walk ' : 'Camera walk ') + new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    W = newWalk(name);
    if (mode === 'gps' && pendingOrigin.lat0 != null) { W.lat0 = pendingOrigin.lat0; W.lon0 = pendingOrigin.lon0; }
    phase = 'rec'; gap = true; recStart = Date.now();
    $('#setup').hidden = true; $('#recbtns').hidden = false; $('#title').textContent = name; view.follow = true; ar.match = null; speedMsg = ''; $('#pause').textContent = 'Pause';
    Walks.save(W); renderLive(); resize(); say('Recording — just walk', 2500);
  };
  $('#pause').onclick = () => {
    if (phase === 'rec') { phase = 'paused'; W.durBefore = (W.durBefore || 0) + Math.round((Date.now() - recStart) / 1000); W.dur = W.durBefore; Walks.save(W); $('#pause').textContent = 'Resume'; }
    else { phase = 'rec'; gap = true; recStart = Date.now(); $('#pause').textContent = 'Pause'; }
    renderLive();
  };
  const nothing = () => !W.samples.length && !(W.speeds || []).length && !hasArea();
  function finish() {
    if (phase === 'rec') W.durBefore = (W.durBefore || 0) + Math.round((Date.now() - recStart) / 1000);
    W.dur = W.durBefore || W.dur || 0; Walks.save(W);
  }
  $('#stop').onclick = () => {
    setMarking(false); finish(); stopSensors();
    if (nothing()) { Walks.remove(W.id); say('Nothing was recorded, so nothing was saved.', 4000); W = null; return showSetup(); }
    showDone(); say(W.samples.length && !hasArea() ? 'Saved. Tap Mark area to fill in your whole area.' : `Saved: ${W.samples.length} points`, 4000);
  };
  function showDone() {
    phase = 'done'; mode = W.mode; layer = (W.speeds || []).length > 1 ? 'speed' : W.samples.some(s => s.w) && !W.samples.some(s => s.c) ? 'wifi' : 'cell';
    $('#setup').hidden = true; $('#live').hidden = false; $('#recbtns').hidden = true; $('#donebtns').hidden = false; $('#viewseg').hidden = false;
    $('#camwrap').hidden = true; $('#title').textContent = W.name; placePreview();
    $('#more').hidden = W.mode !== 'gps';
    if (W.mode === 'gps') setBase(BASES[W.base] ? W.base : base);
    renderLive(); resize(); fit();
  }
  // Carry on a saved GPS walk: same origin, so new points land on the same map.
  $('#more').onclick = () => {
    if (!W || W.mode !== 'gps') return;
    setAligning(false); setMarking(false); setView('map');
    mode = 'gps'; gps.kf = null; gps.rejects = 0; startSensors();
    phase = 'rec'; gap = true; recStart = Date.now(); view.follow = true;
    $('#pause').textContent = 'Pause'; W.speedAuto = W.speedAuto || prefs.spd || 'normal'; $('#spd').value = W.speedAuto; speedMsg = '';
    $('#donebtns').hidden = true; $('#recbtns').hidden = false; $('#viewseg').hidden = true;
    renderLive(); resize(); say('Adding points — walk to where you want more readings', 3500);
  };
  $('#follow').onclick = fit;
  $('#del').onclick = () => {
    if (!confirm(`Delete “${W.name}” and all its readings? This can't be undone.`)) return;
    Walks.remove(W.id); location.href = 'rooms.html';
  };
  $('#back').onclick = () => {
    if (phase === 'rec' || phase === 'paused') {
      if (!confirm('Stop recording and save this walk?')) return;
      finish(); if (nothing()) Walks.remove(W.id);
    }
    stopSensors(); location.href = 'rooms.html';
  };

  /* ---------- export ---------- */
  const iso = t => new Date(t).toISOString();
  function csvText() {
    const gpsMode = W.mode === 'gps', head = ['time', gpsMode ? 'lat,lon,gps_accuracy_m,gps_altitude_m' : 'phone_height_m', 'x_east_m,z_south_m,mobile_dbm,network,operator,rsrq,sinr,wifi_dbm,wifi_ssid'];
    const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const rows = W.samples.map(s => [iso(s.t), gpsMode ? [s.lat, s.lon, s.acc, s.alt == null ? '' : s.alt].join(',') : (s.h == null ? '' : s.h), s.x, s.z,
      s.c ? s.c.dbm : '', s.c ? s.c.type : '', q(s.c ? s.c.op : ''), s.c && s.c.rsrq != null ? s.c.rsrq : '', s.c && s.c.sinr != null ? s.c.sinr : '', s.w ? s.w.rssi : '', q(s.w ? s.w.ssid : '')].join(','));
    return head.join(',') + '\n' + rows.join('\n') + '\n';
  }
  function geojsonText() {
    const line = [], lines = [];
    W.track.forEach(t => { if (!t) { if (line.length > 1) lines.push(line.slice()); line.length = 0; return; } const [la, lo] = m2ll(W, t[0], t[1]); line.push([+lo.toFixed(7), +la.toFixed(7)]); });
    if (line.length > 1) lines.push(line.slice());
    const feats = [{ type: 'Feature', properties: { name: W.name, kind: 'path', walked_m: Math.round(W.dist) }, geometry: { type: 'MultiLineString', coordinates: lines } }];
    if (hasArea()) feats.push({ type: 'Feature', properties: { name: W.name, kind: 'area', area_m2: Math.round(Rooms.area(W.area)) }, geometry: { type: 'Polygon', coordinates: [[...W.area, W.area[0]].map(p => { const [la, lo] = m2ll(W, p[0], p[1]); return [+lo.toFixed(7), +la.toFixed(7)]; })] } });
    (W.speeds || []).forEach(s => feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { kind: 'speed', time: iso(s.t), download_MB_per_s: s.mb, network: s.type, operator: s.op } }));
    W.samples.forEach(s => feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      properties: { time: iso(s.t), mobile_dbm: s.c ? s.c.dbm : null, network: s.c ? s.c.type : null, operator: s.c ? s.c.op : null, wifi_dbm: s.w ? s.w.rssi : null, gps_accuracy_m: s.acc } }));
    return JSON.stringify({ type: 'FeatureCollection', features: feats });
  }
  function speedCsv() {
    const gm = W.mode === 'gps';
    return `time,${gm ? 'lat,lon,' : ''}x_east_m,z_south_m,download_MB_per_s,response_ms,network,operator\n` + W.speeds.map(s => [iso(s.t), ...(gm ? [s.lat, s.lon] : []), s.x, s.z, s.mb, s.ms, s.type, '"' + String(s.op).replace(/"/g, '""') + '"'].join(',')).join('\n') + '\n';
  }
  function saveOut(name, text, mime) {
    if (N && N.exportFile) return N.exportFile(name, text, mime);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); return 'Downloads/' + name;
  }
  function saveData() {
    const base = Sheet.safe(W.name), out = [saveOut(base + '.csv', csvText(), 'text/csv')];
    if ((W.speeds || []).length) out.push(saveOut(base + ' speed.csv', speedCsv(), 'text/csv'));
    if (W.mode === 'gps') out.push(saveOut(base + '.geojson', geojsonText(), 'application/geo+json'));
    return out;
  }
  // The corners of the marked area, with every kind of coordinate.
  const cornerPts = () => (hasArea() ? W.area : []).map(([x, z], i) => {
    const p = { n: 'C' + (i + 1), x, z, e: 1000 + x - W.area[0][0], no: 1000 - (z - W.area[0][1]) };
    if (W.mode === 'gps') { const [la, lo] = m2ll(W, x, z), u = SM.utm(la, lo); Object.assign(p, { lat: la, lon: lo, ue: u.e, uno: u.n, zone: u.zone + u.hemi }); }
    return p;
  });
  async function savePhoto() {
    const pts = cornerPts(), gm = W.mode === 'gps', bg = gm && Sheet.prefs.bg !== 'none', was = base;
    if (gm) pts.forEach(p => { p.e = p.ue; p.no = p.uno; });
    if (bg) base = Sheet.prefs.bg;
    try {
      const R = readings(layer), c = await Sheet.render({
        title: W.name, sub: `${new Date(W.created).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })} · ${LAYERS[layer].name}${R.length ? ` average ${fmtV(layer, stats(layer).avg)}` : ''}`,
        pts, border: pts.map((_, i) => i), north: topNorth(), credit: bg ? BASES[base].plain : '', extent: hasArea() ? [] : W.track.filter(Boolean).concat(W.samples.map(s => [s.x, s.z])),
        ground: bg ? (k, x0, z0, x1, z1, ppm, map) => drawBase(k, W, x0, z0, x1, z1, ppm, map) : null,
        under: (k, map, ppm) => {
          const H = hasArea() ? areaHeat() : null;
          if (H && H.img) { k.save(); k.beginPath(); W.area.forEach((p, i) => { const q = map(p[0], p[1]); i ? k.lineTo(...q) : k.moveTo(...q); }); k.clip(); k.globalAlpha = .5; const [X, Y] = map(H.x0, H.z0); k.drawImage(H.img, X, Y, H.w * ppm, H.h * ppm); k.restore(); }
          R.forEach(([x, z, v]) => { const [X, Y] = map(x, z); k.beginPath(); k.arc(X, Y, 8, 0, 7); k.fillStyle = css(rgbOf(layer, v)); k.fill(); k.lineWidth = 2; k.strokeStyle = 'rgba(0,0,0,.4)'; k.stroke(); });
        },
        foot: [gm ? 'Corners placed on the map or by phone GPS: positions are good to a few metres. Not for legal boundaries.' : 'Measured by phone camera tracking. Not for legal boundaries.']
      });
      return Sheet.savePng(Sheet.safe(W.name) + ' ' + Date.now().toString(36) + '.png', c);
    } finally { base = was; requestDraw(); }
  }
  function saveCad() {
    const pts = cornerPts(), utm = W.mode === 'gps' && Sheet.prefs.utm; if (utm) pts.forEach(p => { p.e = p.ue; p.no = p.uno; });
    const len = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), n = pts.length;
    return Sheet.saveText(Sheet.safe(W.name) + '.dxf', SM.dxf({ pts, border: pts.map((_, i) => i), dims: pts.map((p, i) => ({ a: i, b: (i + 1) % n, text: Sheet.lens(len(p, pts[(i + 1) % n]))[0] })), notes: [W.name, ...Sheet.areas(SM.area(W.area)).map(a => a[1]), utm ? 'UTM zone ' + pts[0].zone + ' WGS84' : 'Site grid, metres'] }), 'application/dxf');
  }
  $('#exp').onclick = () => {
    if (!hasArea()) say('Mark your area first to get its sides and area on the photo.', 3500);
    Sheet.dialog({ say, hasMap: W.mode === 'gps', hasUtm: W.mode === 'gps', photo: savePhoto, cad: hasArea() ? saveCad : null, data: saveData, dataName: 'all readings' });
  };

  /* ---------- desktop demo (no Android bridge) ---------- */
  let demoT = null;
  function demoStop() { clearInterval(demoT); demoT = null; }
  function demoGps() {
    demoStop(); let t = 0; const o = { lat: 51.7590, lon: -1.2570 };
    demoT = setInterval(() => {
      t += 1; const a = t / 90, r = 110 + 40 * Math.sin(a * 3);
      demo.x = Math.cos(a) * r; demo.z = Math.sin(a) * r * 0.7;
      const acc = 3 + Math.random() * 3, nx = demo.x + (Math.random() - .5) * acc, nz = demo.z + (Math.random() - .5) * acc;
      window.__gps({ lat: o.lat - nz / RE / D2R, lon: o.lon + nx / (RE * Math.cos(o.lat * D2R)) / D2R, acc, sats: 14, t: Date.now() });
    }, 1000);
    window.__gpsState('running', '');
  }
  function demoCam() {
    demoStop(); let t = 0; window.__arState('running', '');
    demoT = setInterval(() => {
      t += 1; const a = t / 30; demo.x = 2 + Math.cos(a) * 2.2 + Math.cos(a * 2.3) * 0.6; demo.z = 1.5 + Math.sin(a) * 1.6;
      window.__arPose({ tracking: 'TRACKING', x: demo.x, y: 1.3, z: demo.z, fx: -Math.sin(a), fz: Math.cos(a), floor: 0 });
    }, 250);
  }

  /* ---------- go ---------- */
  window.__demoSpeed = () => 5 + 4.5 * Math.sin(demo.x / 45) + 2 * Math.cos(demo.z / 35);
  setInterval(tick, 1000);
  if (openId) {
    W = F.load('walk_' + openId);
    if (!W) { say('That walk could not be found.'); showSetup(); }
    else { trueMetres(W); live.cell = readCell(); showDone(); }
  } else showSetup();
  window.__walk = { get W() { return W; }, get topo() { return topo; }, dial, toS, toM, setMarking, testSpeed, view, gps, ar, setView, fit, here };
})();
