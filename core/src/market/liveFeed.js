'use strict';
/**
 * Live prices over Bybit's public WebSocket (no API keys): topic `tickers.<SYMBOL>` on /v5/public/linear.
 * Linear tickers arrive as one snapshot, then deltas that only carry the fields that changed, so a push without
 * `lastPrice` is ignored. We subscribe ONLY to the symbols the app is showing or tracking (setups + open trades),
 * never to all ~500 coins, to keep CPU, battery and data use low.
 *
 * Resilience: ping every 20 s (Bybit's recommendation), a stale-stream watchdog (no message for `staleMs` => reconnect),
 * exponential back-off, and `isLive()` so the app can fall back to REST polling whenever the stream is not healthy.
 * The WebSocket constructor and timing are injectable so this is unit-tested without a network.
 */
const DEFAULT_URL = 'wss://stream.bybit.com/v5/public/linear';
const MAX_SYMBOLS = 300;      // 300 x ~20 chars is far below Bybit's 21,000-character limit per connection
const CHUNK = 50;             // topics per subscribe/unsubscribe message

class LiveTickers {
  constructor(opts = {}) {
    this.url = opts.url || DEFAULT_URL;
    this.WS = opts.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
    this.pingMs = opts.pingMs || 20000;
    this.staleMs = opts.staleMs || 45000;
    this.backoff = opts.backoffMs || [1000, 2000, 5000, 10000, 30000];
    this.onPrice = opts.onPrice || (() => {});
    this.onStatus = opts.onStatus || (() => {});
    this.wanted = new Set();
    this.sent = new Set();          // topics already subscribed on the current socket
    this.ws = null; this.status = 'idle'; this.tries = 0; this.lastMsgAt = 0; this.msgCount = 0;
    this.timer = null; this.watch = null; this.running = false;
  }

  _set(st) { if (st !== this.status) { this.status = st; try { this.onStatus(st); } catch (e) { /* UI callback must not break the feed */ } } }
  supported() { return !!this.WS; }
  /** True only while the socket is open AND messages are actually arriving. */
  isLive(now = Date.now()) { return this.status === 'live' && now - this.lastMsgAt < this.staleMs; }
  has(symbol) { return this.wanted.has(symbol); }

  start() {
    if (this.running || !this.WS) return;
    this.running = true; this._connect();
  }
  stop() {
    this.running = false; clearTimeout(this.timer); clearInterval(this.watch);
    const ws = this.ws; this.ws = null; this.sent.clear();
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch (e) { /* already closed */ } }
    this._set('idle');
  }

  /** Replace the watched set. Sends only the difference when connected. */
  setSymbols(list) {
    const next = new Set((list || []).filter(Boolean).slice(0, MAX_SYMBOLS));
    this.wanted = next;
    this._syncSubs();
  }

  _open() { return this.ws && this.ws.readyState === 1; }
  _send(obj) { try { this.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; } }

  _syncSubs() {
    if (!this._open()) return;
    const add = [], del = [];
    for (const s of this.wanted) if (!this.sent.has(s)) add.push(s);
    for (const s of this.sent) if (!this.wanted.has(s)) del.push(s);
    for (let i = 0; i < add.length; i += CHUNK) {
      const part = add.slice(i, i + CHUNK);
      if (this._send({ op: 'subscribe', args: part.map(s => 'tickers.' + s) })) part.forEach(s => this.sent.add(s));
    }
    for (let i = 0; i < del.length; i += CHUNK) {
      const part = del.slice(i, i + CHUNK);
      this._send({ op: 'unsubscribe', args: part.map(s => 'tickers.' + s) });
      part.forEach(s => this.sent.delete(s));
    }
  }

  _connect() {
    if (!this.running) return;
    this._set('connecting');
    let ws;
    try { ws = new this.WS(this.url); } catch (e) { this._retry(); return; }
    this.ws = ws; this.sent.clear();
    ws.onopen = () => {
      this.lastMsgAt = Date.now();
      this._syncSubs();
      clearInterval(this.watch);
      this.watch = setInterval(() => {
        if (!this._open()) return;
        if (Date.now() - this.lastMsgAt > this.staleMs) { dropped(); return; }   // silent/dead socket: do not wait for a close event
        this._send({ op: 'ping' });
      }, this.pingMs);
    };
    ws.onmessage = (ev) => {
      this.lastMsgAt = Date.now(); this.msgCount++;
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (this.status !== 'live') { this.tries = 0; this._set('live'); }
      if (!m || typeof m.topic !== 'string' || m.topic.indexOf('tickers.') !== 0) return;   // pong / subscribe acks
      const rows = Array.isArray(m.data) ? m.data : [m.data];
      for (const d of rows) {
        if (!d || d.lastPrice == null) continue;                  // delta without a price change
        const p = +d.lastPrice, sym = d.symbol || m.topic.slice(8);
        if (p > 0 && sym) { try { this.onPrice(sym, p, m.ts || Date.now()); } catch (e) { /* ignore */ } }
      }
    };
    const dropped = () => {
      if (this.ws !== ws) return;           // an old socket closing after we already replaced it
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch (e) { /* already closed */ }
      this.ws = null; this.sent.clear(); clearInterval(this.watch);
      this._set('down'); this._retry();
    };
    ws.onclose = dropped; ws.onerror = dropped;
  }

  _retry() {
    if (!this.running) return;
    const d = this.backoff[Math.min(this.tries, this.backoff.length - 1)]; this.tries++;
    clearTimeout(this.timer); this.timer = setTimeout(() => this._connect(), d);
  }
}

module.exports = { LiveTickers, DEFAULT_URL, MAX_SYMBOLS };
