'use strict';
/**
 * Signal tracker (paper ledger of the scanner's own calls). Never trades; it just records each QUALIFIED setup the
 * moment it is first seen and follows it until the target or stop is hit.
 * Fill model: a setup is "taken" at its entry if price is still in the entry zone when first seen (same freshness rule
 * as the robot: not already >0.25R past entry, not >0.6R against). Stops/targets resolve on live ticks AND 15m candle
 * highs/lows; if one candle touches both, the STOP counts first (conservative). A trade older than maxHoldH closes at market.
 */
const expiry = require('../signals/expiry');

const keyOf = (s) => `${s.symbol}|${s.strategyId}|${s.direction}`;
const rOf = (t, px) => { const R = Math.abs(t.entry - t.stopLoss); return R > 0 ? (t.direction === 'LONG' ? px - t.entry : t.entry - px) / R : 0; };

class Ledger {
  constructor(trades = [], opts = {}) {
    this.trades = Array.isArray(trades) ? trades : [];
    this.cooldownMin = opts.cooldownMin ?? 60;
    this.maxHoldH = opts.maxHoldH ?? 24;
    this.cap = opts.cap ?? 600;
  }
  setMaxHold(h) { this.maxHoldH = h; }

  /** Record fresh qualified setups. Returns { added: [trade], skipped: [{symbol, reason}] } */
  register(setups, prices = {}, now = Date.now()) {
    const added = [], skipped = [];
    for (const s of setups || []) {
      if (s.tier && s.tier !== 'QUALIFIED') continue;
      const k = keyOf(s);
      const open = this.trades.find(t => t.status === 'OPEN' && t.key === k);
      if (open) { skipped.push({ symbol: s.symbol, reason: 'ALREADY_TRACKED' }); continue; }
      const recent = this.trades.find(t => t.key === k && now - t.openedAt < this.cooldownMin * 60000);
      if (recent) { skipped.push({ symbol: s.symbol, reason: 'COOLDOWN' }); continue; }
      const mark = prices[s.symbol] || s.lastPrice;
      if (mark) {
        const ev = expiry.evaluate({ direction: s.direction, entry: s.entry, stopLoss: s.stopLoss }, mark, now);
        if (ev.status === 'EXPIRED') { skipped.push({ symbol: s.symbol, reason: ev.reason }); continue; }
      }
      const t = {
        id: `${k}|${now}`, key: k, symbol: s.symbol, direction: s.direction, strategyId: s.strategyId, strategyName: s.strategyName || s.strategyId,
        score: s.score, regime: s.regime ? s.regime.name : null, entry: s.entry, stopLoss: s.stopLoss, takeProfit: s.takeProfit,
        rr: s.riskReward, riskUSDT: s.sizing ? s.sizing.riskUSDT : 0, takeable: s.sizing ? !!s.sizing.takeable : true,
        openedAt: now, status: 'OPEN', lastPrice: mark || null, mfe: 0, mae: 0,
      };
      this.trades.unshift(t); added.push(t);
    }
    if (this.trades.length > this.cap) {
      const keep = this.trades.filter(t => t.status === 'OPEN');
      const closed = this.trades.filter(t => t.status !== 'OPEN').slice(0, Math.max(0, this.cap - keep.length));
      this.trades = [...keep, ...closed].sort((a, b) => b.openedAt - a.openedAt);
    }
    return { added, skipped };
  }

  _close(t, status, exit, now) {
    t.status = status; t.exitPrice = exit; t.closedAt = now;
    t.r = status === 'WIN' ? Math.abs(t.takeProfit - t.entry) / Math.abs(t.entry - t.stopLoss) : status === 'LOSS' ? -1 : rOf(t, exit);
    t.pnl = t.r * (t.riskUSDT || 0);
    return t;
  }
  _track(t, px) {
    t.lastPrice = px; const r = rOf(t, px);
    if (r > t.mfe) t.mfe = r; if (r < t.mae) t.mae = r;
  }

