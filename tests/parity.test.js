'use strict';
// Parity: the app bundle must find exactly the same trades as the robot's own pipeline on identical (offline, deterministic) data.
process.env.EXCHANGE = 'sim'; process.env.MIN_QUOTE_VOLUME = '0'; process.env.EXCLUDED_SYMBOLS = 'NONE'; process.env.MIN_SCORE = process.env.MIN_SCORE || '60'; process.env.MIN_RR = '1.5';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROBOT = process.env.ROBOT_SRC || '/home/claude/src/robot/src';
const GOLDEN = path.join(__dirname, 'golden.json');
const haveRobot = fs.existsSync(ROBOT + '/strategy/registry.js');

// The simulated exchange builds candles up to "now", so the clock is frozen: results are identical on every run.
const FIXED_NOW = Date.UTC(2026, 0, 15, 12, 7, 30), realNow = Date.now;

test('app engine == robot pipeline on sim data (golden file from robot v4.3.3)', async () => {
  Date.now = () => FIXED_NOW;
  try {
  const key = s => `${s.symbol}|${s.strategyId}|${s.direction}|${s.score}|${s.entry}|${s.stopLoss}|${s.takeProfit}`;
  let robotKeys = null;
  if (haveRobot && (process.env.WRITE_GOLDEN || !fs.existsSync(GOLDEN))) {
    const rFeed = require(ROBOT + '/market/dataFeed');
    const { createDefaultRegistry, StrategyRouter } = require(ROBOT + '/strategy/registry');
    const { scoreSignal } = require(ROBOT + '/scoring/engine');
    const rMarkets = await require(ROBOT + '/market/universe').discoverMarkets(true);
    const router = new StrategyRouter(createDefaultRegistry());
    const q = [];
    for (const m of rMarkets) {
      const [mtf, meta] = await Promise.all([rFeed.getMultiTimeframe(m.symbol, ['4h', '1h', '15m'], 200), rFeed.getMarketMeta(m.symbol)]);
      const raw = await router.routeAndEvaluate({ symbol: m.symbol, candles4H: mtf['4h'], candles1H: mtf['1h'], candles15M: mtf['15m'], meta: { symbol: m.symbol, ...meta } });
      for (const r of raw) { const s = scoreSignal(r); if (s.decision === 'TRADE') q.push(s); }
    }
    robotKeys = { markets: rMarkets.length, keys: q.map(key).sort() };
    fs.writeFileSync(GOLDEN, JSON.stringify(robotKeys, null, 1));
  }
  const golden = robotKeys || JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  require('../www/engine.js');
  const E = globalThis.AlphaEngine;
  E.exchange._use(require('./sim.js'));
  Object.assign(E.config, { minQuoteVolume: 0, excludedSymbols: [], minScore: 60, minRR: 1.5, onePositionPerSymbol: false });
  const res = await E.runScan({ balance: 100, riskPct: 0.015, leverage: 10 });
  console.log(`markets ${golden.markets} | robot qualified ${golden.keys.length} | app qualified ${res.setups.length} | errors ${res.errors}`);
  assert.ok(golden.keys.length > 0);
  assert.strictEqual(res.markets, golden.markets);
  assert.deepStrictEqual(res.setups.map(key).sort(), golden.keys);
  } finally { Date.now = realNow; }
});

test('sizing maths', () => {
  require('../www/engine.js');
  const { sizeSetup } = globalThis.AlphaEngine;
  const mk = { qtyStep: 0.1, minOrderQty: 0.1, maxLeverage: 50 };
  const s = sizeSetup({ direction: 'LONG', entry: 10, stopLoss: 9.5, takeProfit: 11 }, mk, { balance: 100, riskPct: 0.015, leverage: 10 });
  assert.strictEqual(s.qty, 3);                       // $1.5 risk / $0.5 = 3 units
  assert.strictEqual(s.notional, 30); assert.strictEqual(s.margin, 3);
  assert.ok(s.liquidation < 10 && s.takeable);
  const tiny = sizeSetup({ direction: 'SHORT', entry: 100, stopLoss: 110, takeProfit: 80 }, { qtyStep: 1, minOrderQty: 1, maxLeverage: 20 }, { balance: 100, riskPct: 0.015, leverage: 10 });
  assert.ok(tiny.flags.includes('BELOW_MIN_SIZE') && !tiny.takeable);
  const big = sizeSetup({ direction: 'LONG', entry: 100, stopLoss: 99.9, takeProfit: 101 }, { qtyStep: 0.1, minOrderQty: 0.1, maxLeverage: 50 }, { balance: 100, riskPct: 0.015, leverage: 10 });
  assert.ok(big.flags.includes('NEEDS_MORE_MARGIN'));
});
