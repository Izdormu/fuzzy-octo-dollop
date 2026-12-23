import type { FuturesPositioningMetrics } from '../../services/bybit';
import type { Candle, MarketType, TimeframeId } from '../../types/market';
import type { TranslationKey } from '../../i18n/translations';
import {
  computeBollingerStats,
  computePrevDayHighLow,
  computeSessionOrRollingVWAP,
  computeVolumeSpikeRatio,
  detectSwingPivots,
  latestATRValue,
  latestEMAValue,
} from './indicators';
import type {
  ConfluenceVerdict,
  DetectorResult,
  RedFlagItem,
  ScannerOrderInput,
  ScannerSettings,
} from './types';

function fmt(value: number, digits = 2): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '0.00';
}

function fmtSigned(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '0.00';
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
}

export interface DetectorContext {
  candles: Candle[];
  htfCandles: Candle[];
  htfTimeframe: TimeframeId;
  timeframe: TimeframeId;
  marketType: MarketType;
  futuresMetrics: FuturesPositioningMetrics | null;
  order: ScannerOrderInput;
}

/**
 * 1. HTF Trend Bias (maxScore: 18)
 */
export function analyzeHtfTrendBias({
  htfCandles,
  htfTimeframe,
  order,
}: DetectorContext): { result: DetectorResult; htfBiasKey: TranslationKey } {
  const maxScore = 18;
  if (htfCandles.length < 55) {
    return {
      result: {
        id: 'htf_trend',
        labelKey: 'scanner.det.htf_trend.label',
        category: 'structure',
        status: 'neutral',
        score: Math.round(maxScore / 2),
        maxScore,
        summaryKey: 'scanner.det.htf_trend.noData',
        redFlags: [],
      },
      htfBiasKey: 'scanner.bias.neutral',
    };
  }

  const lastClose = htfCandles[htfCandles.length - 1].close;
  const ema50 = latestEMAValue(htfCandles, 50);
  const ema200 =
    htfCandles.length >= 200
      ? latestEMAValue(htfCandles, 200)
      : latestEMAValue(htfCandles, Math.min(100, htfCandles.length));

  const pivots = detectSwingPivots(htfCandles, 3, 3, 120);
  let structBias: 'bullish' | 'bearish' | 'mixed' = 'mixed';
  let structLabel = 'Range';
  if (pivots.highs.length >= 2 && pivots.lows.length >= 2) {
    const h1 = pivots.highs[pivots.highs.length - 2].price;
    const h2 = pivots.highs[pivots.highs.length - 1].price;
    const l1 = pivots.lows[pivots.lows.length - 2].price;
    const l2 = pivots.lows[pivots.lows.length - 1].price;
    if (h2 > h1 && l2 > l1) {
      structBias = 'bullish';
      structLabel = 'HH/HL';
    } else if (h2 < h1 && l2 < l1) {
      structBias = 'bearish';
      structLabel = 'LH/LL';
    } else if (h2 > h1 && l2 < l1) {
      structLabel = 'Exp';
    } else {
      structLabel = 'Comp';
    }
  }

  const diffPct = ema50 && ema50 > 0 ? ((lastClose - ema50) / ema50) * 100 : 0;
  const emaBullish = ema50 !== null && ema200 !== null && ema50 > ema200 && lastClose > ema50;
  const emaBearish = ema50 !== null && ema200 !== null && ema50 < ema200 && lastClose < ema50;
  const mildBullish = ema50 !== null && lastClose > ema50;
  const mildBearish = ema50 !== null && lastClose < ema50;

  let htfBias: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  if (emaBullish || (mildBullish && structBias === 'bullish')) {
    htfBias = 'bullish';
  } else if (emaBearish || (mildBearish && structBias === 'bearish')) {
    htfBias = 'bearish';
  }

  const htfBiasKey: TranslationKey =
    htfBias === 'bullish'
      ? 'scanner.bias.bullish'
      : htfBias === 'bearish'
        ? 'scanner.bias.bearish'
        : 'scanner.bias.neutral';

  const alignedDir = order.direction === 'long' ? 'bullish' : 'bearish';
  const counterDir = order.direction === 'long' ? 'bearish' : 'bullish';
  const redFlags: RedFlagItem[] = [];

  if (htfBias === alignedDir) {
    const score = (order.direction === 'long' ? emaBullish : emaBearish) && structBias === alignedDir ? 18 : 14;
    return {
      result: {
        id: 'htf_trend',
        labelKey: 'scanner.det.htf_trend.label',
        category: 'structure',
        status: 'pass',
        score,
        maxScore,
        summaryKey: 'scanner.det.htf_trend.aligned',
        summaryParams: {
          tf: htfTimeframe,
          bias: htfBias === 'bullish' ? 'Bull' : 'Bear',
          struct: structLabel,
          diff: fmtSigned(diffPct, 2),
        },
        redFlags,
      },
      htfBiasKey,
    };
  }

  const strongCounter =
    (order.direction === 'long' ? emaBearish : emaBullish) && structBias === counterDir;
  if (strongCounter) {
    redFlags.push({
      id: 'flag_counter_htf',
      detectorId: 'htf_trend',
      critical: true,
      messageKey: 'scanner.flag.counterTrendHtf',
      messageParams: {
        tf: htfTimeframe,
        bias: htfBias === 'bullish' ? 'Bullish' : 'Bearish',
      },
    });
    return {
      result: {
        id: 'htf_trend',
        labelKey: 'scanner.det.htf_trend.label',
        category: 'structure',
        status: 'fail',
        score: 0,
        maxScore,
        summaryKey: 'scanner.det.htf_trend.counter',
        summaryParams: {
          tf: htfTimeframe,
          bias: htfBias === 'bullish' ? 'Bull' : 'Bear',
          struct: structLabel,
        },
        redFlags,
      },
      htfBiasKey,
    };
  }

  if (htfBias === counterDir) {
    return {
      result: {
        id: 'htf_trend',
        labelKey: 'scanner.det.htf_trend.label',
        category: 'structure',
        status: 'warn',
        score: 4,
        maxScore,
        summaryKey: 'scanner.det.htf_trend.partial',
        summaryParams: { tf: htfTimeframe, struct: structLabel },
        redFlags,
      },
      htfBiasKey,
    };
  }

  return {
    result: {
      id: 'htf_trend',
      labelKey: 'scanner.det.htf_trend.label',
      category: 'structure',
      status: 'neutral',
      score: 9,
      maxScore,
      summaryKey: 'scanner.det.htf_trend.mixed',
      summaryParams: { tf: htfTimeframe, struct: structLabel },
      redFlags,
    },
    htfBiasKey,
  };
}

