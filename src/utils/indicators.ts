import type { Candle, IndicatorPoint, PeriodStats } from '../types/market';

export function calculateSMA(candles: Candle[], period: number): IndicatorPoint[] {
  if (period <= 0 || candles.length < period) {
    return [];
  }

  const result: IndicatorPoint[] = [];
  let sum = 0;

  for (let i = 0; i < candles.length; i += 1) {
    sum += candles[i].close;
    if (i >= period) {
      sum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      result.push({
        time: candles[i].time,
        value: sum / period,
      });
    }
  }

  return result;
}

export function calculateEMA(candles: Candle[], period: number): IndicatorPoint[] {
  if (period <= 0 || candles.length < period) {
    return [];
  }

  const multiplier = 2 / (period + 1);
  const result: IndicatorPoint[] = [];

  let initialSum = 0;
  for (let i = 0; i < period; i += 1) {
    initialSum += candles[i].close;
  }

  let ema = initialSum / period;
  result.push({
    time: candles[period - 1].time,
    value: ema,
  });

  for (let i = period; i < candles.length; i += 1) {
    ema = (candles[i].close - ema) * multiplier + ema;
    result.push({
      time: candles[i].time,
      value: ema,
    });
  }

  return result;
}

export function computePeriodStats(candles: Candle[]): PeriodStats | null {
  if (candles.length === 0) {
    return null;
  }

  let maxHigh = -Infinity;
  let minLow = Infinity;
  let totalVolume = 0;

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    if (candle.high > maxHigh) {
      maxHigh = candle.high;
    }
    if (candle.low < minLow) {
      minLow = candle.low;
    }
    totalVolume += candle.volume;
  }

  return {
    maxHigh,
    minLow,
    totalVolume,
    candleCount: candles.length,
  };
}
