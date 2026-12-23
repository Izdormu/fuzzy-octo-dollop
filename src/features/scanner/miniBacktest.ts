import type { Candle } from '../../types/market';
import type { TranslationKey } from '../../i18n/translations';
import {
  computeATRSeries,
  computeBollingerBandwidthSeries,
  computeEMASeries,
} from './indicators';
import type { DetectorResult, MiniBacktestStats, ScannerOrderInput } from './types';

export interface MiniBacktestInput {
  candles: Candle[];
  order: ScannerOrderInput;
  detectors: DetectorResult[];
  lookaheadBars?: number;
}

type PatternArchetype = 'sweep' | 'pullback' | 'squeeze' | 'vwap';

function pickArchetype(detectors: DetectorResult[]): {
  archetype: PatternArchetype;
  patternKey: TranslationKey;
} {
  const byId = new Map(detectors.map((d) => [d.id, d]));
  if (byId.get('liquidity_sweep')?.status === 'pass') {
    return { archetype: 'sweep', patternKey: 'scanner.pattern.sweep' };
  }
  if (byId.get('volatility')?.status === 'pass' && byId.get('volatility')?.score === 14) {
    return { archetype: 'squeeze', patternKey: 'scanner.pattern.squeeze' };
  }
  if (byId.get('vwap_volume')?.status === 'pass' && byId.get('vwap_volume')?.score === 14) {
    return { archetype: 'vwap', patternKey: 'scanner.pattern.vwap' };
  }
  return { archetype: 'pullback', patternKey: 'scanner.pattern.pullback' };
}

/**
 * Fast client-side empirical evaluator over the loaded historical candles.
 * Scans prior bars matching the dominant entry pattern archetype and simulates
 * whether SL or TP distance (% or R) was hit first within lookaheadBars.
 */