/**
 * 2. Liquidity Sweep / SFP (maxScore: 14)
 */
export function analyzeLiquiditySweep({ candles, order }: DetectorContext): DetectorResult {
  const maxScore = 14;
  if (candles.length < 30) {
    return {
      id: 'liquidity_sweep',
      labelKey: 'scanner.det.liquidity_sweep.label',
      category: 'liquidity',
      status: 'neutral',
      score: 7,
      maxScore,
      summaryKey: 'scanner.det.liquidity_sweep.noData',
      redFlags: [],
    };
  }

  const atr = latestATRValue(candles, 14) ?? order.entry * 0.008;
  const recentLookback = 10;
  const recentStart = Math.max(0, candles.length - recentLookback);
  const pivots = detectSwingPivots(candles.slice(0, recentStart), 3, 3, 90);
  const pd = computePrevDayHighLow(candles);

  const isLong = order.direction === 'long';
  const pools: Array<{ label: string; price: number }> = [];
  if (isLong) {
    if (pd) pools.push({ label: 'PDL', price: pd.pdl });
    const recentLows = pivots.lows.slice(-3);
    for (const low of recentLows) {
      pools.push({ label: `SwingL`, price: low.price });
    }
  } else {
    if (pd) pools.push({ label: 'PDH', price: pd.pdh });
    const recentHighs = pivots.highs.slice(-3);
    for (const high of recentHighs) {
      pools.push({ label: `SwingH`, price: high.price });
    }
  }

  let sweptPool: { label: string; price: number } | null = null;
  for (const pool of pools) {
    for (let i = recentStart; i < candles.length; i += 1) {
      const c = candles[i];
      if (isLong && c.low < pool.price && c.close > pool.price) {
        sweptPool = pool;
        break;
      }
      if (!isLong && c.high > pool.price && c.close < pool.price) {
        sweptPool = pool;
        break;
      }
    }
    if (sweptPool) break;
  }

  // Flag if SL sits dangerously right at an obvious untouched liquidity pool.
  let vulnerablePool: { label: string; price: number; distAtr: number } | null = null;
  if (order.sl !== null && Number.isFinite(order.sl)) {
    for (const pool of pools) {
      const isValidSide = isLong ? order.sl < order.entry : order.sl > order.entry;
      if (!isValidSide) continue;
      const dist = isLong ? order.sl - pool.price : pool.price - order.sl;
      // SL sits right above a swing low (for Long) or right below a swing high (for Short),
      // or right on top of the untouched level within 0.25 ATR.
      if (dist >= -0.05 * atr && dist <= 0.28 * atr) {
        const distAtr = Math.abs(dist) / atr;
        if (!vulnerablePool || distAtr < vulnerablePool.distAtr) {
          vulnerablePool = { ...pool, distAtr };
        }
      }
    }
  }

  const redFlags: RedFlagItem[] = [];
  if (vulnerablePool) {
    redFlags.push({
      id: 'flag_sl_liquidity',
      detectorId: 'liquidity_sweep',
      critical: false,
      messageKey: 'scanner.flag.slAtLiquidity',
      messageParams: { level: vulnerablePool.label },
    });
  }

  const levelFallback = isLong ? 'PDL/SwingL' : 'PDH/SwingH';

  if (sweptPool && !vulnerablePool) {
    return {
      id: 'liquidity_sweep',
      labelKey: 'scanner.det.liquidity_sweep.label',
      category: 'liquidity',
      status: 'pass',
      score: 14,
      maxScore,
      summaryKey: 'scanner.det.liquidity_sweep.swept',
      summaryParams: { level: sweptPool.label },
      redFlags,
    };
  }

  if (sweptPool && vulnerablePool) {
    return {
      id: 'liquidity_sweep',
      labelKey: 'scanner.det.liquidity_sweep.label',
      category: 'liquidity',
      status: 'warn',
      score: 6,
      maxScore,
      summaryKey: 'scanner.det.liquidity_sweep.sweptSlVulnerable',
      summaryParams: { level: sweptPool.label },
      redFlags,
    };
  }

  if (vulnerablePool) {
    return {
      id: 'liquidity_sweep',
      labelKey: 'scanner.det.liquidity_sweep.label',
      category: 'liquidity',
      status: 'warn',
      score: 4,
      maxScore,
      summaryKey: 'scanner.det.liquidity_sweep.slVulnerable',
      summaryParams: { level: vulnerablePool.label, dist: fmt(vulnerablePool.distAtr, 2) },
      redFlags,
    };
  }

  return {
    id: 'liquidity_sweep',
    labelKey: 'scanner.det.liquidity_sweep.label',
    category: 'liquidity',
    status: 'neutral',
    score: 8,
    maxScore,
    summaryKey: 'scanner.det.liquidity_sweep.none',
    summaryParams: { level: levelFallback },
    redFlags,
  };
}

