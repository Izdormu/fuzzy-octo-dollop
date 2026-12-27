import type { Candle, TimeframeId } from '../../types/market';
import {
  computeATRSeries,
  computeBollingerBandwidthSeries,
  computeBollingerStats,
  computeEMASeries,
  computePrevDayHighLow,
  computeSessionOrRollingVWAP,
  computeVolumeSpikeRatio,
  detectSwingPivots,
  latestEMAValue,
  type BollingerStats,
} from './indicators';

export interface RankedSwing {
  index: number;
  time: number;
  price: number;
  kind: 'high' | 'low';
  tier: 'major' | 'minor';
  touches: number;
  mitigated: boolean;
  strength: number;
}

export type LiquidityPoolKind =
  | 'eqh'
  | 'eql'
  | 'pdh'
  | 'pdl'
  | 'major_high'
  | 'major_low';

export interface LiquidityPool {
  id: string;
  kind: LiquidityPoolKind;
  /** buy_side = resting above price (highs/EQH/PDH), sell_side = below (lows/EQL/PDL). */
  side: 'buy_side' | 'sell_side';
  price: number;
  touchCount: number;
  strength: number;
  sweptRecent: boolean;
  broken: boolean;
}

export type StructureZoneKind = 'bullish_fvg' | 'bearish_fvg' | 'demand' | 'supply';

export interface StructureZone {
  id: string;
  kind: StructureZoneKind;
  top: number;
  bottom: number;
  startIndex: number;
  startTime: number;
  strength: number;
}

export interface BosLeg {
  direction: 'bull' | 'bear';
  startPrice: number;
  endPrice: number;
  startIndex: number;
  endIndex: number;
  fib50: number;
  fib618: number;
}

export interface HtfStructureSummary {
  ema50: number | null;
  ema200: number | null;
  lastClose: number | null;
  structureBias: 'bull' | 'bear' | 'neutral';
  bias: 'bull' | 'bear' | 'neutral';
}

export interface PrecomputedSeries {
  atrSeries: Array<number | null>;
  ema20: Array<number | null>;
  ema50: Array<number | null>;
  bbwSeries: Array<number | null>;
  avgVol20: Array<number | null>;
}

export interface MarketStructureMap {
  candleCount: number;
  latestClose: number | null;
  atr14: number | null;
  ema50: number | null;
  ema200: number | null;
  vwap: number | null;
  vwapStdDev: number | null;
  volRatio: number | null;
  bb: BollingerStats | null;
  pdh: number | null;
  pdl: number | null;
  majorHighs: RankedSwing[];
  majorLows: RankedSwing[];
  minorHighs: RankedSwing[];
  minorLows: RankedSwing[];
  liquidityPools: LiquidityPool[];
  zones: StructureZone[];
  latestBosLeg: BosLeg | null;
  htf: HtfStructureSummary;
  series: PrecomputedSeries;
}

function getLastPositive(series: Array<number | null>): number | null {
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const v = series[i];
    if (v !== null && Number.isFinite(v) && v > 0) {
      return v;
    }
  }
  return null;
}

function getLastFinite(series: Array<number | null>): number | null {
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const v = series[i];
    if (v !== null && Number.isFinite(v)) {
      return v;
    }
  }
  return null;
}

function computeAvgVolumeSeries(candles: Candle[], period = 20): Array<number | null> {
  const n = candles.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (n <= period) {
    return out;
  }
  let sum = 0;
  for (let i = 0; i < period; i += 1) {
    sum += candles[i].volume;
  }
  out[period] = sum / period;
  for (let i = period + 1; i < n; i += 1) {
    sum += candles[i - 1].volume - candles[i - 1 - period].volume;
    out[i] = sum / period;
  }
  return out;
}

function rankSwings(
  candles: Candle[],
  pivots: Array<{ index: number; time: number; price: number; kind: 'high' | 'low' }>,
  tier: 'major' | 'minor',
  atr: number,
): RankedSwing[] {
  const n = candles.length;
  const touchTol = atr * 0.2;
  const breakTol = atr * 0.05;

  return pivots.map((p) => {
    let touches = 1;
    let mitigated = false;
    let lastTouchIdx = p.index;

    for (let i = p.index + 2; i < n; i += 1) {
      const c = candles[i];
      if (p.kind === 'high') {
        if (Math.abs(c.high - p.price) <= touchTol && i - lastTouchIdx >= 3) {
          touches += 1;
          lastTouchIdx = i;
        }
        if (c.close > p.price + breakTol) {
          mitigated = true;
        }
      } else {
        if (Math.abs(c.low - p.price) <= touchTol && i - lastTouchIdx >= 3) {
          touches += 1;
          lastTouchIdx = i;
        }
        if (c.close < p.price - breakTol) {
          mitigated = true;
        }
      }
    }

    const baseScore = tier === 'major' ? 3 : 1;
    const touchBonus = Math.min(3, touches - 1);
    const unmitigatedBonus = mitigated ? 0 : 2;

    return {
      index: p.index,
      time: p.time,
      price: p.price,
      kind: p.kind,
      tier,
      touches,
      mitigated,
      strength: baseScore + touchBonus + unmitigatedBonus,
    };
  });
}

