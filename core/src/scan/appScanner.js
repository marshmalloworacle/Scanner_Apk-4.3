'use strict';
/**
 * Scanner-only engine for the standalone app. Same pipeline as the robot's scan:
 * discover markets -> candles (4h/1h/15m x200) + funding/OI -> router + 7 strategies -> scoreSignal -> best per symbol -> rank.
 * It never places orders and needs no API keys. Position size is shown from the user's balance + risk %.
 */
const config = require('../config');
const dataFeed = require('../market/dataFeed');
const { discoverMarkets } = require('../market/universe');
const { createDefaultRegistry, StrategyRouter } = require('../strategy/registry');
const { scoreSignal } = require('../scoring/engine');
const { getAssetCluster, liquidationPrice } = require('./riskUtil');

function floorStep(x, step) { return step > 0 ? Math.floor(x / step + 1e-9) * step : x; }
function decimals(step) { const s = String(step); return s.includes('.') ? s.split('.')[1].length : 0; }

/** Size one setup from balance + risk %. Returns the card's money maths and takeability flags. */
function sizeSetup(sig, market, opts) {
  const balance = opts.balance, riskPct = opts.riskPct;
  const lev = Math.max(1, Math.min(opts.leverage, market?.maxLeverage || opts.leverage));
  const dist = Math.abs(sig.entry - sig.stopLoss);
  const riskUSDT = balance * riskPct;
  const rawQty = dist > 0 ? riskUSDT / dist : 0;
  const step = market?.qtyStep || 0, minQty = market?.minOrderQty || 0;
  let qty = floorStep(rawQty, step);
  qty = parseFloat(qty.toFixed(step ? decimals(step) : 6));
  const notional = qty * sig.entry;
  const margin = notional / lev;
  const liq = liquidationPrice(sig.direction, sig.entry, lev, config.maintenanceMarginRate);
  const slDist = dist, liqDist = Math.abs(sig.entry - liq);
  const liqOk = liqDist > 0 && slDist <= config.liqSafety * liqDist;
  const flags = [];
  if (minQty && qty < minQty) flags.push('BELOW_MIN_SIZE');
  if (margin > balance) flags.push('NEEDS_MORE_MARGIN');
  if (!liqOk) flags.push('SL_TOO_CLOSE_TO_LIQ');
  return {
    qty, notional, margin, leverage: lev, riskUSDT,
    rewardUSDT: qty * Math.abs(sig.takeProfit - sig.entry), liquidation: liq,
    minQty, flags, takeable: flags.length === 0,
  };
}

/**
 * Run one full scan. opts: { balance, riskPct, leverage, concurrency, onProgress(p), onPartial(setups) (setups found so far), isCancelled() }
 * Returns { setups, nearMisses, scanned, errors, markets, durationMs, ts }
 */
async function runScan(opts = {}) {
  const t0 = Date.now();
  const concurrency = Math.max(1, opts.concurrency || config.scanConcurrency || 8);
  const markets = await discoverMarkets(true);
  const router = new StrategyRouter(createDefaultRegistry());   // fresh each scan so Settings changes apply
  const qualified = [], misses = [];
  let done = 0, errors = 0;
  const failed = [];
  let lastPartial = 0;
  const bySym = new Map(markets.map(m => [m.symbol, m]));

  for (let i = 0; i < markets.length; i += concurrency) {
    if (opts.isCancelled && opts.isCancelled()) break;
    const batch = markets.slice(i, i + concurrency);
    await Promise.all(batch.map(async (m) => {
      try {
        const [mtf, meta] = await Promise.all([
          dataFeed.getMultiTimeframe(m.symbol, ['4h', '1h', '15m'], 200),
          dataFeed.getMarketMeta(m.symbol),
        ]);
        const md = { symbol: m.symbol, candles4H: mtf['4h'], candles1H: mtf['1h'], candles15M: mtf['15m'], meta: { symbol: m.symbol, ...meta } };
        const raw = await router.routeAndEvaluate(md);
        for (const r of raw) {
          const s = scoreSignal(r);
          s.cluster = s.cluster || getAssetCluster(s.symbol);
          const validLevels = s.entry > 0 && s.stopLoss > 0 && s.takeProfit > 0;
          if (s.decision === 'TRADE') { s.tier = 'QUALIFIED'; qualified.push(s); }
          else if (!s.criticalFail && s.direction && validLevels && (s.score || 0) >= config.fillMinScore && (s.riskReward || 0) >= config.minRR) {
            s.tier = 'NEAR'; misses.push(s);
          }
        }
      } catch (err) { errors++; failed.push(m.symbol); }
      done++;
      if (opts.onPartial && qualified.length && qualified.length !== lastPartial && done % 10 === 0) { lastPartial = qualified.length; try { opts.onPartial(finish(qualified.slice())); } catch (e) { /* UI callback */ } }
      if (opts.onProgress) opts.onProgress({ done, total: markets.length, errors, symbol: m.symbol, qualified: qualified.length });
    }));
  }

  function finish(list) {
    list.sort((a, b) => (b.score || 0) - (a.score || 0));
    let out = list;
    if (config.onePositionPerSymbol) { const seen = new Set(); out = list.filter(s => (seen.has(s.symbol) ? false : (seen.add(s.symbol), true))); }
    return out.map(s => {
      const m = bySym.get(s.symbol);
      return {
        symbol: s.symbol, direction: s.direction, strategyId: s.strategyId, strategyName: s.strategyName,
        score: s.score, grade: s.grade, tier: s.tier, riskReward: s.riskReward,
        entry: s.entry, stopLoss: s.stopLoss, takeProfit: s.takeProfit,
        regime: s.regime ? { name: s.regime.canonicalRegime || s.regime.regime, confidence: s.regime.confidence } : null,
        cluster: s.cluster, mkt: { qtyStep: m?.qtyStep || 0, minOrderQty: m?.minOrderQty || 0, maxLeverage: m?.maxLeverage || 10 }, lastPrice: m?.lastPrice, vol24hUSDT: m?.vol24hUSDT, fundingRate: m?.fundingRate,
        sizing: sizeSetup(s, m, { balance: opts.balance ?? config.accountBalance, riskPct: opts.riskPct ?? config.riskPerTrade, leverage: opts.leverage ?? config.defaultLeverage }),
        foundAt: Date.now(),
      };
    });
  }
  return { setups: finish(qualified), nearMisses: finish(misses), scanned: done, errors, failed, markets: markets.length, durationMs: Date.now() - t0, ts: Date.now(), cancelled: !!(opts.isCancelled && opts.isCancelled()) };
}

module.exports = { runScan, sizeSetup };