/**
 * 3. Volatility Squeeze & Overextension (maxScore: 14)
 */
export function analyzeVolatilitySqueeze({ candles, order }: DetectorContext): DetectorResult {
  const maxScore = 14;
  if (candles.length < 30) {
    return {
      id: 'volatility',
      labelKey: 'scanner.det.volatility.label',
      category: 'volatility',
      status: 'neutral',
      score: 7,
      maxScore,
      summaryKey: 'scanner.det.volatility.noData',
      redFlags: [],
    };
  }

  const atr = latestATRValue(candles, 14);
  const bb = computeBollingerStats(candles, 20, 2, 100);
  if (!atr || !bb) {
    return {
      id: 'volatility',
      labelKey: 'scanner.det.volatility.label',
      category: 'volatility',
      status: 'neutral',
      score: 7,
      maxScore,
      summaryKey: 'scanner.det.volatility.noData',
      redFlags: [],
    };
  }

  const n = candles.length;
  const lastClose = candles[n - 1].close;
  const ref3 = candles[Math.max(0, n - 4)].close;
  const ref5 = candles[Math.max(0, n - 6)].close;
  const dirSign = order.direction === 'long' ? 1 : -1;
  const move3Atr = ((lastClose - ref3) * dirSign) / atr;
  const move5Atr = ((lastClose - ref5) * dirSign) / atr;
  const maxExpansionAtr = Math.max(move3Atr, move5Atr);

  // Pullback credit if user placed a limit entry well behind current extended price.
  const pullbackAtr = ((lastClose - order.entry) * dirSign) / atr;
  const redFlags: RedFlagItem[] = [];

  if (maxExpansionAtr > 2.0) {
    if (pullbackAtr >= 0.8) {
      return {
        id: 'volatility',
        labelKey: 'scanner.det.volatility.label',
        category: 'volatility',
        status: 'warn',
        score: 7,
        maxScore,
        summaryKey: 'scanner.det.volatility.pullbackWait',
        summaryParams: {
          move: fmt(maxExpansionAtr, 2),
          pullback: fmt(pullbackAtr, 2),
        },
        redFlags,
      };
    }

    redFlags.push({
      id: 'flag_overextended_atr',
      detectorId: 'volatility',
      critical: true,
      messageKey: 'scanner.flag.overextendedAtr',
    });

    return {
      id: 'volatility',
      labelKey: 'scanner.det.volatility.label',
      category: 'volatility',
      status: 'fail',
      score: 0,
      maxScore,
      summaryKey: 'scanner.det.volatility.overextended',
      summaryParams: { move: fmt(maxExpansionAtr, 2), pct: bb.bandwidthPercentile },
      redFlags,
    };
  }

  if (bb.bandwidthPercentile <= 30) {
    return {
      id: 'volatility',
      labelKey: 'scanner.det.volatility.label',
      category: 'volatility',
      status: 'pass',
      score: 14,
      maxScore,
      summaryKey: 'scanner.det.volatility.squeeze',
      summaryParams: { pct: bb.bandwidthPercentile, move: fmt(Math.max(0, maxExpansionAtr), 2) },
      redFlags,
    };
  }

  if (bb.bandwidthPercentile <= 70 && maxExpansionAtr <= 1.5) {
    return {
      id: 'volatility',
      labelKey: 'scanner.det.volatility.label',
      category: 'volatility',
      status: 'pass',
      score: 11,
      maxScore,
      summaryKey: 'scanner.det.volatility.normal',
      summaryParams: { pct: bb.bandwidthPercentile, move: fmt(Math.max(0, maxExpansionAtr), 2) },
      redFlags,
    };
  }

  return {
    id: 'volatility',
    labelKey: 'scanner.det.volatility.label',
    category: 'volatility',
    status: 'neutral',
    score: 7,
    maxScore,
    summaryKey: 'scanner.det.volatility.elevated',
    summaryParams: { pct: bb.bandwidthPercentile, move: fmt(Math.max(0, maxExpansionAtr), 2) },
    redFlags,
  };
}

