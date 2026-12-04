'use strict';
// Pure helpers copied from the robot's risk engine (cluster lookup + liquidation estimate)
const ASSET_CLUSTERS = {
  LAYER_1: new Set([
    'BTC', 'ETH', 'SOL', 'SUI', 'AVAX', 'NEAR', 'ADA', 'DOT', 'BNB', 'TRX',
    'APT', 'SEI', 'TON', 'FTM', 'S', 'ALGO', 'ATOM', 'XRP', 'LTC', 'BCH',
  ]),
  MEME: new Set([
    'DOGE', '1000PEPE', 'PEPE', 'SHIB', '1000BONK', 'BONK', 'FLOKI', 'WIF',
    'PUMPFUN', 'MOODENG', 'POPCAT', 'BRETT', 'TURBO', 'MEW', 'NEIRO', '1000NEIROCTO',
  ]),
  DEFI: new Set([
    'UNI', 'AAVE', 'LINK', 'MKR', 'LDO', 'CRV', 'SNX', 'DYDX', 'PENDLE',
    'JUP', 'RAY', 'SUSHI', 'COMP', '1INCH', 'ENA', 'CAKE', 'RUNE',
  ]),
  AI_DEPIN: new Set([
    'TAO', 'RENDER', 'FET', 'WLD', 'AKT', 'GRASS', 'IO', 'KAS', 'JASMY',
    'AR', 'HIVE', 'ROBO',
  ]),
  INFRA_L2: new Set([
    'ARB', 'OP', 'STRK', 'ZK', 'TIA', 'MANTA', 'CELO', 'METIS', 'ZRO', 'POL',
  ]),
};

/**
 * Identify asset cluster for correlation management
 */
function getAssetCluster(symbol) {
  const clean = (symbol || '').toUpperCase().replace(/USDT$/, '');
  for (const [cluster, tokens] of Object.entries(ASSET_CLUSTERS)) {
    if (tokens.has(clean)) return cluster;
  }
  return 'ALT_GENERAL';
}

/** Isolated-margin liquidation estimate: LONG entry*(1-1/L+mmr), SHORT entry*(1+1/L-mmr) */
function liquidationPrice(direction, entry, leverage = 10, mmr = 0.005) {
  if (!entry || !leverage) return null;
  return direction === 'SHORT' ? entry * (1 + 1 / leverage - mmr) : entry * (1 - 1 / leverage + mmr);
}

module.exports = { getAssetCluster, liquidationPrice };
