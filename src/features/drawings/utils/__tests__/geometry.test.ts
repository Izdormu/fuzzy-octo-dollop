import { describe, expect, it } from 'vitest';
import type { ITimeScaleApi, Time } from 'lightweight-charts';
import type { Candle } from '../../../../types/market';
import {
  fractionalLogicalToTime,
  inferBarIntervalSeconds,
  timeToFractionalLogical,
  timestampToX,
} from '../geometry';

function makeCandles(startTime: number, count: number, intervalSec: number): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    time: startTime + i * intervalSec,
    open: 100,
    high: 105,
    low: 95,
    close: 100,
    volume: 10,
  }));
}

const BASE_TIME = 1_700_000_400; // aligned start timestamp

describe('geometry timestamp interpolation and extrapolation', () => {
  it('infers bar interval seconds and falls back to 900s when insufficient bars', () => {
    expect(inferBarIntervalSeconds(makeCandles(BASE_TIME, 10, 3600))).toBe(3600);
    expect(inferBarIntervalSeconds(makeCandles(BASE_TIME, 10, 900))).toBe(900);
    expect(inferBarIntervalSeconds(makeCandles(BASE_TIME, 1, 3600))).toBe(900);
    expect(inferBarIntervalSeconds([])).toBe(900);
  });

  it('interpolates 15m timestamps cleanly onto 1h candles', () => {
    const hourly = makeCandles(BASE_TIME, 10, 3600);

    // Exact bar timestamp maps to exact integer logical index.
    expect(timeToFractionalLogical(BASE_TIME + 2 * 3600, hourly)).toBe(2);
    // 02:15 between bar 2 (02:00) and bar 3 (03:00) -> 2.25.
    expect(timeToFractionalLogical(BASE_TIME + 2 * 3600 + 900, hourly)).toBeCloseTo(2.25, 6);
    // 02:30 -> 2.5.
    expect(timeToFractionalLogical(BASE_TIME + 2 * 3600 + 1800, hourly)).toBeCloseTo(2.5, 6);
  });

  it('extrapolates future space past the last bar and historical space before the first bar', () => {
    const hourly = makeCandles(BASE_TIME, 10, 3600);
    const lastIdx = hourly.length - 1;
    const lastTime = hourly[lastIdx].time;

    expect(timeToFractionalLogical(lastTime + 3 * 3600, hourly)).toBeCloseTo(lastIdx + 3, 6);
    expect(timeToFractionalLogical(lastTime + 1800, hourly)).toBeCloseTo(lastIdx + 0.5, 6);
    expect(timeToFractionalLogical(BASE_TIME - 2 * 3600, hourly)).toBeCloseTo(-2, 6);
    expect(timeToFractionalLogical(BASE_TIME, [])).toBeNull();
  });

  it('round-trips fractional logical indices back to canonical Unix timestamps', () => {
    const hourly = makeCandles(BASE_TIME, 10, 3600);
    const lastIdx = hourly.length - 1;

    expect(fractionalLogicalToTime(2.25, hourly)).toBe(BASE_TIME + 2 * 3600 + 900);
    expect(fractionalLogicalToTime(lastIdx + 3, hourly)).toBe(hourly[lastIdx].time + 3 * 3600);
    expect(fractionalLogicalToTime(-2, hourly)).toBe(BASE_TIME - 2 * 3600);
    // Within 0.15 bar snaps cleanly to the exact candle open time.
    expect(fractionalLogicalToTime(2.08, hourly)).toBe(hourly[2].time);
  });

  it('timestampToX prefers direct timeToCoordinate and linearly interpolates integer logical indices', () => {
    const hourly = makeCandles(BASE_TIME, 10, 3600);
    const fourHour = makeCandles(BASE_TIME, 10, 14_400);
    const exactTime = hourly[3].time;
    const midBar15mOn1h = hourly[2].time + 900; // logical 2.25
    const midBar15mOn4h = fourHour[4].time + 11_700; // 3h15m into 4h bar -> logical 4.8125
    const futureExactTime = hourly[hourly.length - 1].time + 2 * 3600; // logical 11
    const futureFractionalTime = hourly[hourly.length - 1].time + 1800; // logical 9.5
    const historyFractionalTime = hourly[0].time - 1800; // logical -0.5

    const stubTimeScale = {
      timeToCoordinate(t: Time) {
        return t === exactTime ? 300 : null;
      },
      logicalToCoordinate(logical: number) {
        // Mirrors lightweight-charts v5.4.0: non-integer logical indices silently return 0.
        if (!Number.isInteger(logical)) return 0;
        return logical * 100;
      },
    } as unknown as ITimeScaleApi<Time>;

    expect(timestampToX(exactTime, hourly, stubTimeScale)).toBe(300);
    expect(timestampToX(midBar15mOn1h, hourly, stubTimeScale)).toBeCloseTo(225, 6);
    expect(timestampToX(midBar15mOn4h, fourHour, stubTimeScale)).toBeCloseTo(481.25, 6);
    expect(timestampToX(futureExactTime, hourly, stubTimeScale)).toBeCloseTo(1100, 6);
    expect(timestampToX(futureFractionalTime, hourly, stubTimeScale)).toBeCloseTo(950, 6);
    expect(timestampToX(historyFractionalTime, hourly, stubTimeScale)).toBeCloseTo(-50, 6);
    expect(timestampToX(exactTime, [], stubTimeScale)).toBeNull();
  });
});