/**
 * 4. VWAP Deviation & Volume Spike (maxScore: 14)
 */
export function analyzeVwapAndVolume({
  candles,
  timeframe,
  order,
}: DetectorContext): DetectorResult {
  const maxScore = 14;
  const vwapStats = computeSessionOrRollingVWAP(candles, timeframe);
  const volStats = computeVolumeSpikeRatio(candles, 20);
  const atr = latestATRValue(candles, 14);

  if (!vwapStats || !volStats || !atr) {
    return {
      id: 'vwap_volume',
      labelKey: 'scanner.det.vwap_volume.label',
      category: 'volatility',
      status: 'neutral',
      score: 7,
      maxScore,
      summaryKey: 'scanner.det.vwap_volume.noData',
      redFlags: [],
    };
  }

  const isLong = order.direction === 'long';
  const signedDevAtr = (order.entry - vwapStats.vwap) / atr;
  const chasingDevAtr = isLong ? signedDevAtr : -signedDevAtr;
  const absDevAtr = Math.abs(signedDevAtr);
  const redFlags: RedFlagItem[] = [];

  // Chasing far past VWAP on weak volume
  if (chasingDevAtr > 1.3 && volStats.volRatio < 1.5) {
    redFlags.push({
      id: 'flag_weak_vwap_chase',
      detectorId: 'vwap_volume',
      critical: false,
      messageKey: 'scanner.flag.weakVwapChase',
      messageParams: { volRatio: fmt(volStats.volRatio, 2) },
    });
    return {
      id: 'vwap_volume',
      labelKey: 'scanner.det.vwap_volume.label',
      category: 'volatility',
      status: 'warn',
      score: 3,
      maxScore,
      summaryKey: 'scanner.det.vwap_volume.weakChase',
      summaryParams: { dev: fmt(absDevAtr, 2), volRatio: fmt(volStats.volRatio, 2) },
      redFlags,
    };
  }

  // Mean-reversion back toward VWAP backed by volume spike
  if (chasingDevAtr < -0.5 && volStats.volRatio >= 1.8) {
    return {
      id: 'vwap_volume',
      labelKey: 'scanner.det.vwap_volume.label',
      category: 'volatility',
      status: 'pass',
      score: 14,
      maxScore,
      summaryKey: 'scanner.det.vwap_volume.reversionSpike',
      summaryParams: { dev: fmtSigned(signedDevAtr, 2), volRatio: fmt(volStats.volRatio, 2) },
      redFlags,
    };
  }

  // Clean entry near VWAP value area
  if (absDevAtr <= 0.8) {
    return {
      id: 'vwap_volume',
      labelKey: 'scanner.det.vwap_volume.label',
      category: 'volatility',
      status: 'pass',
      score: volStats.volRatio >= 1.4 ? 14 : 11,
      maxScore,
      summaryKey: 'scanner.det.vwap_volume.nearVwap',
      summaryParams: { dev: fmt(absDevAtr, 2), volRatio: fmt(volStats.volRatio, 2) },
      redFlags,
    };
  }

  return {
    id: 'vwap_volume',
    labelKey: 'scanner.det.vwap_volume.label',
    category: 'volatility',
    status: 'neutral',
    score: 8,
    maxScore,
    summaryKey: 'scanner.det.vwap_volume.neutral',
    summaryParams: { dev: fmtSigned(signedDevAtr, 2), volRatio: fmt(volStats.volRatio, 2) },
    redFlags,
  };
}

