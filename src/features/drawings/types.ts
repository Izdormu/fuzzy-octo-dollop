export type DrawingToolId =
  | 'cursor'
  | 'trendline'
  | 'ray'
  | 'horizontal_line'
  | 'horizontal_ray'
  | 'vertical_line'
  | 'parallel_channel'
  | 'fibonacci'
  | 'rectangle'
  | 'text'
  | 'measure'
  | 'long_position'
  | 'short_position'
  | 'quick_order';

export type LineToolId =
  | 'trendline'
  | 'ray'
  | 'horizontal_line'
  | 'horizontal_ray'
  | 'vertical_line'
  | 'parallel_channel';

export type LineStyleType = 'solid' | 'dashed' | 'dotted';
export type FibLabelAlign = 'left' | 'center' | 'right';
export type OrderType = 'limit' | 'stop' | 'market';
export type PositionSide = 'long' | 'short';
export type RiskMode = 'percent' | 'usd';
export type MagnetMode = 'off' | 'weak' | 'strong';
export type PriceScaleModeId = 'normal' | 'log' | 'percent';

export interface DrawingPoint {
  /** Unix timestamp in seconds (supports extrapolated timestamps past last candle). */
  time: number;
  price: number;
}

export interface DrawingStyle {
  color: string;
  lineWidth: number;
  lineStyle: LineStyleType;
  fillColor?: string;
  fillOpacity?: number;
  monochrome?: boolean;
}

export interface FibLevelConfig {
  id: string;
  ratio: number;
  enabled: boolean;
  color: string;
}

export interface FibSettings {
  levels: FibLevelConfig[];
  monochrome: boolean;
  reversed: boolean;
  extendLeft: boolean;
  extendRight: boolean;
  fillOpacity: number;
  lineWidth: number;
  lineStyle: LineStyleType;
  showRatio: boolean;
  showPrice: boolean;
  labelAlign: FibLabelAlign;
}

export interface RiskConfig {
  depositUsdt: number;
  riskMode: RiskMode;
  riskValue: number;
  leverage: number;
  /** Per-side fee percentage (e.g. 0.055 for 0.055%). */
  feePercent: number;
}

interface DrawingBase {
  id: string;
  /** Optional owner scope formatted as `${marketType}:${symbol}` (e.g. `linear:BTCUSDT`). */
  marketKey?: string;
  locked: boolean;
  visible: boolean;
  style: DrawingStyle;
  createdAt: number;
}

export interface TrendlineDrawing extends DrawingBase {
  type: 'trendline';
  points: [DrawingPoint, DrawingPoint];
  extendLeft?: boolean;
  extendRight?: boolean;
}

export interface RayDrawing extends DrawingBase {
  type: 'ray';
  points: [DrawingPoint, DrawingPoint];
  extendLeft?: boolean;
  extendRight?: boolean;
}

export interface HorizontalLineDrawing extends DrawingBase {
  type: 'horizontal_line';
  point: DrawingPoint;
}

export interface HorizontalRayDrawing extends DrawingBase {
  type: 'horizontal_ray';
  point: DrawingPoint;
}

export interface VerticalLineDrawing extends DrawingBase {
  type: 'vertical_line';
  point: DrawingPoint;
}

export interface ParallelChannelDrawing extends DrawingBase {
  type: 'parallel_channel';
  /** [baseStart, baseEnd, offsetPoint] */
  points: [DrawingPoint, DrawingPoint, DrawingPoint];
}

export interface FibonacciDrawing extends DrawingBase {
  type: 'fibonacci';
  points: [DrawingPoint, DrawingPoint];
  fib: FibSettings;
}

export interface RectangleDrawing extends DrawingBase {
  type: 'rectangle';
  points: [DrawingPoint, DrawingPoint];
  label: string;
}

export interface TextDrawing extends DrawingBase {
  type: 'text';
  point: DrawingPoint;
  text: string;
  fontSize: number;
}

export interface MeasureDrawing extends DrawingBase {
  type: 'measure';
  points: [DrawingPoint, DrawingPoint];
}

