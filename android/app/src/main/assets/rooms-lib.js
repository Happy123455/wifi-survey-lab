/* Shared helpers for the room list, room capture and custom room pages.
   A captured room is { id, name, ceil, corners: [[x, z], ...] (metres, room coordinates),
   created, ar: { session, a1, r1, qr, qi, s, floorY } } — `ar` links the room to the camera
   session it was drawn in, so the survey can skip lining up while that session is still running. */
(function () {
  'use strict';
  const N = window.Native || null;
  const file = {
    load(name) {
      try { return JSON.parse((N && N.loadFile ? N.loadFile(name) : localStorage.getItem('sv-' + name)) || 'null'); } catch (e) { return null; }
    },
    save(name, data) {
      const s = JSON.stringify(data);
      try {
        if (N && N.saveFile) return N.saveFile(name, s) !== false;
        localStorage.setItem('sv-' + name, s);
        return true;
      } catch (e) { return false; }
    },
    remove(name) { try { if (N && N.deleteFile) N.deleteFile(name); else localStorage.removeItem('sv-' + name); } catch (e) { } }
  };
  const Rooms = {
    list() { const r = file.load('rooms'); return Array.isArray(r) ? r : []; },
    get(id) { return Rooms.list().find(r => r.id === id) || null; },
    put(room) { const l = Rooms.list().filter(r => r.id !== room.id); l.push(room); file.save('rooms', l); },
    remove(id) { file.save('rooms', Rooms.list().filter(r => r.id !== id)); file.remove('survey_' + id); file.remove('north_' + id); },
    newId() { return 'r' + Date.now().toString(36); },
    area(c) { let a = 0; for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; },
    file
  };
  window.Rooms = Rooms;
})();