/**
 * 5. Structure Shift (BOS / CHoCH) + 0.5–0.618 Fib Retest (maxScore: 14)
 */
export function analyzeStructureFibRetest({ candles, order }: DetectorContext): DetectorResult {
  const maxScore = 14;
  if (candles.length < 30) {
    return {
      id: 'structure_fib',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'neutral',
      score: 7,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.noData',
      redFlags: [],
    };
  }

  const atr = latestATRValue(candles, 14) ?? order.entry * 0.008;
  const pivots = detectSwingPivots(candles, 3, 2, 80);

  // Locate most recent meaningful impulse leg between alternating swing high and low.
  const combined = [...pivots.highs, ...pivots.lows].sort((a, b) => a.index - b.index);
  let legDir: 'long' | 'short' | null = null;
  let legStart = 0;
  let legEnd = 0;

  for (let i = combined.length - 1; i >= 1; i -= 1) {
    const endPivot = combined[i];
    const startPivot = combined[i - 1];
    if (endPivot.kind === startPivot.kind) continue;
    const range = Math.abs(endPivot.price - startPivot.price);
    if (range >= 1.2 * atr) {
      legDir = endPivot.kind === 'high' ? 'long' : 'short';
      legStart = startPivot.price;
      legEnd = endPivot.price;
      break;
    }
  }

  // Fallback to simple 40-bar range if pivot sequence didn't isolate an impulse leg.
  if (!legDir) {
    const slice = candles.slice(-40);
    let hi = -Infinity;
    let hiIdx = 0;
    let lo = Infinity;
    let loIdx = 0;
    for (let i = 0; i < slice.length; i += 1) {
      if (slice[i].high > hi) {
        hi = slice[i].high;
        hiIdx = i;
      }
      if (slice[i].low < lo) {
        lo = slice[i].low;
        loIdx = i;
      }
    }
    if (hi - lo >= 1.0 * atr) {
      if (hiIdx > loIdx) {
        legDir = 'long';
        legStart = lo;
        legEnd = hi;
      } else {
        legDir = 'short';
        legStart = hi;
        legEnd = lo;
      }
    }
  }

  if (!legDir) {
    return {
      id: 'structure_fib',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'neutral',
      score: 7,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.noData',
      redFlags: [],
    };
  }

  if (legDir !== order.direction) {
    return {
      id: 'structure_fib',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'warn',
      score: 3,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.oppositeBos',
      summaryParams: { dir: legDir === 'long' ? 'Bull' : 'Bear' },
      redFlags: [],
    };
  }

  const span = Math.abs(legEnd - legStart);
  const retraceRatio =
    legDir === 'long' ? (legEnd - order.entry) / span : (order.entry - legEnd) / span;

  if (retraceRatio >= 0.45 && retraceRatio <= 0.68) {
    return {
      id: 'structure_fib',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'pass',
      score: 14,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.goldenZone',
      summaryParams: { ratio: fmt(retraceRatio, 3) },
      redFlags: [],
    };
  }

  if (retraceRatio >= 0.35 && retraceRatio <= 0.79) {
    return {
      id: 'structure_fib',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'pass',
      score: 10,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.nearZone',
      summaryParams: { ratio: fmt(retraceRatio, 3) },
      redFlags: [],
    };
  }

  return {
    id: 'structure_fib',
    labelKey: 'scanner.det.structure_fib.label',
    category: 'structure',
    status: 'neutral',
    score: 5,
    maxScore,
    summaryKey: 'scanner.det.structure_fib.outsideZone',
    summaryParams: { ratio: fmt(retraceRatio, 2) },
    redFlags: [],
  };
}

