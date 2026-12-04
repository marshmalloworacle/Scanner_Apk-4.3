'use strict';
const test = require('node:test'), assert = require('node:assert');
const bybit = require('../core/src/exchanges/bybit');

test('falls back to api.bytick.com when api.bybit.com is unreachable, then remembers it', async () => {
  const seen = [];
  global.fetch = async (url) => {
    seen.push(new URL(url).host);
    if (url.startsWith('https://api.bybit.com')) throw new TypeError('Failed to fetch');
    return { ok: true, json: async () => ({ retCode: 0, retMsg: 'OK', result: { list: [] } }) };
  };
  await bybit.getInstruments();
  assert.deepStrictEqual(seen, ['api.bybit.com', 'api.bytick.com']);
  seen.length = 0;
  await bybit.getInstruments();
  assert.deepStrictEqual(seen, ['api.bytick.com']);   // remembered the working host
});