  /** Live prices { SYMBOL: last }. Returns trades closed by this tick. */
  tick(prices, now = Date.now()) {
    const closed = [];
    for (const t of this.trades) {
      if (t.status !== 'OPEN') continue;
      const px = prices[t.symbol];
      if (px) {
        this._track(t, px);
        const long = t.direction === 'LONG';
        if (long ? px <= t.stopLoss : px >= t.stopLoss) { closed.push(this._close(t, 'LOSS', t.stopLoss, now)); continue; }
        if (long ? px >= t.takeProfit : px <= t.takeProfit) { closed.push(this._close(t, 'WIN', t.takeProfit, now)); continue; }
      }
      if (t.lastPrice && now - t.openedAt > this.maxHoldH * 3600000) closed.push(this._close(t, 'TIMEOUT', t.lastPrice, now));
    }
    return closed;
  }

  /** 15m candles (chronological) for one symbol. Catches wicks the 5s ticks missed. Returns closed trades. */
  applyCandles(symbol, candles, now = Date.now()) {
    const closed = [];
    for (const t of this.trades) {
      if (t.status !== 'OPEN' || t.symbol !== symbol) continue;
      const long = t.direction === 'LONG';
      for (const c of candles) {
        if (c.time < t.openedAt) continue;          // the candle that contained the signal is ignored (pre-entry range)
        const hitSL = long ? c.low <= t.stopLoss : c.high >= t.stopLoss;
        const hitTP = long ? c.high >= t.takeProfit : c.low <= t.takeProfit;
        if (hitSL) { closed.push(this._close(t, 'LOSS', t.stopLoss, Math.max(c.time, t.openedAt))); break; }
        if (hitTP) { closed.push(this._close(t, 'WIN', t.takeProfit, Math.max(c.time, t.openedAt))); break; }
        const fav = long ? (c.high - t.entry) : (t.entry - c.low), adv = long ? (c.low - t.entry) : (t.entry - c.high), R = Math.abs(t.entry - t.stopLoss) || 1;
        if (fav / R > t.mfe) t.mfe = fav / R; if (adv / R < t.mae) t.mae = adv / R;
      }
    }
    return closed;
  }

  openSymbols() { return [...new Set(this.trades.filter(t => t.status === 'OPEN').map(t => t.symbol))]; }
  latestFor(key) { return this.trades.find(t => t.key === key) || null; }
  clear() { this.trades = []; }

  stats() {
    const closed = this.trades.filter(t => t.status !== 'OPEN'), open = this.trades.filter(t => t.status === 'OPEN');
    const wins = closed.filter(t => t.r > 0), losses = closed.filter(t => t.r <= 0);
    const sum = (a, f) => a.reduce((x, t) => x + f(t), 0);
    const gp = sum(wins, t => t.r), gl = Math.abs(sum(losses, t => t.r));
    const byStrategy = {};
    for (const t of closed) { const b = byStrategy[t.strategyName] || (byStrategy[t.strategyName] = { n: 0, wins: 0, totalR: 0 }); b.n++; if (t.r > 0) b.wins++; b.totalR += t.r; }
    return {
      open: open.length, closed: closed.length, wins: wins.length, losses: losses.length,
      timeouts: closed.filter(t => t.status === 'TIMEOUT').length,
      winRate: closed.length ? wins.length / closed.length : 0,
      totalR: sum(closed, t => t.r), avgR: closed.length ? sum(closed, t => t.r) / closed.length : 0,
      pnl: sum(closed, t => t.pnl || 0), profitFactor: gl > 0 ? gp / gl : (gp > 0 ? Infinity : 0),
      avgHoldMin: closed.length ? sum(closed, t => (t.closedAt - t.openedAt) / 60000) / closed.length : 0,
      byStrategy,
    };
  }
}

function toCSV(trades) {
  const head = ['opened', 'closed', 'symbol', 'direction', 'strategy', 'score', 'entry', 'stop', 'target', 'status', 'exit', 'R', 'pnl_usdt'];
  const iso = (x) => x ? new Date(x).toISOString() : '';
  const rows = trades.map(t => [iso(t.openedAt), iso(t.closedAt), t.symbol, t.direction, t.strategyName, t.score, t.entry, t.stopLoss, t.takeProfit, t.status, t.exitPrice ?? '', t.r != null ? t.r.toFixed(2) : '', t.pnl != null ? t.pnl.toFixed(2) : '']);
  return [head, ...rows].map(r => r.join(',')).join('\n');
}

module.exports = { Ledger, toCSV, keyOf };