/**
 * 6. ATR Stop-Loss Noise & R:R Filter (maxScore: 16)
 */
export function analyzeAtrStopAndRR({ candles, order }: DetectorContext): DetectorResult {
  const maxScore = 16;
  const atr = latestATRValue(candles, 14);
  if (!atr) {
    return {
      id: 'atr_rr',
      labelKey: 'scanner.det.atr_rr.label',
      category: 'risk',
      status: 'neutral',
      score: 8,
      maxScore,
      summaryKey: 'scanner.det.atr_rr.noData',
      redFlags: [],
    };
  }

  const redFlags: RedFlagItem[] = [];
  if (order.sl === null || order.tp === null || order.sl <= 0 || order.tp <= 0) {
    return {
      id: 'atr_rr',
      labelKey: 'scanner.det.atr_rr.label',
      category: 'risk',
      status: 'warn',
      score: 5,
      maxScore,
      summaryKey: 'scanner.det.atr_rr.missingSlTp',
      redFlags,
    };
  }

  const isLong = order.direction === 'long';
  const slInvalid = isLong ? order.sl >= order.entry : order.sl <= order.entry;
  const tpInvalid = isLong ? order.tp <= order.entry : order.tp >= order.entry;
  if (slInvalid || tpInvalid) {
    redFlags.push({
      id: 'flag_inverted_sltp',
      detectorId: 'atr_rr',
      critical: true,
      messageKey: 'scanner.flag.invertedSlTp',
    });
    return {
      id: 'atr_rr',
      labelKey: 'scanner.det.atr_rr.label',
      category: 'risk',
      status: 'fail',
      score: 0,
      maxScore,
      summaryKey: 'scanner.det.atr_rr.inverted',
      redFlags,
    };
  }

  const slDist = Math.abs(order.entry - order.sl);
  const tpDist = Math.abs(order.tp - order.entry);
  const slDistanceAtr = slDist / atr;
  const rr = slDist > 0 ? tpDist / slDist : 0;

  if (slDistanceAtr < 0.65) {
    redFlags.push({
      id: 'flag_tight_stop_atr',
      detectorId: 'atr_rr',
      critical: true,
      messageKey: 'scanner.flag.tightStopAtr',
    });
  }
  if (rr < 1.5) {
    redFlags.push({
      id: 'flag_low_rr',
      detectorId: 'atr_rr',
      critical: true,
      messageKey: 'scanner.flag.lowRr',
    });
  }

  if (slDistanceAtr >= 0.8 && rr >= 2.0) {
    return {
      id: 'atr_rr',
      labelKey: 'scanner.det.atr_rr.label',
      category: 'risk',
      status: 'pass',
      score: 16,
      maxScore,
      summaryKey: 'scanner.det.atr_rr.pass',
      summaryParams: { slAtr: fmt(slDistanceAtr, 2), rr: fmt(rr, 2) },
      redFlags,
    };
  }

  if (redFlags.length >= 2) {
    return {
      id: 'atr_rr',
      labelKey: 'scanner.det.atr_rr.label',
      category: 'risk',
      status: 'fail',
      score: 0,
      maxScore,
      summaryKey: 'scanner.det.atr_rr.fail',
      summaryParams: { slAtr: fmt(slDistanceAtr, 2), rr: fmt(rr, 2) },
      redFlags,
    };
  }

  if (redFlags.length === 1) {
    return {
      id: 'atr_rr',
      labelKey: 'scanner.det.atr_rr.label',
      category: 'risk',
      status: 'fail',
      score: 3,
      maxScore,
      summaryKey: 'scanner.det.atr_rr.fail',
      summaryParams: { slAtr: fmt(slDistanceAtr, 2), rr: fmt(rr, 2) },
      redFlags,
    };
  }

  if (slDistanceAtr >= 0.65 && rr >= 1.5) {
    return {
      id: 'atr_rr',
      labelKey: 'scanner.det.atr_rr.label',
      category: 'risk',
      status: 'neutral',
      score: 11,
      maxScore,
      summaryKey: 'scanner.det.atr_rr.ok',
      summaryParams: { slAtr: fmt(slDistanceAtr, 2), rr: fmt(rr, 2) },
      redFlags,
    };
  }

  return {
    id: 'atr_rr',
    labelKey: 'scanner.det.atr_rr.label',
    category: 'risk',
    status: 'warn',
    score: 6,
    maxScore,
    summaryKey: 'scanner.det.atr_rr.warn',
    summaryParams: { slAtr: fmt(slDistanceAtr, 2), rr: fmt(rr, 2) },
    redFlags,
  };
}