export interface PositionDrawing extends DrawingBase {
  type: 'long_position' | 'short_position';
  side: PositionSide;
  startTime: number;
  endTime: number;
  entryPrice: number;
  slPrice: number;
  tpPrice: number;
  risk: RiskConfig;
  monochrome: boolean;
}

export interface GraphicalOrderDrawing extends DrawingBase {
  type: 'graphical_order';
  side: PositionSide;
  orderType: OrderType;
  entryPrice: number;
  slPrice: number | null;
  tpPrice: number | null;
  createdTime: number;
  risk: RiskConfig;
  monochrome: boolean;
}

export type DrawingObject =
  | TrendlineDrawing
  | RayDrawing
  | HorizontalLineDrawing
  | HorizontalRayDrawing
  | VerticalLineDrawing
  | ParallelChannelDrawing
  | FibonacciDrawing
  | RectangleDrawing
  | TextDrawing
  | MeasureDrawing
  | PositionDrawing
  | GraphicalOrderDrawing;

export interface PricePickRequest {
  field: 'entry' | 'sl' | 'tp';
  onPick: (price: number, time: number) => void;
}

export interface StoredMarketDrawingsRecord {
  marketKey: string;
  objects: DrawingObject[];
}

export const DEFAULT_RISK_CONFIG: RiskConfig = {
  depositUsdt: 10000,
  riskMode: 'percent',
  riskValue: 1,
  leverage: 5,
  feePercent: 0,
};

export const DEFAULT_DRAWING_COLORS = [
  '#141517',
  '#4b5563',
  '#6b7280',
  '#9ca3af',
  '#1f8a5b',
  '#b84a4a',
] as const;

export const FIB_GRAY_PALETTE = [
  '#1c1d1f',
  '#374151',
  '#4b5563',
  '#6b7280',
  '#9ca3af',
] as const;

const BASE_FIB_LEVELS: Array<{ ratio: number; enabled: boolean; color: string }> = [
  { ratio: 0, enabled: true, color: '#1c1d1f' },
  { ratio: 0.236, enabled: true, color: '#6b7280' },
  { ratio: 0.382, enabled: true, color: '#4b5563' },
  { ratio: 0.5, enabled: true, color: '#374151' },
  { ratio: 0.618, enabled: true, color: '#1c1d1f' },
  { ratio: 0.65, enabled: false, color: '#4b5563' },
  { ratio: 0.786, enabled: true, color: '#6b7280' },
  { ratio: 1, enabled: true, color: '#1c1d1f' },
  { ratio: 1.272, enabled: false, color: '#6b7280' },
  { ratio: 1.618, enabled: true, color: '#4b5563' },
  { ratio: 2.618, enabled: false, color: '#9ca3af' },
  { ratio: 3.618, enabled: false, color: '#9ca3af' },
  { ratio: 4.236, enabled: false, color: '#9ca3af' },
];

export function createDefaultFibSettings(): FibSettings {
  return {
    levels: BASE_FIB_LEVELS.map((lvl, index) => ({
      id: `fib-${index}-${String(lvl.ratio).replace('.', '_')}`,
      ratio: lvl.ratio,
      enabled: lvl.enabled,
      color: lvl.color,
    })),
    monochrome: true,
    reversed: false,
    extendLeft: false,
    extendRight: false,
    fillOpacity: 0.08,
    lineWidth: 1,
    lineStyle: 'solid',
    showRatio: true,
    showPrice: true,
    labelAlign: 'left',
  };
}

export function cloneFibSettings(fib: FibSettings): FibSettings {
  return {
    ...fib,
    levels: fib.levels.map((l) => ({ ...l })),
  };
}

export function createDrawingId(prefix = 'drw'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getLineDashArray(style: LineStyleType, width = 1): string | undefined {
  if (style === 'dashed') {
    return `${Math.max(5, width * 3)} ${Math.max(4, width * 2)}`;
  }
  if (style === 'dotted') {
    return `${Math.max(1.5, width)} ${Math.max(3, width * 2)}`;
  }
  return undefined;
}

export function isPositionOrOrder(
  obj: DrawingObject,
): obj is PositionDrawing | GraphicalOrderDrawing {
  return (
    obj.type === 'long_position' ||
    obj.type === 'short_position' ||
    obj.type === 'graphical_order'
  );
}