export function runLocalMiniBacktest({
  candles,
  order,
  detectors,
  lookaheadBars = 40,
}: MiniBacktestInput): MiniBacktestStats {
  const { archetype, patternKey } = pickArchetype(detectors);
  const n = candles.length;
  const emptyStats = (rrUsed: number): MiniBacktestStats => ({
    matchedSetups: 0,
    tpBeforeSlPct: 0,
    expectancyR: 0,
    lookaheadBars,
    rrUsed,
    patternKey,
    isSmallSample: true,
  });

  if (n < 60 || order.entry <= 0) {
    return emptyStats(2.0);
  }

  const atrSeries = computeATRSeries(candles, 14);
  const ema20 = computeEMASeries(candles, 20);
  const ema50 = computeEMASeries(candles, 50);
  const bbwSeries = computeBollingerBandwidthSeries(candles, 20, 2);

  const lastAtr = atrSeries[n - 1] ?? atrSeries[n - 2] ?? order.entry * 0.01;
  const isLong = order.direction === 'long';

  const hasValidSl =
    order.sl !== null &&
    order.sl > 0 &&
    (isLong ? order.sl < order.entry : order.sl > order.entry);
  const hasValidTp =
    order.tp !== null &&
    order.tp > 0 &&
    (isLong ? order.tp > order.entry : order.tp < order.entry);

  const slDistPct = hasValidSl
    ? Math.abs(order.entry - order.sl!) / order.entry
    : Math.max(0.002, lastAtr / order.entry);
  const tpDistPct = hasValidTp
    ? Math.abs(order.tp! - order.entry) / order.entry
    : slDistPct * 2.0;

  const rrUsed = slDistPct > 0 ? tpDistPct / slDistPct : 2.0;

  // Precompute 20-bar rolling average volume for fast matching.
  const avgVol: number[] = new Array(n).fill(0);
  let volSum = 0;
  for (let i = 0; i < n; i += 1) {
    volSum += candles[i].volume;
    if (i >= 20) {
      volSum -= candles[i - 20].volume;
    }
    if (i >= 19) {
      avgVol[i] = volSum / 20;
    }
  }

  let matchedSetups = 0;
  let tpHits = 0;
  let totalR = 0;
  let lastSignalIdx = -10;

  const startIdx = 50;
  const endIdx = n - 6;

  for (let i = startIdx; i <= endIdx; i += 1) {
    if (i - lastSignalIdx < 4) {
      continue;
    }
    const c = candles[i];
    const atr = atrSeries[i];
    const e20 = ema20[i];
    const e50 = ema50[i];
    if (!atr || atr <= 0 || e20 === null || e50 === null) {
      continue;
    }

    let matched = false;
    if (archetype === 'sweep') {
      // Wick sweep below/above prior 12-bar extreme with close back inside.
      let extreme = isLong ? Infinity : -Infinity;
      for (let k = i - 12; k < i; k += 1) {
        if (isLong && candles[k].low < extreme) extreme = candles[k].low;
        if (!isLong && candles[k].high > extreme) extreme = candles[k].high;
      }
      matched = isLong
        ? c.low < extreme && c.close > extreme
        : c.high > extreme && c.close < extreme;
    } else if (archetype === 'squeeze') {
      const bbw = bbwSeries[i - 1];
      if (bbw !== null) {
        let lowerCount = 0;
        let total = 0;
        const winStart = Math.max(0, i - 60);
        for (let k = winStart; k < i; k += 1) {
          const val = bbwSeries[k];
          if (val !== null) {
            total += 1;
            if (val <= bbw) lowerCount += 1;
          }
        }
        const pctRank = total > 0 ? (lowerCount / total) * 100 : 50;
        const dirOk = isLong ? c.close > e20 : c.close < e20;
        matched = pctRank <= 35 && dirOk;
      }
    } else if (archetype === 'vwap') {
      const v = avgVol[i - 1];
      const volSpike = v > 0 && c.volume >= v * 1.6;
      const dist = isLong ? e20 - c.low : c.high - e20;
      const reclaimed = isLong ? c.close > e20 : c.close < e20;
      matched = volSpike && dist >= 0.4 * atr && reclaimed;
    } else {
      // Trend pullback to EMA 20 with aligned EMA 20/50 structure.
      const trendOk = isLong ? e20 > e50 : e20 < e50;
      const touched = isLong
        ? c.low <= e20 * 1.002 && c.close > e20
        : c.high >= e20 * 0.998 && c.close < e20;
      matched = trendOk && touched;
    }

    if (!matched) {
      continue;
    }

    lastSignalIdx = i;
    const entryPrice = c.close;
    const slPrice = isLong ? entryPrice * (1 - slDistPct) : entryPrice * (1 + slDistPct);
    const tpPrice = isLong ? entryPrice * (1 + tpDistPct) : entryPrice * (1 - tpDistPct);
    const maxJ = Math.min(n - 1, i + lookaheadBars);

    let outcomeR: number | null = null;
    for (let j = i + 1; j <= maxJ; j += 1) {
      const bar = candles[j];
      const hitSl = isLong ? bar.low <= slPrice : bar.high >= slPrice;
      const hitTp = isLong ? bar.high >= tpPrice : bar.low <= tpPrice;

      // Conservative same-bar tie-break: assume SL hits before TP.
      if (hitSl) {
        outcomeR = -1;
        break;
      }
      if (hitTp) {
        outcomeR = rrUsed;
        tpHits += 1;
        break;
      }
    }

    if (outcomeR === null) {
      const exitPrice = candles[maxJ].close;
      const rawMovePct = isLong
        ? (exitPrice - entryPrice) / entryPrice
        : (entryPrice - exitPrice) / entryPrice;
      outcomeR = slDistPct > 0 ? Math.max(-1, Math.min(rrUsed, rawMovePct / slDistPct)) : 0;
    }

    matchedSetups += 1;
    totalR += outcomeR;
  }

  if (matchedSetups === 0) {
    return emptyStats(rrUsed);
  }

  return {
    matchedSetups,
    tpBeforeSlPct: (tpHits / matchedSetups) * 100,
    expectancyR: totalR / matchedSetups,
    lookaheadBars,
    rrUsed,
    patternKey,
    isSmallSample: matchedSetups < 8,
  };
}
