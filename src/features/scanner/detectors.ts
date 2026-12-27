import type { FuturesPositioningMetrics } from '../../services/bybit';
import type { Candle, MarketType, TimeframeId } from '../../types/market';
import type { TranslationKey } from '../../i18n/translations';
import { formatPrice } from '../../utils/formatters';
import { detectSwingPivots } from './indicators';
import type { MarketStructureMap } from './structureModel';
import type {
  ConfluenceVerdict,
  DetectorGroup,
  DetectorResult,
  GroupSubScore,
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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function poolLabel(kind: string): string {
  if (kind === 'eqh') return 'EQH';
  if (kind === 'eql') return 'EQL';
  if (kind === 'pdh') return 'PDH';
  if (kind === 'pdl') return 'PDL';
  if (kind === 'major_high') return 'SwingH';
  if (kind === 'major_low') return 'SwingL';
  if (kind === 'supply') return 'Supply';
  if (kind === 'demand') return 'Demand';
  if (kind === 'bearish_fvg') return 'BearFVG';
  if (kind === 'bullish_fvg') return 'BullFVG';
  return kind.toUpperCase();
}

export interface DetectorContext {
  candles: Candle[];
  htfCandles: Candle[];
  htfTimeframe: TimeframeId;
  timeframe: TimeframeId;
  marketType: MarketType;
  futuresMetrics: FuturesPositioningMetrics | null;
  order: ScannerOrderInput;
  structureMap: MarketStructureMap;
  precision: number;
}

/**
 * 1. HTF Trend Bias (group: entry, maxScore: 14)
 */
export function analyzeHtfTrendBias({
  htfCandles,
  htfTimeframe,
  structureMap,
  order,
}: DetectorContext): { result: DetectorResult; htfBiasKey: TranslationKey } {
  const maxScore = 14;
  if (htfCandles.length < 30) {
    return {
      result: {
        id: 'htf_trend',
        group: 'entry',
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

  const { ema50, ema200, lastClose, structureBias } = structureMap.htf;
  const swings = detectSwingPivots(htfCandles, 3, 3, 120);
  let structLabel = 'Range';
  if (structureBias === 'bull') {
    structLabel = 'HH/HL';
  } else if (structureBias === 'bear') {
    structLabel = 'LH/LL';
  } else if (swings.highs.length >= 2 && swings.lows.length >= 2) {
    const h1 = swings.highs[swings.highs.length - 2].price;
    const h2 = swings.highs[swings.highs.length - 1].price;
    const l1 = swings.lows[swings.lows.length - 2].price;
    const l2 = swings.lows[swings.lows.length - 1].price;
    structLabel = h2 > h1 && l2 < l1 ? 'Exp' : 'Comp';
  }

  const closeVal = lastClose ?? htfCandles[htfCandles.length - 1].close;
  const diffPct = ema50 && ema50 > 0 ? ((closeVal - ema50) / ema50) * 100 : 0;
  const emaBullish = ema50 !== null && ema200 !== null && ema50 > ema200 && closeVal > ema50;
  const emaBearish = ema50 !== null && ema200 !== null && ema50 < ema200 && closeVal < ema50;

  const htfBias = structureMap.htf.bias;
  const htfBiasKey: TranslationKey =
    htfBias === 'bull'
      ? 'scanner.bias.bullish'
      : htfBias === 'bear'
        ? 'scanner.bias.bearish'
        : 'scanner.bias.neutral';

  const alignedDir = order.direction === 'long' ? 'bull' : 'bear';
  const counterDir = order.direction === 'long' ? 'bear' : 'bull';
  const redFlags: RedFlagItem[] = [];

  if (htfBias === alignedDir) {
    const strongAligned =
      (order.direction === 'long' ? emaBullish : emaBearish) && structureBias === alignedDir;
    return {
      result: {
        id: 'htf_trend',
        group: 'entry',
        labelKey: 'scanner.det.htf_trend.label',
        category: 'structure',
        status: 'pass',
        score: strongAligned ? maxScore : 11,
        maxScore,
        summaryKey: 'scanner.det.htf_trend.aligned',
        summaryParams: {
          tf: htfTimeframe,
          bias: htfBias === 'bull' ? 'Bull' : 'Bear',
          struct: structLabel,
          diff: fmtSigned(diffPct, 2),
        },
        redFlags,
      },
      htfBiasKey,
    };
  }

  const strongCounter =
    (order.direction === 'long' ? emaBearish : emaBullish) && structureBias === counterDir;
  if (strongCounter) {
    redFlags.push({
      id: 'flag_counter_htf',
      detectorId: 'htf_trend',
      critical: true,
      messageKey: 'scanner.flag.counterTrendHtf',
      messageParams: {
        tf: htfTimeframe,
        bias: htfBias === 'bull' ? 'Bullish' : 'Bearish',
      },
    });
    return {
      result: {
        id: 'htf_trend',
        group: 'entry',
        labelKey: 'scanner.det.htf_trend.label',
        category: 'structure',
        status: 'fail',
        score: 0,
        maxScore,
        summaryKey: 'scanner.det.htf_trend.counter',
        summaryParams: {
          tf: htfTimeframe,
          bias: htfBias === 'bull' ? 'Bull' : 'Bear',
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
        group: 'entry',
        labelKey: 'scanner.det.htf_trend.label',
        category: 'structure',
        status: 'warn',
        score: 3,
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
      group: 'entry',
      labelKey: 'scanner.det.htf_trend.label',
      category: 'structure',
      status: 'neutral',
      score: 7,
      maxScore,
      summaryKey: 'scanner.det.htf_trend.mixed',
      summaryParams: { tf: htfTimeframe, struct: structLabel },
      redFlags,
    },
    htfBiasKey,
  };
}

/**
 * 2. Liquidity Sweep / SFP (group: entry, maxScore: 10)
 * Evaluates entry-side sweep context; SL trap exposure is scored in sl_structure.
 */
export function analyzeLiquiditySweep({
  candles,
  structureMap,
  order,
  precision,
}: DetectorContext): DetectorResult {
  const maxScore = 10;
  if (candles.length < 30) {
    return {
      id: 'liquidity_sweep',
      group: 'entry',
      labelKey: 'scanner.det.liquidity_sweep.label',
      category: 'liquidity',
      status: 'neutral',
      score: 5,
      maxScore,
      summaryKey: 'scanner.det.liquidity_sweep.noData',
      redFlags: [],
    };
  }

  const isLong = order.direction === 'long';
  const targetSide = isLong ? 'sell_side' : 'buy_side';
  const sweptPools = structureMap.liquidityPools
    .filter((p) => p.side === targetSide && p.sweptRecent)
    .sort((a, b) => b.strength - a.strength);

  if (sweptPools.length > 0) {
    const best = sweptPools[0];
    return {
      id: 'liquidity_sweep',
      group: 'entry',
      labelKey: 'scanner.det.liquidity_sweep.label',
      category: 'liquidity',
      status: 'pass',
      score: maxScore,
      maxScore,
      summaryKey: 'scanner.det.liquidity_sweep.swept',
      summaryParams: { level: poolLabel(best.kind) },
      calloutKey: 'scanner.callout.swept',
      calloutParams: {
        kind: poolLabel(best.kind),
        price: formatPrice(best.price, precision),
      },
      calloutTone: 'positive',
      redFlags: [],
    };
  }

  const levelFallback = isLong ? 'PDL/SwingL' : 'PDH/SwingH';
  return {
    id: 'liquidity_sweep',
    group: 'entry',
    labelKey: 'scanner.det.liquidity_sweep.label',
    category: 'liquidity',
    status: 'neutral',
    score: 5,
    maxScore,
    summaryKey: 'scanner.det.liquidity_sweep.none',
    summaryParams: { level: levelFallback },
    redFlags: [],
  };
}

/**
 * 3. Volatility Squeeze & Overextension (group: entry, maxScore: 10)
 */
export function analyzeVolatilitySqueeze({
  candles,
  structureMap,
  order,
}: DetectorContext): DetectorResult {
  const maxScore = 10;
  const { atr14: atr, bb } = structureMap;
  if (candles.length < 30 || !atr || !bb) {
    return {
      id: 'volatility',
      group: 'entry',
      labelKey: 'scanner.det.volatility.label',
      category: 'volatility',
      status: 'neutral',
      score: 5,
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
  const maxExpansionAtr = Math.max(
    ((lastClose - ref3) * dirSign) / atr,
    ((lastClose - ref5) * dirSign) / atr,
  );
  const pullbackAtr = ((lastClose - order.entry) * dirSign) / atr;
  const redFlags: RedFlagItem[] = [];

  if (maxExpansionAtr > 2.0) {
    if (pullbackAtr >= 0.8) {
      return {
        id: 'volatility',
        group: 'entry',
        labelKey: 'scanner.det.volatility.label',
        category: 'volatility',
        status: 'warn',
        score: 5,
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
      group: 'entry',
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
      group: 'entry',
      labelKey: 'scanner.det.volatility.label',
      category: 'volatility',
      status: 'pass',
      score: maxScore,
      maxScore,
      summaryKey: 'scanner.det.volatility.squeeze',
      summaryParams: { pct: bb.bandwidthPercentile, move: fmt(Math.max(0, maxExpansionAtr), 2) },
      redFlags,
    };
  }

  if (bb.bandwidthPercentile <= 70 && maxExpansionAtr <= 1.5) {
    return {
      id: 'volatility',
      group: 'entry',
      labelKey: 'scanner.det.volatility.label',
      category: 'volatility',
      status: 'pass',
      score: 8,
      maxScore,
      summaryKey: 'scanner.det.volatility.normal',
      summaryParams: { pct: bb.bandwidthPercentile, move: fmt(Math.max(0, maxExpansionAtr), 2) },
      redFlags,
    };
  }

  return {
    id: 'volatility',
    group: 'entry',
    labelKey: 'scanner.det.volatility.label',
    category: 'volatility',
    status: 'neutral',
    score: 5,
    maxScore,
    summaryKey: 'scanner.det.volatility.elevated',
    summaryParams: { pct: bb.bandwidthPercentile, move: fmt(Math.max(0, maxExpansionAtr), 2) },
    redFlags,
  };
}

/**
 * 4. VWAP Deviation & Volume Spike (group: entry, maxScore: 10)
 */
export function analyzeVwapAndVolume({
  structureMap,
  order,
}: DetectorContext): DetectorResult {
  const maxScore = 10;
  const { vwap, volRatio, atr14: atr } = structureMap;

  if (vwap === null || volRatio === null || !atr) {
    return {
      id: 'vwap_volume',
      group: 'entry',
      labelKey: 'scanner.det.vwap_volume.label',
      category: 'volatility',
      status: 'neutral',
      score: 5,
      maxScore,
      summaryKey: 'scanner.det.vwap_volume.noData',
      redFlags: [],
    };
  }

  const isLong = order.direction === 'long';
  const signedDevAtr = (order.entry - vwap) / atr;
  const chasingDevAtr = isLong ? signedDevAtr : -signedDevAtr;
  const absDevAtr = Math.abs(signedDevAtr);
  const redFlags: RedFlagItem[] = [];

  if (chasingDevAtr > 1.3 && volRatio < 1.5) {
    redFlags.push({
      id: 'flag_weak_vwap_chase',
      detectorId: 'vwap_volume',
      critical: false,
      messageKey: 'scanner.flag.weakVwapChase',
      messageParams: { volRatio: fmt(volRatio, 2) },
    });
    return {
      id: 'vwap_volume',
      group: 'entry',
      labelKey: 'scanner.det.vwap_volume.label',
      category: 'volatility',
      status: 'warn',
      score: 2,
      maxScore,
      summaryKey: 'scanner.det.vwap_volume.weakChase',
      summaryParams: { dev: fmt(absDevAtr, 2), volRatio: fmt(volRatio, 2) },
      redFlags,
    };
  }

  if (chasingDevAtr < -0.5 && volRatio >= 1.8) {
    return {
      id: 'vwap_volume',
      group: 'entry',
      labelKey: 'scanner.det.vwap_volume.label',
      category: 'volatility',
      status: 'pass',
      score: maxScore,
      maxScore,
      summaryKey: 'scanner.det.vwap_volume.reversionSpike',
      summaryParams: { dev: fmtSigned(signedDevAtr, 2), volRatio: fmt(volRatio, 2) },
      redFlags,
    };
  }

  if (absDevAtr <= 0.8) {
    return {
      id: 'vwap_volume',
      group: 'entry',
      labelKey: 'scanner.det.vwap_volume.label',
      category: 'volatility',
      status: 'pass',
      score: volRatio >= 1.4 ? maxScore : 8,
      maxScore,
      summaryKey: 'scanner.det.vwap_volume.nearVwap',
      summaryParams: { dev: fmt(absDevAtr, 2), volRatio: fmt(volRatio, 2) },
      redFlags,
    };
  }

  return {
    id: 'vwap_volume',
    group: 'entry',
    labelKey: 'scanner.det.vwap_volume.label',
    category: 'volatility',
    status: 'neutral',
    score: 6,
    maxScore,
    summaryKey: 'scanner.det.vwap_volume.neutral',
    summaryParams: { dev: fmtSigned(signedDevAtr, 2), volRatio: fmt(volRatio, 2) },
    redFlags,
  };
}

/**
 * 5. Structure Shift + 0.5–0.618 Fib Retest (group: entry, maxScore: 10)
 */
export function analyzeStructureFibRetest({
  structureMap,
  order,
  precision,
}: DetectorContext): DetectorResult {
  const maxScore = 10;
  const leg = structureMap.latestBosLeg;
  if (!leg) {
    return {
      id: 'structure_fib',
      group: 'entry',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'neutral',
      score: 5,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.noData',
      redFlags: [],
    };
  }

  const legSide = leg.direction === 'bull' ? 'long' : 'short';
  if (legSide !== order.direction) {
    return {
      id: 'structure_fib',
      group: 'entry',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'warn',
      score: 2,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.oppositeBos',
      summaryParams: { dir: leg.direction === 'bull' ? 'Bull' : 'Bear' },
      redFlags: [],
    };
  }

  const span = Math.abs(leg.endPrice - leg.startPrice);
  if (span <= 0) {
    return {
      id: 'structure_fib',
      group: 'entry',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'neutral',
      score: 5,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.noData',
      redFlags: [],
    };
  }

  const retraceRatio =
    leg.direction === 'bull'
      ? (leg.endPrice - order.entry) / span
      : (order.entry - leg.endPrice) / span;

  // Check if entry sits inside an aligned unmitigated demand/supply or FVG zone.
  const alignedZone = structureMap.zones.find((z) => {
    const isAligned =
      order.direction === 'long'
        ? z.kind === 'demand' || z.kind === 'bullish_fvg'
        : z.kind === 'supply' || z.kind === 'bearish_fvg';
    return isAligned && order.entry >= z.bottom && order.entry <= z.top;
  });

  if (retraceRatio >= 0.45 && retraceRatio <= 0.68) {
    return {
      id: 'structure_fib',
      group: 'entry',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'pass',
      score: maxScore,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.goldenZone',
      summaryParams: { ratio: fmt(retraceRatio, 3) },
      calloutKey: alignedZone ? 'scanner.callout.zone' : undefined,
      calloutParams: alignedZone
        ? {
            kind: poolLabel(alignedZone.kind),
            low: formatPrice(alignedZone.bottom, precision),
            high: formatPrice(alignedZone.top, precision),
          }
        : undefined,
      calloutTone: alignedZone ? 'positive' : undefined,
      redFlags: [],
    };
  }

  if (retraceRatio >= 0.35 && retraceRatio <= 0.79) {
    return {
      id: 'structure_fib',
      group: 'entry',
      labelKey: 'scanner.det.structure_fib.label',
      category: 'structure',
      status: 'pass',
      score: alignedZone ? 9 : 7,
      maxScore,
      summaryKey: 'scanner.det.structure_fib.nearZone',
      summaryParams: { ratio: fmt(retraceRatio, 3) },
      calloutKey: alignedZone ? 'scanner.callout.zone' : undefined,
      calloutParams: alignedZone
        ? {
            kind: poolLabel(alignedZone.kind),
            low: formatPrice(alignedZone.bottom, precision),
            high: formatPrice(alignedZone.top, precision),
          }
        : undefined,
      calloutTone: alignedZone ? 'positive' : undefined,
      redFlags: [],
    };
  }

  return {
    id: 'structure_fib',
    group: 'entry',
    labelKey: 'scanner.det.structure_fib.label',
    category: 'structure',
    status: 'neutral',
    score: alignedZone ? 7 : 4,
    maxScore,
    summaryKey: 'scanner.det.structure_fib.outsideZone',
    summaryParams: { ratio: fmt(retraceRatio, 2) },
    calloutKey: alignedZone ? 'scanner.callout.zone' : undefined,
    calloutParams: alignedZone
      ? {
          kind: poolLabel(alignedZone.kind),
          low: formatPrice(alignedZone.bottom, precision),
          high: formatPrice(alignedZone.top, precision),
        }
      : undefined,
    calloutTone: alignedZone ? 'positive' : undefined,
    redFlags: [],
  };
}

/**
 * 6. Futures Crowding — Funding & Open Interest (group: entry, maxScore: 8, excluded on Spot)
 */
export function analyzeFuturesCrowding({
  marketType,
  futuresMetrics,
  order,
}: DetectorContext): DetectorResult {
  const maxScore = 8;
  if (marketType === 'spot') {
    return {
      id: 'futures_crowding',
      group: 'entry',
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
      group: 'entry',
      labelKey: 'scanner.det.futures_crowding.label',
      category: 'positioning',
      status: 'neutral',
      score: 4,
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

  if ((isLong && funding >= 0.03 && oiSurging) || (!isLong && funding <= -0.03 && oiSurging)) {
    redFlags.push({
      id: 'flag_crowded_futures',
      detectorId: 'futures_crowding',
      critical: true,
      messageKey: 'scanner.flag.crowdedFutures',
    });
    return {
      id: 'futures_crowding',
      group: 'entry',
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
      group: 'entry',
      labelKey: 'scanner.det.futures_crowding.label',
      category: 'positioning',
      status: 'warn',
      score: 3,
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

  const supportive = (isLong && funding <= 0.01) || (!isLong && funding >= -0.005);
  if (supportive && Math.abs(oi12) <= 6) {
    return {
      id: 'futures_crowding',
      group: 'entry',
      labelKey: 'scanner.det.futures_crowding.label',
      category: 'positioning',
      status: 'pass',
      score: maxScore,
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
    group: 'entry',
    labelKey: 'scanner.det.futures_crowding.label',
    category: 'positioning',
    status: 'neutral',
    score: 5,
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

/**
 * 7. SL Structure & Noise Model (group: sl, maxScore: 19)
 * Dynamically evaluates ATR sizing, structural protection shield, and liquidity trap exposure.
 */
export function analyzeSlStructure({
  structureMap,
  order,
  precision,
}: DetectorContext): DetectorResult {
  const maxScore = 19;
  const atr = structureMap.atr14;
  if (!atr) {
    return {
      id: 'sl_structure',
      group: 'sl',
      labelKey: 'scanner.det.sl_structure.label',
      category: 'risk',
      status: 'neutral',
      score: 9,
      maxScore,
      summaryKey: 'scanner.det.sl_structure.noData',
      redFlags: [],
    };
  }

  const redFlags: RedFlagItem[] = [];
  if (order.sl === null || order.sl <= 0) {
    return {
      id: 'sl_structure',
      group: 'sl',
      labelKey: 'scanner.det.sl_structure.label',
      category: 'risk',
      status: 'warn',
      score: 4,
      maxScore,
      summaryKey: 'scanner.det.sl_structure.missing',
      redFlags,
    };
  }

  const isLong = order.direction === 'long';
  const slInvalid = isLong ? order.sl >= order.entry : order.sl <= order.entry;
  if (slInvalid) {
    redFlags.push({
      id: 'flag_inverted_sl',
      detectorId: 'sl_structure',
      critical: true,
      messageKey: 'scanner.flag.invertedSlTp',
    });
    return {
      id: 'sl_structure',
      group: 'sl',
      labelKey: 'scanner.det.sl_structure.label',
      category: 'risk',
      status: 'fail',
      score: 0,
      maxScore,
      summaryKey: 'scanner.det.sl_structure.inverted',
      redFlags,
    };
  }

  const slDist = Math.abs(order.entry - order.sl);
  const slAtr = slDist / atr;

  // Continuous ATR sizing score (0..15 base).
  let baseScore: number;
  if (slAtr < 0.65) {
    baseScore = (slAtr / 0.65) * 6;
    redFlags.push({
      id: 'flag_tight_stop_atr',
      detectorId: 'sl_structure',
      critical: true,
      messageKey: 'scanner.flag.tightStopAtr',
    });
  } else if (slAtr < 0.8) {
    baseScore = 6 + ((slAtr - 0.65) / 0.15) * 5;
  } else if (slAtr <= 2.2) {
    baseScore = 13 + (1 - Math.abs(slAtr - 1.4) / 0.8) * 2;
  } else if (slAtr <= 3.5) {
    baseScore = 13 - ((slAtr - 2.2) / 1.3) * 4;
  } else {
    baseScore = clamp(9 - ((slAtr - 3.5) / 2.0) * 5, 3, 9);
  }

  // Structural Shield check: confirmed swing or aligned demand/supply zone strictly between entry & SL.
  const lowBound = Math.min(order.entry, order.sl);
  const highBound = Math.max(order.entry, order.sl);
  const shieldCandidates = isLong
    ? [...structureMap.majorLows, ...structureMap.minorLows].filter(
        (s) => s.price < order.entry && s.price > order.sl!,
      )
    : [...structureMap.majorHighs, ...structureMap.minorHighs].filter(
        (s) => s.price > order.entry && s.price < order.sl!,
      );
  shieldCandidates.sort((a, b) => b.strength - a.strength || b.index - a.index);
  const shieldSwing = shieldCandidates[0] ?? null;

  const shieldZone =
    !shieldSwing
      ? structureMap.zones.find((z) => {
          const ok = isLong ? z.kind === 'demand' : z.kind === 'supply';
          return ok && z.bottom >= lowBound && z.top <= highBound;
        }) ?? null
      : null;

  const hasShield = shieldSwing !== null || shieldZone !== null;
  const shieldPrice = shieldSwing
    ? shieldSwing.price
    : shieldZone
      ? isLong
        ? shieldZone.bottom
        : shieldZone.top
      : null;
  const shieldKind = shieldSwing
    ? shieldSwing.tier === 'major'
      ? isLong
        ? 'SwingL'
        : 'SwingH'
      : isLong
        ? 'MinorL'
        : 'MinorH'
    : shieldZone
      ? poolLabel(shieldZone.kind)
      : '';

  // Liquidity Trap check: SL sitting right on or just in front of an untouched liquidity pool.
  const slSide = isLong ? 'sell_side' : 'buy_side';
  let trapPool: { kind: string; price: number; distAtr: number } | null = null;
  for (const pool of structureMap.liquidityPools) {
    if (pool.side !== slSide || pool.broken || pool.sweptRecent) continue;
    const dist = isLong ? order.sl - pool.price : pool.price - order.sl;
    if (dist >= -0.08 * atr && dist <= 0.25 * atr) {
      const distAtr = Math.abs(dist) / atr;
      if (!trapPool || distAtr < trapPool.distAtr) {
        trapPool = { kind: pool.kind, price: pool.price, distAtr };
      }
    }
  }

  let finalScore = baseScore;
  let calloutKey: TranslationKey | undefined;
  let calloutParams: Record<string, string | number> | undefined;
  let calloutTone: DetectorResult['calloutTone'];

  if (hasShield && shieldPrice !== null) {
    finalScore += 4;
    calloutKey = 'scanner.callout.shield';
    calloutParams = { kind: shieldKind, price: formatPrice(shieldPrice, precision) };
    calloutTone = 'positive';
  }

  if (trapPool) {
    finalScore -= 6;
    const label = poolLabel(trapPool.kind);
    const formattedPrice = formatPrice(trapPool.price, precision);
    redFlags.push({
      id: 'flag_sl_liquidity_trap',
      detectorId: 'sl_structure',
      critical: trapPool.distAtr <= 0.12,
      messageKey: 'scanner.flag.slLiquidityTrap',
      messageParams: { kind: label, price: formattedPrice },
    });
    calloutKey = 'scanner.callout.trap';
    calloutParams = { kind: label, price: formattedPrice };
    calloutTone = 'danger';
  }

  const score = Math.round(clamp(finalScore, 0, maxScore));
  const status: DetectorResult['status'] =
    redFlags.some((f) => f.critical) || score < 6
      ? 'fail'
      : trapPool || slAtr > 3.5 || slAtr < 0.8
        ? 'warn'
        : hasShield || score >= 14
          ? 'pass'
          : 'neutral';

  const summaryKey: TranslationKey = trapPool
    ? 'scanner.det.sl_structure.trap'
    : slAtr < 0.65
      ? 'scanner.det.sl_structure.tight'
      : slAtr > 3.5
        ? 'scanner.det.sl_structure.wide'
        : hasShield
          ? 'scanner.det.sl_structure.shielded'
          : 'scanner.det.sl_structure.ok';

  return {
    id: 'sl_structure',
    group: 'sl',
    labelKey: 'scanner.det.sl_structure.label',
    category: 'risk',
    status,
    score,
    maxScore,
    summaryKey,
    summaryParams: {
      slAtr: fmt(slAtr, 2),
      price: trapPool
        ? formatPrice(trapPool.price, precision)
        : shieldPrice !== null
          ? formatPrice(shieldPrice, precision)
          : '',
    },
    calloutKey,
    calloutParams,
    calloutTone,
    redFlags,
  };
}

/**
 * 8. TP Target & Obstacles Model (group: tp, maxScore: 19)
 * Dynamically scores R:R, path-of-least-resistance barriers, liquidity target alignment, and reachability.
 */
export function analyzeTpObstacles({
  timeframe,
  structureMap,
  order,
  precision,
}: DetectorContext): DetectorResult {
  const maxScore = 19;
  const atr = structureMap.atr14;
  if (!atr) {
    return {
      id: 'tp_obstacles',
      group: 'tp',
      labelKey: 'scanner.det.tp_obstacles.label',
      category: 'risk',
      status: 'neutral',
      score: 9,
      maxScore,
      summaryKey: 'scanner.det.tp_obstacles.noData',
      redFlags: [],
    };
  }

  const redFlags: RedFlagItem[] = [];
  if (order.tp === null || order.tp <= 0) {
    return {
      id: 'tp_obstacles',
      group: 'tp',
      labelKey: 'scanner.det.tp_obstacles.label',
      category: 'risk',
      status: 'warn',
      score: 4,
      maxScore,
      summaryKey: 'scanner.det.tp_obstacles.missing',
      redFlags,
    };
  }

  const isLong = order.direction === 'long';
  const tpInvalid = isLong ? order.tp <= order.entry : order.tp >= order.entry;
  if (tpInvalid) {
    redFlags.push({
      id: 'flag_inverted_tp',
      detectorId: 'tp_obstacles',
      critical: true,
      messageKey: 'scanner.flag.invertedSlTp',
    });
    return {
      id: 'tp_obstacles',
      group: 'tp',
      labelKey: 'scanner.det.tp_obstacles.label',
      category: 'risk',
      status: 'fail',
      score: 0,
      maxScore,
      summaryKey: 'scanner.det.tp_obstacles.inverted',
      redFlags,
    };
  }

  const tpDist = Math.abs(order.tp - order.entry);
  const tpAtr = tpDist / atr;
  const validSl =
    order.sl !== null &&
    order.sl > 0 &&
    (isLong ? order.sl < order.entry : order.sl > order.entry);
  const slDist = validSl ? Math.abs(order.entry - order.sl!) : 0;
  const rr = validSl && slDist > 0 ? tpDist / slDist : null;

  // Continuous R:R score (0..13 base).
  let baseScore = 7;
  if (rr !== null) {
    if (rr < 1.0) {
      baseScore = clamp(rr * 2, 0, 2);
      redFlags.push({
        id: 'flag_low_rr',
        detectorId: 'tp_obstacles',
        critical: true,
        messageKey: 'scanner.flag.lowRr',
      });
    } else if (rr < 1.5) {
      baseScore = 2 + ((rr - 1.0) / 0.5) * 3;
      redFlags.push({
        id: 'flag_low_rr',
        detectorId: 'tp_obstacles',
        critical: true,
        messageKey: 'scanner.flag.lowRr',
      });
    } else if (rr < 2.0) {
      baseScore = 5 + ((rr - 1.5) / 0.5) * 4;
    } else if (rr <= 4.0) {
      baseScore = 9 + ((rr - 2.0) / 2.0) * 4;
    } else {
      baseScore = 12;
    }
  }

  // Reachability penalty on intraday TFs if target is very far without HTF alignment.
  const isIntraday =
    timeframe === '1m' || timeframe === '5m' || timeframe === '15m' || timeframe === '1h';
  const htfAligned =
    (isLong && structureMap.htf.bias === 'bull') ||
    (!isLong && structureMap.htf.bias === 'bear');
  const overambitious = isIntraday && tpAtr > 6.0 && !htfAligned;
  if (overambitious) {
    baseScore -= 3;
  }

  // Path-of-least-resistance scan between entry and TP.
  const opposingSide = isLong ? 'buy_side' : 'sell_side';
  const barriers: Array<{ kind: string; price: number; distFromEntry: number; strength: number }> = [];

  for (const pool of structureMap.liquidityPools) {
    if (pool.side !== opposingSide || pool.broken) continue;
    const distFromEntry = isLong ? pool.price - order.entry : order.entry - pool.price;
    const distBeforeTp = tpDist - distFromEntry;
    if (distFromEntry > atr * 0.2 && distBeforeTp > atr * 0.25) {
      barriers.push({
        kind: pool.kind,
        price: pool.price,
        distFromEntry,
        strength: pool.strength,
      });
    }
  }

  for (const z of structureMap.zones) {
    const isOpposingZone = isLong
      ? z.kind === 'supply' || z.kind === 'bearish_fvg'
      : z.kind === 'demand' || z.kind === 'bullish_fvg';
    if (!isOpposingZone) continue;
    const edgePrice = isLong ? z.bottom : z.top;
    const distFromEntry = isLong ? edgePrice - order.entry : order.entry - edgePrice;
    const distBeforeTp = tpDist - distFromEntry;
    if (distFromEntry > atr * 0.2 && distBeforeTp > atr * 0.25) {
      // Avoid duplicating a barrier close to an already recorded level.
      if (!barriers.some((b) => Math.abs(b.price - edgePrice) <= atr * 0.2)) {
        barriers.push({
          kind: z.kind,
          price: edgePrice,
          distFromEntry,
          strength: z.strength,
        });
      }
    }
  }

  barriers.sort((a, b) => a.distFromEntry - b.distFromEntry);
  const firstBarrier = barriers[0] ?? null;
  const barrierBeforeOneR =
    firstBarrier !== null && validSl && slDist > 0 && firstBarrier.distFromEntry < slDist;

  // Logical liquidity target alignment: TP sits cleanly just before or at a major pool.
  const targetPool = structureMap.liquidityPools
    .filter((p) => p.side === opposingSide && !p.broken)
    .find((p) => {
      const diff = isLong ? p.price - order.tp! : order.tp! - p.price;
      return diff >= -0.15 * atr && diff <= 0.35 * atr;
    }) ?? null;

  let finalScore = baseScore;
  let calloutKey: TranslationKey | undefined;
  let calloutParams: Record<string, string | number> | undefined;
  let calloutTone: DetectorResult['calloutTone'];

  if (barriers.length > 0 && firstBarrier) {
    const penalty = barrierBeforeOneR ? 5 : Math.min(8, barriers.length * 3);
    finalScore -= penalty;
    const label = poolLabel(firstBarrier.kind);
    const formattedPrice = formatPrice(firstBarrier.price, precision);
    redFlags.push({
      id: 'flag_tp_obstacle',
      detectorId: 'tp_obstacles',
      critical: barrierBeforeOneR,
      messageKey: 'scanner.flag.tpObstacle',
      messageParams: { kind: label, price: formattedPrice },
    });
    calloutKey = 'scanner.callout.barrier';
    calloutParams = {
      kind: label,
      price: formattedPrice,
      count: barriers.length,
    };
    calloutTone = barrierBeforeOneR ? 'danger' : 'warn';
  } else if (targetPool) {
    finalScore += 4;
    calloutKey = 'scanner.callout.target';
    calloutParams = {
      kind: poolLabel(targetPool.kind),
      price: formatPrice(targetPool.price, precision),
    };
    calloutTone = 'positive';
  } else {
    // Clean runway bonus when no major barriers sit between entry and TP.
    finalScore += 2;
  }

  const score = Math.round(clamp(finalScore, 0, maxScore));
  const rrText = rr !== null ? fmt(rr, 2) : '—';
  const status: DetectorResult['status'] =
    redFlags.some((f) => f.critical) || score < 6
      ? 'fail'
      : barriers.length > 0 || overambitious || (rr !== null && rr < 1.8)
        ? 'warn'
        : targetPool || score >= 14
          ? 'pass'
          : 'neutral';

  const summaryKey: TranslationKey =
    barriers.length > 0 && firstBarrier
      ? 'scanner.det.tp_obstacles.blocked'
      : overambitious
        ? 'scanner.det.tp_obstacles.far'
        : targetPool
          ? 'scanner.det.tp_obstacles.targeted'
          : 'scanner.det.tp_obstacles.clean';

  return {
    id: 'tp_obstacles',
    group: 'tp',
    labelKey: 'scanner.det.tp_obstacles.label',
    category: 'risk',
    status,
    score,
    maxScore,
    summaryKey,
    summaryParams: {
      rr: rrText,
      tpAtr: fmt(tpAtr, 1),
      count: barriers.length,
      price: firstBarrier
        ? formatPrice(firstBarrier.price, precision)
        : targetPool
          ? formatPrice(targetPool.price, precision)
          : '',
    },
    calloutKey,
    calloutParams,
    calloutTone,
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
      analyzeFuturesCrowding(ctx),
      analyzeSlStructure(ctx),
      analyzeTpObstacles(ctx),
    ],
  };
}

function computeGroupSubScore(
  detectors: DetectorResult[],
  group: DetectorGroup,
  settings: ScannerSettings,
): GroupSubScore {
  let earned = 0;
  let max = 0;
  for (const d of detectors) {
    if (d.group !== group || !settings.enabledDetectors[d.id] || d.status === 'na') {
      continue;
    }
    earned += d.score;
    max += d.maxScore;
  }
  return {
    score: max > 0 ? Math.round((earned / max) * 100) : 0,
    earned,
    max,
  };
}

export function computeConfluenceScore(
  detectors: DetectorResult[],
  settings: ScannerSettings,
): {
  score: number;
  subScores: {
    entry: GroupSubScore;
    sl: GroupSubScore;
    tp: GroupSubScore;
  };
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

  const subScores = {
    entry: computeGroupSubScore(detectors, 'entry', settings),
    sl: computeGroupSubScore(detectors, 'sl', settings),
    tp: computeGroupSubScore(detectors, 'tp', settings),
  };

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

  return { score, subScores, verdict, verdictKey, redFlags };
}