/**
 * 7. Funding & Open Interest (maxScore: 10, excluded on Spot)
 */
export function analyzeFuturesCrowding({
  marketType,
  futuresMetrics,
  order,
}: DetectorContext): DetectorResult {
  const maxScore = 10;
  if (marketType === 'spot') {
    return {
      id: 'futures_crowding',
      labelKey: 'scanner.det.futures_crowding.label',
      category: 'positioning',
      status: 'na',
      score: 0,
      maxScore,
      summaryKey: 'scanner.det.futures.spotNa',
      redFlags: [],
    };
  }

  if (
    !futuresMetrics ||
    (futuresMetrics.fundingRatePct === null && futuresMetrics.oiChangePct === null)
  ) {
    return {
      id: 'futures_crowding',
      labelKey: 'scanner.det.futures_crowding.label',
      category: 'positioning',
      status: 'neutral',
      score: 5,
      maxScore,
      summaryKey: 'scanner.det.futures.noData',
      redFlags: [],
    };
  }

  const funding = futuresMetrics.fundingRatePct ?? 0;
  const oi12 = futuresMetrics.oiChangePct ?? 0;
  const oi4 = futuresMetrics.oiShortChangePct ?? 0;
  const oiSurging = oi12 >= 2.5 || oi4 >= 1.5;
  const isLong = order.direction === 'long';
  const redFlags: RedFlagItem[] = [];

  const crowdedLong = isLong && funding >= 0.03 && oiSurging;
  const crowdedShort = !isLong && funding <= -0.03 && oiSurging;

  if (crowdedLong || crowdedShort) {
    redFlags.push({
      id: 'flag_crowded_futures',
      detectorId: 'futures_crowding',
      critical: true,
      messageKey: 'scanner.flag.crowdedFutures',
    });
    return {
      id: 'futures_crowding',
      labelKey: 'scanner.det.futures_crowding.label',
      category: 'positioning',
      status: 'fail',
      score: 0,
      maxScore,
      summaryKey: 'scanner.det.futures.crowded',
      summaryParams: {
        funding: fmtSigned(funding, 4),
        oi12: fmtSigned(oi12, 2),
        oi4: fmtSigned(oi4, 2),
      },
      redFlags,
    };
  }

  const mildCrowding = (isLong && funding >= 0.025) || (!isLong && funding <= -0.025);
  if (mildCrowding) {
    return {
      id: 'futures_crowding',
      labelKey: 'scanner.det.futures_crowding.label',
      category: 'positioning',
      status: 'warn',
      score: 4,
      maxScore,
      summaryKey: 'scanner.det.futures.neutral',
      summaryParams: {
        funding: fmtSigned(funding, 4),
        oi12: fmtSigned(oi12, 2),
        oi4: fmtSigned(oi4, 2),
      },
      redFlags,
    };
  }

  const supportive =
    (isLong && funding <= 0.01) || (!isLong && funding >= -0.005);
  if (supportive && Math.abs(oi12) <= 6) {
    return {
      id: 'futures_crowding',
      labelKey: 'scanner.det.futures_crowding.label',
      category: 'positioning',
      status: 'pass',
      score: 10,
      maxScore,
      summaryKey: 'scanner.det.futures.supportive',
      summaryParams: {
        funding: fmtSigned(funding, 4),
        oi12: fmtSigned(oi12, 2),
      },
      redFlags,
    };
  }

  return {
    id: 'futures_crowding',
    labelKey: 'scanner.det.futures_crowding.label',
    category: 'positioning',
    status: 'neutral',
    score: 6,
    maxScore,
    summaryKey: 'scanner.det.futures.neutral',
    summaryParams: {
      funding: fmtSigned(funding, 4),
      oi12: fmtSigned(oi12, 2),
      oi4: fmtSigned(oi4, 2),
    },
    redFlags,
  };
}

