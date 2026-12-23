export type MarketType = 'linear' | 'spot';

export type TimeframeId = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export type BybitInterval = '1' | '5' | '15' | '60' | '240' | 'D';

export interface TimeframeOption {
  id: TimeframeId;
  label: string;
  bybitInterval: BybitInterval;
}

export interface Candle {
  /** Unix timestamp in seconds (required by lightweight-charts). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IndicatorPoint {
  time: number;
  value: number;
}

export interface IndicatorSettings {
  sma20: boolean;
  ema50: boolean;
  volume: boolean;
}

export interface TickerSnapshot {
  symbol: string;
  lastPrice: number;
  prevPrice24h: number;
  price24hPcnt: number;
}

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export type AppTabId = 'charts' | 'analytics';

export interface AppTabConfig {
  id: AppTabId;
  label: string;
}

export interface PeriodStats {
  maxHigh: number;
  minLow: number;
  totalVolume: number;
  candleCount: number;
}

export interface LegendSnapshot {
  candle: Candle | null;
  sma20: number | null;
  ema50: number | null;
}