function wasSweptRecently(
  candles: Candle[],
  level: number,
  side: 'buy_side' | 'sell_side',
  lookback = 10,
): boolean {
  const start = Math.max(0, candles.length - lookback);
  for (let i = start; i < candles.length; i += 1) {
    const c = candles[i];
    if (side === 'buy_side') {
      if (c.high > level && c.close < level) {
        return true;
      }
    } else if (c.low < level && c.close > level) {
      return true;
    }
  }
  return false;
}

function isPoolBroken(
  candles: Candle[],
  level: number,
  side: 'buy_side' | 'sell_side',
  atr: number,
): boolean {
  const n = candles.length;
  if (n === 0) return false;
  const lastClose = candles[n - 1].close;
  const tol = atr * 0.1;
  return side === 'buy_side' ? lastClose > level + tol : lastClose < level - tol;
}

function clusterEqualPools(
  swings: RankedSwing[],
  kind: 'eqh' | 'eql',
  side: 'buy_side' | 'sell_side',
  candles: Candle[],
  atr: number,
): LiquidityPool[] {
  const tol = atr * 0.15;
  const pools: LiquidityPool[] = [];
  const used = new Set<number>();

  // Prefer recent & unmitigated swings for equal high/low clustering.
  const candidates = swings.slice(-30);
  for (let i = 0; i < candidates.length; i += 1) {
    if (used.has(i)) continue;
    const anchor = candidates[i];
    const cluster: RankedSwing[] = [anchor];
    used.add(i);

    for (let j = i + 1; j < candidates.length; j += 1) {
      if (used.has(j)) continue;
      if (Math.abs(candidates[j].price - anchor.price) <= tol && Math.abs(candidates[j].index - anchor.index) >= 3) {
        cluster.push(candidates[j]);
        used.add(j);
      }
    }

    if (cluster.length >= 2) {
      const avgPrice = cluster.reduce((sum, s) => sum + s.price, 0) / cluster.length;
      const anyUnmitigated = cluster.some((s) => !s.mitigated);
      const sweptRecent = wasSweptRecently(candles, avgPrice, side, 10);
      const broken = isPoolBroken(candles, avgPrice, side, atr);
      if (!anyUnmitigated && !sweptRecent) {
        continue;
      }
      pools.push({
        id: `${kind}_${Math.round(avgPrice * 100)}_${cluster.length}`,
        kind,
        side,
        price: avgPrice,
        touchCount: cluster.length,
        strength: Math.min(10, 5 + cluster.length + (anyUnmitigated ? 1 : 0)),
        sweptRecent,
        broken,
      });
    }
  }
  return pools;
}

