/* North for every view.
   Compass.heading  = where the phone faces, degrees clockwise from true north (null until known).
   "north" of a room or camera walk = the true bearing of the top of its map (the -z direction).
   Compass.dial()   = the round compass button: always shows which way the view looks; tapping it makes the
                      view turn with the phone, so the map lines up with the real world. */
(function () {
  'use strict';
  const N = window.Native || null, D = Math.PI / 180;
  const norm = d => ((d % 360) + 360) % 360, diff = (a, b) => ((a - b + 540) % 360 + 360) % 360 - 180; // a - b, -180..180
  const WORDS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], word = d => WORDS[Math.round(norm(d) / 45) % 8];
  const C = window.Compass = { heading: null, level: -1, acc: -1, none: false, at: 0, norm, diff, word };
  window.__heading = m => {
    if (m.none) { C.none = true; return; }
    C.heading = m.h; C.level = m.level == null ? -1 : m.level; C.acc = m.acc == null ? -1 : m.acc; C.at = Date.now();
  };
  C.unsure = () => C.level === 0 || C.level === 1 || C.acc > 25;
  C.live = () => C.heading != null && Date.now() - C.at < 3000;

  /* where is north in this room? */
  const load = k => { try { return JSON.parse((N && N.loadFile ? N.loadFile(k) : localStorage.getItem('sv-' + k)) || 'null'); } catch (e) { return null; } };
  C.loadNorth = id => { const n = load('north_' + id); return n && typeof n.deg === 'number' ? n : null; };
  C.saveNorth = (id, deg, src) => { const s = JSON.stringify({ deg: Math.round(norm(deg) * 10) / 10, src }); try { if (N && N.saveFile) N.saveFile('north_' + id, s); else localStorage.setItem('sv-north_' + id, s); } catch (e) { } };
  C.clearNorth = id => { try { if (N && N.deleteFile) N.deleteFile('north_' + id); else localStorage.removeItem('sv-north_' + id); } catch (e) { } };
  /** Averages (compass heading - heading in the camera's own coordinates) while you move around. */
  C.matcher = () => {
    let c = 0, s = 0, n = 0;
    return {
      add(local) { if (!C.live() || C.unsure()) return; const a = (C.heading - local) * D; c += Math.cos(a); s += Math.sin(a); n++; },
      get n() { return n; },
      north() { return n >= 15 && Math.hypot(c, s) / n > 0.8 ? norm(Math.atan2(s, c) / D) : null; } // scattered readings = metal nearby
    };
  };

  /* opts: bearing() -> true bearing at the top/front of the view, or null when north isn't known yet
           turnTo(bearing), unknown() when tapped without a north, say(msg, ms), rest: go back to north-up when switched off */
  C.dial = opts => {
    const b = document.createElement('button'); b.id = 'compass'; b.type = 'button'; b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', 'Compass: turn the view with the phone');
    b.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><g class="rose"><polygon points="32,7 38,32 26,32" fill="#d7301f"/><polygon points="32,57 38,32 26,32" fill="currentColor" opacity=".35"/>
      <g font-size="10" font-weight="700" text-anchor="middle" fill="currentColor"><text x="53" y="36" opacity=".6">E</text><text x="11" y="36" opacity=".6">W</text></g></g><path d="M32 1 L35.5 6 H28.5 Z" fill="var(--accent, #2b6cff)"/></svg><span></span>`;
    document.body.appendChild(b);
    const rose = b.querySelector('.rose'), txt = b.querySelector('span');
    const ed = document.createElement('button'); ed.id = 'compass-edit'; ed.type = 'button'; ed.textContent = 'Edit N'; ed.setAttribute('aria-label', 'Change where north is'); ed.hidden = true;
    document.body.appendChild(ed); ed.onclick = () => { api.stop(); opts.edit(); };
    let live = false, resting = false, warned = 0;
    const api = { el: b, get live() { return live; }, stop(msg) { if (!live) return; set(false); if (msg) opts.say(msg, 2200); } };
    function set(on) { live = on; resting = false; b.setAttribute('aria-pressed', on); }
    b.onclick = () => {
      if (live) { set(false); resting = !!opts.rest; return; }
      if (opts.bearing() == null) { opts.unknown(); return; }
      if (C.none) { opts.say('This phone has no compass sensor.', 3500); return; }
      if (!C.live()) { opts.say('Waiting for the compass — move the phone a little.', 2500); return; }
      set(true); opts.say('Turns with your phone. Tap the compass again to stop.', 3000);
    };
    let last = '', before = performance.now();
    (function loop() {
      requestAnimationFrame(loop);
      const now = performance.now(), ease = 1 - Math.exp(-Math.min(1000, now - before) / 110); before = now;
      const v = opts.bearing();
      if (v != null) {
        const goal = live ? (C.live() ? C.heading : null) : resting ? 0 : null;
        if (goal != null) { const d = diff(goal, v); if (Math.abs(d) > 0.4) opts.turnTo(norm(v + d * ease)); else if (resting) { opts.turnTo(0); resting = false; } }
        if (live && C.unsure() && Date.now() - warned > 20000) { warned = Date.now(); opts.say('Compass is unsure — move the phone in a figure of 8, away from metal.', 4500); }
      }
      const showEd = v != null && !!opts.edit && (!opts.canEdit || opts.canEdit()); if (ed.hidden === showEd) ed.hidden = !showEd;
      if (showEd) { const q = b.getBoundingClientRect(); ed.style.top = q.bottom + 6 + 'px'; ed.style.visibility = b.style.visibility; }
      const t = v == null ? 'Set N' : `${word(v)} ${Math.round(norm(v)) % 360}°`, key = t + (v == null ? '' : v.toFixed(1));
      if (key !== last) { last = key; txt.textContent = t; rose.setAttribute('transform', `rotate(${v == null ? 0 : -v} 32 32)`); rose.setAttribute('opacity', v == null ? .25 : 1); }
    })();
    return api;
  };

  /* The card for setting or correcting north. Nothing is saved until Done; Cancel puts the old north back.
     opts: get() -> bearing of the map's top or null, preview(bearing or null), commit(bearing), auto() or null, say, what: what is at the top of the map */
  C.editor = opts => {
    const el = document.createElement('section'); el.id = 'north-edit'; el.hidden = true; el.setAttribute('aria-label', 'Set north');
    el.innerHTML = `<div class="h"><b>Where is north?</b><span id="ne-now"></span></div>
      <button class="ne primary" id="ne-face"></button>
      <div class="t">Stand there, face the same way as <b>${opts.what}</b>, hold the phone up and away from metal, then tap.</div>
      <div class="t or">or turn the red N by hand</div>
      <input type="range" id="ne-slide" min="0" max="359" step="1" aria-label="Turn north">
      <div class="r"><button class="ne" data-d="-10">⟲ 10°</button><button class="ne" data-d="-1">⟲ 1°</button><button class="ne" data-d="1">1° ⟳</button><button class="ne" data-d="10">10° ⟳</button></div>
      <div class="r"><button class="ne" id="ne-cancel">Cancel</button><button class="ne" id="ne-auto">Find by itself</button><button class="ne primary" id="ne-done">Done</button></div>`;
    document.body.appendChild(el);
    const q = s => el.querySelector(s); let deg = null, old = null;
    const show = () => {
      q('#ne-now').textContent = deg == null ? 'not set' : `top of map faces ${word(deg)} ${Math.round(norm(deg)) % 360}°`;
      q('#ne-slide').value = Math.round(norm(-(deg || 0))) % 360; q('#ne-done').disabled = deg == null;
    };
    const set = d => { deg = norm(d); opts.preview(deg); show(); };
    const close = () => { el.hidden = true; };
    q('#ne-slide').oninput = e => set(-e.target.value);                       // the slider follows the N on screen, clockwise
    el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => set((deg || 0) - +b.dataset.d));
    q('#ne-face').onclick = () => {
      if (C.none) { opts.say('This phone has no compass sensor — turn the N by hand.', 3500); return; }
      if (!C.live()) { opts.say('Waiting for the compass — move the phone a little.', 2500); return; }
      set(C.heading); opts.say(C.unsure() ? 'Set, but the compass is unsure. Wave the phone in a figure of 8 and tap again.' : 'Set. Tap Done to keep it.', 3500);
    };
    q('#ne-cancel').onclick = () => { opts.preview(old); close(); };
    q('#ne-done').onclick = () => { opts.commit(deg); close(); opts.say('North saved. Change it any time with Edit N.', 3000); };
    q('#ne-auto').onclick = () => { opts.auto(); close(); opts.say('North will be found by itself next time you walk here with the camera.', 4000); };
    setInterval(() => { if (!el.hidden) q('#ne-face').textContent = C.live() ? `I’m facing it (${word(C.heading)} ${Math.round(C.heading) % 360}°)` : 'I’m facing it'; }, 200);
    return { get open() { return !el.hidden; }, show() { old = deg = opts.get(); q('#ne-auto').hidden = !opts.auto; show(); el.hidden = false; }, cancel() { if (!el.hidden) q('#ne-cancel').onclick(); } };
  };

  /* N, E, S, W letters and a red north arrow on the ground of a 3D view */
  C.ring = (THREE, radius, north) => {
    const g = new THREE.Group(); g.name = 'Compass_Ring';
    const at = (b, r) => { const a = (b - north) * D; return [Math.sin(a) * r, -Math.cos(a) * r]; };
    [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, b]) => {
      const c = document.createElement('canvas'); c.width = c.height = 96; const k = c.getContext('2d');
      k.fillStyle = t === 'N' ? '#d7301f' : 'rgba(31,34,38,.82)'; k.beginPath(); k.arc(48, 48, 42, 0, 7); k.fill();
      k.fillStyle = '#fff'; k.font = '700 54px sans-serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(t, 48, 52);
      const m = new THREE.CanvasTexture(c); m.encoding = THREE.sRGBEncoding;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: m, depthTest: false, toneMapped: false })); s.renderOrder = 11; s.userData.noAO = true;
      const z = radius * (t === 'N' ? 0.17 : 0.12), [x, y] = at(b, radius); s.scale.set(z, z, 1); s.position.set(x, 0, y); g.add(s);
    });
    const tri = (pts, color) => { const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); const m = new THREE.Mesh(ge, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false })); m.userData.noAO = true; g.add(m); };
    const [tx, tz] = at(0, radius * 0.9), [bx, bz] = at(0, radius * 0.76), [sx, sz] = at(90, radius * 0.055);
    tri([tx, 0, tz, bx + sx, 0, bz + sz, bx - sx, 0, bz - sz], 0xd7301f);
    return g;
  };
  C.dispose = g => g.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });

  /* turning an OrbitControls camera to a map heading (0 = looking towards the top of the map) */
  C.orbitHeading = orbit => norm(-orbit.getAzimuthalAngle() / D);
  C.orbitTurn = (cam, orbit, h) => {
    const x = cam.position.x - orbit.target.x, z = cam.position.z - orbit.target.z, r = Math.hypot(x, z), a = -h * D;
    cam.position.x = orbit.target.x + r * Math.sin(a); cam.position.z = orbit.target.z + r * Math.cos(a);
  };

  if (N && N.compassStart) N.compassStart();
  else if (!N) setInterval(() => { if (!C.hold) window.__heading({ h: norm(40 + 40 * Math.sin(Date.now() / 4000)), level: 3, acc: 5 }); }, 66); // desktop demo
})();
