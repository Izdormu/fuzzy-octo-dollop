import type {
  IChartApi,
  ISeriesApi,
  ITimeScaleApi,
  Logical,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import type { Candle } from '../../../types/market';
import type { DrawingPoint, MagnetMode } from '../types';

export interface ChartCoordApi {
  chart: IChartApi;
  series: ISeriesApi<'Candlestick'>;
  candles: Candle[];
  plotWidth: number;
  plotHeight: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export function inferBarIntervalSeconds(candles: Candle[]): number {
  if (candles.length < 2) {
    return 900; // Fallback 15m
  }
  const samples: number[] = [];
  const start = Math.max(1, candles.length - 20);
  for (let i = start; i < candles.length; i += 1) {
    const diff = candles[i].time - candles[i - 1].time;
    if (diff > 0) {
      samples.push(diff);
    }
  }
  if (samples.length === 0) {
    return 900;
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

/**
 * Convert Unix timestamp (including intermediate cross-timeframe times and future
 * timestamps past the last candle) to a fractional logical bar index.
 */
export function timeToFractionalLogical(time: number, candles: Candle[]): number | null {
  if (candles.length === 0 || !Number.isFinite(time)) {
    return null;
  }
  const interval = inferBarIntervalSeconds(candles);
  const first = candles[0];
  const last = candles[candles.length - 1];

  if (time <= first.time) {
    return (time - first.time) / interval;
  }
  if (time >= last.time) {
    return candles.length - 1 + (time - last.time) / interval;
  }

  let lo = 0;
  let hi = candles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = candles[mid].time;
    if (t === time) {
      return mid;
    }
    if (t < time) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  // hi is the greatest index with candles[hi].time < time, lo = hi + 1.
  const left = candles[hi];
  const right = candles[lo];
  const span = right.time - left.time;
  if (span <= 0) {
    return hi;
  }
  return hi + (time - left.time) / span;
}

/**
 * Convert a fractional logical bar index (including future space > last index and
 * historical space < 0) back to canonical Unix seconds.
 */
export function fractionalLogicalToTime(logical: number, candles: Candle[]): number {
  const interval = inferBarIntervalSeconds(candles);
  if (candles.length === 0 || !Number.isFinite(logical)) {
    return Math.round(Date.now() / 1000);
  }
  const lastIdx = candles.length - 1;
  if (logical <= 0) {
    return Math.round(candles[0].time + logical * interval);
  }
  if (logical >= lastIdx) {
    return Math.round(candles[lastIdx].time + (logical - lastIdx) * interval);
  }
  const rounded = Math.round(logical);
  if (Math.abs(logical - rounded) <= 0.15) {
    return candles[rounded].time;
  }
  const leftIdx = Math.floor(logical);
  const rightIdx = Math.min(lastIdx, leftIdx + 1);
  const frac = logical - leftIdx;
  return Math.round(
    candles[leftIdx].time + (candles[rightIdx].time - candles[leftIdx].time) * frac,
  );
}

/**
 * Convert a possibly fractional logical index to a plot X coordinate.
 * lightweight-charts v5.4.0 checks `Number.isInteger(logical)` inside `logicalToCoordinate`
 * and silently returns `0` for fractional values, so interpolate linearly between
 * surrounding integer indices instead.
 */
export function logicalToX(logical: number, timeScale: ITimeScaleApi<Time>): number | null {
  if (!Number.isFinite(logical)) {
    return null;
  }
  const nearest = Math.round(logical);
  if (Math.abs(logical - nearest) < 1e-9) {
    const exact = timeScale.logicalToCoordinate(nearest as Logical);
    return exact !== null && Number.isFinite(exact) ? exact : null;
  }
  const lo = Math.floor(logical);
  const frac = logical - lo;
  const x0 = timeScale.logicalToCoordinate(lo as Logical);
  const x1 = timeScale.logicalToCoordinate((lo + 1) as Logical);
  if (x0 === null || x1 === null || !Number.isFinite(x0) || !Number.isFinite(x1)) {
    return null;
  }
  return x0 + (x1 - x0) * frac;
}

/**
 * Resilient Unix-timestamp -> plot X coordinate helper across timeframe switches,
 * future space right of the last bar, and history left of the first bar.
 */
export function timestampToX(
  time: number,
  candles: Candle[],
  timeScale: ITimeScaleApi<Time>,
): number | null {
  if (candles.length === 0 || !Number.isFinite(time)) {
    return null;
  }
  const direct = timeScale.timeToCoordinate(time as UTCTimestamp);
  if (direct !== null && Number.isFinite(direct)) {
    return direct;
  }
  const logical = timeToFractionalLogical(time, candles);
  if (logical === null) {
    return null;
  }
  return logicalToX(logical, timeScale);
}

export function timeToCoordinate(time: number, api: ChartCoordApi): number | null {
  return timestampToX(time, api.candles, api.chart.timeScale());
}

export function priceToCoordinate(price: number, api: ChartCoordApi): number | null {
  const y = api.series.priceToCoordinate(price);
  return y !== null && Number.isFinite(y) ? y : null;
}

export function pointToCoordinate(point: DrawingPoint, api: ChartCoordApi): ScreenPoint | null {
  const x = timeToCoordinate(point.time, api);
  const y = priceToCoordinate(point.price, api);
  if (x === null || y === null) {
    return null;
  }
  return { x, y };
}

export function constrainAngle45(origin: ScreenPoint, target: ScreenPoint): ScreenPoint {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) {
    return target;
  }
  const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: origin.x + Math.cos(snappedAngle) * len,
    y: origin.y + Math.sin(snappedAngle) * len,
  };
}

export function coordinateToPoint(
  x: number,
  y: number,
  api: ChartCoordApi,
  magnetMode: MagnetMode,
): { point: DrawingPoint; snappedCoord?: ScreenPoint } | null {
  const { chart, series, candles } = api;
  if (candles.length === 0) {
    return null;
  }
  const rawPrice = series.coordinateToPrice(y);
  if (rawPrice === null || !Number.isFinite(rawPrice)) {
    return null;
  }

  const logical = chart.timeScale().coordinateToLogical(x);
  if (logical === null || !Number.isFinite(logical)) {
    return null;
  }

  const time = fractionalLogicalToTime(logical, candles);
  let price: number = rawPrice;
  let snappedCoord: ScreenPoint | undefined;

  if (magnetMode !== 'off') {
    const idx = Math.round(logical);
    if (idx >= 0 && idx < candles.length) {
      const candle = candles[idx];
      const candidates = [candle.open, candle.high, candle.low, candle.close];
      let bestPrice: number = price;
      let bestDist = Infinity;
      let bestY = y;

      for (let i = 0; i < candidates.length; i += 1) {
        const candidateY = series.priceToCoordinate(candidates[i]);
        if (candidateY === null || !Number.isFinite(candidateY)) {
          continue;
        }
        const dist = Math.abs(candidateY - y);
        if (dist < bestDist) {
          bestDist = dist;
          bestPrice = candidates[i];
          bestY = candidateY;
        }
      }

      const snapX = timeToCoordinate(candle.time, api);
      const withinThreshold = magnetMode === 'strong' || bestDist <= 22;
      if (snapX !== null && Number.isFinite(bestDist) && withinThreshold) {
        price = bestPrice;
        snappedCoord = { x: snapX, y: bestY };
      }
    }
  }

  return {
    point: { time, price },
    snappedCoord,
  };
}

export function getVisiblePriceRange(
  api: ChartCoordApi,
): { top: number; bottom: number; span: number } | null {
  const top = api.series.coordinateToPrice(0);
  const bottom = api.series.coordinateToPrice(api.plotHeight);
  if (
    top === null ||
    bottom === null ||
    !Number.isFinite(top) ||
    !Number.isFinite(bottom) ||
    top <= bottom
  ) {
    return null;
  }
  return { top, bottom, span: top - bottom };
}

/**
 * Extend a ray from p1 through p2 to the boundary of [0..width] x [0..height].
 */
export function extendRayToBounds(
  p1: ScreenPoint,
  p2: ScreenPoint,
  width: number,
  height: number,
): ScreenPoint {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.hypot(dx, dy) < 0.001) {
    return p2;
  }
  let tMax = Infinity;
  const pad = Math.max(width, height) * 2;
  if (dx > 0) {
    tMax = Math.min(tMax, (width + pad - p1.x) / dx);
  } else if (dx < 0) {
    tMax = Math.min(tMax, (-pad - p1.x) / dx);
  }
  if (dy > 0) {
    tMax = Math.min(tMax, (height + pad - p1.y) / dy);
  } else if (dy < 0) {
    tMax = Math.min(tMax, (-pad - p1.y) / dy);
  }
  if (!Number.isFinite(tMax) || tMax <= 0) {
    return p2;
  }
  return { x: p1.x + dx * tMax, y: p1.y + dy * tMax };
}

/**
 * Compute rendered segment endpoints for free trendlines, rays, and extended lines.
 * Anchors p1 and p2 remain unconstrained in chart coordinates.
 */
export function clipRaySegmentToBounds(
  p1: ScreenPoint,
  p2: ScreenPoint,
  width: number,
  height: number,
  extendLeft: boolean,
  extendRight: boolean,
): { start: ScreenPoint; end: ScreenPoint } {
  const start = extendLeft ? extendRayToBounds(p2, p1, width, height) : p1;
  const end = extendRight ? extendRayToBounds(p1, p2, width, height) : p2;
  return { start, end };
}

export function countBarsBetween(timeA: number, timeB: number, candles: Candle[]): number {
  const logA = timeToFractionalLogical(timeA, candles);
  const logB = timeToFractionalLogical(timeB, candles);
  if (logA === null || logB === null) {
    return 0;
  }
  return Math.round(Math.abs(logB - logA));
}

export function formatShortTimestamp(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const day = String(d.getDate()).padStart(2, '0');
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day}.${mon} ${hh}:${mm}`;
}
