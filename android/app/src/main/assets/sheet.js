/* The export card, and the photo it makes: a plan sheet with the map, every side's length, the area in every
   unit you pick, and a table of coordinates. Used by walks and by measured points. */
(function () {
  'use strict';
  const N = window.Native || null, F = window.Rooms.file, M = window.SM;
  const Sheet = window.Sheet = {};
  const prefs = Object.assign({ len: ['m', 'ft'], area: ['m2', 'ft2', 'yd2', 'acre', 'ha', 'guntha', 'vigha'], bg: 'sat', utm: false }, F.load('sheetprefs') || {});
  Sheet.prefs = prefs; const keep = () => F.save('sheetprefs', prefs);
  Sheet.lens = v => prefs.len.map(k => M.LEN[k].f(v)); Sheet.areas = v => prefs.area.map(k => [M.AREA[k].name, M.AREA[k].f(v)]);
  Sheet.safe = s => String(s).replace(/[^A-Za-z0-9 _-]+/g, '').trim().slice(0, 50) || 'survey';
  Sheet.saveText = (name, text, mime) => { if (N && N.exportFile) return N.exportFile(name, text, mime); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); return 'Downloads/' + name; };
  Sheet.savePng = (name, canvas) => { const d = canvas.toDataURL('image/png'); if (!d.startsWith('data:image/png')) throw Error('Image is too large. Export the table or CAD file.'); if (N && N.saveImage) return N.saveImage(name, d.slice(d.indexOf(',') + 1)); const a = document.createElement('a'); a.href = d; a.download = name; a.click(); return 'Downloads/' + name; };

  /** o: { say, hasMap, hasUtm, photo(), cad() or null, data() , dataName, closed() } */
  Sheet.dialog = o => {
    const el = document.createElement('div'); el.className = 'modal'; el.id = 'export';
    const box = (g, k, name) => `<label class="ck"><input type="checkbox" data-g="${g}" value="${k}" ${prefs[g].includes(k) ? 'checked' : ''}>${name}</label>`;
    el.innerHTML = `<div class="card"><div class="cardh"><b>${o.unitsOnly ? "Display units" : "Export"}</b><button class="btn" data-x>Close</button></div>
      <div class="lbl">Lengths in</div><div class="cks">${Object.entries(M.LEN).map(([k, u]) => box('len', k, u.name)).join('')}</div>
      <div class="lbl">Area in</div><div class="cks">${Object.entries(M.AREA).map(([k, u]) => box('area', k, u.name)).join('')}</div>
      ${o.hasMap ? `<div class="lbl">Plan background</div><select id="ex-bg"><option value="sat">Satellite</option><option value="street">Street map</option><option value="none">Plain grid</option></select>` : ''}
      ${o.cad && o.hasUtm ? `<div class="lbl">Plan and CAD coordinates</div><select id="ex-utm"><option value="">Site grid: metres, first point at 1000, 1000</option><option value="1">UTM (world position)</option></select>` : ''}
      ${o.photos ? '<label class="ck"><input id="ex-photos" type="checkbox" checked>Include point photos in the plan</label>' : ''}
      <div class="exb"><button class="btn primary" data-do="photo">Plan image<small>PNG with dimensions</small></button>${o.cad ? '<button class="btn primary" data-do="cad">CAD file<small>DXF for AutoCAD</small></button>' : ''}<button class="btn" data-do="data">Table<small>${o.dataName || 'CSV for Excel'}</small></button></div>
      <div class="note" id="ex-msg"></div></div>`;
    if (o.unitsOnly) el.querySelector('.exb').remove();
    document.body.appendChild(el);
    const q = s => el.querySelector(s), close = () => { el.remove(); if (o.closed) o.closed(); };
    if (q('#ex-bg')) { q('#ex-bg').value = prefs.bg; q('#ex-bg').onchange = e => { prefs.bg = e.target.value; keep(); }; }
    if (q('#ex-utm')) { q('#ex-utm').value = prefs.utm ? '1' : ''; q('#ex-utm').onchange = e => { prefs.utm = !!e.target.value; keep(); }; }
    el.addEventListener('change', e => { const g = e.target.dataset.g; if (!g) return; const all = [...el.querySelectorAll(`[data-g=${g}]:checked`)].map(c => c.value); if (!all.length) { e.target.checked = true; o.say('Keep at least one unit.'); return; } prefs[g] = all; keep(); });
    el.addEventListener('click', async e => {
      if (e.target === el || e.target.closest('[data-x]')) return close();
      const b = e.target.closest('[data-do]'); if (!b || b.disabled) return;
      el.querySelectorAll('button[data-do],input,select').forEach(x => x.disabled = true);
      q('#ex-msg').textContent = b.dataset.do === 'photo' ? 'Making the photo…' : 'Saving…'; await new Promise(r => setTimeout(r, 60));
      try { const r = [].concat(await o[b.dataset.do](q('#ex-photos')?.checked ?? true)).filter(Boolean); q('#ex-msg').innerHTML = ''; const m = document.createElement('b'); m.textContent = r.length ? 'Saved to ' + r.join(' and ') : 'Could not save.'; q('#ex-msg').append(m); }
      catch (err) { q('#ex-msg').textContent = 'Could not make it: ' + err.message; }
      el.querySelectorAll('button[data-do],input,select').forEach(x => x.disabled = false);
    });
    return el;
  };

  /** d: { title, sub, pts: [{ n, x, z, lat, lon, e, no, level, msl, note, photo }], border: [indices], ground(ctx, x0, z0, x1, z1, ppm, map) -> done, credit,
           under(ctx, map, ppm), contours, north: bearing of the top or null, extent: [[x, z]], foot: [text] } */
  Sheet.render = async d => {
    const W = 1800, PAD = 60, MW = W - PAD * 2, MH = 1250;
    const plan = M.plan(d.pts, d.border);
    const B = plan.closed ? d.border.map(i => d.pts[i]) : [];
    const sides = plan.sides.map(s => ({
      a: d.pts[s.a], b: d.pts[s.b], L: s.length, dh: s.rise, grade: s.grade,
      br: d.north == null || s.bearing == null ? null : (s.bearing + d.north) % 360
    }));
    const foot = [...(d.foot || [])];
    if (plan.invalid) foot.unshift('Invalid boundary. Check corner order before calculating area.');
    const levels = d.pts.some(p => p.level != null), geo = d.pts.some(p => p.lat != null), photos = d.pts.filter(p => p.photo).slice(0, 12);
    if (photos.length && d.pts.reduce((n, p) => n + (p.photos?.length || 0), 0) > photos.length)
      foot.push('Photo preview shows one image per point for up to 12 points. All originals remain in the survey.');
    const area = plan.area, per = plan.perimeter;
    const aRows = Math.ceil(prefs.area.length / 3), rowH = 40;
    let H = 170 + MH + 40; const yA = H; if (B.length) H += 70 + (aRows + 1) * 52 + 20; const yS = H; if (sides.length) H += 100 + sides.length * rowH + 20; const yC = H; if (d.pts.length) H += 100 + d.pts.length * rowH + 20;
    const yP = H; if (photos.length) H += 70 + Math.ceil(photos.length / 4) * 440; const yF = H; H += 40 + foot.length * 34 + 40;
    if (H > 16000) throw Error('Too many rows for one image. Use the CSV or CAD export for the complete survey.');
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const ink = '#1f2226', mut = '#686660', font = (w, s) => { g.font = `${w} ${s}px "Helvetica Neue", Roboto, sans-serif`; };
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = ink; g.textBaseline = 'alphabetic'; font(700, 52);
    g.fillText(d.title, PAD, 88, plan.closed ? MW - 555 : MW);
    font(400, 28); g.fillStyle = mut;
    g.fillText(d.sub, PAD, 134, plan.closed ? MW - 555 : MW);
    if (plan.closed) {
      // Reserve the header for the area so interior level shots are never covered.
      g.textAlign = 'right'; g.fillStyle = '#0b5147';
      Sheet.areas(area).slice(0, 2).forEach((a, i) => {
        font(700, i ? 31 : 44); g.fillText(a[1], W - PAD, 85 + i * 46, 535);
      });
      g.textAlign = 'left';
    }
    // map
    const E = (d.extent || []).concat(d.pts.map(p => [p.x, p.z])), xs = E.map(p => p[0]), zs = E.map(p => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const s = Math.min((MW - 300) / Math.max(1, Math.max(...xs) - Math.min(...xs)), (MH - 350) / Math.max(1, Math.max(...zs) - Math.min(...zs))), T = 170, map = (x, z) => [(x - cx) * s + PAD + MW / 2, (z - cz) * s + T + MH / 2], hw = MW / 2 / s, hh = MH / 2 / s;
    g.save(); g.beginPath(); g.rect(PAD, T, MW, MH); g.clip(); g.fillStyle = '#f4f2ec'; g.fillRect(PAD, T, MW, MH);
    if (d.ground) { for (let t = 0; t < 40; t++) { g.fillRect(PAD, T, MW, MH); if (d.ground(g, cx - hw, cz - hh, cx + hw, cz + hh, s, map)) break; await new Promise(r => setTimeout(r, 300)); } }
    else { const st = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find(v => v * s > 60) || 1000; g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 2; g.beginPath(); for (let x = Math.ceil((cx - hw) / st) * st; x < cx + hw; x += st) { const X = map(x, 0)[0]; g.moveTo(X, T); g.lineTo(X, T + MH); } for (let z = Math.ceil((cz - hh) / st) * st; z < cz + hh; z += st) { const Y = map(0, z)[1]; g.moveTo(PAD, Y); g.lineTo(PAD + MW, Y); } g.stroke(); }
    if (d.under) d.under(g, map, s);
    const halo = (t, x, y, col, size, al) => { font(700, size); g.textAlign = al || 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = size * .28; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); };
    (d.contours || []).forEach((k, i) => { g.beginPath(); k.segs.forEach(([a, b]) => { g.moveTo(...map(a[0], a[1])); g.lineTo(...map(b[0], b[1])); }); g.lineWidth = i % 5 ? 2.5 : 4.5; g.strokeStyle = '#b4541a'; g.stroke(); });
    const labels = d.pts.map(p => map(p.x, p.z));
    (d.contours || []).forEach(k => {
      const pos = M.contourLabel(k, map, labels, 76);
      if (pos) { labels.push(pos); halo(k.label || k.h.toFixed(2), ...pos, '#8a3a0a', 20); }
    });
    if (sides.length) {
      g.beginPath();
      g.moveTo(...map(sides[0].a.x, sides[0].a.z));
      sides.forEach(({b}) => g.lineTo(...map(b.x, b.z)));
      if (plan.closed) g.closePath();
      if (plan.closed && !d.under) { g.fillStyle = 'rgba(43,108,255,.14)'; g.fill(); }
      g.lineWidth = 9; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 5; g.strokeStyle = '#1553e0'; g.stroke();
      const sgn = B.reduce((t, p, i) => { const q = B[(i + 1) % B.length]; return t + p.x * q.z - q.x * p.z; }, 0) > 0 ? 1 : -1;
      sides.forEach(q => {
        const [ax, ay] = map(q.a.x, q.a.z), [bx, by] = map(q.b.x, q.b.z), l = Math.hypot(bx - ax, by - ay) || 1; let r = Math.atan2(by - ay, bx - ax); if (r > Math.PI / 2) r -= Math.PI; if (r <= -Math.PI / 2) r += Math.PI;
        g.save(); g.translate((ax + bx) / 2 + sgn * (by - ay) / l * 42, (ay + by) / 2 - sgn * (bx - ax) / l * 42); g.rotate(r); const L = Sheet.lens(q.L); halo(L[0], 0, L[1] ? -14 : 0, '#0b2f86', 30); if (L[1]) halo(L[1], 0, 18, '#0b2f86', 24); g.restore();
      });
    }
    d.pts.forEach((p, i) => { const [x, y] = map(p.x, p.z); g.beginPath(); g.arc(x, y, 13, 0, 7); g.fillStyle = d.border.includes(i) ? '#1553e0' : '#e07a00'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke(); const [mx, my] = map(cx, cz), up = y < my ? -1 : 1; halo(p.n, x, y + up * 36, ink, 28); if (p.lat != null && d.pts.length <= 14 && x < W - PAD - 260 && y < T + MH - 170 && !labels.some(([a,b], j) => i !== j && Math.abs(x-a)<320 && Math.abs(y-b)<144)) halo(`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`, Math.max(PAD + 170, Math.min(W - PAD - 170, x)), y + up * 66, ink, 20); });
    // north arrow and scale bar
    if (d.north != null) { g.save(); g.translate(W - PAD - 80, T + 90); g.beginPath(); g.arc(0, 0, 62, 0, 7); g.fillStyle = 'rgba(255,255,255,.92)'; g.fill(); g.rotate(-d.north * Math.PI / 180); g.beginPath(); g.moveTo(0, -36); g.lineTo(15, 26); g.lineTo(0, 14); g.lineTo(-15, 26); g.closePath(); g.fillStyle = '#d7301f'; g.fill(); halo('N', 0, -46, '#d7301f', 26); g.restore(); }
    const bar = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].reduce((a, v) => (v * s < 380 ? v : a), 0.5), bw = bar * s; g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(PAD + 20, T + MH - 90, bw + 40, 70); g.fillStyle = ink; g.fillRect(PAD + 40, T + MH - 42, bw, 8); font(700, 24); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText(bar + ' m', PAD + 40, T + MH - 54);
    if (d.credit) { font(400, 18); g.textAlign = 'right'; const w = g.measureText(d.credit).width; g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(W - PAD - w - 20, T + MH - 32, w + 20, 32); g.fillStyle = mut; g.fillText(d.credit, W - PAD - 10, T + MH - 10); }
    g.restore(); g.strokeStyle = ink; g.lineWidth = 2; g.strokeRect(PAD, T, MW, MH);
    // tables
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'; const head = (t, y) => { font(700, 34); g.fillStyle = ink; g.fillText(t, PAD, y + 46); };
    const table = (y, cols, rows) => { // cols: [title, width share, right?]
      const tot = cols.reduce((t, k) => t + k[1], 0); let x = PAD; const X = cols.map(k => { const r = [x, k[1] / tot * MW, k[2]]; x += r[1]; return r; }), put = (v, i, yy) => { g.textAlign = X[i][2] ? 'right' : 'left'; g.fillText(v, X[i][2] ? X[i][0] + X[i][1] - 14 : X[i][0] + 6, yy, X[i][1] - 16); };
      font(600, 22); g.fillStyle = mut; cols.forEach((k, i) => put(k[0], i, y)); font(400, 24); rows.forEach((r, j) => { const yy = y + (j + 1) * rowH; if (j % 2 === 0) { g.fillStyle = '#f4f2ec'; g.fillRect(PAD, yy - 28, MW, rowH); } g.fillStyle = ink; r.forEach((v, i) => put(v, i, yy)); }); g.textAlign = 'left';
    };
    if (B.length) {
      head('Area', yA); Sheet.areas(area).forEach(([n, v], i) => { const x = PAD + (i % 3) * MW / 3, y = yA + 100 + Math.floor(i / 3) * 52; font(700, 30); g.fillStyle = ink; g.fillText(v, x, y); const w = g.measureText(v).width; font(400, 20); g.fillStyle = mut; if (w < 330) g.fillText(n, x + w + 12, y, MW / 3 - w - 24); });
      font(400, 28); g.fillStyle = ink; g.fillText('Perimeter: ' + Sheet.lens(per).join('  ·  '), PAD, yA + 100 + aRows * 52, MW);
    }
    if (sides.length) {
      head(plan.closed ? 'Sides' : 'Distances', yS); table(yS + 86, [['Side', 1.2], ...(d.north != null ? [['Bearing', 1.3, 1]] : []), ...prefs.len.map(k => [M.LEN[k].name, 1.4, 1]), ...(levels ? [['Rise', 1, 1], ['Slope', 1, 1]] : [])],
        sides.map(q => [`${q.a.n} – ${q.b.n}`, ...(d.north != null ? [q.br == null ? '–' : M.dms(q.br)] : []), ...Sheet.lens(q.L), ...(levels ? (q.dh == null ? ['–', '–'] : [(q.dh >= 0 ? '+' : '') + q.dh.toFixed(3) + ' m', q.grade == null ? '–' : q.grade.toFixed(2) + ' %']) : [])]));
    }
    if (d.pts.length) { const utm = d.pts.find(p => p.e != null && p.zone); head('Coordinates' + (utm && utm.zone ? ` (WGS84, UTM zone ${utm.zone})` : ' (site grid, metres)'), yC);
      table(yC + 86, [['Point', 1.4], ...(geo ? [['Latitude', 1.4, 1], ['Longitude', 1.4, 1]] : []), ['Easting', 1.4, 1], ['Northing', 1.4, 1], ...(levels ? [['Level (m)', 1.1, 1]] : []), ...(d.pts.some(p => p.msl != null) ? [['Sea level ≈', 1.1, 1]] : [])],
        d.pts.map(p => [p.n + (p.note ? ' ' + p.note : ''), ...(geo ? [p.lat == null ? '–' : p.lat.toFixed(7), p.lon == null ? '–' : p.lon.toFixed(7)] : []), p.e == null ? '–' : p.e.toFixed(2), p.no == null ? '–' : p.no.toFixed(2), ...(levels ? [p.level == null ? '–' : p.level.toFixed(3)] : []), ...(d.pts.some(q => q.msl != null) ? [p.msl == null ? '–' : p.msl.toFixed(1) + ' m'] : [])])); }
    if (photos.length) { head('Photos', yP); await Promise.all(photos.map((p, i) => new Promise(done => { const im = new Image(); im.onload = () => { const w = MW / 4 - 16, h = 370, x = PAD + (i % 4) * MW / 4, y = yP + 70 + Math.floor(i / 4) * 440, k = Math.min(w / im.width, h / im.height); g.drawImage(im, x, y, im.width * k, im.height * k); font(700, 24); g.fillStyle = ink; g.fillText(p.n + (p.note ? ' ' + p.note : ''), x, y + h + 32, w); done(); }; im.onerror = done; im.src = p.photo; }))); }
    font(400, 22); g.fillStyle = mut; foot.forEach((t, i) => g.fillText(t, PAD, yF + 44 + i * 34, MW));
    return c;
  };
})();
