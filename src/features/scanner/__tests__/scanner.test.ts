import { describe, expect, it } from 'vitest';
import type { Candle } from '../../../types/market';
import {
  analyzeSlStructure,
  analyzeTpObstacles,
  computeConfluenceScore,
  evaluateAllDetectors,
  type DetectorContext,
} from '../detectors';
import {
  computeATRSeries,
  computeEMASeries,
  latestATRValue,
  latestEMAValue,
} from '../indicators';
import { buildMarketStructureMap } from '../structureModel';
import { createDefaultScannerSettings, type ScannerOrderInput } from '../types';

const BASE_TIME = 1_700_006_400; // exact UTC midnight so 90 x 15m bars stay in one UTC day
const BAR_15M = 900;

function makeBar(index: number, low: number, high: number, close?: number): Candle {
  const mid = (low + high) / 2;
  return {
    time: BASE_TIME + index * BAR_15M,
    open: mid,
    high,
    low,
    close: close ?? mid,
    volume: 100,
  };
}

/**
 * Builds a 90-bar 15m dataset with ATR ~ 10:
 * - Two clear major swing highs at 1060 (indices 25 and 55) -> EQH buy-side pool
 * - Two clear major swing lows at 940 (indices 40 and 70) -> EQL sell-side pool
 */
function buildEqhEqlCandles(): Candle[] {
  const bars = Array.from({ length: 90 }, (_, i) => makeBar(i, 995, 1005, 1000));

  const setHighPeak = (center: number, peak: number) => {
    const offsets = [
      [-4, 1012],
      [-3, 1024],
      [-2, 1036],
      [-1, 1048],
      [0, peak],
      [1, 1048],
      [2, 1036],
      [3, 1024],
      [4, 1012],
    ];
    for (const [d, h] of offsets) {
      bars[center + d] = makeBar(center + d, h - 10, h, h - 5);
    }
  };

  const setLowTrough = (center: number, trough: number) => {
    const offsets = [
      [-4, 988],
      [-3, 976],
      [-2, 964],
      [-1, 952],
      [0, trough],
      [1, 952],
      [2, 964],
      [3, 976],
      [4, 988],
    ];
    for (const [d, l] of offsets) {
      bars[center + d] = makeBar(center + d, l, l + 10, l + 5);
    }
  };

  setHighPeak(25, 1060);
  setLowTrough(40, 940);
  setHighPeak(55, 1060);
  setLowTrough(70, 940);
  return bars;
}

/**
 * Builds a 90-bar 15m dataset for dynamic SL/TP scoring tests:
 * - Two unmitigated major swing highs at 1040 (indices 25 and 48) -> EQH barrier at 1040
 * - Confirmed swing low shield at 990 (index 78)
 * - Latest bars hover steadily around 1005 with ATR(14) ~ 10
 */
function buildScoringCandles(): Candle[] {
  const bars = Array.from({ length: 90 }, (_, i) => makeBar(i, 1000, 1010, 1005));

  // Clean wick-only major swing highs at 1040 (no synthetic FVG/supply zones between 1005 and 1039).
  bars[25] = makeBar(25, 1000, 1040, 1005);
  bars[48] = makeBar(48, 1000, 1040, 1005);

  // Confirmed minor swing low shield at 990 (strictly between entry 1005 and healthy SL 987).
  bars[76] = makeBar(76, 998, 1008, 1003);
  bars[77] = makeBar(77, 994, 1004, 999);
  bars[78] = makeBar(78, 990, 1000, 995);
  bars[79] = makeBar(79, 994, 1004, 999);
  bars[80] = makeBar(80, 998, 1008, 1003);

  return bars;
}

function makeOrder(overrides: Partial<ScannerOrderInput>): ScannerOrderInput {
  return {
    id: 'pos-test-1',
    sourceType: 'position',
    direction: 'long',
    entry: 1005,
    sl: 987,
    tp: 1039,
    risk: {
      depositUsdt: 10000,
      riskMode: 'percent',
      riskValue: 1,
      leverage: 10,
      feePercent: 0,
    },
    ...overrides,
  };
}

function makeContext(
  candles: Candle[],
  order: ScannerOrderInput,
  marketType: 'linear' | 'spot' = 'linear',
): DetectorContext {
  const structureMap = buildMarketStructureMap(candles, [], '15m');
  return {
    candles,
    htfCandles: [],
    htfTimeframe: '4h',
    timeframe: '15m',
    marketType,
    futuresMetrics:
      marketType === 'linear'
        ? {
            fundingRatePct: 0.005,
            latestOpenInterest: 1_000_000,
            oiChangePct: 1.0,
            oiShortChangePct: 0.5,
            points: [],
          }
        : null,
    order,
    structureMap,
    precision: 2,
  };
}

