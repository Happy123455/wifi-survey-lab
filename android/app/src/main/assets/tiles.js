/* Base maps: street (OpenStreetMap) and satellite (Esri World Imagery), shared by walks, points and exported photos.
   Where the sharpest satellite level has no picture, the next level up is enlarged instead. */
(function () {
  'use strict';
  const D2R = Math.PI / 180, cache = new Map();
  const T = window.Tiles = {
    changed: () => { },
    BASES: {
      street: { max: 19, url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, attr: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', plain: '© OpenStreetMap contributors' },
      sat: { max: 19, url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?blankTile=false`, attr: 'Imagery © Esri, Maxar, Earthstar Geographics', plain: 'Imagery © Esri, Maxar, Earthstar Geographics' }
    }
  };
  function tile(base, z, x, y) {
    const k = base + '/' + z + '/' + x + '/' + y; let t = cache.get(k);
    if (t && t.bad && !t.gone && Date.now() - t.at > 15000) { cache.delete(k); t = null; } // no internet earlier: try again
    if (!t) {
      t = new Image(); t.crossOrigin = 'anonymous'; t.ok = false; t.at = Date.now();
      t.onload = () => { t.ok = true; T.changed(); }; t.onerror = () => { t.bad = true; t.at = Date.now(); T.changed(); };
      t.src = T.BASES[base].url(z, x, y); cache.set(k, t); if (cache.size > 500) cache.delete(cache.keys().next().value);
    }
    return t;
  }
  const lon2tx = (lon, z) => (lon + 180) / 360 * 2 ** z, lat2ty = (lat, z) => { const r = lat * D2R; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
  const tx2lon = (x, z) => x / 2 ** z * 360 - 180, ty2lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / D2R;
  /** Fill the metre box [x0,z0]-[x1,z1]. map: metres -> pixels; geo: { ll2m, m2ll } for this origin; sharp: extra pixels per pixel.
      Returns true once everything that can arrive has arrived. */
  T.draw = (ctx, geo, lat0, base, x0, z0, x1, z1, pxPerM, map, sharp) => {
    let zoom = Math.round(Math.log2(156543.03 * Math.cos(lat0 * D2R) * pxPerM * (sharp || 1))); zoom = Math.max(3, Math.min(T.BASES[base].max, zoom));
    const [la0, lo0] = geo.m2ll(x0, z0), [la1, lo1] = geo.m2ll(x1, z1), a = Math.floor(lon2tx(lo0, zoom)), b = Math.floor(lon2tx(lo1, zoom)), c = Math.floor(lat2ty(la0, zoom)), d = Math.floor(lat2ty(la1, zoom));
    if ((b - a + 1) * (d - c + 1) > 160) return false;
    let all = true;
    for (let ty = c; ty <= d; ty++) for (let tx = a; tx <= b; tx++) {
      const p = geo.ll2m(ty2lat(ty, zoom), tx2lon(tx, zoom)), q = geo.ll2m(ty2lat(ty + 1, zoom), tx2lon(tx + 1, zoom)), [X0, Y0] = map(p[0], p[1]), [X1, Y1] = map(q[0], q[1]);
      let im = tile(base, zoom, tx, ty), up = 0, waiting = !im.ok && !im.bad;
      while (!im.ok && im.bad && up < 3) { up++; im = tile(base, zoom - up, tx >> up, ty >> up); if (!im.ok && !im.bad) waiting = true; }
      if (waiting) all = false; if (!im.ok) continue;
      const n = 2 ** up, w = 256 / n; ctx.drawImage(im, (tx % n) * w, (ty % n) * w, w, w, Math.floor(X0), Math.floor(Y0), Math.ceil(X1 - X0) + 1, Math.ceil(Y1 - Y0) + 1);
    }
    return all;
  };
})();
