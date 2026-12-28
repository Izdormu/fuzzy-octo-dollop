import { describe, expect, it } from 'vitest';
import type { RiskConfig } from '../../types';
import { calculatePositionMetrics, extractBaseAsset, formatQty, formatUsd } from '../positionMath';

const baseRisk: RiskConfig = {
  depositUsdt: 10000,
  riskMode: 'percent',
  riskValue: 1,
  leverage: 10,
  feePercent: 0,
};

describe('calculatePositionMetrics', () => {
  it('computes Long position sizing, margin, and R:R from risk percent', () => {
    const m = calculatePositionMetrics({
      side: 'long',
      entryPrice: 50000,
      slPrice: 49000,
      tpPrice: 52000,
      risk: baseRisk,
    });

    expect(m.slInvalid).toBe(false);
    expect(m.tpInvalid).toBe(false);
    expect(m.riskUsd).toBe(100);
    expect(m.slDistanceUsd).toBe(-1000);
    expect(m.slDistancePct).toBeCloseTo(-2, 6);
    expect(m.tpDistanceUsd).toBe(2000);
    expect(m.tpDistancePct).toBeCloseTo(4, 6);
    expect(m.riskReward).toBeCloseTo(2, 6);
    expect(m.positionQty).toBeCloseTo(0.1, 6);
    expect(m.positionNotional).toBeCloseTo(5000, 6);
    expect(m.estimatedMargin).toBeCloseTo(500, 6);
    expect(m.estimatedFeeUsd).toBe(0);
    expect(m.netLossUsd).toBeCloseTo(100, 6);
    expect(m.netProfitUsd).toBeCloseTo(200, 6);
  });

  it('computes Short position sizing, margin, and R:R from fixed USD risk', () => {
    const m = calculatePositionMetrics({
      side: 'short',
      entryPrice: 50000,
      slPrice: 51000,
      tpPrice: 47000,
      risk: {
        depositUsdt: 10000,
        riskMode: 'usd',
        riskValue: 150,
        leverage: 5,
        feePercent: 0,
      },
    });

    expect(m.slInvalid).toBe(false);
    expect(m.tpInvalid).toBe(false);
    expect(m.riskUsd).toBe(150);
    expect(m.slDistanceUsd).toBe(-1000);
    expect(m.slDistancePct).toBeCloseTo(-2, 6);
    expect(m.tpDistanceUsd).toBe(3000);
    expect(m.tpDistancePct).toBeCloseTo(6, 6);
    expect(m.riskReward).toBeCloseTo(3, 6);
    expect(m.positionQty).toBeCloseTo(0.15, 6);
    expect(m.positionNotional).toBeCloseTo(7500, 6);
    expect(m.estimatedMargin).toBeCloseTo(1500, 6);
    expect(m.netLossUsd).toBeCloseTo(150, 6);
    expect(m.netProfitUsd).toBeCloseTo(450, 6);
  });

  it('flags inverted SL and TP levels for Long and Short positions', () => {
    const badLongSl = calculatePositionMetrics({
      side: 'long',
      entryPrice: 50000,
      slPrice: 50500,
      tpPrice: 52000,
      risk: baseRisk,
    });
    expect(badLongSl.slInvalid).toBe(true);
    expect(badLongSl.tpInvalid).toBe(false);
    expect(badLongSl.riskReward).toBeNull();
    expect(badLongSl.positionQty).toBeNull();

    const badLongTp = calculatePositionMetrics({
      side: 'long',
      entryPrice: 50000,
      slPrice: 49000,
      tpPrice: 49500,
      risk: baseRisk,
    });
    expect(badLongTp.slInvalid).toBe(false);
    expect(badLongTp.tpInvalid).toBe(true);
    expect(badLongTp.riskReward).toBeNull();

    const badShortSl = calculatePositionMetrics({
      side: 'short',
      entryPrice: 50000,
      slPrice: 49500,
      tpPrice: 48000,
      risk: baseRisk,
    });
    expect(badShortSl.slInvalid).toBe(true);
    expect(badShortSl.tpInvalid).toBe(false);
    expect(badShortSl.riskReward).toBeNull();

    const badShortTp = calculatePositionMetrics({
      side: 'short',
      entryPrice: 50000,
      slPrice: 51000,
      tpPrice: 50500,
      risk: baseRisk,
    });
    expect(badShortTp.slInvalid).toBe(false);
    expect(badShortTp.tpInvalid).toBe(true);
    expect(badShortTp.riskReward).toBeNull();
  });

  it('applies round-trip entry/exit fees to estimated loss and profit', () => {
    const noFee = calculatePositionMetrics({
      side: 'long',
      entryPrice: 50000,
      slPrice: 49000,
      tpPrice: 52000,
      risk: { ...baseRisk, feePercent: 0 },
    });
    const withFee = calculatePositionMetrics({
      side: 'long',
      entryPrice: 50000,
      slPrice: 49000,
      tpPrice: 52000,
      risk: { ...baseRisk, feePercent: 0.05 },
    });

    const expectedRoundTripAtEntry = 0.1 * 50000 * 0.0005 * 2;
    const expectedTpFees = 0.1 * (50000 + 52000) * 0.0005;

    expect(withFee.estimatedFeeUsd).toBeCloseTo(expectedRoundTripAtEntry, 6);
    expect(withFee.estimatedFeeUsd!).toBeGreaterThan(0);
    expect(withFee.netLossUsd!).toBeCloseTo(noFee.netLossUsd! + withFee.estimatedFeeUsd!, 6);
    expect(withFee.netProfitUsd!).toBeCloseTo(noFee.netProfitUsd! - expectedTpFees, 6);
  });
});

describe('positionMath formatting helpers', () => {
  it('extracts base asset tickers from common quote currencies', () => {
    expect(extractBaseAsset('BTCUSDT')).toBe('BTC');
    expect(extractBaseAsset('ethusdc')).toBe('ETH');
    expect(extractBaseAsset('SOLUSD')).toBe('SOL');
  });

  it('formats quantities and signed USD amounts cleanly', () => {
    expect(formatQty(0)).toBe('—');
    expect(formatQty(0.1234)).toBe('0.1234');
    expect(formatUsd(123.45, true)).toBe('+$123.45');
    expect(formatUsd(-50, true)).toBe('-$50.00');
  });
});