describe('scanner indicators', () => {
  it('computes EMA accurately for constant, rising, and short series', () => {
    const constantBars = Array.from({ length: 30 }, (_, i) => makeBar(i, 95, 105, 100));
    expect(latestEMAValue(constantBars, 10)).toBeCloseTo(100, 6);
    expect(computeEMASeries(constantBars, 10)[8]).toBeNull();
    expect(computeEMASeries(constantBars, 10)[9]).toBeCloseTo(100, 6);

    const risingBars = Array.from({ length: 40 }, (_, i) => makeBar(i, 100 + i, 105 + i, 102 + i));
    const ema10 = latestEMAValue(risingBars, 10);
    const ema20 = latestEMAValue(risingBars, 20);
    expect(ema10).not.toBeNull();
    expect(ema20).not.toBeNull();
    expect(ema10!).toBeGreaterThan(ema20!);

    expect(latestEMAValue(risingBars.slice(0, 5), 10)).toBeNull();
  });

  it('computes ATR(14) accurately for uniform-range candles', () => {
    const uniformBars = Array.from({ length: 30 }, (_, i) => makeBar(i, 95, 105, 100));
    const atrSeries = computeATRSeries(uniformBars, 14);
    expect(atrSeries[13]).toBeNull();
    expect(atrSeries[14]).toBeCloseTo(10, 6);
    expect(latestATRValue(uniformBars, 14)).toBeCloseTo(10, 6);
  });
});

describe('MarketStructureMap detection', () => {
  it('detects major swing highs/lows and clusters equal liquidity pools (EQH/EQL)', () => {
    const candles = buildEqhEqlCandles();
    const map = buildMarketStructureMap(candles, [], '15m');

    expect(map.atr14).not.toBeNull();
    expect(map.atr14!).toBeGreaterThan(0);
    expect(map.majorHighs.length).toBeGreaterThanOrEqual(2);
    expect(map.majorLows.length).toBeGreaterThanOrEqual(2);

    const eqhPool = map.liquidityPools.find((p) => p.kind === 'eqh' && p.side === 'buy_side');
    const eqlPool = map.liquidityPools.find((p) => p.kind === 'eql' && p.side === 'sell_side');

    expect(eqhPool).toBeDefined();
    expect(Math.abs(eqhPool!.price - 1060)).toBeLessThanOrEqual(2);
    expect(eqlPool).toBeDefined();
    expect(Math.abs(eqlPool!.price - 940)).toBeLessThanOrEqual(2);
  });
});

describe('dynamic SL/TP scoring and Spot normalization', () => {
  const settings = createDefaultScannerSettings();

  it('penalizes SL tighter than 0.65 ATR and emits the tight-stop Red Flag', () => {
    const candles = buildScoringCandles();
    const healthyOrder = makeOrder({ sl: 987, tp: 1038 });
    const tightOrder = makeOrder({ sl: 1002, tp: 1038 }); // 3pt / ~10 ATR = 0.30 ATR

    const healthyCtx = makeContext(candles, healthyOrder);
    const tightCtx = makeContext(candles, tightOrder);

    const healthySl = analyzeSlStructure(healthyCtx);
    const tightSl = analyzeSlStructure(tightCtx);

    const healthyScore = computeConfluenceScore(evaluateAllDetectors(healthyCtx).detectors, settings);
    const tightScore = computeConfluenceScore(evaluateAllDetectors(tightCtx).detectors, settings);

    expect(tightSl.score).toBeLessThan(healthySl.score);
    expect(tightScore.subScores.sl.score).toBeLessThan(healthyScore.subScores.sl.score);
    expect(tightScore.score).toBeLessThan(healthyScore.score);
    expect(tightSl.redFlags.some((f) => f.id === 'flag_tight_stop_atr')).toBe(true);
    expect(tightSl.redFlags.some((f) => f.messageKey === 'scanner.flag.tightStopAtr')).toBe(true);
  });

  it('penalizes TP placed behind an opposing barrier and emits the obstacle Red Flag', () => {
    const candles = buildScoringCandles();
    const cleanTargetOrder = makeOrder({ sl: 987, tp: 1039 }); // cleanly before 1040 EQH target
    const blockedOrder = makeOrder({ sl: 987, tp: 1060 }); // pushes through 1040 EQH barrier

    const cleanCtx = makeContext(candles, cleanTargetOrder);
    const blockedCtx = makeContext(candles, blockedOrder);

    const cleanTp = analyzeTpObstacles(cleanCtx);
    const blockedTp = analyzeTpObstacles(blockedCtx);

    const cleanScore = computeConfluenceScore(evaluateAllDetectors(cleanCtx).detectors, settings);
    const blockedScore = computeConfluenceScore(evaluateAllDetectors(blockedCtx).detectors, settings);

    expect(blockedTp.score).toBeLessThan(cleanTp.score);
    expect(blockedScore.subScores.tp.score).toBeLessThan(cleanScore.subScores.tp.score);
    expect(blockedScore.score).toBeLessThan(cleanScore.score);
    expect(blockedTp.redFlags.some((f) => f.id === 'flag_tp_obstacle')).toBe(true);
    expect(blockedTp.redFlags.some((f) => f.messageKey === 'scanner.flag.tpObstacle')).toBe(true);
  });

  it('excludes futures_crowding on Spot and keeps the overall score normalized to 0-100', () => {
    const candles = buildScoringCandles();
    const spotCtx = makeContext(candles, makeOrder({}), 'spot');
    const { detectors } = evaluateAllDetectors(spotCtx);
    const futuresDet = detectors.find((d) => d.id === 'futures_crowding');
    const scored = computeConfluenceScore(detectors, settings);

    expect(futuresDet?.status).toBe('na');
    expect(scored.score).toBeGreaterThanOrEqual(0);
    expect(scored.score).toBeLessThanOrEqual(100);
  });
});
