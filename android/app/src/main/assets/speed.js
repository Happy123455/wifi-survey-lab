/* Mobile-data download speed in MB/s (megabytes per second; KB/s when very slow). */
(function () {
  'use strict';
  const N = window.Native || null, MAX = 8e6; // at most 8 MB of mobile data per test
  let id = 0, cur = null, timer = null;
  const end = r => { const c = cur; cur = null; clearTimeout(timer); if (c) c.done(r); };
  window.__speed = r => { if (!cur || r.id !== cur.id) return; if (r.state === 'progress') cur.progress(r.mb); else end(r); };
  window.Speed = {
    MAX, STOPS: [0.1, 0.5, 2, 5, 12], WORDS: ['Very slow', 'Slow', 'OK', 'Fast', 'Very fast'],
    get busy() { return !!cur; },
    fmt: v => { const [a, u] = Speed.parts(v); return a + ' ' + u; },
    parts: v => (v <= 0 ? ['0', 'MB/s'] : v < 0.1 ? [String(Math.max(1, Math.round(v * 1000))), 'KB/s'] : [v < 10 ? v.toFixed(1) : String(Math.round(v)), 'MB/s']),
    /** Resolves to { state: 'done', mb, bytes, ms, msg } or { state: 'error', msg }. */
    test(progress) {
      if (cur) return Promise.resolve({ state: 'error', msg: 'A speed test is already running.' });
      return new Promise(done => {
        cur = { id: ++id, done, progress: progress || (() => { }) };
        timer = setTimeout(() => end({ state: 'error', msg: 'The speed test did not finish.' }), 35000);
        if (N && N.speedTest) N.speedTest(id, MAX);
        else if (N) end({ state: 'error', msg: 'Update the app to test speed.' });
        else { const k = id, mb = Math.max(0.03, window.__demoSpeed ? window.__demoSpeed() : 3 + Math.random() * 4); setTimeout(() => window.__speed({ id: k, state: 'progress', mb: mb * .8 }), 300); setTimeout(() => window.__speed({ id: k, state: 'done', mb, bytes: 8e6, ms: 60, msg: '' }), 700); }
      });
    }
  };
})();
