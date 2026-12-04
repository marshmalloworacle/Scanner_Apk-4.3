'use strict';
const test = require('node:test'), assert = require('node:assert');
const exchange = require('../core/src/exchanges');
const dataFeed = require('../core/src/market/dataFeed');

const M15 = 900e3;
const mk = (t0, n) => Array.from({ length: n }, (_, i) => ({ time: t0 + i * M15, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1, turnover: 1 }));

test('restart: saved candles are reloaded and only the missing gap is fetched (no holes, no full re-download)', async () => {
  const now = Date.now(), end = Math.floor(now / M15) * M15;
  const saved = mk(end - 199 * M15 - 6 * M15, 200);            // history ends 6 candles ago (app was closed ~90 min)
  let asked = null;
  exchange._use({ getKlines: async (sym, iv, limit) => { asked = { sym, iv, limit }; return mk(end - (limit - 1) * M15, limit); } });
  const persisted = [];
  dataFeed.clearCache();
  dataFeed.attachStore({ loadAll: async () => [{ key: 'AAAUSDT|15m', at: now - 90 * 60000, candles: saved }], save: (k, e) => persisted.push(k) });
  assert.strictEqual(await dataFeed.warmFromStore(), 1);
  const c = await dataFeed.getCandles('AAAUSDT', '15m', 200);
  assert.strictEqual(asked.iv, '15');
  assert.ok(asked.limit >= 8 && asked.limit < 20, 'fetched just the gap, not 200: ' + asked.limit);
  for (let i = 1; i < c.length; i++) assert.strictEqual(c[i].time - c[i - 1].time, M15, 'no holes at index ' + i);
  assert.strictEqual(c[c.length - 1].time, end);
  assert.deepStrictEqual(persisted, ['AAAUSDT|15m']);          // refreshed copy saved back
  dataFeed.attachStore(null); dataFeed.clearCache();
});

test('entries too old to patch are ignored on load', async () => {
  dataFeed.clearCache();
  dataFeed.attachStore({ loadAll: async () => [{ key: 'OLDUSDT|15m', at: Date.now() - 48 * 3600e3, candles: mk(0, 3) }, { key: 'bad', at: 1, candles: [] }], save() {} });
  assert.strictEqual(await dataFeed.warmFromStore(), 0);
  dataFeed.attachStore(null);
});

test('a broken store never breaks scanning', async () => {
  dataFeed.attachStore({ loadAll: async () => { throw new Error('idb gone'); }, save() { throw new Error('quota'); } });
  assert.strictEqual(await dataFeed.warmFromStore(), 0);
  exchange._use({ getKlines: async (s, i, l) => mk(Date.now() - l * M15, l) });
  dataFeed.clearCache();
  assert.strictEqual((await dataFeed.getCandles('ZZZUSDT', '15m', 50)).length, 50);
  dataFeed.attachStore(null); dataFeed.clearCache();
});
