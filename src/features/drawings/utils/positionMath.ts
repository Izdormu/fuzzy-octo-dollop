import type { PositionSide, RiskConfig } from '../types';

export interface PositionMetricsInput {
  side: PositionSide;
  entryPrice: number;
  slPrice: number | null;
  tpPrice: number | null;
  risk: RiskConfig;
}

export interface PositionMetrics {
  slDistanceUsd: number | null;
  slDistancePct: number | null;
  tpDistanceUsd: number | null;
  tpDistancePct: number | null;
  riskReward: number | null;
  riskUsd: number;
  positionQty: number | null;
  positionNotional: number | null;
  estimatedMargin: number | null;
  estimatedFeeUsd: number | null;
  netLossUsd: number | null;
  netProfitUsd: number | null;
  slInvalid: boolean;
  tpInvalid: boolean;
}

export function calculatePositionMetrics({
  side,
  entryPrice,
  slPrice,
  tpPrice,
  risk,
}: PositionMetricsInput): PositionMetrics {
  const safeDeposit = Number.isFinite(risk.depositUsdt) && risk.depositUsdt > 0 ? risk.depositUsdt : 0;
  const safeRiskValue = Number.isFinite(risk.riskValue) && risk.riskValue > 0 ? risk.riskValue : 0;
  const safeLeverage = Number.isFinite(risk.leverage) && risk.leverage >= 1 ? risk.leverage : 1;
  const safeFeeRate = Number.isFinite(risk.feePercent) && risk.feePercent >= 0 ? risk.feePercent / 100 : 0;

  const riskUsd =
    risk.riskMode === 'percent' ? (safeDeposit * safeRiskValue) / 100 : safeRiskValue;

  const hasValidEntry = Number.isFinite(entryPrice) && entryPrice > 0;
  const hasSl = slPrice !== null && Number.isFinite(slPrice) && slPrice > 0;
  const hasTp = tpPrice !== null && Number.isFinite(tpPrice) && tpPrice > 0;

  const slInvalid =
    hasValidEntry && hasSl && (side === 'long' ? slPrice >= entryPrice : slPrice <= entryPrice);
  const tpInvalid =
    hasValidEntry && hasTp && (side === 'long' ? tpPrice <= entryPrice : tpPrice >= entryPrice);

  let slDistanceUsd: number | null = null;
  let slDistancePct: number | null = null;
  if (hasValidEntry && hasSl) {
    slDistanceUsd = side === 'long' ? slPrice - entryPrice : entryPrice - slPrice;
    slDistancePct = (slDistanceUsd / entryPrice) * 100;
  }

  let tpDistanceUsd: number | null = null;
  let tpDistancePct: number | null = null;
  if (hasValidEntry && hasTp) {
    tpDistanceUsd = side === 'long' ? tpPrice - entryPrice : entryPrice - tpPrice;
    tpDistancePct = (tpDistanceUsd / entryPrice) * 100;
  }

  const absSlDist = slDistanceUsd !== null ? Math.abs(slDistanceUsd) : null;
  const absTpDist = tpDistanceUsd !== null ? Math.abs(tpDistanceUsd) : null;

  let riskReward: number | null = null;
  if (
    absSlDist !== null &&
    absSlDist > 0 &&
    absTpDist !== null &&
    absTpDist > 0 &&
    !slInvalid &&
    !tpInvalid
  ) {
    riskReward = absTpDist / absSlDist;
  }

  let positionQty: number | null = null;
  let positionNotional: number | null = null;
  let estimatedMargin: number | null = null;
  let estimatedFeeUsd: number | null = null;
  let netLossUsd: number | null = null;
  let netProfitUsd: number | null = null;

  if (hasValidEntry && absSlDist !== null && absSlDist > 0 && !slInvalid && riskUsd > 0) {
    // Round-trip taker/maker fee estimate (entry + exit) on position notional.
    const feePerUnit = entryPrice * safeFeeRate * 2;
    positionQty = riskUsd / absSlDist;
    positionNotional = positionQty * entryPrice;
    estimatedMargin = positionNotional / safeLeverage;
    estimatedFeeUsd = positionQty * feePerUnit;
    netLossUsd = positionQty * absSlDist + estimatedFeeUsd;

    if (absTpDist !== null && tpPrice !== null && !tpInvalid) {
      const exitFee = positionQty * tpPrice * safeFeeRate;
      const entryFee = positionQty * entryPrice * safeFeeRate;
      netProfitUsd = positionQty * absTpDist - (entryFee + exitFee);
    }
  }

  return {
    slDistanceUsd,
    slDistancePct,
    tpDistanceUsd,
    tpDistancePct,
    riskReward,
    riskUsd,
    positionQty,
    positionNotional,
    estimatedMargin,
    estimatedFeeUsd,
    netLossUsd,
    netProfitUsd,
    slInvalid,
    tpInvalid,
  };
}

export function extractBaseAsset(symbol: string): string {
  const upper = symbol.toUpperCase();
  const quotes = ['USDT', 'USDC', 'BUSD', 'USD', 'BTC', 'ETH'];
  for (const q of quotes) {
    if (upper.length > q.length && upper.endsWith(q)) {
      return upper.slice(0, -q.length);
    }
  }
  return upper;
}

export function formatQty(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) {
    return '—';
  }
  if (qty >= 1000) {
    return qty.toLocaleString('en-US', { maximumFractionDigits: 1 });
  }
  if (qty >= 10) {
    return qty.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  if (qty >= 1) {
    return qty.toLocaleString('en-US', { maximumFractionDigits: 3 });
  }
  return qty.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

export function formatUsd(amount: number, showSign = false): string {
  if (!Number.isFinite(amount)) {
    return '—';
  }
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: abs >= 100 ? 0 : 2,
    maximumFractionDigits: abs >= 100 ? 2 : 2,
  });
  if (showSign) {
    return `${amount < 0 ? '-' : '+'}$${formatted}`;
  }
  return `$${formatted}`;
}

export function formatDuration(totalSeconds: number): string {
  const abs = Math.abs(Math.round(totalSeconds));
  if (abs < 60) {
    return `${abs}s`;
  }
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const minutes = Math.floor((abs % 3600) / 60);

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}
