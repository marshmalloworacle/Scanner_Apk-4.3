(function () {
  'use strict';
  // On-device candle cache (IndexedDB). Candles are packed into one Float64Array per symbol/timeframe
  // [time, open, high, low, close, volume, turnover] x n, so ~1,500 entries stay around 15 MB.
  // Everything is best-effort: if IndexedDB is unavailable the app simply behaves as before (no cache).
  var DB = 'alpha-scanner', ST = 'candles', db = null, opening = null, queue = {}, timer = null, WEEK = 7 * 864e5;

  function open() {
    if (db) return Promise.resolve(db);
    if (opening) return opening;
    opening = new Promise(function (res) {
      try {
        var r = indexedDB.open(DB, 1);
        r.onupgradeneeded = function () { r.result.createObjectStore(ST); };
        r.onsuccess = function () { db = r.result; res(db); };
        r.onerror = r.onblocked = function () { res(null); };
      } catch (e) { res(null); }
    });
    return opening;
  }
  function pack(c) {
    var a = new Float64Array(c.length * 7);
    for (var i = 0; i < c.length; i++) { var k = i * 7, x = c[i]; a[k] = x.time; a[k + 1] = x.open; a[k + 2] = x.high; a[k + 3] = x.low; a[k + 4] = x.close; a[k + 5] = x.volume; a[k + 6] = x.turnover; }
    return a;
  }
  function unpack(a) {
    var out = new Array(a.length / 7);
    for (var i = 0; i < out.length; i++) { var k = i * 7; out[i] = { time: a[k], open: a[k + 1], high: a[k + 2], low: a[k + 3], close: a[k + 4], volume: a[k + 5], turnover: a[k + 6] }; }
    return out;
  }
  function flush() {
    timer = null;
    var q = queue; queue = {};
    open().then(function (d) {
      if (!d) return;
      try {
        var tx = d.transaction(ST, 'readwrite'), s = tx.objectStore(ST);
        Object.keys(q).forEach(function (k) { s.put({ at: q[k].at, buf: pack(q[k].candles.slice(-200)) }, k); });
      } catch (e) { /* quota / closed: ignore */ }
    });
  }

  window.CandleStore = {
    /** All saved entries as [{key, at, candles}]. Entries older than a week are deleted. */
    loadAll: function () {
      return open().then(function (d) {
        if (!d) return [];
        return new Promise(function (res) {
          var rows = [], old = [];
          try {
            var tx = d.transaction(ST, 'readwrite'), s = tx.objectStore(ST), cur = s.openCursor();
            cur.onsuccess = function () {
              var c = cur.result;
              if (c) { var v = c.value; if (v && v.buf && Date.now() - v.at < WEEK) rows.push({ key: c.key, at: v.at, candles: unpack(v.buf) }); else old.push(c.key); c.continue(); }
              else { old.forEach(function (k) { try { s.delete(k); } catch (e) {} }); res(rows); }
            };
            cur.onerror = function () { res(rows); };
          } catch (e) { res([]); }
        });
      });
    },
    save: function (key, entry) { queue[key] = entry; if (!timer) timer = setTimeout(flush, 3000); },
    clear: function () { return open().then(function (d) { if (d) { try { d.transaction(ST, 'readwrite').objectStore(ST).clear(); } catch (e) {} } }); }
  };
})();
