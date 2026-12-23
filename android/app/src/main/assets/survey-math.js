/* Maths for "Measure points": fusing camera, GPS and barometer; units; UTM; contours; CAD.
   No page or phone code here, so it can be tested on its own (node).
   Coordinates are metres: x = east, z = south, h = up. */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, RE = 6378137;
  const M = {};

  /* ---------- units ---------- */
  const FT = 0.3048;
  const commas = (v, d) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
  const dec = v => { const a = Math.abs(v); return a >= 1000 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6; };
  M.LEN = {
    m: { name: 'Metre', u: 'm', f: v => commas(v, 2) + ' m' },
    ft: { name: 'Feet', u: 'ft', f: v => commas(v / FT, 2) + ' ft' },
    ftin: { name: 'Feet-inch', u: 'ft-in', f: v => { let i = Math.round(v / FT * 12); return `${Math.floor(i / 12)}'-${i % 12}"`; } },
    cm: { name: 'Centimetre', u: 'cm', f: v => commas(v * 100, 1) + ' cm' },
    mm: { name: 'Millimetre', u: 'mm', f: v => commas(v * 1000, 0) + ' mm' },
    km: { name: 'Kilometre', u: 'km', f: v => commas(v / 1000, 4) + ' km' },
    yd: { name: 'Yard (gaj)', u: 'yd', f: v => commas(v / 0.9144, 2) + ' yd' },
    ch: { name: 'Chain (66 ft)', u: 'ch', f: v => commas(v / 20.1168, 3) + ' chain' }
  };
  const A = (name, k, u) => ({ name, k, f: v => commas(v / k, dec(v / k)) + ' ' + u });
  M.AREA = {
    m2: A('Square metre', 1, 'm²'), ft2: A('Square feet', FT * FT, 'sq ft'), yd2: A('Square yard (gaj / var)', 0.83612736, 'sq yd'),
    acre: A('Acre', 4046.8564224, 'acre'), ha: A('Hectare', 10000, 'ha'), guntha: A('Guntha', 101.17141056, 'guntha'),
    vigha: A('Vigha (16 guntha)', 101.17141056 * 16, 'vigha'), cent: A('Cent', 40.468564224, 'cent'), km2: A('Square kilometre', 1e6, 'km²')
  };

  /* ---------- places ---------- */
  M.ll2m = (o, lat, lon) => [(lon - o.lon0) * D2R * RE * Math.cos(o.lat0 * D2R) * M.kE(o.lat0), -(lat - o.lat0) * D2R * RE * M.kN(o.lat0)];
  M.m2ll = (o, x, z) => [o.lat0 - z / (RE * M.kN(o.lat0)) / D2R, o.lon0 + x / (RE * Math.cos(o.lat0 * D2R) * M.kE(o.lat0)) / D2R];
  // The earth is an ellipsoid: true metres per degree differ from a sphere's by up to 0.7 %.
  const E2 = 0.00669437999014;
  M.kE = lat => 1 / Math.sqrt(1 - E2 * Math.sin(lat * D2R) ** 2);
  M.kN = lat => (1 - E2) / Math.pow(1 - E2 * Math.sin(lat * D2R) ** 2, 1.5);
  /** WGS84 latitude/longitude to UTM (Krueger series, good to under a millimetre). */
  M.utm = (lat, lon, zone, hemi) => {
    zone = zone || Math.max(1, Math.min(60, Math.floor((lon + 180) / 6) + 1));
    hemi = hemi || (lat < 0 ? 'S' : 'N');
    const f = 1 / 298.257223563, n = f / (2 - f), n2 = n * n, n3 = n2 * n, a = RE / (1 + n) * (1 + n2 / 4 + n2 * n2 / 64);
    const al = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16, 13 * n2 / 48 - 3 * n3 / 5, 61 * n3 / 240], p = lat * D2R, l = (lon - (zone * 6 - 183)) * D2R, k = 2 * Math.sqrt(n) / (1 + n);
    const t = Math.sinh(Math.atanh(Math.sin(p)) - k * Math.atanh(k * Math.sin(p))), xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
    let E = eta, Nn = xi; al.forEach((c, i) => { const j = 2 * (i + 1); E += c * Math.cos(j * xi) * Math.sinh(j * eta); Nn += c * Math.sin(j * xi) * Math.cosh(j * eta); });
    return { zone, hemi, e: 500000 + 0.9996 * a * E, n: (hemi === 'S' ? 1e7 : 0) + 0.9996 * a * Nn };
  };
  M.bearing = (a, b) => ((Math.atan2(b.x - a.x, -(b.z - a.z)) / D2R) + 360) % 360;
  M.dms = d => { const s = Math.round(d * 3600) % (360 * 3600); return `${Math.floor(s / 3600)}°${String(Math.floor(s / 60) % 60).padStart(2, '0')}'${String(s % 60).padStart(2, '0')}"`; };
  M.pressureHeight = p => 44330.77 * (1 - Math.pow(p / 1013.25, 0.190263));

  /* ---------- shapes ---------- */
  M.area = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
  M.inPoly = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [a, b] = P[i], [d, e] = P[j]; if ((b > z) !== (e > z) && x < (d - a) * (z - b) / (e - b) + a) c = !c; } return c; };
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  M.crosses = P => {
    const on = (p, q, r) => Math.abs(side(p, q, r)) < 1e-9 &&
      (r[0] - p[0]) * (r[0] - q[0]) <= 0 && (r[1] - p[1]) * (r[1] - q[1]) <= 0;
    for (let i = 0; i < P.length; i++) for (let j = i + 2; j < P.length; j++) {
      if (i === 0 && j === P.length - 1) continue; const a = P[i], b = P[i + 1], c = P[j], d = P[(j + 1) % P.length];
      if (on(a,b,c) || on(a,b,d) || on(c,d,a) || on(c,d,b) ||
          (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0)) return true;
    } return false;
  };

  M.measure = (a, b) => {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const rise = a.level == null || b.level == null ? null : b.level - a.level;
    return {
      length, rise, slopeLength: rise == null ? null : Math.hypot(length, rise),
      grade: length && rise != null ? rise / length * 100 : null,
      bearing: length ? M.bearing(a, b) : null
    };
  };

  // Boundary indices refer to the original point list. Level shots never add area.
  // With no polygon, dimension the single side or the open series of shots.
  M.plan = (points, border) => {
    const outline = border.map(i => [points[i].x, points[i].z]);
    const invalid = outline.length >= 3 && (M.crosses(outline) || M.area(outline) < 1e-8);
    const closed = outline.length >= 3 && !invalid;
    const path = border.length >= 2 ? border : points.map((_, i) => i);
    const sides = path.slice(0, closed ? path.length : -1).map((a, i) => {
      const b = path[(i + 1) % path.length];
      return { a, b, ...M.measure(points[a], points[b]) };
    });
    return { closed, invalid, sides, area: closed ? M.area(outline) : null,
      perimeter: closed ? sides.reduce((v, s) => v + s.length, 0) : null };
  };

  /* ---------- fusion ----------
     Unknown: where the phone was at every observation. What ties the unknowns together:
       camera  - the step from one observation to the next, very good over short distances, drifts slowly;
       GPS     - each position on its own, metres off, but the error does not grow with distance;
       barometer - each height, with a slow drift from the weather;
       links   - "I am back on this point": two observations at the same place (closes the traverse).
     Weighted least squares over all of it at once; short distances follow the camera, long ones the GPS. */

  // Symmetric banded solver (LDL'), so thousands of observations take milliseconds.
  function Band(n, bw) {
    const a = Array.from({ length: bw + 1 }, () => new Float64Array(n)); let done = false;
    const add = (i, j, v) => { if (j > i) { const t = i; i = j; j = t; } a[i - j][i] += v; };
    return {
      add, pair(i, j, w, r, rhs) { add(i, i, w); add(j, j, w); add(i, j, -w); if (rhs) { rhs[j] += w * r; rhs[i] -= w * r; } }, // x_j - x_i = r
      solve(b) {
        if (!done) {
          for (let i = 0; i < n; i++) {
            for (let k = Math.min(bw, i); k >= 1; k--) { const j = i - k; let s = a[k][i]; for (let m = k + 1; m <= Math.min(bw, i); m++) { const q = i - m; if (j - q <= bw) s -= a[m][i] * a[j - q][j] * a[0][q]; } a[k][i] = s / a[0][j]; }
            let d = a[0][i]; for (let k = 1; k <= Math.min(bw, i); k++) d -= a[k][i] ** 2 * a[0][i - k]; a[0][i] = d;
          } done = true;
        }
        const x = Float64Array.from(b);
        for (let i = 0; i < n; i++) for (let k = 1; k <= Math.min(bw, i); k++) x[i] -= a[k][i] * x[i - k];
        for (let i = 0; i < n; i++) x[i] /= a[0][i];
        for (let i = n - 1; i >= 0; i--) for (let k = 1; k <= Math.min(bw, n - 1 - i); k++) x[i] -= a[k][i + k] * x[i + k];
        return x;
      }
    };
  }
  // The band system plus a few "these two are the same place" conditions.
  function withLinks(band, n, links, sigma) {
    const Z = links.map(([i, j]) => { const u = new Float64Array(n); u[i] += 1; u[j] -= 1; return band.solve(u); }), m = links.length;
    const S = links.map(([i, j], r) => links.map((_, c) => Z[c][i] - Z[c][j] + (r === c ? sigma * sigma : 0)));
    const small = b => { // Gaussian elimination, m is a handful
      const A = S.map((row, i) => [...row, b[i]]);
      for (let i = 0; i < m; i++) { let p = i; for (let k = i + 1; k < m; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k; [A[i], A[p]] = [A[p], A[i]]; for (let k = i + 1; k < m; k++) { const f = A[k][i] / A[i][i]; for (let c = i; c <= m; c++) A[k][c] -= f * A[i][c]; } }
      const x = Array(m).fill(0); for (let i = m - 1; i >= 0; i--) { x[i] = A[i][m]; for (let k = i + 1; k < m; k++) x[i] -= A[i][k] * x[k]; x[i] /= A[i][i]; } return x;
    };
    return (b,targets) => { const x = band.solve(b); if (m) { const y = small(links.map(([i, j],r) => x[i] - x[j] - (targets?.[r] ?? 0))); for (let c = 0; c < m; c++) for (let i = 0; i < n; i++) x[i] -= Z[c][i] * y[c]; } return x; };
  }

  const CAM_H = 0.0012, CAM_V = 0.0002;   // camera drift, m² per metre walked: about 0.35 m / 0.14 m after 100 m
  const CAM_TURN = 1.5e-6;                // drift of its direction, rad² per metre: about 0.7° after 100 m, 2° after 1 km
  const GPS_T = 25;                       // GPS errors stay alike for about this many seconds, so 25 fixes in 25 s count as one
  /** S: { obs: [{ s, t, a: [x, y, z], g: [x, z, acc], b, v: [msl, vacc], gap, p }], segs: { s: { north } }, links: [[obs, obs]], gps } */
  M.solve = S => {
    const O = S.obs, n = O.length; if (!n) return null;
    // 1. how each camera session is turned against the map
    const rot = {}, segs = [...new Set(O.map(o => o.s))];
    let northKnown = !!S.gps && O.some(o => o.g);
    segs.forEach(s => {
      const L = O.filter(o => o.s === s && o.a && o.g); let c = 0, d = 0;
      const nor = S.segs && S.segs[s] && S.segs[s].north;
      if (nor != null) { const w = 1 / 0.15 ** 2; c += w * Math.cos(nor * D2R); d += w * Math.sin(nor * D2R); northKnown = true; }
      if (L.length > 4) {
        let W = 0, ax = 0, az = 0, gx = 0, gz = 0; L.forEach(o => { const w = 1 / o.g[2] ** 2; W += w; ax += w * o.a[0]; az += w * o.a[2]; gx += w * o.g[0]; gz += w * o.g[1]; }); ax /= W; az /= W; gx /= W; gz /= W;
        let C = 0, Q = 0, sp = 0, ac = 0; L.forEach(o => { const w = 1 / o.g[2] ** 2, x = o.a[0] - ax, z = o.a[2] - az, X = o.g[0] - gx, Z = o.g[1] - gz; C += w * (x * X + z * Z); Q += w * (x * Z - z * X); sp += w * (x * x + z * z); ac += w * o.g[2]; });
        const rms = Math.sqrt(sp / W), sg = (ac / W) / (rms * Math.sqrt(Math.max(1, (L[L.length - 1].t - L[0].t) / 1000 / GPS_T)) || 1e-9);
        if (sg < 0.6) { const h = Math.hypot(C, Q) || 1, w = 1 / (sg * sg + 0.0004); c += w * C / h; d += w * Q / h; }
      }
      rot[s] = Math.hypot(c, d) ? Math.atan2(d, c) : 0;
    });
    // 2. positions. Unknowns per observation: x, z and the camera's turn, because its sense of direction drifts too.
    const camStep = i => { // camera step from observation i-1 to i, or null when the camera lost track in between
      const p = O[i - 1], q = O[i]; if (p.s !== q.s || q.gap || !p.a || !q.a) return null;
      const dx = q.a[0] - p.a[0], dz = q.a[2] - p.a[2]; const y = q.a[1] - p.a[1], d = Math.hypot(dx, dz);
      // A vertical lift can drift even if the phone returns to the same XY.
      const travel = q.hp ? Math.hypot(dx, dz, y) : d;
      return { dx, dz, y, d, travel };
    };
    const links = (S.links || []).filter(l => O[l[0]] && O[l[1]]), dt = i => Math.min(GPS_T, Math.max(0.2, i ? (O[i].t - O[i - 1].t) / 1000 : 1));
    const steps = O.map((_, i) => (i ? camStep(i) : null)), wg = O.map(() => 1), hasCam = steps.some(Boolean);
    const th = Float64Array.from(O, o => rot[o.s]), segN = {}; O.forEach(o => { segN[o.s] = (segN[o.s] || 0) + 1; });
    const X = new Float64Array(n), Z = new Float64Array(n); let solveH = null;
    if (!hasCam && S.gps) {
      let g = [0, 0];
      O.forEach((o, i) => { if (o.g) g = o.g; X[i] = g[0]; Z[i] = g[1]; });
      // A repeated GPS shot refines only that point. Do not pull other GPS
      // fixes towards it with an assumed walking speed.
      const repeats = new Map();
      for (const [i, j] of links) {
        if (!O[i].g || !O[j].g) continue;
        if (!repeats.has(j)) repeats.set(j, [j]);
        repeats.get(j).push(i);
      }
      for (const indices of repeats.values()) {
        let x = 0, z = 0, w = 0;
        for (const i of indices) {
          const [ex, ez, acc] = O[i].g;
          x += ex / acc ** 2; z += ez / acc ** 2; w += 1 / acc ** 2;
        }
        for (const i of indices) { X[i] = x / w; Z[i] = z / w; }
      }
    }
    else for (let pass = 0; pass < 8; pass++) {
      const B = Band(3 * n, 5), b = new Float64Array(3 * n);
      const eq = (terms, r, w) => { for (const [i, u] of terms) { b[i] += w * u * r; for (const [k, v] of terms) if (k <= i) B.add(i, k, w * u * v); } };
      O.forEach((o, i) => {
        const x = 3 * i, z = x + 1, q = x + 2, nor = S.segs && S.segs[o.s] && S.segs[o.s].north;
        eq([[x, 1]], 0, 1e-7); eq([[z, 1]], 0, 1e-7);
        // the compass counts as one reading good to about 9 degrees, however long the walk
        if (nor != null) { const e = Math.atan2(Math.sin(nor * D2R - th[i]), Math.cos(nor * D2R - th[i])); eq([[q, 1]], e, 1 / 0.15 ** 2 / segN[o.s]); } else eq([[q, 1]], 0, S.gps ? 1e-6 : 1 / segN[o.s]);
        if (i) {
          const s = steps[i];
          if (s) {
            const c = Math.cos(th[i]), k = Math.sin(th[i]), sx = s.dx * c - s.dz * k, sz = s.dx * k + s.dz * c, w = 1 / (CAM_H * s.travel + 1e-6);
            eq([[x, 1], [x - 3, -1], [q, sz]], sx, w); eq([[z, 1], [z - 3, -1], [q, -sx]], sz, w);
            eq([[q, 1], [q - 3, -1]], th[i - 1] - th[i], 1 / (CAM_TURN * s.d + 1e-9));
          } else {
            const w = 1 / ((1.6 * dt(i) * (o.gap ? 2 : 1)) ** 2 + (S.gps ? 1 : 400)); eq([[x, 1], [x - 3, -1]], 0, w); eq([[z, 1], [z - 3, -1]], 0, w);
            if (O[i - 1].s === o.s) eq([[q, 1], [q - 3, -1]], th[i - 1] - th[i], 1 / 0.01);
          }
        }
        if (o.g) { const w = wg[i] * dt(i) / GPS_T / o.g[2] ** 2; eq([[x, 1]], o.g[0], w); eq([[z, 1]], o.g[1], w); }
      });
      solveH = withLinks(B, 3 * n, links.flatMap(l => [[3 * l[0], 3 * l[1]], [3 * l[0] + 1, 3 * l[1] + 1]]), 0.02);
      // Re-sighting a mark ties the target locations, not the two camera positions.
      // The offset rotates with the heading estimate in each solver iteration.
      const aimed = i => {
        const [dx,,dz] = O[i].target || [0,0,0], c = Math.cos(th[i]), s = Math.sin(th[i]);
        return [dx*c-dz*s,dx*s+dz*c];
      };
      const targets = links.flatMap(([i,j]) => {
        const a=aimed(i),b=aimed(j); return [b[0]-a[0],b[1]-a[1]];
      });
      const r = solveH(b,targets); let big = 0;
      for (let i = 0; i < n; i++) { X[i] = r[3 * i]; Z[i] = r[3 * i + 1]; const t = Math.max(-0.5, Math.min(0.5, r[3 * i + 2])); th[i] += t; big = Math.max(big, Math.abs(t)); }
      O.forEach((o, i) => { if (o.g) { const r = Math.hypot(o.g[0] - X[i], o.g[1] - Z[i]) / o.g[2]; wg[i] = r > 2 ? 2 / r : 1; } }); // fixes that jump count less
      if (pass > 1 && big < 1e-5) break;
    }
    // Expected error of the distance between two observations, measured along the line joining them.
    const sigmaH = (i, j) => {
      const D = Math.hypot(X[i] - X[j], Z[i] - Z[j]);
      if (!solveH) { const g = k => (O[k].g ? O[k].g[2] : 10); return Math.hypot(g(i), g(j)); }
      const ux = D ? (X[i] - X[j]) / D : 1, uz = D ? (Z[i] - Z[j]) / D : 0, u = new Float64Array(3 * n); u[3 * i] += ux; u[3 * i + 1] += uz; u[3 * j] -= ux; u[3 * j + 1] -= uz;
      const x = solveH(u); return Math.sqrt(Math.max(0, ux * (x[3 * i] - x[3 * j]) + uz * (x[3 * i + 1] - x[3 * j + 1])) + (0.006 * D) ** 2 + 0.015 ** 2); // + camera scale error, + placing the phone
    };
    // 3. heights: unknowns are height and barometer drift, interleaved
    const V = Band(2 * n, 2), bv = new Float64Array(2 * n); let hasH = false; const b0 = (O.find(o => o.b != null) || {}).b;
    let lastContact = null;
    O.forEach((o, i) => {
      if (!steps[i]) lastContact = null;
      V.add(2 * i, 2 * i, 1e-7); V.add(2 * i + 1, 2 * i + 1, i ? 1e-7 : 1e4);
      if (i) {
        const s = steps[i], sec = Math.max(0.2, (o.t - O[i - 1].t) / 1000);
        V.pair(2 * i - 2, 2 * i, s ? 1 / (CAM_V * s.travel + 1e-7) : 1 / (0.5 * sec + 0.05), s ? s.y : 0, bv);
        V.pair(2 * i - 1, 2 * i + 1, 1 / (1e-4 * sec), 0, bv); if (s) hasH = true;
      }
      if (o.b != null) { // height + drift = barometer; readings a few seconds apart are alike
        // Airflow while walking, and abrupt pressure changes between two
        // contacts, should not override an uninterrupted short camera traverse.
        let sigma = o.baroSigma || .12;
        if (o.hp && o.quality && o.a) {
          if (lastContact && o.t - lastContact.t < 90000) {
            const conflict = (o.b-lastContact.b) - (o.a[1]-lastContact.a[1]);
            sigma = Math.max(sigma, Math.abs(conflict) / 2);
          }
          lastContact = o;
        }
        const w = Math.min(5, dt(i)) / 5 / sigma ** 2, r = o.b - b0, h = 2 * i, k = h + 1; V.add(h, h, w); V.add(k, k, w); V.add(h, k, w); bv[h] += w * r; bv[k] += w * r; hasH = true;
      }
    });
    const solveV = withLinks(V, 2 * n, links.map(l => [2 * l[0], 2 * l[1]]), 0.01), H = solveV(bv,links.map(([i,j]) => (O[j].target?.[1]||0)-(O[i].target?.[1]||0)));
    const varOf = (f, k, i, j) => { const u = new Float64Array(n * k); u[k * i] += 1; if (j != null) u[k * j] -= 1; const x = f(u); return Math.max(0, x[k * i] - (j != null ? x[k * j] : 0)); };
    // height above sea level: average GPS height minus our relative height
    let mw = 0, ms = 0, mt = 0; O.forEach((o, i) => { if (o.v) { const w = dt(i) / GPS_T / o.v[1] ** 2; mw += w; ms += w * (o.v[0] - H[2 * i]); mt += dt(i) / GPS_T; } });
    return {
      n, rot, northKnown, hasH, at: i => ({ x: X[i], z: Z[i], h: H[2 * i] }),
      msl: mw ? { off: ms / mw, sigma: Math.max(1.5, 1 / Math.sqrt(mw)) } : null,
      sigmaH, th, sigmaV: (i, j) => Math.sqrt(varOf(solveV, 2, i, j)), steps
    };
  };

  /* ---------- surface through the levels: triangles between neighbouring points (the usual survey TIN) ---------- */
  M.tin = P => { // P: [[x, z, h]] -> triangles of indices (Bowyer-Watson)
    const n = P.length; if (n < 3) return [];
    const xs = P.map(p => p[0]), zs = P.map(p => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, R = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 0.01);
    // work in units of the survey's own size, nudged a hair so points on a perfect grid don't tie
    const Q = P.map((p, i) => [(p[0] - cx) / R + 1e-7 * Math.sin(i * 12.9), (p[1] - cz) / R + 1e-7 * Math.cos(i * 78.2)]).concat([[-60, -50], [60, -50], [0, 70]]);
    const circ = (a, b, c) => { const [ax, ay] = Q[a], bx = Q[b][0] - ax, by = Q[b][1] - ay, dx = Q[c][0] - ax, dy = Q[c][1] - ay, d = 2 * (bx * dy - by * dx); if (Math.abs(d) < 1e-14) return null; const u = (dy * (bx * bx + by * by) - by * (dx * dx + dy * dy)) / d, v = (bx * (dx * dx + dy * dy) - dx * (bx * bx + by * by)) / d; return { t: [a, b, c], x: ax + u, y: ay + v, r: u * u + v * v }; };
    let T = [circ(n, n + 1, n + 2)];
    for (let i = 0; i < n; i++) {
      const E = new Map(), keep = [];
      T.forEach(t => { if ((Q[i][0] - t.x) ** 2 + (Q[i][1] - t.y) ** 2 < t.r) [[0, 1], [1, 2], [2, 0]].forEach(([a, b]) => { const p = t.t[a], q = t.t[b], k = Math.min(p, q) + '_' + Math.max(p, q); if (E.has(k)) E.set(k, null); else E.set(k, [p, q]); }); else keep.push(t); });
      E.forEach(e => { if (e) { const c = circ(e[0], e[1], i); if (c) keep.push(c); } }); T = keep;
    }
    return T.map(t => t.t).filter(t => t.every(i => i < n)).filter(([a, b, c]) => Math.abs(side(Q[a], Q[b], Q[c])) > 1e-5); // drop slivers
  };
  M.niceStep = span => [0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50].find(s => span / s <= 12) || 100;
  function clip(P, a, b) { // parts of a-b inside polygon P
    const ts = [0, 1]; for (let i = 0; i < P.length; i++) { const c = P[i], d = P[(i + 1) % P.length], u = side(c, d, a), v = side(c, d, b), s = side(a, b, c), t = side(a, b, d); if (u * v < 0 && s * t <= 0) ts.push(u / (u - v)); }
    ts.sort((p, q) => p - q); const at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], out = [];
    for (let i = 0; i + 1 < ts.length; i++) { if (ts[i + 1] - ts[i] < 1e-9) continue; const m = at((ts[i] + ts[i + 1]) / 2); if (M.inPoly(P, m[0], m[1])) out.push([at(ts[i]), at(ts[i + 1])]); }
    return out;
  }
  /** Contour lines: [{ h, segs: [[[x, z], [x, z]], ...] }], cut off at the boundary when there is one. */
  M.contours = (P, T, step, border) => {
    if (!T.length) return []; const lo = Math.min(...P.map(p => p[2])), hi = Math.max(...P.map(p => p[2])), out = [];
    for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi && out.length < 400; k++) {
      const L = k * step + 1e-7, segs = [];
      T.forEach(t => { const hit = []; for (let e = 0; e < 3; e++) { const a = P[t[e]], b = P[t[(e + 1) % 3]]; if ((a[2] < L) !== (b[2] < L)) { const f = (L - a[2]) / (b[2] - a[2]); hit.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); } } if (hit.length === 2) { if (border) segs.push(...clip(border, hit[0], hit[1])); else segs.push(hit); } });
      if (segs.length) out.push({ h: +(k * step).toFixed(3), segs });
    }
    return out;
  };

  // Use the longest visible segment with room for a label. A very short
  // segment can occur at an extremum where a contour meets a spot level.
  M.contourLabel = (contour, project, occupied, radius) => {
    let best = null, longest = radius * 0.6;
    for (const [a, b] of contour.segs) {
      const [x, y] = project(...a), [u, v] = project(...b);
      const length = Math.hypot(x - u, y - v);
      if (length < longest) continue;
      const m = [(x + u) / 2, (y + v) / 2];
      if (occupied.some(p => Math.hypot(p[0] - m[0], p[1] - m[1]) < radius)) continue;
      best = m; longest = length;
    }
    return best;
  };

  /* ---------- CAD: DXF R12, which every CAD program opens. 1 unit = 1 metre, y = north ---------- */
  M.dxf = d => { // { pts: [{ n, e, no, h, note }], border: [indices], contours, map: (x, z) -> [e, n], notes: [text], dims: [{ a, b, text }] }
    const o = [], g = (c, v) => o.push(c, v), f = v => (+v).toFixed(4), txt = s => String(s).replace(/°/g, '%%d').replace(/²/g, '2').replace(/±/g, '%%p').replace(/[^\x20-\x7e]/g, '');
    const es = d.pts.map(p => p.e), ns = d.pts.map(p => p.no), W = Math.max(Math.max(...es) - Math.min(...es), Math.max(...ns) - Math.min(...ns), 1), H = W / 70;
    const text = (layer, x, y, h, s, rot, mid) => { g(0, 'TEXT'); g(8, layer); g(10, f(x)); g(20, f(y)); g(30, 0); g(40, f(h)); g(1, txt(s)); if (rot) g(50, f(rot)); if (mid) { g(72, 1); g(11, f(x)); g(21, f(y)); g(31, 0); } };
    const line = (layer, a, b, z1, z2) => { g(0, 'LINE'); g(8, layer); g(10, f(a[0])); g(20, f(a[1])); g(30, f(z1 || 0)); g(11, f(b[0])); g(21, f(b[1])); g(31, f(z2 || 0)); };
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 6); g(9, '$PDMODE'); g(70, 35); g(9, '$PDSIZE'); g(40, f(H));
    g(9, '$EXTMIN'); g(10, f(Math.min(...es))); g(20, f(Math.min(...ns))); g(9, '$EXTMAX'); g(10, f(Math.max(...es))); g(20, f(Math.max(...ns))); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LAYER'); const LY = [['POINTS', 1], ['POINT_NAMES', 7], ['LEVELS', 3], ['BOUNDARY', 5], ['DIMENSIONS', 2], ['CONTOURS', 30], ['CONTOUR_LEVELS', 30], ['NOTES', 7]];
    g(70, LY.length); LY.forEach(([n, c]) => { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, c); g(6, 'CONTINUOUS'); }); g(0, 'ENDTAB'); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    d.pts.forEach(p => {
      g(0, 'POINT'); g(8, 'POINTS'); g(10, f(p.e)); g(20, f(p.no)); g(30, f(p.h || 0));
      text('POINT_NAMES', p.e + H * .7, p.no + H * .5, H, p.n + (p.note ? ' ' + p.note : '')); if (p.h != null) text('LEVELS', p.e + H * .7, p.no - H * 1.3, H * .8, p.h.toFixed(3));
    });
    if (d.border && d.border.length > 2 && d.closed !== false) {
      g(0, 'POLYLINE'); g(8, 'BOUNDARY'); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 1); d.border.forEach(i => { g(0, 'VERTEX'); g(8, 'BOUNDARY'); g(10, f(d.pts[i].e)); g(20, f(d.pts[i].no)); g(30, 0); }); g(0, 'SEQEND');
    }
    (d.dims || []).forEach(m => {
      const a = d.pts[m.a], b = d.pts[m.b];
      if (d.closed === false || !d.border || d.border.length <= 2)
        line('BOUNDARY', [a.e, a.no], [b.e, b.no], a.h, b.h);
      let r = Math.atan2(b.no - a.no, b.e - a.e) / D2R;
      if (r > 90) r -= 180; if (r <= -90) r += 180;
      const k = r * D2R;
      text('DIMENSIONS', (a.e + b.e) / 2 - Math.sin(k) * H * .5, (a.no + b.no) / 2 + Math.cos(k) * H * .5, H * .9, m.text, r, true);
    });
    (d.contours || []).forEach(c => { c.segs.forEach(([a, b]) => line('CONTOURS', d.map(a[0], a[1]), d.map(b[0], b[1]), c.h, c.h)); const s = c.segs[Math.floor(c.segs.length / 2)], q = d.map((s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2); text('CONTOUR_LEVELS', q[0], q[1], H * .7, c.label || c.h.toFixed(2)); });
    (d.notes || []).forEach((s, i) => text('NOTES', Math.min(...es), Math.min(...ns) - H * (4 + i * 1.8), H, s));
    g(0, 'ENDSEC'); g(0, 'EOF'); return o.join('\r\n') + '\r\n';
  };
  root.SM = M; if (typeof module !== 'undefined') module.exports = M;
})(typeof window !== 'undefined' ? window : globalThis);
