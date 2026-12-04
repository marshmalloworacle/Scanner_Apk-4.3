'use strict';
// Browser/app config: same field names the robot engine reads. Mutated at runtime from the Settings screen.
module.exports = {
  mode: 'PAPER', isLive: false,
  bybit: { baseUrl: 'https://api.bybit.com' },
  minQuoteVolume: 1000000, scanMaxMarkets: 0, excludedSymbols: ['BTCUSDT', 'ETHUSDT'],
  gpsStrategyName: 'GPS', minScore: 85, minRR: 2.0, minVolumeMultiplier: 1.2,
  regimeFilterEnabled: true, dataQualityEnforce: true,
  strategyMode: 'ALL', onePositionPerSymbol: true, evidenceGating: false,
  defaultLeverage: 10, liqSafety: 0.8, maintenanceMarginRate: 0.005,
  accountBalance: 100, riskPerTrade: 0.015, scanConcurrency: 8, fillMinScore: 75,
  maxDailyLoss: 0, maxOpenPositions: 0, maxPortfolioExposure: 0, maxCorrelatedExposure: 0,
  signalExpiry: { entryToleranceR: 0.25, adverseExpireR: 0.6, maxAgeMin: 240 },
  maxConsecutiveLosses: 0, exposureBasis: 'margin', enforceFreeMargin: false,
};