function buildLiquidityPools(
  candles: Candle[],
  majorHighs: RankedSwing[],
  majorLows: RankedSwing[],
  minorHighs: RankedSwing[],
  minorLows: RankedSwing[],
  pdh: number | null,
  pdl: number | null,
  atr: number,
): LiquidityPool[] {
  const pools: LiquidityPool[] = [];
  const mergeTol = atr * 0.15;

  const pushUnique = (pool: LiquidityPool) => {
    const existing = pools.find(
      (p) => p.side === pool.side && Math.abs(p.price - pool.price) <= mergeTol,
    );
    if (existing) {
      if (pool.strength > existing.strength) {
        existing.strength = pool.strength;
      }
      existing.touchCount = Math.max(existing.touchCount, pool.touchCount);
      existing.sweptRecent = existing.sweptRecent || pool.sweptRecent;
      return;
    }
    pools.push(pool);
  };

  if (pdh !== null) {
    pushUnique({
      id: 'pdh',
      kind: 'pdh',
      side: 'buy_side',
      price: pdh,
      touchCount: 1,
      strength: 8,
      sweptRecent: wasSweptRecently(candles, pdh, 'buy_side', 10),
      broken: isPoolBroken(candles, pdh, 'buy_side', atr),
    });
  }
  if (pdl !== null) {
    pushUnique({
      id: 'pdl',
      kind: 'pdl',
      side: 'sell_side',
      price: pdl,
      touchCount: 1,
      strength: 8,
      sweptRecent: wasSweptRecently(candles, pdl, 'sell_side', 10),
      broken: isPoolBroken(candles, pdl, 'sell_side', atr),
    });
  }

  for (const eqh of clusterEqualPools([...minorHighs, ...majorHighs], 'eqh', 'buy_side', candles, atr)) {
    pushUnique(eqh);
  }
  for (const eql of clusterEqualPools([...minorLows, ...majorLows], 'eql', 'sell_side', candles, atr)) {
    pushUnique(eql);
  }

  const topMajorHighs = majorHighs
    .filter((s) => !s.mitigated)
    .sort((a, b) => b.strength - a.strength || b.index - a.index)
    .slice(0, 8);
  for (const s of topMajorHighs) {
    pushUnique({
      id: `mh_${s.index}`,
      kind: 'major_high',
      side: 'buy_side',
      price: s.price,
      touchCount: s.touches,
      strength: s.strength,
      sweptRecent: wasSweptRecently(candles, s.price, 'buy_side', 10),
      broken: isPoolBroken(candles, s.price, 'buy_side', atr),
    });
  }

  const topMajorLows = majorLows
    .filter((s) => !s.mitigated)
    .sort((a, b) => b.strength - a.strength || b.index - a.index)
    .slice(0, 8);
  for (const s of topMajorLows) {
    pushUnique({
      id: `ml_${s.index}`,
      kind: 'major_low',
      side: 'sell_side',
      price: s.price,
      touchCount: s.touches,
      strength: s.strength,
      sweptRecent: wasSweptRecently(candles, s.price, 'sell_side', 10),
      broken: isPoolBroken(candles, s.price, 'sell_side', atr),
    });
  }

  return pools;
}

function detectZones(
  candles: Candle[],
  atrSeries: Array<number | null>,
  fallbackAtr: number,
): StructureZone[] {
  const n = candles.length;
  const fvgZones: StructureZone[] = [];
  const obZones: StructureZone[] = [];
  const scanStart = Math.max(2, n - 180);

  // 1. Unmitigated 3-candle Fair Value Gaps (FVG).
  for (let i = scanStart; i < n - 1; i += 1) {
    const cPrev = candles[i - 1];
    const cNext = candles[i + 1];
    const localAtr = atrSeries[i] ?? fallbackAtr;
    if (localAtr <= 0) continue;
    const minGap = localAtr * 0.15;

    if (cNext.low > cPrev.high && cNext.low - cPrev.high >= minGap) {
      const bottom = cPrev.high;
      const top = cNext.low;
      let mitigated = false;
      for (let j = i + 2; j < n; j += 1) {
        if (candles[j].close < bottom) {
          mitigated = true;
          break;
        }
      }
      if (!mitigated) {
        fvgZones.push({
          id: `bfvg_${i}`,
          kind: 'bullish_fvg',
          top,
          bottom,
          startIndex: i,
          startTime: candles[i].time,
          strength: Math.min(7, 3 + Math.round(((top - bottom) / localAtr) * 2)),
        });
      }
    } else if (cPrev.low > cNext.high && cPrev.low - cNext.high >= minGap) {
      const top = cPrev.low;
      const bottom = cNext.high;
      let mitigated = false;
      for (let j = i + 2; j < n; j += 1) {
        if (candles[j].close > top) {
          mitigated = true;
          break;
        }
      }
      if (!mitigated) {
        fvgZones.push({
          id: `sfvg_${i}`,
          kind: 'bearish_fvg',
          top,
          bottom,
          startIndex: i,
          startTime: candles[i].time,
          strength: Math.min(7, 3 + Math.round(((top - bottom) / localAtr) * 2)),
        });
      }
    }
  }

  // 2. Unmitigated Demand / Supply impulse origins (>= 1.6 ATR move over 2-3 bars).
  for (let i = scanStart; i < n - 3; i += 1) {
    const base = candles[i];
    const localAtr = atrSeries[i] ?? fallbackAtr;
    if (localAtr <= 0) continue;

    const endClose = candles[i + 2].close;
    const endClose3 = candles[i + 3].close;
    const bullMove = Math.max(endClose - base.low, endClose3 - base.low);
    const bearMove = Math.max(base.high - endClose, base.high - endClose3);

    if (base.close <= base.open && bullMove >= localAtr * 1.6) {
      const bottom = base.low;
      const top = Math.max(base.open, base.close);
      if (top > bottom) {
        let mitigated = false;
        for (let j = i + 4; j < n; j += 1) {
          if (candles[j].close < bottom) {
            mitigated = true;
            break;
          }
        }
        if (!mitigated) {
          obZones.push({
            id: `dem_${i}`,
            kind: 'demand',
            top,
            bottom,
            startIndex: i,
            startTime: base.time,
            strength: Math.min(9, 5 + Math.round(bullMove / localAtr)),
          });
        }
      }
    } else if (base.close >= base.open && bearMove >= localAtr * 1.6) {
      const top = base.high;
      const bottom = Math.min(base.open, base.close);
      if (top > bottom) {
        let mitigated = false;
        for (let j = i + 4; j < n; j += 1) {
          if (candles[j].close > top) {
            mitigated = true;
            break;
          }
        }
        if (!mitigated) {
          obZones.push({
            id: `sup_${i}`,
            kind: 'supply',
            top,
            bottom,
            startIndex: i,
            startTime: base.time,
            strength: Math.min(9, 5 + Math.round(bearMove / localAtr)),
          });
        }
      }
    }
  }

  return [
    ...fvgZones.slice(-12),
    ...obZones.slice(-12),
  ];
}

