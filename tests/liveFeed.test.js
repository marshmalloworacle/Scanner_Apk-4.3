'use strict';
const test = require('node:test'), assert = require('node:assert');
const { LiveTickers } = require('../core/src/market/liveFeed');

class FakeWS {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeWS.all.push(this); }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; if (this.onclose) this.onclose(); }
  open() { this.readyState = 1; this.onopen(); }
  push(o) { this.onmessage({ data: JSON.stringify(o) }); }
}
FakeWS.all = [];
const tick = (sym, extra) => ({ topic: 'tickers.' + sym, type: 'delta', ts: 1, data: Object.assign({ symbol: sym }, extra) });
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const mk = (o = {}) => { FakeWS.all = []; const seen = []; const f = new LiveTickers(Object.assign({ WebSocket: FakeWS, pingMs: 20, staleMs: 80, backoffMs: [10, 20], onPrice: (s, p) => seen.push([s, p]) }, o)); return { f, seen }; };

test('subscribes to wanted symbols on open and reads snapshot + deltas (delta without lastPrice ignored)', () => {
  const { f, seen } = mk(); f.setSymbols(['AAAUSDT', 'BBBUSDT']); f.start();
  const ws = FakeWS.all[0]; ws.open();
  assert.deepStrictEqual(ws.sent[0], { op: 'subscribe', args: ['tickers.AAAUSDT', 'tickers.BBBUSDT'] });
  ws.push({ op: 'subscribe', success: true });                      // ack: no topic, ignored but marks live
  assert.strictEqual(f.isLive(), true);
  ws.push(tick('AAAUSDT', { lastPrice: '1.5', markPrice: '1.5' }));
  ws.push(tick('AAAUSDT', { volume24h: '9' }));                    // delta without a price
  ws.push(tick('BBBUSDT', { lastPrice: '0.25' }));
  assert.deepStrictEqual(seen, [['AAAUSDT', 1.5], ['BBBUSDT', 0.25]]);
  f.stop();
});

test('setSymbols sends only the difference while connected', () => {
  const { f } = mk(); f.setSymbols(['A', 'B']); f.start(); const ws = FakeWS.all[0]; ws.open();
  ws.sent.length = 0; f.setSymbols(['B', 'C']);
  assert.deepStrictEqual(ws.sent, [{ op: 'subscribe', args: ['tickers.C'] }, { op: 'unsubscribe', args: ['tickers.A'] }]);
  f.stop();
});

test('large sets are split into chunks of 50 topics', () => {
  const { f } = mk(); f.start(); const ws = FakeWS.all[0]; ws.open();
  f.setSymbols(Array.from({ length: 120 }, (_, i) => 'S' + i + 'USDT'));
  assert.deepStrictEqual(ws.sent.map(m => m.args.length), [50, 50, 20]);
  f.stop();
});

test('reconnects after a drop and re-subscribes everything', async () => {
  const { f } = mk(); f.setSymbols(['A']); f.start(); FakeWS.all[0].open();
  FakeWS.all[0].close();                                           // server dropped us
  assert.strictEqual(f.isLive(), false);
  await wait(40);
  assert.strictEqual(FakeWS.all.length, 2);
  FakeWS.all[1].open();
  assert.deepStrictEqual(FakeWS.all[1].sent[0], { op: 'subscribe', args: ['tickers.A'] });
  f.stop();
});

test('pings, and treats a silent socket as dead (reconnects, isLive false)', async () => {
  const { f } = mk(); f.setSymbols(['A']); f.start(); const ws = FakeWS.all[0]; ws.open(); ws.push({ op: 'pong' });
  await wait(30);
  assert.ok(ws.sent.some(m => m.op === 'ping'), 'ping sent');
  await wait(150);                                                 // nothing received for > staleMs
  assert.ok(FakeWS.all.length >= 2, 'reconnected after silence');
  assert.strictEqual(f.isLive(), false);
  f.stop();
});

test('works without WebSocket support (reports unsupported, does nothing)', () => {
  const f = new LiveTickers({ WebSocket: null }); f.WS = null;
  assert.strictEqual(f.supported(), false); f.start(); assert.strictEqual(f.isLive(), false);
});
