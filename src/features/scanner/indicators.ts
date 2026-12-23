import type { Candle, TimeframeId } from '../../types/market';

export interface SwingPivot {
  index: number;
  time: number;
  price: number;
  kind: 'high' | 'low';
}

export interface BollingerStats {
  middle: number;
  upper: number;
  lower: number;
  bandwidth: number;
  /** 0..100 percentile rank over recent lookback window. */
  bandwidthPercentile: number;
}

export interface VwapStats {
  vwap: number;
  stdDev: number;
  barCount: number;
}

export interface VolumeSpikeStats {
  volRatio: number;
  latestVol: number;
  avgVol: number;
}

export function computeEMASeries(candles: Candle[], period: number): Array<number | null> {
  const n = candles.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n < period) {
    return out;
  }

  let sum = 0;
  for (let i = 0; i < period; i += 1) {
    sum += candles[i].close;
  }
  let ema = sum / period;
  out[period - 1] = ema;

  const mult = 2 / (period + 1);
  for (let i = period; i < n; i += 1) {
    ema = (candles[i].close - ema) * mult + ema;
    out[i] = ema;
  }
  return out;
}

export function latestEMAValue(candles: Candle[], period: number): number | null {
  const series = computeEMASeries(candles, period);
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const val = series[i];
    if (val !== null && Number.isFinite(val)) {
      return val;
    }
  }
  return null;
}

/** Wilder's smoothed ATR series. */
export function computeATRSeries(candles: Candle[], period = 14): Array<number | null> {
  const n = candles.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n < period + 1) {
    return out;
  }

  const tr: number[] = new Array(n).fill(0);
  tr[0] = Math.max(0, candles[0].high - candles[0].low);
  for (let i = 1; i < n; i += 1) {
    const prevClose = candles[i - 1].close;
    const high = candles[i].high;
    const low = candles[i].low;
    tr[i] = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
  }

  let sum = 0;
  for (let i = 1; i <= period; i += 1) {
    sum += tr[i];
  }
  let atr = sum / period;
  out[period] = atr;

  for (let i = period + 1; i < n; i += 1) {
    atr = (atr * (period - 1) + tr[i]) / period;
    out[i] = atr;
  }
  return out;
}

export function latestATRValue(candles: Candle[], period = 14): number | null {
  const series = computeATRSeries(candles, period);
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const val = series[i];
    if (val !== null && Number.isFinite(val) && val > 0) {
      return val;
    }
  }
  return null;
}

export function computeBollingerBandwidthSeries(
  candles: Candle[],
  period = 20,
  mult = 2,
): Array<number | null> {
  const n = candles.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 1 || n < period) {
    return out;
  }

  for (let i = period - 1; i < n; i += 1) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      sum += candles[j].close;
    }
    const mean = sum / period;
    if (mean <= 0) {
      continue;
    }
    let sqSum = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const diff = candles[j].close - mean;
      sqSum += diff * diff;
    }
    const std = Math.sqrt(sqSum / period);
    const upper = mean + mult * std;
    const lower = mean - mult * std;
    out[i] = ((upper - lower) / mean) * 100;
  }
  return out;
}

export function computeBollingerStats(
  candles: Candle[],
  period = 20,
  mult = 2,
  lookback = 100,
): BollingerStats | null {
  const n = candles.length;
  if (n < period) {
    return null;
  }
  const bbwSeries = computeBollingerBandwidthSeries(candles, period, mult);
  const currentBbw = bbwSeries[n - 1];
  if (currentBbw === null || !Number.isFinite(currentBbw)) {
    return null;
  }

  let sum = 0;
  for (let i = n - period; i < n; i += 1) {
    sum += candles[i].close;
  }
  const middle = sum / period;
  let sqSum = 0;
  for (let i = n - period; i < n; i += 1) {
    const diff = candles[i].close - middle;
    sqSum += diff * diff;
  }
  const std = Math.sqrt(sqSum / period);

  const historyStart = Math.max(0, n - lookback);
  let total = 0;
  let lessOrEqual = 0;
  for (let i = historyStart; i < n; i += 1) {
    const val = bbwSeries[i];
    if (val === null || !Number.isFinite(val)) {
      continue;
    }
    total += 1;
    if (val <= currentBbw) {
      lessOrEqual += 1;
    }
  }
  const bandwidthPercentile = total > 0 ? Math.round((lessOrEqual / total) * 100) : 50;

  return {
    middle,
    upper: middle + mult * std,
    lower: middle - mult * std,
    bandwidth: currentBbw,
    bandwidthPercentile,
  };
}

