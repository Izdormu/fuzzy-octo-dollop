import type { TranslationKey } from '../../i18n/translations';
import type { MarketType, TimeframeId } from '../../types/market';
import type { OrderType, PositionSide, RiskConfig } from '../drawings/types';

export type DetectorId =
  | 'htf_trend'
  | 'liquidity_sweep'
  | 'volatility'
  | 'vwap_volume'
  | 'structure_fib'
  | 'sl_structure'
  | 'tp_obstacles'
  | 'futures_crowding';

export type DetectorGroup = 'entry' | 'sl' | 'tp';

export type DetectorCategory =
  | 'structure'
  | 'liquidity'
  | 'volatility'
  | 'risk'
  | 'positioning';

export type DetectorStatus = 'pass' | 'neutral' | 'warn' | 'fail' | 'na';

export type ConfluenceVerdict = 'strong' | 'neutral' | 'high_risk';

export const ALL_DETECTOR_IDS: readonly DetectorId[] = [
  'htf_trend',
  'liquidity_sweep',
  'volatility',
  'vwap_volume',
  'structure_fib',
  'futures_crowding',
  'sl_structure',
  'tp_obstacles',
] as const;

export interface ScannerOrderInput {
  id: string;
  sourceType: 'position' | 'order';
  orderType?: OrderType;
  direction: PositionSide;
  entry: number;
  sl: number | null;
  tp: number | null;
  risk: RiskConfig;
}

export interface RedFlagItem {
  id: string;
  detectorId: DetectorId;
  critical: boolean;
  messageKey: TranslationKey;
  messageParams?: Record<string, string | number>;
}

export interface DetectorResult {
  id: DetectorId;
  group: DetectorGroup;
  labelKey: TranslationKey;
  category: DetectorCategory;
  status: DetectorStatus;
  score: number;
  maxScore: number;
  summaryKey: TranslationKey;
  summaryParams?: Record<string, string | number>;
  calloutKey?: TranslationKey;
  calloutParams?: Record<string, string | number>;
  calloutTone?: 'positive' | 'warn' | 'danger' | 'neutral';
  redFlags: RedFlagItem[];
}

export interface GroupSubScore {
  /** Normalized 0..100 score for the group (based on enabled, non-NA detectors). */
  score: number;
  earned: number;
  max: number;
}

export interface MiniBacktestStats {
  matchedSetups: number;
  tpBeforeSlPct: number;
  expectancyR: number;
  lookaheadBars: number;
  rrUsed: number;
  patternKey: TranslationKey;
  isSmallSample: boolean;
}

export interface ScannerSettings {
  enabledDetectors: Record<DetectorId, boolean>;
  lookaheadBars: number;
}

export interface OrderScannerReport {
  orderId: string;
  marketType: MarketType;
  symbol: string;
  timeframe: TimeframeId;
  direction: PositionSide;
  sourceType: 'position' | 'order';
  orderType?: OrderType;
  entry: number;
  sl: number | null;
  tp: number | null;
  score: number;
  subScores: {
    entry: GroupSubScore;
    sl: GroupSubScore;
    tp: GroupSubScore;
  };
  verdict: ConfluenceVerdict;
  verdictKey: TranslationKey;
  htfTimeframe: TimeframeId;
  htfBiasKey: TranslationKey;
  detectors: DetectorResult[];
  redFlags: RedFlagItem[];
  backtest: MiniBacktestStats;
}

export function createDefaultScannerSettings(): ScannerSettings {
  return {
    enabledDetectors: {
      htf_trend: true,
      liquidity_sweep: true,
      volatility: true,
      vwap_volume: true,
      structure_fib: true,
      futures_crowding: true,
      sl_structure: true,
      tp_obstacles: true,
    },
    lookaheadBars: 40,
  };
}
