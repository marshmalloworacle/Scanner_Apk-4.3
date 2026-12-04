(function () {
  'use strict';
  var E = window.AlphaEngine, $ = function (id) { return document.getElementById(id); };
  var DEFAULTS = { balance: 100, riskPct: 1.5, leverage: 10, minScore: 85, minRR: 2, minVolume: 1000000, excluded: 'BTCUSDT,ETHUSDT',
    everyMin: 5, concurrency: 8, strategyMode: 'ALL', onePerSymbol: 'yes',
    pollSec: 5, maxHoldH: 24, alertsOn: 'yes', alertMinScore: 90, alertResults: 'yes', alertSound: 'yes', keepAwake: 'no', bgAlerts: 'yes', liveStream: 'yes', apiHost: '' };
  var FIELDS = [
    ['balance', 'Account balance (USDT)', 'number'], ['riskPct', 'Risk per trade (%)', 'number'],
    ['leverage', 'Leverage (x)', 'number'], ['minScore', 'Minimum score', 'number'],
    ['minRR', 'Minimum reward:risk', 'number'], ['minVolume', 'Min 24h volume (USDT, 0 = all)', 'number'],
    ['everyMin', 'Auto-scan every (min, 0 = manual)', 'number'], ['concurrency', 'Parallel requests (1-16)', 'number'],
    ['strategyMode', 'Strategy mode', 'select:ALL|ROUTED'], ['onePerSymbol', 'One setup per coin', 'select:yes|no'],
    ['liveStream', 'Live price stream (WebSocket)', 'select:yes|no'], ['pollSec', 'Price refresh when not streaming (sec)', 'number'], ['maxHoldH', 'Tracker: close trades after (hours)', 'number'],
    ['alertsOn', 'Alerts for new setups', 'select:yes|no'], ['alertMinScore', 'Alert at score >=', 'number'],
    ['alertResults', 'Alerts when target/stop hit', 'select:yes|no'], ['alertSound', 'Alert sound + vibrate', 'select:yes|no'],
    ['keepAwake', 'Keep screen awake (phones)', 'select:yes|no'],
    ['bgAlerts', 'Keep scanning in background (Android)', 'select:yes|no'],
    ['excluded', 'Excluded symbols (comma separated)', 'text', true],
    ['apiHost', 'Custom Bybit API address (optional, for blocked networks)', 'text', true]
  ];
  function jget(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var S = Object.assign({}, DEFAULTS, jget('as.settings', {}));
  var UI = Object.assign({ dir: 'ALL', sort: 'new', lfilter: 'ALL', unaff: false, near: false, hideExp: true, view: 'setups' }, jget('as.ui', {}));
  if (!UI.v433) { UI.sort = 'new'; UI.v433 = 1; jset('as.ui', UI); }   // 4.3.3: newest signals first by default
  var R = jget('as.result', null);
  var LEDGER = new E.Ledger(jget('as.ledger', []), { cooldownMin: 60, maxHoldH: +S.maxHoldH || 24 });
  var PARTIAL = null, LIVE = null, liveTimer = null, renderTimer = null, touching = false, failStreak = 0;
  var PRICES = {}, pricesAt = 0, scanning = false, cancel = false, scanTimer = null, pollTimer = null, lastCandleAt = 0;
  var yes = function (v) { return v === true || v === 'yes'; };

  function apply() {
    var c = E.config;
    c.accountBalance = +S.balance; c.riskPerTrade = S.riskPct / 100; c.defaultLeverage = +S.leverage;
    c.minScore = +S.minScore; c.minRR = +S.minRR; c.minQuoteVolume = +S.minVolume; c.scanConcurrency = Math.max(1, Math.min(16, +S.concurrency || 8));
    c.excludedSymbols = String(S.excluded || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
    c.strategyMode = S.strategyMode; c.onePositionPerSymbol = yes(S.onePerSymbol);
    LEDGER.setMaxHold(+S.maxHoldH || 24);
    E.exchange.setCustomHost(S.apiHost);
    if (window.Alerts) { window.Alerts._keep = yes(S.keepAwake); window.Alerts.keepAwake(yes(S.keepAwake)); window.Alerts.background(yes(S.bgAlerts)); }
  }
  function saveLedger() { jset('as.ledger', LEDGER.trades); }
  function fmt(p) { if (p == null || !isFinite(p)) return '–'; var a = Math.abs(p); return a >= 1000 ? p.toFixed(2) : a >= 1 ? p.toFixed(4) : a >= 0.01 ? p.toFixed(5) : p.toPrecision(4); }
  function money(x) { return isFinite(x) ? (x < 0 ? '-$' : '$') + (Math.abs(x) >= 100 ? Math.abs(x).toFixed(0) : Math.abs(x).toFixed(2)) : '–'; }
  function ago(ts) { var s = Math.max(0, (Date.now() - ts) / 1000); return s < 60 ? Math.round(s) + 's ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? (s / 3600).toFixed(1) + ' h ago' : Math.round(s / 86400) + ' d ago'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function pill(cls, txt) { var p = $('pill'); p.className = 'pill ' + cls; p.querySelector('em').textContent = txt; }
  function signR(x) { if (Math.abs(x) < 0.005) x = 0; return (x >= 0 ? '+' : '') + x.toFixed(2) + 'R'; }

  function resize(list) { return (list || []).map(function (s) { s.sizing = E.sizeSetup(s, s.mkt, { balance: +S.balance, riskPct: S.riskPct / 100, leverage: +S.leverage }); return s; }); }
  var FLAG = { BELOW_MIN_SIZE: 'BELOW MIN SIZE', NEEDS_MORE_MARGIN: 'NEEDS MORE MARGIN', SL_TOO_CLOSE_TO_LIQ: 'SL NEAR LIQ' };
  function livePx(s) { return PRICES[s.symbol] || s.lastPrice; }
  function fresh(s) { return E.expiry.evaluate({ direction: s.direction, entry: s.entry, stopLoss: s.stopLoss }, livePx(s), Date.now()); }

  /* ---------- Setups view ---------- */
  function firstSeen(s) { var t = LEDGER.latestFor(s.symbol + '|' + s.strategyId + '|' + s.direction); return t ? t.openedAt : s.foundAt; }
  function renderSetups() {
    var base = R || PARTIAL;
    var setups = base ? resize(base.setups) : [], near = R && UI.near ? resize(R.nearMisses) : [];
    var hidden = 0, expired = 0;
    var list = setups.concat(near).filter(function (s) {
      if (UI.dir !== 'ALL' && s.direction !== UI.dir) return false;
      if (UI.hideExp && fresh(s).status === 'EXPIRED') { expired++; return false; }
      if (!UI.unaff && !s.sizing.takeable) { hidden++; return false; }
      return true;
    });
    var by = { score: function (a, b) { return b.score - a.score; }, rr: function (a, b) { return b.riskReward - a.riskReward; },
      vol: function (a, b) { return (b.vol24hUSDT || 0) - (a.vol24hUSDT || 0); }, 'new': function (a, b) { return firstSeen(b) - firstSeen(a); } };
    list.sort(by[UI.sort] || by.score);
    var longs = setups.filter(function (s) { return s.direction === 'LONG'; }).length;
    $('stats').innerHTML = [
      ['Setups', setups.length], ['Long / Short', longs + ' / ' + (setups.length - longs)], ['Expired (hidden)', expired], ['Can’t afford (hidden)', hidden],
      ['Markets', R ? R.scanned + '/' + R.markets : '–'], ['Last scan', R ? ago(R.ts) : 'never'],
      ['Live prices', pricesAt ? '<span class="live">● ' + (streaming() ? 'streaming' : ago(pricesAt)) + '</span>' : 'waiting…']
    ].map(function (x) { return '<div class="stat"><small>' + x[0] + '</small><b>' + x[1] + '</b></div>'; }).join('');
    $('cards').innerHTML = list.map(card).join('');
    var em = $('empty');
    if (!list.length) {
      em.classList.remove('hidden');
      em.textContent = !R ? (scanning ? 'Scanning… setups appear here as soon as they are found. The first full scan takes a few minutes; later scans are much faster.' : 'No saved results yet. Tap “Scan now”.')
        : (hidden || expired) ? (setups.length) + ' setup(s) found, but ' + (expired ? expired + ' already ran away from entry' : '') + (expired && hidden ? ' and ' : '') + (hidden ? hidden + ' can’t be taken with your balance/risk' : '') + '. Adjust the filters or settings to see them.'
        : 'No setups meet your score/RR rules right now. That is normal — the scanner only shows high-quality setups.';
    } else em.classList.add('hidden');
  }
  function card(s) {
    var z = s.sizing, dir = s.direction === 'LONG', near = s.tier === 'NEAR', px = livePx(s), f = fresh(s);
    var dEntry = px ? ((px - s.entry) / s.entry * 100) : null;
    var key = s.symbol + '|' + s.strategyId + '|' + s.direction, t = LEDGER.latestFor(key);
    var chips = (f.status === 'EXPIRED' ? '<span class="chip exp">' + esc(f.label.replace('EXPIRED · ', 'EXPIRED: ')) + '</span>' : '<span class="chip">' + esc(f.label) + '</span>');
    if (t && !near) chips += t.status === 'OPEN' ? '<span class="chip trk">TRACKING ' + signR(t.lastPrice ? (t.direction === 'LONG' ? t.lastPrice - t.entry : t.entry - t.lastPrice) / Math.abs(t.entry - t.stopLoss) : 0) + '</span>'
      : '<span class="chip ' + (t.status === 'WIN' ? 'win' : t.status === 'LOSS' ? 'loss' : 'to') + '">' + t.status + ' ' + signR(t.r) + '</span>';
    var flags = z.flags.map(function (x) { return '<span class="chip exp">' + FLAG[x] + '</span>'; }).join('');
    return '<article class="card ' + (dir ? '' : 'short') + (near ? ' near' : '') + (z.takeable ? '' : ' dim') + '">' +
      '<div class="c-top"><div><span class="sym">' + esc(s.symbol) + '</span><span class="dir">' + s.direction + '</span>' +
      '<div class="sub">' + esc(s.strategyName || s.strategyId) + (s.regime ? ' · ' + esc(s.regime.name) : '') + ' · ' + esc(s.cluster || '') + '</div></div>' +
      '<div class="score"><b>' + Math.round(s.score) + '</b><small>' + (near ? 'NEAR-MISS' : esc(s.grade || 'SCORE')) + '</small></div></div>' +
      '<div class="lv"><div><small>Entry</small><b>' + fmt(s.entry) + '</b></div><div class="sl"><small>Stop</small><b>' + fmt(s.stopLoss) + '</b></div>' +
      '<div class="tp"><small>Target</small><b>' + fmt(s.takeProfit) + '</b></div><div><small>R:R</small><b>' + (+s.riskReward).toFixed(2) + '</b></div></div>' +
      '<div class="sz"><div><small>Qty</small><b>' + z.qty + '</b></div><div><small>Margin @' + z.leverage + 'x</small><b>' + money(z.margin) + '</b></div><div><small>Notional</small><b>' + money(z.notional) + '</b></div>' +
      '<div><small>Risk</small><b>' + money(z.riskUSDT) + '</b></div><div><small>Reward</small><b>' + money(z.rewardUSDT) + '</b></div><div><small>Liq</small><b>' + fmt(z.liquidation) + '</b></div></div>' +
      '<div class="foot"><span>' + chips + flags + '<br><span class="live">● ' + fmt(px) + '</span>' + (dEntry != null ? ' (' + (dEntry >= 0 ? '+' : '') + dEntry.toFixed(2) + '% vs entry)' : '') + ' · found ' + ago(t ? t.openedAt : s.foundAt) + '</span>' +
      '<button class="btn copy" data-sym="' + esc(s.symbol) + '">Copy</button></div></article>';
  }

  /* ---------- List view (table, newest first) ---------- */
  function clock(ts) { var d = new Date(ts), t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? t : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + t; }
  function renderList() {
    var rows = LEDGER.trades.slice().sort(function (a, b) { return b.openedAt - a.openedAt; });
    var all = rows.length;
    if (UI.lfilter === 'OPEN') rows = rows.filter(function (t) { return t.status === 'OPEN'; });
    else if (UI.lfilter === 'CLOSED') rows = rows.filter(function (t) { return t.status !== 'OPEN'; });
    var floating = 0, closedPnl = 0, openN = 0;
    var html = rows.slice(0, 300).map(function (t) {
      var open = t.status === 'OPEN', px = open ? (PRICES[t.symbol] || t.lastPrice) : t.exitPrice;
      var long = t.direction === 'LONG', risk = Math.abs(t.entry - t.stopLoss);
      var r = open ? (px && risk > 0 ? (long ? px - t.entry : t.entry - px) / risk : 0) : (t.r || 0);
      var movePct = px ? (long ? px - t.entry : t.entry - px) / t.entry * 100 : null;
      var pnl = (t.riskUSDT || 0) ? r * t.riskUSDT : null;
      if (open) { openN++; if (pnl != null) floating += pnl; } else if (pnl != null) closedPnl += pnl;
      var col = function (v) { return v == null ? '' : v >= 0 ? 'pos' : 'neg'; };
      var st = open ? '<span class="chip trk">OPEN</span>' : '<span class="chip ' + (t.status === 'WIN' ? 'win' : t.status === 'LOSS' ? 'loss' : 'to') + '">' + t.status + '</span>';
      return '<tr class="' + (long ? 'lg' : 'sh') + (open ? '' : ' done') + '"><td class="sig"><b>' + esc(t.symbol) + '</b><small>' + clock(t.openedAt) + ' · ' + ago(t.openedAt) + '</small></td>' +
        '<td class="c-side"><span class="dir">' + t.direction + '</span></td><td data-label="Score">' + Math.round(t.score) + '</td><td data-label="Entry">' + fmt(t.entry) + '</td><td class="neg" data-label="SL">' + fmt(t.stopLoss) + '</td><td class="pos" data-label="TP">' + fmt(t.takeProfit) + '</td>' +
        '<td data-label="' + (open ? 'Now' : 'Exit') + '">' + fmt(px) + '</td><td class="' + col(movePct) + '" data-label="Move">' + (movePct == null ? '–' : (movePct >= 0 ? '+' : '') + movePct.toFixed(2) + '%') + '</td>' +
        '<td class="' + col(pnl) + '" data-label="P&amp;L"><b>' + (pnl == null ? '–' : (pnl >= 0 ? '+' : '') + money(pnl)) + '</b></td><td class="' + col(r) + '" data-label="R">' + signR(r) + '</td><td class="c-st">' + st + '</td></tr>';
    }).join('');
    $('lBody').innerHTML = html;
    $('lEmpty').classList.toggle('hidden', rows.length > 0);
    $('lTable').classList.toggle('hidden', !rows.length);
    var f = function (x) { return (x >= 0 ? '+' : '') + money(x); };
    $('lStats').innerHTML = [['Signals', all], ['Open now', openN], ['Floating P&L', openN ? '<span class="' + (floating >= 0 ? 'pos' : 'neg') + '">' + f(floating) + '</span>' : '–'],
      ['Closed P&L', rows.length - openN ? '<span class="' + (closedPnl >= 0 ? 'pos' : 'neg') + '">' + f(closedPnl) + '</span>' : '–']
    ].map(function (x) { return '<div class="stat"><small>' + x[0] + '</small><b>' + x[1] + '</b></div>'; }).join('');
    document.querySelectorAll('#segList button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === UI.lfilter); });
  }

  /* ---------- Tracker view ---------- */
  function renderTracker() {
    var st = LEDGER.stats(), tr = LEDGER.trades;
    var badge = $('trkBadge'); badge.textContent = st.open; badge.classList.toggle('hidden', !st.open);
    $('tStats').innerHTML = [
      ['Open', st.open], ['Closed', st.closed], ['Win rate', st.closed ? Math.round(st.winRate * 100) + '%' : '–'],
      ['Total R', st.closed ? signR(st.totalR) : '–'], ['Avg R / trade', st.closed ? signR(st.avgR) : '–'],
      ['Paper P&L', st.closed ? money(st.pnl) : '–'], ['Profit factor', st.closed ? (st.profitFactor === Infinity ? '∞' : st.profitFactor.toFixed(2)) : '–'],
      ['Avg hold', st.closed ? (st.avgHoldMin >= 90 ? (st.avgHoldMin / 60).toFixed(1) + ' h' : Math.round(st.avgHoldMin) + ' min') : '–']
    ].map(function (x) { return '<div class="stat"><small>' + x[0] + '</small><b>' + x[1] + '</b></div>'; }).join('');
    $('tStrat').innerHTML = Object.keys(st.byStrategy).sort(function (a, b) { return st.byStrategy[b].totalR - st.byStrategy[a].totalR; }).map(function (k) {
      var b = st.byStrategy[k]; return '<div class="stat"><small>' + esc(k) + '</small><b>' + signR(b.totalR) + '</b><small>' + b.n + ' trades · ' + Math.round(b.wins / b.n * 100) + '% wins</small></div>';
    }).join('');
    $('tEmpty').classList.toggle('hidden', tr.length > 0);
    $('tList').innerHTML = tr.slice(0, 150).map(function (t) {
      var open = t.status === 'OPEN', r = open ? (t.lastPrice ? (t.direction === 'LONG' ? t.lastPrice - t.entry : t.entry - t.lastPrice) / Math.abs(t.entry - t.stopLoss) : 0) : t.r;
      var cls = open ? '' : t.status === 'WIN' ? ' t-win' : t.status === 'LOSS' ? ' t-loss' : ' t-to';
      var chip = open ? '<span class="chip trk">OPEN</span>' : '<span class="chip ' + (t.status === 'WIN' ? 'win' : t.status === 'LOSS' ? 'loss' : 'to') + '">' + t.status + '</span>';
      return '<article class="card ' + (t.direction === 'LONG' ? '' : 'short') + cls + '"><div class="c-top"><div><span class="sym">' + esc(t.symbol) + '</span><span class="dir">' + t.direction + '</span>' +
        '<div class="sub">' + esc(t.strategyName) + ' · score ' + Math.round(t.score) + '</div></div><div class="score"><b style="color:' + (r >= 0 ? 'var(--long)' : 'var(--short)') + '">' + signR(r) + '</b><small>' + (open ? 'FLOATING' : money(t.pnl)) + '</small></div></div>' +
        '<div class="lv"><div><small>Entry</small><b>' + fmt(t.entry) + '</b></div><div class="sl"><small>Stop</small><b>' + fmt(t.stopLoss) + '</b></div><div class="tp"><small>Target</small><b>' + fmt(t.takeProfit) + '</b></div><div><small>' + (open ? 'Now' : 'Exit') + '</small><b>' + fmt(open ? t.lastPrice : t.exitPrice) + '</b></div></div>' +
        '<div class="foot"><span>' + chip + 'opened ' + ago(t.openedAt) + (open ? '' : ' · held ' + (((t.closedAt - t.openedAt) / 60000) >= 90 ? (((t.closedAt - t.openedAt) / 3600000)).toFixed(1) + ' h' : Math.round((t.closedAt - t.openedAt) / 60000) + ' min')) + ' · best ' + signR(t.mfe || 0) + ' / worst ' + signR(t.mae || 0) + '</span></div></article>';
    }).join('');
  }
  function render() { renderSetups(); renderList(); renderTracker(); syncLive(); }
  function renderLive() { if (UI.view === 'setups') renderSetups(); else if (UI.view === 'list') renderList(); else renderTracker(); }
  /* Re-draw without stealing a tap: never rebuild the cards while a finger/mouse is down or Settings is open */
  function softRender() {
    clearTimeout(renderTimer); renderTimer = null;
    if ($('modal') && !$('modal').classList.contains('hidden')) return;
    if (touching) { renderTimer = setTimeout(softRender, 600); return; }
    renderLive();
  }

  /* ---------- Live price stream (WebSocket) ---------- */
  function initLive() {
    if (!E.LiveTickers) return;
    LIVE = new E.LiveTickers({
      onPrice: function (sym, p) { PRICES[sym] = p; pricesAt = Date.now(); if (!liveTimer) liveTimer = setTimeout(liveFlush, 1000); },
      onStatus: function () { clearTimeout(pollTimer); pollTimer = setTimeout(poll, 500); }
    });
  }
  function liveFlush() { liveTimer = null; alertClosed(LEDGER.tick(PRICES)); softRender(); }
  function liveSymbols() {
    var set = {};
    ((R && R.setups) || []).forEach(function (s) { set[s.symbol] = 1; });
    if (UI.near) ((R && R.nearMisses) || []).forEach(function (s) { set[s.symbol] = 1; });
    LEDGER.openSymbols().forEach(function (x) { set[x] = 1; });
    return Object.keys(set);
  }
  function syncLive() {
    if (!LIVE) return;
    if (!yes(S.liveStream) || !LIVE.supported()) { LIVE.stop(); return; }
    LIVE.start(); LIVE.setSymbols(liveSymbols());
  }
  function streaming() { return !!(LIVE && yes(S.liveStream) && LIVE.isLive()); }
  function showView(v) {
    UI.view = v; jset('as.ui', UI);
    $('viewSetups').classList.toggle('hidden', v !== 'setups'); $('viewTracker').classList.toggle('hidden', v !== 'tracker'); $('viewList').classList.toggle('hidden', v !== 'list');
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
  }

  /* ---------- Copy ---------- */
  function copyRaw(t) { if (navigator.clipboard) navigator.clipboard.writeText(t).catch(function () {}); else { var a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); } }
  function copyText(sym) {
    var s = (((R || PARTIAL) && (R || PARTIAL).setups) || []).concat((R && R.nearMisses) || []).filter(function (x) { return x.symbol === sym; })[0]; if (!s) return;
    var z = s.sizing; copyRaw(s.direction + ' ' + s.symbol + ' | Entry ' + fmt(s.entry) + ' | SL ' + fmt(s.stopLoss) + ' | TP ' + fmt(s.takeProfit) + ' | Qty ' + z.qty + ' | ' + z.leverage + 'x | Score ' + Math.round(s.score) + ' (' + (s.strategyName || s.strategyId) + ')');
  }

  /* ---------- Alerts ---------- */
  function alertNew(added) {
    if (!yes(S.alertsOn) || !window.Alerts) return;
    var hot = added.filter(function (t) { return t.takeable && t.score >= +S.alertMinScore; }).sort(function (a, b) { return b.score - a.score; });
    hot.slice(0, 3).forEach(function (t) {
      window.Alerts.notify('New ' + t.direction + ' ' + t.symbol + ' · score ' + Math.round(t.score),
        'Entry ' + fmt(t.entry) + ' · SL ' + fmt(t.stopLoss) + ' · TP ' + fmt(t.takeProfit) + ' · ' + t.strategyName, { sound: yes(S.alertSound) });
    });
    if (hot.length > 3) window.Alerts.notify('+' + (hot.length - 3) + ' more setups', 'Open Alpha Scanner to see them all.', { sound: false });
  }
  function alertClosed(closed) {
    if (!closed.length) return;
    saveLedger();
    if (!yes(S.alertResults) || !window.Alerts) return;
    closed.forEach(function (t) {
      var win = t.r > 0;
      window.Alerts.notify((t.status === 'WIN' ? 'Target hit ' : t.status === 'LOSS' ? 'Stopped out ' : 'Timed out ') + t.symbol + ' ' + signR(t.r),
        t.direction + ' · ' + t.strategyName + ' · paper ' + money(t.pnl), { sound: yes(S.alertSound), kind: win ? 'win' : 'loss' });
    });
  }

  /* ---------- Live prices + tracker resolution ---------- */
  async function poll() {
    clearTimeout(pollTimer);
    try {
      var list = await E.exchange.getTickers(), m = {};
      list.forEach(function (t) { var p = +t.lastPrice; if (p > 0) m[t.symbol] = p; });
      if (Object.keys(m).length) {
        var live = streaming();
        Object.keys(m).forEach(function (k) { if (!(live && LIVE.has(k))) PRICES[k] = m[k]; });   // the stream is fresher for watched coins
        pricesAt = Date.now(); alertClosed(LEDGER.tick(PRICES));
      }
      if (Date.now() - lastCandleAt > 60000 && LEDGER.openSymbols().length) {
        lastCandleAt = Date.now();
        var syms = LEDGER.openSymbols();
        for (var i = 0; i < syms.length; i += 5) {
          await Promise.all(syms.slice(i, i + 5).map(function (sym) { return E.exchange.getKlines(sym, '15', 200).then(function (c) { alertClosed(LEDGER.applyCandles(sym, c)); }).catch(function () {}); }));
        }
      }
      if (!scanning && $('pill').className.indexOf('bad') > -1 && R) pill('ok', 'ONLINE');
    } catch (e) { /* offline: keep last prices */ }
    if (!$('modal') || $('modal').classList.contains('hidden')) { if (touching) softRender(); else render(); }
    pollTimer = setTimeout(poll, streaming() ? 30000 : document.hidden ? 15000 : Math.max(2, +S.pollSec || 5) * 1000);
  }

  /* ---------- Scan ---------- */
  function banner(msg, info) { var b = $('banner'); if (!msg) { b.classList.add('hidden'); return; } b.textContent = msg; b.className = 'banner' + (info ? ' info' : ''); }
  async function scan() {
    if (scanning) { cancel = true; return; }
    apply(); scanning = true; cancel = false; banner('');
    $('btnScan').textContent = 'Stop'; pill('busy', 'SCANNING'); $('prog').classList.remove('hidden');
    var partial = null;
    try {
      var res = await E.runScan({ balance: +S.balance, riskPct: S.riskPct / 100, leverage: +S.leverage, concurrency: E.config.scanConcurrency,
        isCancelled: function () { return cancel; },
        onPartial: function (list) { if (!R) { PARTIAL = { setups: list, nearMisses: [] }; softRender(); } },
        onProgress: function (p) { $('progBar').style.width = (p.done / p.total * 100) + '%'; $('progTxt').textContent = p.done + '/' + p.total + ' · ' + p.symbol + ' · setups ' + p.qualified + (p.errors ? ' · errors ' + p.errors : ''); } });
      if (res.markets === 0) throw new Error('Bybit returned no markets');
      if (res.errors > res.markets * 0.5) partial = 'Many requests failed (' + res.errors + '/' + res.markets + '). Check your connection; results may be incomplete.';
      if (!res.cancelled) {
        R = res; PARTIAL = null; failStreak = 0; jset('as.result', R);
        var reg = LEDGER.register(R.setups, PRICES); saveLedger(); alertNew(reg.added);
      }
      pill(partial ? 'bad' : 'ok', partial ? 'PARTIAL' : 'ONLINE'); if (partial) banner(partial);
    } catch (e) {
      failStreak++; pill('bad', 'OFFLINE');
      banner('Can’t reach Bybit (' + e.message + '). Your network may be blocking it: try mobile data, another Wi-Fi or a VPN, or open Settings → Test connection. ' + (+S.everyMin > 0 ? 'Retrying automatically. ' : '') + (R ? 'Showing your last results.' : ''));
    }
    PARTIAL = null; scanning = false; cancel = false; $('btnScan').textContent = 'Scan now'; $('prog').classList.add('hidden'); render(); schedule();
  }
  function schedule() {
    clearTimeout(scanTimer); var m = +S.everyMin; if (!(m > 0)) return;
    var wait = failStreak ? Math.min(m * 60000, 15000 * Math.pow(2, failStreak - 1)) : m * 60000;   // after a failure retry fast: 15s, 30s, 60s ... capped at the normal interval
    scanTimer = setTimeout(scan, wait);
  }

  /* ---------- Settings ---------- */
  function openSettings() {
    $('form').innerHTML = FIELDS.map(function (f) {
      var id = 'f_' + f[0], v = S[f[0]], inp;
      if (f[2].indexOf('select') === 0) { var o = f[2].split(':')[1].split('|'); inp = '<select id="' + id + '" style="width:100%">' + o.map(function (x) { return '<option' + (x === String(v) ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>'; }
      else inp = '<input id="' + id + '" type="' + f[2] + '" step="any" value="' + esc(v) + '">';
      return '<div class="fld' + (f[3] ? ' full' : '') + '"><label>' + f[1] + '</label>' + inp + '</div>';
    }).join('') + '<div class="fld full btnrow"><button class="btn" id="btnNet">Test connection</button><button class="btn" id="btnTestAlert">Enable &amp; test alerts</button>' + (window.Alerts && window.Alerts.hasBackground() ? '<button class="btn" id="btnBattery">Allow background (battery)</button>' : '') + '<div id="netOut" class="note" style="width:100%"></div><span class="note">' + (window.Alerts && window.Alerts.hasBackground() ? 'Allow notifications, then tap "Allow background" and choose Allow so Android does not stop scans with the screen off. A small "Scanner is running" notification stays on while background mode is on.' : 'Allow notifications when asked. Windows keeps scanning while minimised.') + '</span></div>';
    $('btnNet').onclick = async function () {
      var out = $('netOut'); out.textContent = 'Testing…';
      E.exchange.setCustomHost($('f_apiHost').value);
      var rows = await E.exchange.probe(), ws = !LIVE || !LIVE.supported() ? 'not supported on this device (prices use polling)' : streaming() ? 'connected (prices are streaming)' : 'not connected (prices use polling)';
      out.innerHTML = rows.map(function (r) { return (r.ok ? '✅ ' : '❌ ') + esc(r.host) + ' — ' + (r.ok ? r.ms + ' ms' : esc(r.error)); }).join('<br>') + '<br>🔌 Live stream: ' + ws +
        (rows.some(function (r) { return r.ok; }) ? '' : '<br><b>No Bybit address answered.</b> Try mobile data or a VPN, or enter your own proxy address above.');
    };
    $('btnTestAlert').onclick = async function () { var ok = await window.Alerts.enable(); window.Alerts.notify('Alpha Scanner alert test', ok ? 'Notifications are on.' : 'Notifications blocked — in-app alerts still work.', { sound: true }); };
    var bb = $('btnBattery'); if (bb) bb.onclick = async function () { var st = await window.Alerts.batteryExempt(); window.Alerts.notify('Background mode', st && st.ignoringBatteryOptimizations ? 'Battery restriction is off for Scanner.' : 'Choose Allow in the Android prompt to finish.', {}); };
    $('modal').classList.remove('hidden');
  }
  function saveSettings() {
    FIELDS.forEach(function (f) { var v = $('f_' + f[0]).value; S[f[0]] = f[2] === 'number' ? (+v) : v; });
    jset('as.settings', S); apply(); $('modal').classList.add('hidden'); render(); schedule(); poll();
  }

  /* ---------- Wiring ---------- */
  $('btnScan').onclick = scan; $('btnSettings').onclick = openSettings; $('btnClose').onclick = function () { E.exchange.setCustomHost(S.apiHost); $('modal').classList.add('hidden'); };
  $('btnSave').onclick = saveSettings; $('btnReset').onclick = function () { S = Object.assign({}, DEFAULTS); jset('as.settings', S); openSettings(); };
  $('cards').onclick = function (e) { var b = e.target.closest('.copy'); if (b) { copyText(b.dataset.sym); b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1200); } };
  $('tabs').onclick = function (e) { var b = e.target.closest('button'); if (b) showView(b.dataset.view); };
  $('segDir').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; UI.dir = b.dataset.v; jset('as.ui', UI); sync(); render(); };
  $('segList').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; UI.lfilter = b.dataset.v; jset('as.ui', UI); renderList(); };
  $('selSort').onchange = function () { UI.sort = this.value; jset('as.ui', UI); render(); };
  $('chkUnaff').onchange = function () { UI.unaff = this.checked; jset('as.ui', UI); render(); };
  $('chkNear').onchange = function () { UI.near = this.checked; jset('as.ui', UI); render(); };
  $('chkExp').onchange = function () { UI.hideExp = this.checked; jset('as.ui', UI); render(); };
  $('btnCsv').onclick = function () { copyRaw(E.toCSV(LEDGER.trades)); this.textContent = 'Copied'; var b = this; setTimeout(function () { b.textContent = 'Copy CSV'; }, 1200); };
  $('btnClear').onclick = function () { if (confirm('Clear all tracked trades and stats?')) { LEDGER.clear(); saveLedger(); render(); } };
  function sync() { document.querySelectorAll('#segDir button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === UI.dir); }); $('selSort').value = UI.sort; $('chkUnaff').checked = !!UI.unaff; $('chkNear').checked = !!UI.near; $('chkExp').checked = !!UI.hideExp; }
  document.addEventListener('pointerdown', function () { touching = true; }, true);
  ['pointerup', 'pointercancel'].forEach(function (ev) { document.addEventListener(ev, function () { setTimeout(function () { touching = false; }, 350); }, true); });
  window.addEventListener('online', function () { if (!scanning) scan(); }); window.addEventListener('offline', function () { pill('bad', 'OFFLINE'); });
  if (window.Alerts) window.Alerts.firstGesture(function () { if (yes(S.alertsOn)) window.Alerts.enable(); });
  window.AlphaApp = { poll: poll, scan: scan, ledger: LEDGER, prices: function () { return PRICES; } };   // used by tests

  apply(); initLive(); sync(); showView(UI.view); render();
  if (R && Date.now() - R.ts > 15 * 60000) banner('Showing results from ' + ago(R.ts) + ' — scanning for fresh ones…', true);
  poll();                // plug in and play: prices + scan start as soon as the app opens
  var warm = Promise.resolve(0);
  if (E.attachStore && window.CandleStore) { E.attachStore(window.CandleStore); warm = Promise.race([E.warmFromStore(), new Promise(function (r) { setTimeout(function () { r(0); }, 4000); })]); }
  warm.catch(function () { return 0; }).then(function () { scan(); });
})();