export function evaluateAllDetectors(ctx: DetectorContext): {
  detectors: DetectorResult[];
  htfBiasKey: TranslationKey;
} {
  const htf = analyzeHtfTrendBias(ctx);
  return {
    htfBiasKey: htf.htfBiasKey,
    detectors: [
      htf.result,
      analyzeLiquiditySweep(ctx),
      analyzeVolatilitySqueeze(ctx),
      analyzeVwapAndVolume(ctx),
      analyzeStructureFibRetest(ctx),
      analyzeAtrStopAndRR(ctx),
      analyzeFuturesCrowding(ctx),
    ],
  };
}

export function computeConfluenceScore(
  detectors: DetectorResult[],
  settings: ScannerSettings,
): {
  score: number;
  verdict: ConfluenceVerdict;
  verdictKey: TranslationKey;
  redFlags: RedFlagItem[];
} {
  let earned = 0;
  let maxTotal = 0;
  const redFlags: RedFlagItem[] = [];

  for (const d of detectors) {
    if (!settings.enabledDetectors[d.id] || d.status === 'na') {
      continue;
    }
    earned += d.score;
    maxTotal += d.maxScore;
    if (d.redFlags.length > 0) {
      redFlags.push(...d.redFlags);
    }
  }

  const score = maxTotal > 0 ? Math.round((earned / maxTotal) * 100) : 0;
  const criticalCount = redFlags.filter((f) => f.critical).length;

  let verdict: ConfluenceVerdict;
  let verdictKey: TranslationKey;
  if (score < 45 || criticalCount >= 2) {
    verdict = 'high_risk';
    verdictKey = 'scanner.verdict.high_risk';
  } else if (score >= 70) {
    verdict = 'strong';
    verdictKey = 'scanner.verdict.strong';
  } else {
    verdict = 'neutral';
    verdictKey = 'scanner.verdict.neutral';
  }

  return { score, verdict, verdictKey, redFlags };
}