/**
 * Computes UTC session VWAP on intraday timeframes when at least 10 session bars exist;
 * otherwise falls back cleanly to a rolling VWAP window.
 */
export function computeSessionOrRollingVWAP(
  candles: Candle[],
  timeframe: TimeframeId,
): VwapStats | null {
  const n = candles.length;
  if (n < 5) {
    return null;
  }

  let startIdx = 0;
  const isIntraday =
    timeframe === '1m' || timeframe === '5m' || timeframe === '15m' || timeframe === '1h';

  if (isIntraday) {
    const latestDay = Math.floor(candles[n - 1].time / 86_400);
    let sessionStart = n - 1;
    while (sessionStart > 0 && Math.floor(candles[sessionStart - 1].time / 86_400) === latestDay) {
      sessionStart -= 1;
    }
    const sessionLen = n - sessionStart;
    startIdx = sessionLen >= 10 ? sessionStart : Math.max(0, n - 30);
  } else {
    startIdx = Math.max(0, n - 20);
  }

  let cumPV = 0;
  let cumV = 0;
  for (let i = startIdx; i < n; i += 1) {
    const c = candles[i];
    const tp = (c.high + c.low + c.close) / 3;
    cumPV += tp * c.volume;
    cumV += c.volume;
  }

  if (cumV <= 0) {
    return null;
  }

  const vwap = cumPV / cumV;
  let weightedVar = 0;
  for (let i = startIdx; i < n; i += 1) {
    const c = candles[i];
    const tp = (c.high + c.low + c.close) / 3;
    const diff = tp - vwap;
    weightedVar += diff * diff * c.volume;
  }

  return {
    vwap,
    stdDev: Math.sqrt(weightedVar / cumV),
    barCount: n - startIdx,
  };
}

/**
 * Compares the stronger of the latest or previous candle volume against the prior 20-bar
 * average so a newly opened live candle never triggers a false zero-volume warning.
 */
export function computeVolumeSpikeRatio(
  candles: Candle[],
  avgPeriod = 20,
): VolumeSpikeStats | null {
  const n = candles.length;
  if (n < avgPeriod + 2) {
    return null;
  }

  const endIdx = n - 2;
  const startIdx = Math.max(0, endIdx - avgPeriod);
  let sum = 0;
  let count = 0;
  for (let i = startIdx; i < endIdx; i += 1) {
    sum += candles[i].volume;
    count += 1;
  }
  const avgVol = count > 0 ? sum / count : 0;
  if (avgVol <= 0) {
    return null;
  }

  const latestVol = Math.max(candles[n - 1].volume, candles[n - 2].volume);
  return {
    volRatio: latestVol / avgVol,
    latestVol,
    avgVol,
  };
}

export function detectSwingPivots(
  candles: Candle[],
  leftBars = 3,
  rightBars = 3,
  maxBars = 120,
): { highs: SwingPivot[]; lows: SwingPivot[] } {
  const highs: SwingPivot[] = [];
  const lows: SwingPivot[] = [];
  const n = candles.length;
  if (n < leftBars + rightBars + 3) {
    return { highs, lows };
  }

  const start = Math.max(leftBars, n - maxBars);
  const end = n - rightBars - 1;

  for (let i = start; i <= end; i += 1) {
    const curHigh = candles[i].high;
    const curLow = candles[i].low;
    let isHigh = true;
    let isLow = true;

    for (let j = i - leftBars; j <= i + rightBars; j += 1) {
      if (j === i) continue;
      if (candles[j].high >= curHigh) {
        isHigh = false;
      }
      if (candles[j].low <= curLow) {
        isLow = false;
      }
      if (!isHigh && !isLow) {
        break;
      }
    }

    if (isHigh) {
      highs.push({ index: i, time: candles[i].time, price: curHigh, kind: 'high' });
    }
    if (isLow) {
      lows.push({ index: i, time: candles[i].time, price: curLow, kind: 'low' });
    }
  }

  return { highs, lows };
}

export function computePrevDayHighLow(candles: Candle[]): { pdh: number; pdl: number } | null {
  if (candles.length < 2) {
    return null;
  }
  const latestDay = Math.floor(candles[candles.length - 1].time / 86_400);
  const prevDay = latestDay - 1;

  let pdh = -Infinity;
  let pdl = Infinity;
  let found = false;

  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const day = Math.floor(c.time / 86_400);
    if (day === prevDay) {
      found = true;
      if (c.high > pdh) pdh = c.high;
      if (c.low < pdl) pdl = c.low;
    }
  }

  if (!found || !Number.isFinite(pdh) || !Number.isFinite(pdl)) {
    return null;
  }
  return { pdh, pdl };
}