function detectLatestBosLeg(
  majorHighs: RankedSwing[],
  majorLows: RankedSwing[],
  minorHighs: RankedSwing[],
  minorLows: RankedSwing[],
  latestClose: number | null,
): BosLeg | null {
  const highs = majorHighs.length >= 2 ? majorHighs : minorHighs;
  const lows = majorLows.length >= 2 ? majorLows : minorLows;
  if (highs.length === 0 || lows.length === 0) {
    return null;
  }

  const lastHigh = highs[highs.length - 1];
  const lastLow = lows[lows.length - 1];
  if (lastHigh.index === lastLow.index) {
    return null;
  }

  if (lastHigh.index > lastLow.index && lastHigh.price > lastLow.price) {
    const leg = lastHigh.price - lastLow.price;
    return {
      direction: 'bull',
      startPrice: lastLow.price,
      endPrice: lastHigh.price,
      startIndex: lastLow.index,
      endIndex: lastHigh.index,
      fib50: lastHigh.price - leg * 0.5,
      fib618: lastHigh.price - leg * 0.618,
    };
  }

  if (lastLow.index > lastHigh.index && lastHigh.price > lastLow.price) {
    const leg = lastHigh.price - lastLow.price;
    return {
      direction: 'bear',
      startPrice: lastHigh.price,
      endPrice: lastLow.price,
      startIndex: lastHigh.index,
      endIndex: lastLow.index,
      fib50: lastLow.price + leg * 0.5,
      fib618: lastLow.price + leg * 0.618,
    };
  }

  if (latestClose !== null && lastHigh.price > lastLow.price) {
    const leg = lastHigh.price - lastLow.price;
    const isBull = latestClose >= (lastHigh.price + lastLow.price) / 2;
    return {
      direction: isBull ? 'bull' : 'bear',
      startPrice: isBull ? lastLow.price : lastHigh.price,
      endPrice: isBull ? lastHigh.price : lastLow.price,
      startIndex: isBull ? lastLow.index : lastHigh.index,
      endIndex: isBull ? lastHigh.index : lastLow.index,
      fib50: isBull ? lastHigh.price - leg * 0.5 : lastLow.price + leg * 0.5,
      fib618: isBull ? lastHigh.price - leg * 0.618 : lastLow.price + leg * 0.618,
    };
  }

  return null;
}

