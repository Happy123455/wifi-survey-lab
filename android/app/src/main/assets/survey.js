/* Wi-Fi + mobile-data signal survey on top of a 3D room map.
   Room coordinates are metres: x = east, y = up, z = south.
   Default room is the Marble Bedroom Suite: bedroom inner faces x 0.06..3.54, z 0.06..4.94;
   ensuite x 3.66..5.56, z 2.05..4.94; ceiling 3.0 m. A page can set window.__roomShape =
   { id, name, ceil, corners: [[x, z], ...], ar } first to survey a room captured with the camera. */
(function () {
  'use strict';
  const N = window.Native || null; // Android bridge (null when opened in a desktop browser)

  /* ---------- room shape ---------- */
  const RS = window.__roomShape || null;
  const CEIL = RS ? RS.ceil : 3.0;
  const rect = r => [[r[0], r[2]], [r[1], r[2]], [r[1], r[3]], [r[0], r[3]]];
  // Floor outlines; the bedroom's third one is the doorway strip between bedroom and ensuite.
  const POLYS = RS ? [RS.corners] : [[0.06, 3.54, 0.06, 4.94], [3.66, 5.56, 2.05, 4.94], [3.54, 3.66, 3.66, 4.2]].map(rect);
  const OUTLINES = RS ? POLYS : POLYS.slice(0, 2);
  const B = (() => {
    const xs = POLYS.flat().map(p => p[0]), zs = POLYS.flat().map(p => p[1]);
    return { x0: Math.min(...xs) - 0.12, x1: Math.max(...xs) + 0.12, z0: Math.min(...zs) - 0.12, z1: Math.max(...zs) + 0.12 };
  })();
  function inPoly(P, x, z) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, zi] = P[i], [xj, zj] = P[j];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
    }
    return c;
  }
  function edgeDist(P, x, z) {
    let d = Infinity;
    for (let i = 0; i < P.length; i++) {
      const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], ex = bx - ax, ez = bz - az, L = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L));
      d = Math.min(d, Math.hypot(x - ax - t * ex, z - az - t * ez));
    }
    return d;
  }
  const inside = (x, z) => POLYS.some(P => inPoly(P, x, z));

  /* ---------- colour scales ---------- */
  const STOPS = ['#d7301f', '#fc8d59', '#fee08b', '#91cf60', '#1a9850'];
  const LAYERS = {
    wifi: { name: 'Wi-Fi', dbm: [-90, -80, -70, -60, -50], words: ['Very weak', 'Weak', 'Fair', 'Good', 'Excellent'] },
    cell: { name: 'Mobile', dbm: [-120, -110, -100, -90, -80], words: ['Very weak', 'Weak', 'Fair', 'Good', 'Excellent'] },
    speed: { name: 'Speed', dbm: Speed.STOPS, words: Speed.WORDS } // mobile-data download, MB/s
  };
  const fmtV = (L, v) => (L === 'speed' ? Speed.fmt(v) : `${Math.round(v)} dBm`);
  const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const STOP_RGB = STOPS.map(hex);
  function colorFor(layer, v, out) {
    const s = LAYERS[layer].dbm;
    let t;
    if (v <= s[0]) t = 0; else if (v >= s[4]) t = 4;
    else { let i = 0; while (v > s[i + 1]) i++; t = i + (v - s[i]) / (s[i + 1] - s[i]); }
    const i = Math.min(3, Math.floor(t)), f = t - i, a = STOP_RGB[i], b = STOP_RGB[i + 1];
    out[0] = a[0] + (b[0] - a[0]) * f; out[1] = a[1] + (b[1] - a[1]) * f; out[2] = a[2] + (b[2] - a[2]) * f;
    return out;
  }
  function quality(layer, v) {
    if (v == null) return { word: 'No signal', color: '#888' };
    const s = LAYERS[layer].dbm; let i = 0;
    for (let k = 0; k < 5; k++) if (v >= (layer === 'speed' ? s[k] * 0.75 : s[k] - 5)) i = k;
    if (v < s[0]) i = 0;
    return { word: LAYERS[layer].words[i], color: STOPS[i] };
  }

  /* ---------- native readings ---------- */
  let fakeT = 0;
  function readWifi() {
    if (N) { try { return JSON.parse(N.wifi()); } catch (e) { return null; } }
    fakeT += 0.3; return { rssi: Math.round(-58 + 9 * Math.sin(fakeT)), ssid: 'Demo Wi-Fi', freq: 5180, link: 433 };
  }
  function readCell() {
    if (N) { try { return JSON.parse(N.cell()); } catch (e) { return null; } }
    return { dbm: Math.round(-98 + 7 * Math.cos(fakeT)), type: 'LTE', op: 'Demo', level: 2 };
  }
  const store = RS && window.Rooms ? {
    load() { return window.Rooms.file.load('survey_' + RS.id); },
    save(d) { window.Rooms.file.save('survey_' + RS.id, d); }
  } : {
    load() { try { return JSON.parse((N ? N.load() : localStorage.getItem('sv-data')) || 'null'); } catch (e) { return null; } },
    save(d) { const s = JSON.stringify(d); try { if (N) N.save(s); else localStorage.setItem('sv-data', s); } catch (e) {} }
  };

  /* ---------- state ---------- */
  const saved = store.load() || {};
  const S = {
    samples: Array.isArray(saved.samples) ? saved.samples : [],
    spins: Array.isArray(saved.spins) ? saved.spins : [],
    layer: saved.layer || 'wifi',
    view: saved.view || 'cloud',     // cloud | slice | points
    height: saved.height || 1.0,
    slice: Math.min(saved.slice || 1.0, CEIL - 0.1),
    bodyFix: !!saved.bodyFix,        // show the "without your body" estimate
    live: { wifi: null, cell: null },
    busy: false
  };
  const persist = () => store.save({ samples: S.samples, spins: S.spins, layer: S.layer, view: S.view, height: S.height, slice: S.slice, bodyFix: S.bodyFix });

  const okW = w => (w && w.rssi > -127 && w.rssi < 0 ? w.rssi : null);
  const okC = c => (c && typeof c.dbm === 'number' && c.dbm < 0 && c.dbm > -150 ? c.dbm : null);
  const avg = a => (a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : null);
  const wrap360 = d => ((d % 360) + 360) % 360;
  const COMPASS = ['top', 'top-right', 'right', 'bottom-right', 'bottom', 'bottom-left', 'left', 'top-left'];
  const mapDir = deg => COMPASS[Math.round(wrap360(deg) / 45) % 8];

  /* ---------- wait for the map ---------- */
  function boot() {
    if (!window.__room || !window.THREE) return setTimeout(boot, 200);
    init(window.__room, window.THREE);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  function init(room, THREE) {
    const { scene, cam, renderer } = room;
    const canvas = renderer.domElement;

    // Start in the top-down plan view with the map's own panel folded away.
    const panel = document.getElementById('panel');
    if (panel && !panel.classList.contains('collapsed') && document.getElementById('collapse')) document.getElementById('collapse').click();
    room.setMode('plan');
    const isPlan = () => cam.fov === 32, isWalk = () => cam.fov === 70;

    /* ----- 3D layers ----- */
    const G = new THREE.Group(); G.name = 'Signal_Survey'; scene.add(G);
    const dot = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.55, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
    })();

    // Cloud: a 3D grid of soft dots filling the room volume.
    const STEP = 0.22, YS = [];
    for (let y = 0.15; y < CEIL; y += 0.3) YS.push(+y.toFixed(2));
    const grid = [];
    for (let x = B.x0 + STEP / 2; x < B.x1; x += STEP) for (let z = B.z0 + STEP / 2; z < B.z1; z += STEP)
      if (inside(x, z)) YS.forEach(y => grid.push(x, y, z));
    const cloudGeo = new THREE.BufferGeometry();
    cloudGeo.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
    cloudGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(grid.length), 3));
    const cloud = new THREE.Points(cloudGeo, new THREE.PointsMaterial({ size: 0.17, map: dot, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true, toneMapped: false }));
    cloud.renderOrder = 5; G.add(cloud);

    // Slice: a horizontal heat sheet at a chosen height.
    const TW = 144, TH = Math.round(TW * (B.z1 - B.z0) / (B.x1 - B.x0));
    const sc = document.createElement('canvas'); sc.width = TW; sc.height = TH;
    const sctx = sc.getContext('2d'); const sImg = sctx.createImageData(TW, TH);
    const sTex = new THREE.CanvasTexture(sc); sTex.encoding = THREE.sRGBEncoding;
    const slice = new THREE.Mesh(new THREE.PlaneGeometry(B.x1 - B.x0, B.z1 - B.z0),
      new THREE.MeshBasicMaterial({ map: sTex, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    slice.rotation.x = -Math.PI / 2; slice.position.set((B.x0 + B.x1) / 2, S.slice, (B.z0 + B.z1) / 2);
    slice.renderOrder = 6; G.add(slice);

    // Terrain: a topographic surface where height = signal strength, with contour lines.
    // It floats just above the room in 3D views and lies flat on the floor in the top view.
    const TS = 0.08, TNX = Math.round((B.x1 - B.x0) / TS) + 1, TNZ = Math.round((B.z1 - B.z0) / TS) + 1, RELIEF = 1.2;
    const terrain = new THREE.Group(); terrain.visible = false; G.add(terrain);
    const tPos = new Float32Array(TNX * TNZ * 3), tCol = new Float32Array(TNX * TNZ * 3), tIn = new Uint8Array(TNX * TNZ), tVal = new Float32Array(TNX * TNZ);
    const nearRoom = (x, z) => inside(x, z) || POLYS.some(P => edgeDist(P, x, z) < TS * 0.75);
    for (let j = 0; j < TNZ; j++) for (let i = 0; i < TNX; i++) {
      const n = j * TNX + i, x = B.x0 + i * TS, z = B.z0 + j * TS;
      tPos[n * 3] = x; tPos[n * 3 + 2] = z; tIn[n] = nearRoom(x, z) ? 1 : 0;
    }
    const tIdx = [];
    for (let j = 0; j < TNZ - 1; j++) for (let i = 0; i < TNX - 1; i++) {
      const a = j * TNX + i, b = a + 1, c = a + TNX + 1, d = a + TNX;
      if (tIn[a] && tIn[b] && tIn[c] && tIn[d]) tIdx.push(a, d, b, b, d, c);
    }
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3)); tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3)); tGeo.setIndex(tIdx);
    const tMesh = new THREE.Mesh(tGeo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    terrain.add(tMesh);
    const tLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x1f2226, transparent: true, opacity: 0.6 }));
    terrain.add(tLines);
    OUTLINES.forEach(P => { // room outline at the base, so the relief reads against the floor plan
      const o = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(P.map(([x, z]) => new THREE.Vector3(x, 0, z))),
        new THREE.LineBasicMaterial({ color: 0x2b6cff, transparent: true, opacity: .7 }));
      terrain.add(o);
    });
    const tLabels = new THREE.Group(); terrain.add(tLabels);
    function label(text, color) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 96; const g = c.getContext('2d');
      g.fillStyle = 'rgba(31,34,38,.88)'; g.beginPath(); g.roundRect ? g.roundRect(8, 14, 240, 68, 34) : g.rect(8, 14, 240, 68); g.fill();
      g.fillStyle = color; g.beginPath(); g.arc(46, 48, 14, 0, 7); g.fill();
      g.fillStyle = '#f6f3ec'; g.font = '600 40px sans-serif'; g.textBaseline = 'middle'; g.fillText(text, 72, 50);
      const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false }));
      s.scale.set(0.62, 0.23, 1); s.renderOrder = 12; return s;
    }
    let terrainInfo = null;
    function buildTerrain(P) {
      let lo = Infinity, hi = -Infinity, iLo = 0, iHi = 0;
      for (let n = 0; n < tVal.length; n++) {
        if (!tIn[n]) continue;
        const v = idw(P, tPos[n * 3], S.slice, tPos[n * 3 + 2]); tVal[n] = v;
        if (v < lo) { lo = v; iLo = n; } if (v > hi) { hi = v; iHi = n; }
      }
      const speedy = S.layer === 'speed';
      // signal: stretched to the data, at least 10 dB tall; speed: from 0, so twice as high is twice as fast
      const span = speedy ? Math.max(0.5, hi) : Math.max(10, hi - lo), base = speedy ? 0 : lo - (span - (hi - lo)) / 2;
      const elev = v => (v - base) / span * RELIEF;
      for (let n = 0; n < tVal.length; n++) {
        if (!tIn[n]) { tPos[n * 3 + 1] = 0; continue; }
        tPos[n * 3 + 1] = elev(tVal[n]); colorFor(S.layer, tVal[n], rgb);
        tCol[n * 3] = lin(rgb[0]); tCol[n * 3 + 1] = lin(rgb[1]); tCol[n * 3 + 2] = lin(rgb[2]);
      }
      tGeo.attributes.position.needsUpdate = true; tGeo.attributes.color.needsUpdate = true; tGeo.computeVertexNormals(); tGeo.computeBoundingSphere();
      // contour lines (marching squares), every 2 or 5 dB
      const step = speedy ? [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20].find(q => (hi - lo) / q <= 10) || 50 : hi - lo > 20 ? 5 : 2, seg = [];
      for (let L = Math.ceil(lo / step) * step; L <= hi; L += step) {
        const y = elev(L) + 0.012;
        for (let j = 0; j < TNZ - 1; j++) for (let i = 0; i < TNX - 1; i++) {
          const q = [j * TNX + i, j * TNX + i + 1, (j + 1) * TNX + i + 1, (j + 1) * TNX + i];
          if (!(tIn[q[0]] && tIn[q[1]] && tIn[q[2]] && tIn[q[3]])) continue;
          const hit = [];
          for (let e = 0; e < 4; e++) {
            const a = q[e], b = q[(e + 1) % 4], va = tVal[a] - L, vb = tVal[b] - L;
            if ((va < 0) !== (vb < 0)) { const t = va / (va - vb); hit.push(tPos[a * 3] + (tPos[b * 3] - tPos[a * 3]) * t, y, tPos[a * 3 + 2] + (tPos[b * 3 + 2] - tPos[a * 3 + 2]) * t); }
          }
          if (hit.length >= 6) seg.push(...hit.slice(0, 6)); if (hit.length === 12) seg.push(...hit.slice(6));
        }
      }
      tLines.geometry.dispose(); const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)); tLines.geometry = lg;
      tLabels.children.slice().forEach(s => { tLabels.remove(s); s.material.map.dispose(); s.material.dispose(); });
      [[iHi, hi], [iLo, lo]].forEach(([n, v]) => {
        const s = label(fmtV(S.layer, v), quality(S.layer, v).color);
        s.position.set(tPos[n * 3], elev(v) + 0.22, tPos[n * 3 + 2]); tLabels.add(s);
      });
      terrainInfo = { lo: fmtV(S.layer, lo), hi: fmtV(S.layer, hi), step: speedy ? step + ' MB/s' : step + ' dB' };
    }

    // Tapped points: a dot at the measured height plus a stalk to the floor.
    const markers = new THREE.Group(); G.add(markers);
    const mGeo = new THREE.SphereGeometry(0.07, 16, 12);
    const pending = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.17, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .95, side: THREE.DoubleSide, depthTest: false }));
    pending.rotation.x = -Math.PI / 2; pending.visible = false; pending.renderOrder = 9; G.add(pending);
    // Camera-recorded points: many small dots, drawn as one object.
    const camPts = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 0.1, map: dot, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
    camPts.renderOrder = 8; camPts.userData.maxY = 1; G.add(camPts);
    // Spin-test arrows: where the signal is strongest from each spin spot.
    const arrows = new THREE.Group(); G.add(arrows);
    // "You are here" while the camera is tracking.
    const you = new THREE.Group(); you.visible = false; G.add(you);
    const BLUE = 0x2b6cff;
    const youCone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: BLUE, toneMapped: false, depthTest: false }));
    youCone.renderOrder = 10; you.add(youCone);
    const youRing = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.22, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: BLUE, transparent: true, opacity: .6, toneMapped: false, side: THREE.DoubleSide }));
    G.add(youRing); youRing.visible = false;

    /* ----- values, body correction, interpolation ----- */
    const rawOf = (s, L) => (L === 'speed' ? s.speed && s.speed.mb : L === 'wifi' ? (s.wifi && s.wifi.rssi) : (s.cell && s.cell.dbm));
    function nearestSpin(x, z, L) {
      let best = null, bd = Infinity;
      S.spins.forEach(sp => { if (!sp[L]) return; const d = (sp.x - x) ** 2 + (sp.z - z) ** 2; if (d < bd) { bd = d; best = sp; } });
      return best;
    }
    // Your body costs the most when the signal comes from behind you. With a spin test nearby we know
    // where "behind" is, so add back the blocked part: loss/2 * (1 - cos(angle between facing and signal)).
    function valueOf(s) {
      const v = rawOf(s, S.layer);
      if (typeof v !== 'number' || S.layer === 'speed' || !S.bodyFix || s.heading == null) return v;
      const sp = nearestSpin(s.x, s.z, S.layer); if (!sp) return v;
      const r = sp[S.layer], d = (s.heading - r.dir) * Math.PI / 180;
      return Math.round(v + r.loss / 2 * (1 - Math.cos(d)));
    }
    function pts() { return S.samples.map(s => [s.x, s.y, s.z, valueOf(s)]).filter(p => typeof p[3] === 'number' && (S.layer === 'speed' || (p[3] > -140 && p[3] < 0))); }
    function idw(P, x, y, z) {
      let num = 0, den = 0;
      for (let i = 0; i < P.length; i++) {
        const p = P[i], dx = x - p[0], dy = (y - p[1]) * 1.3, dz = z - p[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 1e-4) return p[3];
        const w = 1 / (d2 * Math.sqrt(d2) + 0.02); // power 3: local, but smooth
        num += w * p[3]; den += w;
      }
      return num / den;
    }

    const rgb = [0, 0, 0];
    const lin = c => Math.pow(c, 2.2); // scene renders in sRGB, so feed it linear colours
    const colOf = v => (typeof v === 'number' ? colorFor(S.layer, v, [0, 0, 0]).map(lin) : [.5, .5, .5]);
    function rebuild() {
      const P = pts(), has = P.length > 0;
      if (has && S.view === 'cloud') {
        const pos = cloudGeo.attributes.position.array, col = cloudGeo.attributes.color.array;
        for (let i = 0; i < pos.length; i += 3) { colorFor(S.layer, idw(P, pos[i], pos[i + 1], pos[i + 2]), rgb); col[i] = lin(rgb[0]); col[i + 1] = lin(rgb[1]); col[i + 2] = lin(rgb[2]); }
        cloudGeo.attributes.color.needsUpdate = true;
      }
      if (has && S.view === 'slice') {
        const d = sImg.data;
        for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
          const x = B.x0 + (i + .5) / TW * (B.x1 - B.x0), z = B.z0 + (j + .5) / TH * (B.z1 - B.z0), k = (j * TW + i) * 4;
          if (!inside(x, z)) { d[k + 3] = 0; continue; }
          colorFor(S.layer, idw(P, x, S.slice, z), rgb);
          d[k] = rgb[0] * 255; d[k + 1] = rgb[1] * 255; d[k + 2] = rgb[2] * 255; d[k + 3] = 255;
        }
        sctx.putImageData(sImg, 0, 0); sTex.needsUpdate = true;
      }
      if (has && S.view === 'terrain') buildTerrain(P);
      slice.position.y = S.slice;
      // tapped points
      markers.children.slice().forEach(m => { markers.remove(m); m.material.dispose(); if (m.geometry !== mGeo) m.geometry.dispose(); });
      S.samples.filter(s => s.src !== 'cam').forEach(s => {
        const c = new THREE.Color().fromArray(colOf(valueOf(s)));
        const m = new THREE.Mesh(mGeo, new THREE.MeshBasicMaterial({ color: c, toneMapped: false })); m.position.set(s.x, s.y, s.z); m.userData.y = s.y; m.renderOrder = 8; markers.add(m);
        markers.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(s.x, 0.01, s.z), new THREE.Vector3(s.x, s.y, s.z)]), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: .8 })));
      });
      // camera points
      const cs = S.samples.filter(s => s.src === 'cam'), cp = [], cc = []; let maxY = 0.1;
      cs.forEach(s => { cp.push(s.x, s.y, s.z); cc.push(...colOf(valueOf(s))); maxY = Math.max(maxY, s.y); });
      camPts.geometry.dispose(); const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
      camPts.geometry = g; camPts.userData.maxY = maxY;
      // spin arrows
      arrows.children.slice().forEach(a => { arrows.remove(a); a.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); });
      S.spins.forEach(sp => {
        const r = sp[S.layer]; if (!r) return;
        const th = r.dir * Math.PI / 180, len = 0.5 + Math.min(1, r.loss / 12) * 0.6;
        const a = new THREE.ArrowHelper(new THREE.Vector3(Math.sin(th), 0, -Math.cos(th)), new THREE.Vector3(sp.x, 0.06, sp.z), len, BLUE, 0.22, 0.16);
        a.traverse(o => { if (o.material) { o.material.toneMapped = false; o.material.depthTest = false; } o.renderOrder = 9; });
        arrows.add(a);
      });
      cloud.visible = has && S.view === 'cloud';
      slice.visible = has && S.view === 'slice';
      terrain.visible = has && S.view === 'terrain';
      if (S.view === 'terrain') { markers.visible = camPts.visible = false; } else { markers.visible = camPts.visible = true; }
      renderStats(P); renderSpin();
    }
    let rbT = null;
    function rebuildSoon() { if (rbT) return; rbT = setTimeout(() => { rbT = null; rebuild(); persist(); }, 1200); }

    /* ----- UI ----- */
    const $ = s => document.querySelector(s);
    const sheet = document.createElement('section'); sheet.id = 'sv-sheet'; sheet.setAttribute('aria-label', 'Signal survey');
    const ticks = l => LAYERS[l].dbm.map(v => `<span>${v}</span>`).join('');
    sheet.innerHTML = `
      <div class="sv-live">
        <button class="sv-tile" data-layer="wifi" aria-pressed="false"><div class="k" id="sv-wk">Wi-Fi</div><div class="v" id="sv-wv">–</div><div class="q" id="sv-wq"></div></button>
        <button class="sv-tile" data-layer="cell" aria-pressed="false"><div class="k" id="sv-ck">Mobile data</div><div class="v" id="sv-cv">–</div><div class="q" id="sv-cq"></div></button>
 <button class="sv-tile" data-layer="speed" aria-pressed="false"><div class="k">Speed</div><div class="v" id="sv-sv">–</div><div class="q" id="sv-sq"></div></button>
        <button class="sv-btn" id="sv-min" aria-expanded="true">Hide</button>
      </div>
      <div id="sv-perm" class="sv-note" hidden></div>
      <div id="sv-ar">
        <div class="sv-note" id="sv-arstat"></div>
        <div class="sv-row">
          <button class="sv-btn primary" id="sv-arstart">Walk with camera</button>
          <button class="sv-btn" id="sv-arpause" hidden>Pause</button>
          <button class="sv-btn primary" id="sv-spin" hidden>Spin test</button>
          <button class="sv-btn" id="sv-speed" hidden>Test speed here</button>
          <button class="sv-btn" id="sv-realign" hidden>Re-align</button>
          <button class="sv-btn danger" id="sv-arstop" hidden>Stop camera</button>
        </div>
      </div>
      <div class="sv-note" id="sv-how"></div>
      <div class="sv-more sv-row" id="sv-hrow"><span class="sv-lbl">Phone at</span><div class="sv-seg" id="sv-h">
        <button data-h="0.3">Floor 0.3 m</button><button data-h="1.0">Waist 1 m</button><button data-h="1.7">Head 1.7 m</button></div></div>
      <div class="sv-more sv-row"><span class="sv-lbl">Show</span><div class="sv-seg" id="sv-view">
        <button data-v="cloud">3D cloud</button><button data-v="slice">Height slice</button><button data-v="terrain">Terrain</button><button data-v="points">Points only</button></div></div>
      <div class="sv-more sv-row" id="sv-bodyrow"><span class="sv-lbl">Body</span><div class="sv-seg">
        <button data-body="0">As measured</button><button data-body="1">Without my body (estimate)</button></div></div>
      <div class="sv-more sv-row" id="sv-slicerow"><span class="sv-lbl">Height</span><input type="range" id="sv-slice" min="0.1" max="${(CEIL - 0.1).toFixed(1)}" step="0.1"><b id="sv-slicev"></b></div>
      <div class="sv-more sv-legend"><div class="sv-bar" style="background:linear-gradient(90deg,${STOPS.join(',')})"></div><div class="sv-ticks" id="sv-ticks"></div></div>
      <div class="sv-more sv-spin" id="sv-spinres" hidden></div>
      <div class="sv-more sv-note" id="sv-stats"></div>
      <div class="sv-more sv-row">
        <button class="sv-btn" id="sv-rooms">Rooms</button><button class="sv-btn primary" id="sv-view3d">Dollhouse 3D</button><button class="sv-btn" id="sv-plan">Top view</button><button class="sv-btn" id="sv-north">Edit north</button>
        <button class="sv-btn" id="sv-undo">Undo</button><button class="sv-btn" id="sv-export">Share data</button><button class="sv-btn danger" id="sv-clear">Clear</button>
      </div>`;
    document.body.appendChild(sheet);
    const toast = document.createElement('div'); toast.id = 'sv-toast'; toast.hidden = true; document.body.appendChild(toast);
    let toastT; function say(msg, ms) { toast.textContent = msg; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => toast.hidden = true, ms || 2600); }

    function fold(m) { sheet.classList.toggle('min', m); const b = $('#sv-min'); b.textContent = m ? 'More' : 'Hide'; b.setAttribute('aria-expanded', !m); }
    function syncSheetHeight() { document.documentElement.style.setProperty('--sheet-h', sheet.offsetHeight + 10 + 'px'); }
    new ResizeObserver(syncSheetHeight).observe(sheet);

    function renderUI() {
      document.querySelectorAll('[data-layer]').forEach(b => b.setAttribute('aria-pressed', b.dataset.layer === S.layer));
      document.querySelectorAll('[data-h]').forEach(b => b.setAttribute('aria-pressed', Math.abs(+b.dataset.h - S.height) < 0.01));
      document.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.view));
      document.querySelectorAll('[data-body]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.body === '1') === S.bodyFix));
      $('#sv-bodyrow').hidden = !S.spins.some(sp => sp[S.layer]);
      $('#sv-hrow').hidden = AR.phase === 'rec' || AR.phase === 'paused';
      $('#sv-slicerow').hidden = S.view !== 'slice' && S.view !== 'terrain';
      $('#sv-slice').value = S.slice; $('#sv-slicev').textContent = S.slice.toFixed(1) + ' m';
      $('#sv-ticks').innerHTML = ticks(S.layer).replace(/<span>/, '<span>≤').replace(/<span>(-?[\d.]+)<\/span>$/, `<span>≥$1 ${S.layer === 'speed' ? 'MB/s' : 'dBm'}</span>`);
      $('#sv-undo').disabled = !S.samples.length;
      $('#sv-clear').disabled = $('#sv-export').disabled = !S.samples.length && !S.spins.length;
      $('#sv-how').hidden = AR.on;
      $('#sv-how').innerHTML = S.busy ? '<b>Measuring… hold the phone still.</b>'
        : `<b>By hand:</b> stand somewhere, hold the phone at <b>${S.height.toFixed(1)} m</b>, then <b>tap the floor where you are standing</b>.${S.layer === 'speed' ? ' Each tap also tests your mobile-data speed (up to 8 MB).' : ' Choose <b>Speed</b> above to measure MB/s.'} ${S.samples.length ? `<b>${S.samples.length}</b> point${S.samples.length > 1 ? 's' : ''} so far.` : ''}`;
      renderAR();
    }
    function renderStats(P) {
      const el = $('#sv-stats'); const L = S.layer === 'speed' ? 'Mobile speed' : LAYERS[S.layer].name;
      if (!P.length) { el.textContent = S.samples.length ? `No ${L} readings in the saved points.` : ''; return; }
      let best = P[0], worst = P[0], sum = 0; P.forEach(p => { if (p[3] > best[3]) best = p; if (p[3] < worst[3]) worst = p; sum += p[3]; });
      const where = p => `${p[0].toFixed(1)} m from left, ${p[2].toFixed(1)} m from top, ${p[1].toFixed(1)} m up`;
      el.innerHTML = `${L}${S.bodyFix ? ' without your body (estimate)' : ''}: average <b>${fmtV(S.layer, sum / P.length)}</b> over ${P.length} points · ${S.layer === 'speed' ? 'fastest' : 'strongest'} <b>${fmtV(S.layer, best[3])}</b> (${where(best)}) · ${S.layer === 'speed' ? 'slowest' : 'weakest'} <b>${fmtV(S.layer, worst[3])}</b> (${where(worst)}).${S.layer === 'speed' ? '' : ' Closer to 0 is stronger.'}`
        + (S.view === 'terrain' && terrainInfo ? `<br><b>Terrain</b> at ${S.slice.toFixed(1)} m: hills are ${S.layer === 'speed' ? 'fast, valleys slow' : 'strong signal, valleys weak'}; lines every ${terrainInfo.step} from ${terrainInfo.lo} to ${terrainInfo.hi}.` : '');
    }
    function renderSpin() {
      const el = $('#sv-spinres'); const list = S.spins.filter(sp => sp[S.layer]);
      el.hidden = !list.length; if (!list.length) return;
      const sp = list[list.length - 1], r = sp[S.layer], L = LAYERS[S.layer].name;
      const vals = r.bins.filter(v => v != null), lo = Math.min(...vals), hi = Math.max(...vals);
      const P = (deg, rad) => [60 + rad * Math.sin(deg * Math.PI / 180), 60 - rad * Math.cos(deg * Math.PI / 180)];
      const poly = r.bins.map((v, i) => v == null ? null : P(i * 30 + 15, 14 + 38 * (v - lo) / ((hi - lo) || 1))).filter(Boolean).map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
      const tip = P(r.dir, 50), mean = list.reduce((s, x) => s + x[S.layer].loss, 0) / list.length;
      el.innerHTML = `<svg viewBox="0 0 120 120" width="104" height="104" aria-hidden="true">
          <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" stroke-opacity=".15"/><circle cx="60" cy="60" r="26" fill="none" stroke="currentColor" stroke-opacity=".1"/>
          <polygon points="${poly}" fill="#2b6cff" fill-opacity=".18" stroke="#2b6cff" stroke-width="1.5"/>
          <line x1="60" y1="60" x2="${tip[0].toFixed(1)}" y2="${tip[1].toFixed(1)}" stroke="#2b6cff" stroke-width="3" stroke-linecap="round"/>
          <text x="60" y="9" text-anchor="middle" font-size="8" fill="currentColor" opacity=".55">map top</text></svg>
        <div class="sv-note"><b>Your body: about ${r.loss.toFixed(0)} dB</b> of ${L} lost when you face away (${hi} → ${lo} dBm while turning).
          Strongest when you face the <b>${mapDir(r.dir)}</b> of the map (blue arrow), so the signal most likely arrives from that side.
          ${list.length > 1 ? `Average over ${list.length} spin tests: ${mean.toFixed(0)} dB.` : 'Do 2–3 spins in different spots to confirm.'}</div>`;
    }
    let speedLive = null;
    function renderSpeed() {
      const l = S.samples.filter(s => s.speed), v = speedLive != null ? speedLive : l.length ? l[l.length - 1].speed.mb : null, q = quality('speed', v);
      $('#sv-sv').innerHTML = v == null ? '–' : `${Speed.parts(v)[0]} <small>${Speed.parts(v)[1]}</small>`;
      $('#sv-sq').innerHTML = speedLive != null ? 'testing…' : v == null ? 'not tested' : `<span class="sv-dot" style="background:${q.color}"></span>${q.word}`;
    }
    /** Runs one mobile-data speed test. Resolves to { mb, ms } or null (and says why). */
    async function speedHere() {
      if (Speed.busy) return null;
      const q = Speed.test(mb => { speedLive = mb; renderSpeed(); }); speedLive = 0; renderSpeed();
      const res = await q; speedLive = null; renderSpeed();
      if (res.state !== 'done') { say('Speed: ' + res.msg, 4000); return null; }
      return { mb: res.mb, ms: res.ms };
    }
    let lastCamSpeed = 0;
    async function camSpeed(rp) {
      if (Speed.busy) return; lastCamSpeed = Date.now();
      const sp = await speedHere(); if (!sp) return;
      S.samples.push({ x: +rp.x.toFixed(2), y: +rp.y.toFixed(2), z: +rp.z.toFixed(2), heading: Math.round(rp.heading), t: Date.now(), src: 'cam', mode: 'speed', wifi: null, cell: null, speed: sp });
      AR.count++; persist(); rebuild(); renderSpeed(); say(`${Speed.fmt(sp.mb)} here`, 1800);
    }
    function renderLive() {
      renderSpeed();
      const w = S.live.wifi, c = S.live.cell, wv = okW(w), cv = okC(c);
      $('#sv-wk').textContent = 'Wi-Fi' + (w && w.ssid ? ' · ' + w.ssid : '');
      $('#sv-wv').innerHTML = wv == null ? 'Off' : `${wv} <small>dBm</small>`;
      const wq = quality('wifi', wv); $('#sv-wq').innerHTML = `<span class="sv-dot" style="background:${wq.color}"></span>${wq.word}${w && w.freq ? ' · ' + (w.freq > 5900 ? '6' : w.freq > 4900 ? '5' : '2.4') + ' GHz' : ''}`;
      $('#sv-ck').textContent = 'Mobile' + (c && c.type ? ' · ' + c.type : '') + (c && c.op ? ' · ' + c.op : '');
      $('#sv-cv').innerHTML = cv == null ? 'Off' : `${cv} <small>dBm</small>`;
      const cq = quality('cell', cv); $('#sv-cq').innerHTML = `<span class="sv-dot" style="background:${cq.color}"></span>${cq.word}`;
      const perm = N && N.status ? JSON.parse(N.status()) : null, pe = $('#sv-perm');
      const msgs = [];
      // Wi-Fi and Location are optional: with Wi-Fi off the room is mapped from mobile data alone.
      if (perm && !perm.phone) msgs.push('Allow <b>Phone</b> permission to read mobile-data signal.');
      if (perm && perm.wifiOn && !perm.location) msgs.push('To map Wi-Fi too, allow <b>Location</b> permission (Android hides Wi-Fi details without it).');
      else if (perm && perm.wifiOn && !perm.locationOn) msgs.push('To map Wi-Fi too, turn on <b>Location</b>. Not needed for mobile data.');
      if (perm && !perm.wifiOn && cv != null) msgs.push('Wi-Fi off: mapping <b>mobile data</b> only.');
      if (cv == null && wv == null) msgs.push('No mobile signal reading right now (no SIM, airplane mode, or no coverage).');
      pe.hidden = !msgs.length; pe.innerHTML = msgs.join(' ') + (perm && (!perm.phone || (perm.wifiOn && !perm.location)) ? ' <button class="sv-btn" id="sv-ask">Allow</button>' : '');
      const ask = $('#sv-ask'); if (ask) ask.onclick = () => N.requestPermissions();
    }
    let switchedToCell = false;
    function poll() {
      S.live.wifi = readWifi(); S.live.cell = readCell(); renderLive();
      // Wi-Fi off: show the mobile network instead, unless there are Wi-Fi readings to look at.
      if (!switchedToCell && S.layer === 'wifi' && okW(S.live.wifi) == null && okC(S.live.cell) != null && !S.samples.some(s => s.wifi)) {
        switchedToCell = true; S.layer = 'cell'; renderUI(); rebuild(); say('Wi-Fi is off — mapping the mobile network instead', 3500);
      }
    }
    // (polling starts at the end of init: poll() can call renderUI(), which needs the camera state below)

    /* =====================================================================
       Camera tracking (ARCore). Native sends the phone's pose ~10x a second
       in its own coordinates; two taps on the map line those up with the room.
       ===================================================================== */
    const AR = { on: false, phase: 'off', pose: null, tracking: false, reason: '', floorY: null, floorEst: false,
      a1: null, r1: null, cal: null, stay: null, last: { w: undefined, c: undefined }, lastRecAt: 0, spin: null, count: 0 };
    const avail = () => { try { return N && N.arAvailability ? N.arAvailability() : 'UNSUPPORTED'; } catch (e) { return 'UNSUPPORTED'; } };
    const REASONS = { INSUFFICIENT_LIGHT: 'too dark — turn on a light', EXCESSIVE_MOTION: 'moving too fast — slow down',
      INSUFFICIENT_FEATURES: 'camera sees a plain surface — point it at furniture or the floor pattern', CAMERA_UNAVAILABLE: 'camera is busy', BAD_STATE: 'restarting', NONE: 'getting started — move the phone slowly' };

    function toRoom(ax, az) { const c = AR.cal, dx = ax - c.a1.x, dz = az - c.a1.z; return [c.r1.x + dx * c.qr - dz * c.qi, c.r1.z + dx * c.qi + dz * c.qr]; }
    function roomPose() {
      const p = AR.pose; if (!AR.tracking || !p || !AR.cal || AR.floorY == null) return null;
      const [x, z] = toRoom(p.x, p.z), s = AR.cal.s, ur = AR.cal.qr / s, ui = AR.cal.qi / s;
      const hx = p.fx * ur - p.fz * ui, hz = p.fx * ui + p.fz * ur;
      return { x, z, y: Math.max(0.05, Math.min(CEIL - 0.05, p.y - AR.floorY)), heading: wrap360(Math.atan2(hx, -hz) * 180 / Math.PI), inRoom: inside(x, z) };
    }

    window.__arState = (state, msg) => {
      if (state === 'running') {
        const wasCal = !!AR.cal;
        AR.on = true; match = Compass.matcher(); AR.cal = null; AR.a1 = null; AR.spin = null; AR.phase = 'cal1'; AR.floorY = null; AR.floorEst = false;
        if (wasCal) say('Camera restarted — tap your spot on the map again to re-align', 4000);
        fold(false); placePreview();
      } else {
        AR.on = false; AR.phase = 'off'; AR.cal = null; AR.spin = null; you.visible = youRing.visible = false; pending.visible = false;
        if (state === 'error') say('Camera: ' + msg, 6000);
      }
      renderUI();
    };
    window.__arPose = p => {
      AR.pose = p; AR.tracking = p.tracking === 'TRACKING';
      if (!AR.tracking) { AR.reason = p.reason || ''; return; }
      if (p.floor != null) {
        const h = p.y - p.floor;
        if (AR.floorY == null || AR.floorEst) { if (h > 0.9) { AR.floorY = p.floor; AR.floorEst = false; } }
        else if (p.floor < AR.floorY) AR.floorY = p.floor; // refine, and never jump up onto a bed or table
      }
      const rp = roomPose();
      if (rp && !editor.open && (!north || north.src !== 'set') && Math.hypot(p.fx, p.fz) > 0.5) learnNorth(rp.heading);
      you.visible = youRing.visible = !!rp;
      if (rp) { you.position.set(rp.x, isPlan() ? Math.min(rp.y, 1.4) : rp.y, rp.z); you.rotation.y = -rp.heading * Math.PI / 180; youRing.position.set(rp.x, 0.03, rp.z); }
    };

    function placePreview() {
      if (!N || !N.arPreview) return;
      const top = panel ? panel.getBoundingClientRect().bottom + 10 : 70, w = 96, h = 128;
      N.arPreview(innerWidth - 16 - w, top, w, h);
    }
    addEventListener('resize', () => { if (AR.on) placePreview(); });

    function calTap(x, z) {
      const p = AR.pose;
      if (!AR.tracking || !p || p.x == null) { say('The camera isn’t tracking yet — move the phone slowly around the room.', 3500); return; }
      if (AR.phase === 'cal1') {
        AR.a1 = { x: p.x, z: p.z }; AR.r1 = { x, z };
        if (AR.floorY == null) { AR.floorY = p.y - S.height; AR.floorEst = true; } // until the real floor shows up
        pending.position.set(x, 0.02, z); pending.visible = true; pending.material.opacity = .95;
        AR.phase = 'cal2'; say('Got it. Walk to another spot at least 2 m away and tap it.', 3500);
      } else {
        const ex = p.x - AR.a1.x, ez = p.z - AR.a1.z, e2 = ex * ex + ez * ez;
        if (e2 < 1.0) { say('Walk a bit further (1.5–2 m or more), then tap where you stand.', 3500); return; }
        const cx = x - AR.r1.x, cz = z - AR.r1.z;
        const qr = (cx * ex + cz * ez) / e2, qi = (cz * ex - cx * ez) / e2, s = Math.hypot(qr, qi);
        AR.cal = { a1: AR.a1, r1: AR.r1, qr, qi, s }; match = Compass.matcher();
        AR.phase = 'rec'; pending.visible = false; AR.stay = null; AR.last = { w: undefined, c: undefined };
        const off = Math.round((1 / s - 1) * 100);
        say(Math.abs(off) > 25 ? `Aligned — but the distance you walked is ${Math.abs(off)}% ${off > 0 ? 'longer' : 'shorter'} than on the map. If dots land in the wrong place, tap Re-align.`
          : 'Aligned! Walk slowly; pause for 3 s every couple of steps.', 5000);
        fold(true);
      }
      renderUI();
    }

    function record(rp, wv, cv, mode) {
      const w = S.live.wifi || {}, c = S.live.cell || {};
      S.samples.push({ x: +rp.x.toFixed(2), y: +rp.y.toFixed(2), z: +rp.z.toFixed(2), heading: Math.round(rp.heading), t: Date.now(), src: 'cam', mode,
        wifi: wv != null ? { rssi: wv, ssid: w.ssid || '', freq: w.freq || 0, link: w.link || 0 } : null,
        cell: cv != null ? { dbm: cv, type: c.type || '', op: c.op || '', level: c.level } : null });
      AR.lastRecAt = Date.now(); AR.count++; rebuildSoon();
    }

    // Records (a) whenever Android hands over a fresh reading, at the spot you are at that moment,
    // and (b) a 3-second average whenever you stand still somewhere new.
    function recTick(rp, wv, cv) {
      const now = Date.now();
      const fresh = (wv != null && wv !== AR.last.w) || (cv != null && cv !== AR.last.c);
      if (!AR.stay || Math.hypot(rp.x - AR.stay.x, rp.z - AR.stay.z) > 0.15) AR.stay = { x: rp.x, z: rp.z, t0: now, W: [], C: [], done: false };
      if (S.layer === 'speed' && now - AR.stay.t0 > 1200 && now - lastCamSpeed > 4000 && !Speed.busy
        && !S.samples.some(s => s.speed && Math.hypot(s.x - rp.x, s.z - rp.z) < 0.9)) camSpeed(rp);
      const st = AR.stay; if (wv != null) st.W.push(wv); if (cv != null) st.C.push(cv);
      if (!st.done && now - st.t0 >= 3000) {
        st.done = true;
        const near = S.samples.some(s => s.src === 'cam' && s.mode === 'still' && Math.hypot(s.x - rp.x, s.z - rp.z) < 0.3 && Math.abs(s.y - rp.y) < 0.3);
        if (!near) { record(rp, avg(st.W), avg(st.C), 'still'); say(`Spot saved (${AR.count} camera points)`, 1200); }
      } else if (fresh && now - AR.lastRecAt > 700) record(rp, wv, cv, 'walk');
    }

    function spinTick(rp, wv, cv) {
      const sp = AR.spin, now = Date.now();
      let d = rp.heading - sp.lastH; d = ((d + 540) % 360) - 180; sp.turn += d; sp.lastH = rp.heading;
      sp.R.push({ h: rp.heading, w: wv, c: cv });
      if (Math.hypot(rp.x - sp.x, rp.z - sp.z) > 0.7 && now - sp.warned > 4000) { sp.warned = now; say('Try to stay on one spot while you turn', 2500); }
      const done = Math.abs(sp.turn) >= 360;
      if ((done && now - sp.t0 >= 30000) || now - sp.t0 > 150000) finishSpin();
    }
    function finishSpin() {
      const sp = AR.spin; AR.spin = null; if (!sp) return;
      const res = { x: +sp.x.toFixed(2), z: +sp.z.toFixed(2), y: +sp.y.toFixed(2), t: Date.now(), turned: Math.round(Math.abs(sp.turn)) };
      [['wifi', 'w'], ['cell', 'c']].forEach(([L, k]) => {
        const sum = Array(12).fill(0), n = Array(12).fill(0);
        sp.R.forEach(r => { if (r[k] == null) return; const b = Math.floor(wrap360(r.h) / 30) % 12; sum[b] += r[k]; n[b]++; });
        const bins = sum.map((s, i) => (n[i] ? +(s / n[i]).toFixed(1) : null)), have = bins.map((v, i) => [i, v]).filter(b => b[1] != null);
        if (have.length < 8) return;
        // Fit signal(θ) = mean + A·cos(θ − dir): dir is where it is strongest, 2A is what your body costs.
        const m = have.reduce((s, b) => s + b[1], 0) / have.length; let cs = 0, sn = 0;
        have.forEach(([i, v]) => { const th = (i * 30 + 15) * Math.PI / 180; cs += (v - m) * Math.cos(th); sn += (v - m) * Math.sin(th); });
        const A = 2 / have.length * Math.hypot(cs, sn);
        res[L] = { dir: Math.round(wrap360(Math.atan2(sn, cs) * 180 / Math.PI)), loss: +(2 * A).toFixed(1), bins };
      });
      if (!res.wifi && !res.cell) { say('Not enough turning to work it out — try again and turn a full circle, slowly.', 5000); renderUI(); return; }
      S.spins.push(res); persist(); rebuild(); renderUI(); fold(false);
      const r = res[S.layer] || res.wifi || res.cell;
      say(`Spin done: your body costs about ${r.loss.toFixed(0)} dB here`, 4000);
    }

    // 4x a second while the camera runs.
    setInterval(() => {
      if (!AR.on) return;
      const rp = roomPose();
      if (rp && (AR.phase === 'rec' || AR.spin)) {
        const wv = okW(S.live.wifi = readWifi()), cv = okC(S.live.cell = readCell());
        if (AR.spin) spinTick(rp, wv, cv);
        else if (rp.inRoom) recTick(rp, wv, cv);
        AR.last = { w: wv, c: cv };
      }
      renderAR();
    }, 250);

    function renderAR() {
      const st = $('#sv-arstat'), show = (id, v) => { $(id).hidden = !v; };
      const p = AR.phase, rp = roomPose();
      show('#sv-arstart', p === 'off'); show('#sv-arstop', p !== 'off');
      show('#sv-arpause', p === 'rec' || p === 'paused'); $('#sv-arpause').textContent = p === 'paused' ? 'Resume' : 'Pause';
      show('#sv-spin', p === 'rec' || p === 'paused'); $('#sv-spin').textContent = AR.spin ? 'Stop spin' : 'Spin test';
      show('#sv-speed', p === 'rec' || p === 'paused'); $('#sv-speed').disabled = Speed.busy;
      show('#sv-realign', p === 'rec' || p === 'paused' || p === 'cal2');
      let html = '';
      const floorTxt = AR.floorY == null ? 'Looking for the floor — point the camera down for a moment.'
        : AR.floorEst ? `Floor not found yet; assuming you hold the phone at ${S.height.toFixed(1)} m.`
        : `Floor found ✓ phone is <b>${(AR.pose && AR.pose.y != null ? AR.pose.y - AR.floorY : 0).toFixed(2)} m</b> up.`;
      if (p === 'off') {
        const a = avail();
        html = a.startsWith('UNSUPPORTED') ? 'Camera tracking isn’t supported on this phone, so tap points by hand.'
          : '<b>Walk with camera:</b> the camera tracks where you are and how high the phone is, and records points by itself while you walk. Hold the phone in front of you with the camera facing forward.';
      } else if (p === 'starting') html = 'Starting the camera…';
      else if (!AR.tracking) html = `<b>Tracking paused:</b> ${REASONS[AR.reason] || 'move the phone slowly'}.`;
      else if (p === 'cal1') html = `<b>Line up, step 1 of 2:</b> stand on a spot you can find on the map (a corner, the door, the foot of the bed), then <b>tap that spot on the map</b>.<br>${floorTxt}`;
      else if (p === 'cal2') html = `<b>Line up, step 2 of 2:</b> walk to another spot <b>at least 2 m away</b> and tap it on the map.<br>${floorTxt}`;
      else if (AR.spin) {
        const sp = AR.spin, deg = Math.min(360, Math.abs(sp.turn)), secs = Math.round((Date.now() - sp.t0) / 1000);
        html = `<b>Spin test:</b> turn slowly on the spot, phone in front of you. <b>${Math.round(deg)}° of 360°</b> · ${secs} s ${deg >= 360 ? '— keep going a little, slower is better' : '(aim for about a minute)'}`;
      } else if (p === 'paused') html = `<b>Paused.</b> ${AR.count} camera points so far.`;
      else if (p === 'rec') html = rp ? `<b>Recording.</b> ${S.layer === 'speed' ? 'Speed is tested when you stop at a new spot (up to 8 MB each). ' : ''}Walk slowly and pause ~3 s every couple of steps. <b>${AR.count}</b> camera points · phone <b>${rp.y.toFixed(2)} m</b> up${rp.inRoom ? '' : ' · <b>outside the room on the map</b>'}${AR.floorEst ? ' (floor estimated)' : ''}.`
        : 'Waiting for tracking…';
      if (st.innerHTML !== html) st.innerHTML = html;
    }

    /* ----- buttons ----- */
    sheet.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.layer) { S.layer = b.dataset.layer; persist(); renderUI(); rebuild(); }
      else if (b.dataset.h) { S.height = +b.dataset.h; persist(); renderUI(); }
      else if (b.dataset.v) { S.view = b.dataset.v; persist(); renderUI(); rebuild(); }
      else if (b.dataset.body) { S.bodyFix = b.dataset.body === '1'; persist(); renderUI(); rebuild(); }
      else if (b.id === 'sv-min') fold(!sheet.classList.contains('min'));
      else if (b.id === 'sv-view3d') { room.setMode('orbit'); fold(true); } // get the panel out of the way of the model
      else if (b.id === 'sv-plan') room.setMode('plan');
      else if (b.id === 'sv-north') openNorth();
      else if (b.id === 'sv-speed') { const rp = roomPose(); if (rp) camSpeed(rp); else say('Wait until tracking is back'); }
      else if (b.id === 'sv-rooms') location.href = 'rooms.html';
      else if (b.id === 'sv-arstart') {
        if (!N || !N.arStart) { say('Camera tracking needs the Android app'); return; }
        AR.phase = 'starting'; AR.count = 0; room.setMode('plan'); renderUI(); N.arStart();
      }
      else if (b.id === 'sv-arstop') N.arStop();
      else if (b.id === 'sv-arpause') { AR.phase = AR.phase === 'paused' ? 'rec' : 'paused'; AR.spin = null; AR.stay = null; renderUI(); }
      else if (b.id === 'sv-realign') { AR.cal = null; AR.a1 = null; AR.spin = null; AR.phase = 'cal1'; pending.visible = false; you.visible = youRing.visible = false; fold(false); renderUI(); }
      else if (b.id === 'sv-spin') {
        if (AR.spin) { finishSpin(); return; }
        const rp = roomPose(); if (!rp) { say('Wait until tracking is back'); return; }
        AR.phase = 'rec';
        AR.spin = { x: rp.x, z: rp.z, y: rp.y, t0: Date.now(), lastH: rp.heading, turn: 0, R: [], warned: 0 };
        say('Turn slowly in a full circle, about a minute', 3500);
      }
      else if (b.id === 'sv-undo') { const s = S.samples.pop(); if (s && s.src === 'cam') AR.count = Math.max(0, AR.count - 1); persist(); renderUI(); rebuild(); say('Removed the last point'); }
      else if (b.id === 'sv-clear') { if (confirm(`Delete all ${S.samples.length} points and ${S.spins.length} spin tests?`)) { S.samples = []; S.spins = []; S.bodyFix = false; AR.count = 0; persist(); renderUI(); rebuild(); } }
      else if (b.id === 'sv-export') {
        const txt = JSON.stringify({ room: RS ? RS.name : 'Marble Bedroom Suite', corners: RS ? RS.corners : undefined, ceiling: CEIL, units: 'metres, x=right y=up z=down on the map; heading degrees, 0 = top of map, 90 = right; speed in MB/s (mobile-data download)', map_top_true_bearing: north ? north.deg : null, samples: S.samples, spins: S.spins }, null, 1);
        if (N) N.share(txt); else { navigator.clipboard && navigator.clipboard.writeText(txt); say('Copied JSON to clipboard'); }
      }
    });
    $('#sv-slice').addEventListener('input', e => { S.slice = +e.target.value; $('#sv-slicev').textContent = S.slice.toFixed(1) + ' m'; if (!isPlan()) slice.position.y = S.slice; });
    $('#sv-slice').addEventListener('change', () => { persist(); rebuild(); });

    /* ----- taps on the floor: measure by hand, or line up the camera ----- */
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
    let down = null;
    const stage = document.getElementById('stage');
    stage.addEventListener('pointerdown', e => { if (e.isPrimary) down = { x: e.clientX, y: e.clientY, t: performance.now(), n: 1 }; else if (down) down.n++; }, true);
    stage.addEventListener('pointermove', e => { if (down && e.isPrimary && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) down.moved = true; }, true);
    stage.addEventListener('pointerup', e => {
      const d = down; down = null;
      if (!d || d.moved || d.n > 1 || !e.isPrimary || performance.now() - d.t > 600) return;
      if (isWalk()) return; // walk mode: leave taps to the map
      const r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      if (!ray.ray.intersectPlane(floor, hit) || !inside(hit.x, hit.z)) return;
      if (e.pointerType !== 'mouse') e.stopPropagation(); // keep the map from toggling lamps/doors on this tap
      if (AR.on) {
        if (AR.phase === 'cal1' || AR.phase === 'cal2') calTap(hit.x, hit.z);
        else if (AR.phase === 'rec' || AR.phase === 'paused') say('The camera is placing points for you. Stop the camera to tap points by hand.', 3000);
        return;
      }
      measure(hit.x, hit.z);
    }, true);

    function measure(x, z) {
      if (S.busy) { say('Still measuring the last point…'); return; }
      S.busy = true; renderUI();
      pending.position.set(x, 0.02, z); pending.visible = true;
      const W = [], C = []; let wifiMeta = null, cellMeta = null, n = 0;
      const tick = async () => {
        const w = readWifi(), c = readCell();
        if (okW(w) != null) { W.push(w.rssi); wifiMeta = w; }
        if (okC(c) != null) { C.push(c.dbm); cellMeta = c; }
        pending.material.opacity = 0.35 + 0.6 * Math.abs(Math.sin(n * 0.9));
        if (++n < 12) { say(`Measuring… ${Math.ceil((12 - n) / 4)} s — hold still`, 600); return setTimeout(tick, 250); }
        const s = { x: +x.toFixed(2), y: S.height, z: +z.toFixed(2), t: Date.now(), src: 'tap',
          wifi: W.length ? { rssi: avg(W), ssid: wifiMeta.ssid || '', freq: wifiMeta.freq || 0, link: wifiMeta.link || 0 } : null,
          cell: C.length ? { dbm: avg(C), type: cellMeta.type || '', op: cellMeta.op || '', level: cellMeta.level } : null };
        if (S.layer === 'speed') { say('Testing speed — hold still', 6000); const sp = await speedHere(); if (sp) s.speed = sp; else if (!s.wifi && !s.cell) { S.busy = false; pending.visible = false; renderUI(); return; } }
        S.samples.push(s); persist(); S.busy = false; pending.visible = false;
        say(`Point ${S.samples.length}: ${s.speed ? Speed.fmt(s.speed.mb) + ' · ' : ''}Wi-Fi ${s.wifi ? s.wifi.rssi + ' dBm' : 'none'} · Mobile ${s.cell ? s.cell.dbm + ' dBm' : 'none'}`, 3200);
        renderUI(); rebuild(); fold(true);
      };
      tick();
    }

    /* ----- north: which way the room really lies ----- */
    const roomId = RS ? RS.id : 'bedroom';
    let north = Compass.loadNorth(roomId), match = Compass.matcher(), ring = null;
    function setNorth(deg, src) { Compass.saveNorth(roomId, deg, src); north = Compass.loadNorth(roomId) || { deg, src }; drawRing(); }
    function learnNorth(heading) { // the camera knows the room, the compass knows north: compare them while walking
      match.add(heading); if (match.n < 60 || match.n % 60) return;
      const n = match.north(); if (n != null && (!north || Math.abs(Compass.diff(n, north.deg)) > 2)) setNorth(n, 'auto');
    }
    function drawRing() {
      if (ring) { G.remove(ring); Compass.dispose(ring); ring = null; }
      if (!north) return;
      ring = Compass.ring(THREE, Math.hypot(B.x1 - B.x0, B.z1 - B.z0) / 2 + 0.35, north.deg);
      ring.position.set((B.x0 + B.x1) / 2, 0.03, (B.z0 + B.z1) / 2); G.add(ring);
    }
    const editor = Compass.editor({
      say, what: 'the wall at the top of this map', get: () => (north ? north.deg : null),
      preview: d => { north = d == null ? null : { deg: d, src: 'set' }; drawRing(); },
      commit: d => setNorth(d, 'set'),
      auto: () => { Compass.clearNorth(roomId); north = null; match = Compass.matcher(); drawRing(); }
    });
    // Seen from above with the map's own top at the top, so "the wall at the top" means what it says.
    function openNorth() { dial.stop(); room.setMode('plan'); fold(true); Compass.orbitTurn(cam, room.orbit, 0); room.orbit.update(); editor.show(); }
    const dial = Compass.dial({
      say,
      bearing: () => (north ? Compass.norm(north.deg + (isWalk() && room.walk ? -room.walk.yaw * 180 / Math.PI : Compass.orbitHeading(room.orbit))) : null),
      turnTo: b => { const h = Compass.norm(b - north.deg); if (isWalk() && room.walk) room.walk.yaw = -h * Math.PI / 180; else Compass.orbitTurn(cam, room.orbit, h); },
      unknown: openNorth, edit: openNorth, canEdit: () => !editor.open
    });
    // below whatever bar is at the top of the page
    const placeDial = () => { const t = panel || document.getElementById('title'); if (t) dial.el.style.top = t.getBoundingClientRect().bottom + 10 + 'px'; dial.el.style.visibility = panel && !panel.classList.contains('collapsed') ? 'hidden' : ''; };
    setInterval(placeDial, 400); placeDial(); drawRing();
    let turnDrag = null;
    document.getElementById('stage').addEventListener('pointerdown', e => { turnDrag = e.isPrimary && !isPlan() ? [e.clientX, e.clientY] : null; }, true);
    document.getElementById('stage').addEventListener('pointermove', e => { if (turnDrag && e.isPrimary && Math.abs(e.clientX - turnDrag[0]) > 24) { turnDrag = null; dial.stop('Compass off — you turned the view by hand'); } }, true);

    // Plan view cuts everything above 1.45 m, so pull the slice and markers just under the cut while in it.
    let framed = false;
    (function watch() {
      const plan = isPlan();
      slice.position.y = plan ? Math.min(S.slice, 1.4) : S.slice;
      markers.children.forEach(m => { if (m.userData.y != null) m.position.y = plan ? Math.min(m.userData.y, 1.4) : m.userData.y; });
      camPts.scale.y = plan ? Math.min(1, 1.4 / camPts.userData.maxY) : 1;
      terrain.position.y = plan ? 0.03 : CEIL + 0.15; // flat on the floor plan, or floating above the room
      terrain.scale.y = plan ? 0.85 : 1;
      // Pull the dollhouse camera back so both the room and the terrain above it are in view.
      const orbitNow = cam.fov === 48, wantFrame = orbitNow && S.view === 'terrain';
      if (wantFrame && !framed && room.frameTerrain) room.frameTerrain();
      else if (wantFrame && !framed) {
        const cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2, span = Math.max(B.x1 - B.x0, B.z1 - B.z0);
        room.orbit.target.set(cx, CEIL * 0.75, cz); cam.position.set(cx - span * 1.15, CEIL + span * 1.4, cz - span * 1.5); room.orbit.update();
      }
      framed = wantFrame;
      requestAnimationFrame(watch);
    })();

    renderUI(); rebuild(); syncSheetHeight();
    setInterval(poll, 1000); poll();

    // Came straight from drawing this room with the camera still running: it is already lined up.
    function linkSession() {
      const L = RS && RS.ar;
      if (!L || !N || !N.arSessionId || N.arSessionId() !== L.session) return false;
      AR.cal = { a1: L.a1, r1: L.r1, qr: L.qr, qi: L.qi, s: L.s || 1 };
      if (L.floorY != null) { AR.floorY = L.floorY; AR.floorEst = false; }
      AR.phase = 'rec'; AR.stay = null; AR.last = { w: undefined, c: undefined }; pending.visible = false;
      return true;
    }
    const arStateBase = window.__arState;
    window.__arState = (state, msg) => {
      arStateBase(state, msg);
      if (state === 'running' && linkSession()) { renderUI(); fold(true); say('Camera already lined up with this room — walk slowly to record', 4000); }
    };
    try { if (N && N.arRunning && N.arRunning()) window.__arState('running', ''); } catch (e) { }
    window.__survey = { dial, setNorth, get north() { return north; }, S, AR, rebuild, measure, roomPose, calTap, finishSpin };
  }
})();
