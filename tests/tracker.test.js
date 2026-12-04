'use strict';
const test = require('node:test'), assert = require('node:assert');
require('../www/engine.js');
const { Ledger, toCSV } = globalThis.AlphaEngine;
const setup = (o = {}) => Object.assign({ symbol: 'AAAUSDT', strategyId: 'gps_v1', strategyName: 'GPS', direction: 'LONG', score: 90, riskReward: 2, entry: 100, stopLoss: 95, takeProfit: 110, tier: 'QUALIFIED', lastPrice: 100, sizing: { riskUSDT: 1.5, takeable: true } }, o);
const T0 = 1_700_000_000_000;

test('registers fresh setup, dedupes while open and during cooldown', () => {
  const L = new Ledger();
  assert.strictEqual(L.register([setup()], {}, T0).added.length, 1);
  assert.strictEqual(L.register([setup()], {}, T0 + 1000).added.length, 0);
  L.tick({ AAAUSDT: 110 }, T0 + 2000);                                   // closes WIN
  assert.strictEqual(L.register([setup()], {}, T0 + 60000).skipped[0].reason, 'COOLDOWN');
  assert.strictEqual(L.register([setup()], {}, T0 + 61 * 60000).added.length, 1);
});
test('does not track setups price already ran away from', () => {
  const L = new Ledger();
  const r = L.register([setup()], { AAAUSDT: 104 }, T0);                  // +0.8R past entry
  assert.strictEqual(r.added.length, 0); assert.strictEqual(r.skipped[0].reason, 'RAN_AWAY');
  assert.strictEqual(new Ledger().register([setup({ tier: 'NEAR' })], {}, T0).added.length, 0);
});
test('tick closes WIN / LOSS with correct R and $', () => {
  const L = new Ledger(); L.register([setup(), setup({ symbol: 'BBBUSDT', direction: 'SHORT', entry: 50, stopLoss: 52, takeProfit: 46, lastPrice: 50 })], {}, T0);
  const c = L.tick({ AAAUSDT: 111, BBBUSDT: 52.5 }, T0 + 5000);
  const a = c.find(t => t.symbol === 'AAAUSDT'), b = c.find(t => t.symbol === 'BBBUSDT');
  assert.strictEqual(a.status, 'WIN'); assert.strictEqual(a.r, 2); assert.strictEqual(a.pnl, 3);
  assert.strictEqual(b.status, 'LOSS'); assert.strictEqual(b.r, -1); assert.strictEqual(b.pnl, -1.5);
});
test('candles: wick hit resolves; both in one candle -> stop first; pre-signal candle ignored', () => {
  const L = new Ledger(); L.register([setup()], {}, T0);
  assert.strictEqual(L.applyCandles('AAAUSDT', [{ time: T0 - 900000, high: 200, low: 1 }], T0).length, 0);
  const both = L.applyCandles('AAAUSDT', [{ time: T0 + 1, high: 111, low: 94 }], T0 + 900000);
  assert.strictEqual(both[0].status, 'LOSS');
  const L2 = new Ledger(); L2.register([setup()], {}, T0);
  assert.strictEqual(L2.applyCandles('AAAUSDT', [{ time: T0 + 1, high: 110.5, low: 99 }], T0 + 900000)[0].status, 'WIN');
});
test('timeout closes at market and stats add up', () => {
  const L = new Ledger([], { maxHoldH: 1 }); L.register([setup()], {}, T0);
  L.tick({ AAAUSDT: 102 }, T0 + 1000);
  const c = L.tick({}, T0 + 2 * 3600000);
  assert.strictEqual(c[0].status, 'TIMEOUT'); assert.ok(Math.abs(c[0].r - 0.4) < 1e-9);
  L.register([setup({ symbol: 'CCCUSDT' })], {}, T0 + 3 * 3600000); L.tick({ CCCUSDT: 94 }, T0 + 3 * 3600000 + 1);
  const s = L.stats();
  assert.strictEqual(s.closed, 2); assert.strictEqual(s.wins, 1); assert.strictEqual(s.losses, 1);
  assert.ok(Math.abs(s.totalR - (-0.6)) < 1e-9);
  assert.ok(toCSV(L.trades).split('\n').length === 3);
});
