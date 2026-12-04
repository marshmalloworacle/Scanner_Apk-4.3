(function () {
  'use strict';
  // Alerts: native notification on Android (Capacitor LocalNotifications) / Windows (Electron), plus beep, vibrate and an in-app toast.
  var id = 1, asked = false, ctx = null;
  function cap() { return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications; }
  function toast(title, body, kind) {
    var host = document.getElementById('toasts'); if (!host) return;
    var d = document.createElement('div'); d.className = 'toast ' + (kind || '');
    d.innerHTML = '<b></b><span></span>'; d.firstChild.textContent = title; d.lastChild.textContent = body;
    host.appendChild(d); setTimeout(function () { d.remove(); }, 9000); d.onclick = function () { d.remove(); };
    while (host.children.length > 4) host.firstChild.remove();
  }
  function beep() {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
      o.start(); o.stop(ctx.currentTime + 0.45);
    } catch (e) {}
  }
  var A = {
    supported: function () { return !!(cap() || window.Notification); },
    enable: async function () {
      asked = true;
      try {
        if (cap()) { var p = await cap().requestPermissions(); return p.display === 'granted'; }
        if (window.Notification) { if (Notification.permission === 'granted') return true; return (await Notification.requestPermission()) === 'granted'; }
      } catch (e) {}
      return false;
    },
    notify: async function (title, body, o) {
      o = o || {};
      toast(title, body, o.kind);
      if (o.sound !== false) beep();
      try { if (o.sound !== false && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([120, 60, 120]); } catch (e) {}
      try {
        if (cap()) { await cap().schedule({ notifications: [{ id: id++ % 2147483000, title: title, body: body }] }); return; }
        if (window.Notification && Notification.permission === 'granted') new Notification(title, { body: body, silent: true });
      } catch (e) {}
    },
    firstGesture: function (fn) { if (asked) return; document.addEventListener('click', function once() { document.removeEventListener('click', once); fn(); }); }
  };
  // Android background mode: native foreground service (see android-src/). No-ops on Windows / browser.
  function svc() { return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ScannerService; }
  A.hasBackground = function () { return !!svc(); };
  A.background = async function (on) { var s = svc(); if (!s) return; try { if (on) await s.start(); else await s.stop(); } catch (e) {} };
  A.batteryExempt = async function () { var s = svc(); if (!s) return null; try { await s.requestBatteryExemption(); return await s.status(); } catch (e) { return null; } };
  A.backgroundStatus = async function () { var s = svc(); if (!s) return null; try { return await s.status(); } catch (e) { return null; } };
  var lock = null;
  A.keepAwake = async function (on) {
    try {
      if (on && navigator.wakeLock && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', function () { lock = null; }); }
      if (!on && lock) { await lock.release(); lock = null; }
    } catch (e) {}
  };
  document.addEventListener('visibilitychange', function () { if (!document.hidden && A._keep) A.keepAwake(true); });
  window.Alerts = A;
})();
