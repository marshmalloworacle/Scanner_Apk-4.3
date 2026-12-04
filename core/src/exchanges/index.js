'use strict';
// Facade: the engine talks to this; the app uses Bybit public REST (no API keys). Tests can swap the adapter.
let adapter = require('./bybit');
const OPTIONAL = { getOrderBook: async () => null, getFundingHistory: async () => [], getOpenInterestHistory: async () => [] };
module.exports = new Proxy({}, { get(_t, k) {
  if (k === 'then' || typeof k === 'symbol') return undefined;
  if (k === '_use') return (m) => { adapter = m; };
  return (...a) => { const fn = adapter[k] || OPTIONAL[k]; if (!fn) throw new Error('Exchange lacks ' + String(k)); return fn.apply(adapter, a); };
} });