function summarizeHtfStructure(htfCandles: Candle[]): HtfStructureSummary {
  if (htfCandles.length < 30) {
    return {
      ema50: null,
      ema200: null,
      lastClose: htfCandles[htfCandles.length - 1]?.close ?? null,
      structureBias: 'neutral',
      bias: 'neutral',
    };
  }

  const ema50 = latestEMAValue(htfCandles, 50);
  const ema200 = latestEMAValue(htfCandles, 200);
  const lastClose = htfCandles[htfCandles.length - 1].close;
  const swings = detectSwingPivots(htfCandles, 3, 3, 120);

  let structureBias: 'bull' | 'bear' | 'neutral' = 'neutral';
  if (swings.highs.length >= 2 && swings.lows.length >= 2) {
    const h1 = swings.highs[swings.highs.length - 2].price;
    const h2 = swings.highs[swings.highs.length - 1].price;
    const l1 = swings.lows[swings.lows.length - 2].price;
    const l2 = swings.lows[swings.lows.length - 1].price;
    if (h2 > h1 && l2 > l1) structureBias = 'bull';
    else if (h2 < h1 && l2 < l1) structureBias = 'bear';
  }

  let bias: 'bull' | 'bear' | 'neutral' = 'neutral';
  if (ema50 !== null && ema200 !== null) {
    if (ema50 > ema200 && lastClose >= ema50 && structureBias !== 'bear') {
      bias = 'bull';
    } else if (ema50 < ema200 && lastClose <= ema50 && structureBias !== 'bull') {
      bias = 'bear';
    } else if (structureBias !== 'neutral') {
      bias = structureBias;
    } else if (ema50 > ema200 && lastClose > ema200) {
      bias = 'bull';
    } else if (ema50 < ema200 && lastClose < ema200) {
      bias = 'bear';
    }
  } else if (ema50 !== null) {
    if (lastClose > ema50 && structureBias === 'bull') bias = 'bull';
    else if (lastClose < ema50 && structureBias === 'bear') bias = 'bear';
  }

  return { ema50, ema200, lastClose, structureBias, bias };
}

/**
 * Builds a memoizable full-chart structure map from loaded candles + HTF candles.
 * Expensive pivot, zone, and indicator series scans happen here once per dataset update,
 * allowing drag-time Entry/SL/TP re-scoring to execute in microseconds.
 */
export function buildMarketStructureMap(
  candles: Candle[],
  htfCandles: Candle[],
  timeframe: TimeframeId,
): MarketStructureMap {
  const atrSeries = computeATRSeries(candles, 14);
  const ema20 = computeEMASeries(candles, 20);
  const ema50Series = computeEMASeries(candles, 50);
  const bbwSeries = computeBollingerBandwidthSeries(candles, 20, 2);
  const avgVol20 = computeAvgVolumeSeries(candles, 20);

  const latestClose = candles[candles.length - 1]?.close ?? null;
  const atr14 = getLastPositive(atrSeries);
  const ema50 = getLastFinite(ema50Series);
  const ema200 = latestEMAValue(candles, 200);
  const vwapStats = computeSessionOrRollingVWAP(candles, timeframe);
  const volStats = computeVolumeSpikeRatio(candles, 20);
  const bb = computeBollingerStats(candles, 20, 2, 100);
  const pdhl = computePrevDayHighLow(candles);

  const fallbackAtr =
    atr14 ?? (latestClose !== null && latestClose > 0 ? latestClose * 0.008 : 1);

  const majorRaw = detectSwingPivots(candles, 5, 5, candles.length);
  const minorRaw = detectSwingPivots(candles, 2, 2, candles.length);

  const majorHighs = rankSwings(candles, majorRaw.highs, 'major', fallbackAtr);
  const majorLows = rankSwings(candles, majorRaw.lows, 'major', fallbackAtr);
  const minorHighs = rankSwings(candles, minorRaw.highs, 'minor', fallbackAtr);
  const minorLows = rankSwings(candles, minorRaw.lows, 'minor', fallbackAtr);

  const liquidityPools = buildLiquidityPools(
    candles,
    majorHighs,
    majorLows,
    minorHighs,
    minorLows,
    pdhl?.pdh ?? null,
    pdhl?.pdl ?? null,
    fallbackAtr,
  );

  const zones = detectZones(candles, atrSeries, fallbackAtr);
  const latestBosLeg = detectLatestBosLeg(majorHighs, majorLows, minorHighs, minorLows, latestClose);
  const htf = summarizeHtfStructure(htfCandles);

  return {
    candleCount: candles.length,
    latestClose,
    atr14,
    ema50,
    ema200,
    vwap: vwapStats?.vwap ?? null,
    vwapStdDev: vwapStats?.stdDev ?? null,
    volRatio: volStats?.volRatio ?? null,
    bb,
    pdh: pdhl?.pdh ?? null,
    pdl: pdhl?.pdl ?? null,
    majorHighs,
    majorLows,
    minorHighs,
    minorLows,
    liquidityPools,
    zones,
    latestBosLeg,
    htf,
    series: {
      atrSeries,
      ema20,
      ema50: ema50Series,
      bbwSeries,
      avgVol20,
    },
  };
}
