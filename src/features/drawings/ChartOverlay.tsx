import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import { X } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import type { TranslationKey } from '../../i18n/translations';
import type { Candle } from '../../types/market';
import { formatPrice } from '../../utils/formatters';
import type { OrderScannerReport } from '../scanner/types';
import {
  FIB_GRAY_PALETTE,
  cloneFibSettings,
  createDrawingId,
  getLineDashArray,
  type DrawingObject,
  type DrawingPoint,
  type DrawingToolId,
  type FibSettings,
  type MagnetMode,
  type ParallelChannelDrawing,
  type PositionDrawing,
  type PricePickRequest,
  type RiskConfig,
} from './types';
import {
  clipRaySegmentToBounds,
  constrainAngle45,
  coordinateToPoint,
  countBarsBetween,
  extendRayToBounds,
  formatShortTimestamp,
  getVisiblePriceRange,
  inferBarIntervalSeconds,
  pointToCoordinate,
  priceToCoordinate,
  timeToCoordinate,
  type ChartCoordApi,
  type ScreenPoint,
} from './utils/geometry';
import {
  calculatePositionMetrics,
  extractBaseAsset,
  formatDuration,
  formatQty,
  formatUsd,
} from './utils/positionMath';

export interface ChartOverlayBridge {
  chart: IChartApi | null;
  series: ISeriesApi<'Candlestick'> | null;
  candles: Candle[];
  plotWidth: number;
  plotHeight: number;
  rightAxisWidth: number;
  bottomAxisHeight: number;
  viewportTick: number;
}

interface ChartOverlayProps {
  bridge: ChartOverlayBridge;
  marketKey?: string;
  symbol: string;
  precision: number;
  drawings: DrawingObject[];
  activeTool: DrawingToolId;
  selectedId: string | null;
  magnetMode: MagnetMode;
  hideAll: boolean;
  lockAll: boolean;
  fibTemplate: FibSettings;
  defaultRisk: RiskConfig;
  pricePick: PricePickRequest | null;
  scannerReport?: OrderScannerReport | null;
  onOpenScanner?: (drawingId: string) => void;
  onAddDrawing: (drawing: DrawingObject) => void;
  onUpdateDrawing: (
    id: string,
    updater: (obj: DrawingObject) => DrawingObject,
    recordHistory?: boolean,
  ) => void;
  onCommitHistorySnapshot: (snapshot: DrawingObject[]) => void;
  onRemoveDrawing: (id: string) => void;
  onSelectDrawing: (id: string | null) => void;
  onFinishTool: () => void;
  onCancelMode: () => void;
  onOpenSettings: (id: string) => void;
  onDragStateChange: (dragging: boolean) => void;
}

type DragMode =
  | { kind: 'point'; drawingId: string; pointIndex: number }
  | { kind: 'move'; drawingId: string; startPoint: DrawingPoint; original: DrawingObject }
  | { kind: 'fib_left'; drawingId: string }
  | { kind: 'fib_right'; drawingId: string }
  | { kind: 'fib_top'; drawingId: string }
  | { kind: 'fib_bottom'; drawingId: string }
  | { kind: 'pos_entry'; drawingId: string }
  | { kind: 'pos_sl'; drawingId: string }
  | { kind: 'pos_tp'; drawingId: string }
  | { kind: 'pos_left'; drawingId: string }
  | { kind: 'pos_right'; drawingId: string }
  | {
      kind: 'pos_move';
      drawingId: string;
      startTime: number;
      startPrice: number;
      original: PositionDrawing;
    }
  | { kind: 'ord_entry'; drawingId: string }
  | { kind: 'ord_sl'; drawingId: string }
  | { kind: 'ord_tp'; drawingId: string };

interface ActiveDrawPointer {
  pointerId: number;
  downX: number;
  downY: number;
  startPoint: DrawingPoint;
  isSecondStage: boolean;
}

interface InlineTextEditorState {
  mode: 'create' | 'edit';
  drawingId?: string;
  point: DrawingPoint;
  screen: ScreenPoint;
  value: string;
  target: 'text' | 'rectangle_label';
}

const LONG_FILL = 'rgba(46, 204, 113, 0.14)';
const LONG_STROKE = '#1f8a5b';
const SHORT_FILL = 'rgba(229, 115, 115, 0.16)';
const SHORT_STROKE = '#b84a4a';
const MONO_TP_FILL = 'rgba(20, 21, 23, 0.08)';
const MONO_SL_FILL = 'rgba(20, 21, 23, 0.16)';
const MONO_STROKE = '#1c1d1f';
const DRAG_THRESHOLD_PX = 8;
const HIT_LINE_WIDTH = 22;
const HANDLE_HIT_RADIUS = 20;

const TOOL_STATUS_KEYS: Record<Exclude<DrawingToolId, 'cursor'>, TranslationKey> = {
  trendline: 'tool.trendline',
  ray: 'tool.ray',
  horizontal_line: 'tool.horizontal_line',
  horizontal_ray: 'tool.horizontal_ray',
  vertical_line: 'tool.vertical_line',
  parallel_channel: 'tool.parallel_channel',
  fibonacci: 'tool.fibonacci',
  rectangle: 'tool.rectangle',
  text: 'tool.text',
  measure: 'tool.measure',
  long_position: 'tool.long_position',
  short_position: 'tool.short_position',
  quick_order: 'tool.quick_order',
};

function getScannerBadgeColor(verdict: OrderScannerReport['verdict']): string {
  if (verdict === 'strong') return '#2E7D5B';
  if (verdict === 'high_risk') return '#A63A3A';
  return '#9A6B20';
}

function isTwoPointTool(tool: DrawingToolId): boolean {
  return (
    tool === 'trendline' ||
    tool === 'ray' ||
    tool === 'fibonacci' ||
    tool === 'rectangle' ||
    tool === 'measure'
  );
}

export function ChartOverlay({
  bridge,
  marketKey,
  symbol,
  precision,
  drawings,
  activeTool,
  selectedId,
  magnetMode,
  hideAll,
  lockAll,
  fibTemplate,
  defaultRisk,
  pricePick,
  scannerReport = null,
  onOpenScanner,
  onAddDrawing,
  onUpdateDrawing,
  onCommitHistorySnapshot,
  onRemoveDrawing,
  onSelectDrawing,
  onFinishTool,
  onCancelMode,
  onOpenSettings,
  onDragStateChange,
}: ChartOverlayProps) {
  const { t } = useTranslation();
  const {
    chart,
    series,
    candles,
    plotWidth,
    plotHeight,
    rightAxisWidth,
    bottomAxisHeight,
    viewportTick,
  } = bridge;

  void viewportTick;

  const [draftPoints, setDraftPoints] = useState<DrawingPoint[]>([]);
  const [cursorPoint, setCursorPoint] = useState<DrawingPoint | null>(null);
  const [snapCoord, setSnapCoord] = useState<ScreenPoint | null>(null);
  const [textEditor, setTextEditor] = useState<InlineTextEditorState | null>(null);

  const dragRef = useRef<DragMode | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);
  const dragSnapshotRef = useRef<DrawingObject[] | null>(null);
  const dragDidMoveRef = useRef(false);
  const drawPointerRef = useRef<ActiveDrawPointer | null>(null);
  const lastTapRef = useRef<{ drawingId: string; time: number } | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const drawingsRef = useRef<DrawingObject[]>(drawings);
  useEffect(() => {
    drawingsRef.current = drawings;
  }, [drawings]);

  const baseAsset = extractBaseAsset(symbol);
  const isDrawingMode = activeTool !== 'cursor' || pricePick !== null;
  const isCoarsePointer =
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches) ||
    plotWidth < 768;

  const coordApi: ChartCoordApi | null =
    chart && series && candles.length > 0 && plotWidth > 0 && plotHeight > 0
      ? { chart, series, candles, plotWidth, plotHeight }
      : null;

  // Reset drafts whenever tool or pick request changes.
  useEffect(() => {
    setDraftPoints([]);
    setCursorPoint(null);
    setSnapCoord(null);
    drawPointerRef.current = null;
  }, [activeTool, pricePick]);

  // Autofocus inline text editor.
  useEffect(() => {
    if (textEditor) {
      window.requestAnimationFrame(() => textInputRef.current?.focus());
    }
  }, [textEditor]);

  // Cancel drafts on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftPoints([]);
        setTextEditor(null);
        drawPointerRef.current = null;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Commit inline text or rectangle label.
  const commitTextEditor = () => {
    if (!textEditor) return;
    const trimmed = textEditor.value.trim();
    if (textEditor.mode === 'create' && textEditor.target === 'text') {
      if (trimmed) {
        onAddDrawing({
          id: createDrawingId('txt'),
          type: 'text',
          point: textEditor.point,
          text: trimmed,
          fontSize: 12,
          locked: false,
          visible: true,
          style: { color: '#141517', lineWidth: 1, lineStyle: 'solid' },
          createdAt: Date.now(),
        });
      }
      onFinishTool();
    } else if (textEditor.mode === 'edit' && textEditor.drawingId) {
      if (textEditor.target === 'text') {
        if (trimmed) {
          onUpdateDrawing(textEditor.drawingId, (obj) =>
            obj.type === 'text' ? { ...obj, text: trimmed } : obj,
          );
        }
      } else if (textEditor.target === 'rectangle_label') {
        onUpdateDrawing(textEditor.drawingId, (obj) =>
          obj.type === 'rectangle' ? { ...obj, label: trimmed } : obj,
        );
      }
    }
    setTextEditor(null);
  };

  // Finalize creation of 1-click / 2-point / 3-point tools.
  const finalizeOnePointTool = (pt: DrawingPoint, x: number, y: number) => {
    if (!coordApi) return;

    if (pricePick) {
      pricePick.onPick(pt.price, pt.time);
      return;
    }

    const interval = inferBarIntervalSeconds(candles);
    const visRange = getVisiblePriceRange(coordApi);
    const step = visRange ? visRange.span * 0.1 : pt.price * 0.015;

    if (activeTool === 'horizontal_line') {
      onAddDrawing({
        id: createDrawingId('hline'),
        type: 'horizontal_line',
        point: pt,
        locked: false,
        visible: true,
        style: { color: '#141517', lineWidth: 1, lineStyle: 'solid' },
        createdAt: Date.now(),
      });
      onFinishTool();
      return;
    }

    if (activeTool === 'horizontal_ray') {
      onAddDrawing({
        id: createDrawingId('hray'),
        type: 'horizontal_ray',
        point: pt,
        locked: false,
        visible: true,
        style: { color: '#141517', lineWidth: 1, lineStyle: 'solid' },
        createdAt: Date.now(),
      });
      onFinishTool();
      return;
    }

    if (activeTool === 'vertical_line') {
      onAddDrawing({
        id: createDrawingId('vline'),
        type: 'vertical_line',
        point: pt,
        locked: false,
        visible: true,
        style: { color: '#4b5563', lineWidth: 1, lineStyle: 'dashed' },
        createdAt: Date.now(),
      });
      onFinishTool();
      return;
    }

    if (activeTool === 'text') {
      setTextEditor({
        mode: 'create',
        point: pt,
        screen: { x: Math.min(x, Math.max(8, plotWidth - 184)), y: Math.min(y, Math.max(8, plotHeight - 44)) },
        value: '',
        target: 'text',
      });
      return;
    }

    if (activeTool === 'long_position' || activeTool === 'short_position') {
      const side = activeTool === 'long_position' ? 'long' : 'short';
      const defaultSpan = interval * 22;
      const maxEndTime = candles[candles.length - 1].time + interval * 5;
      const endTime = Math.min(pt.time + defaultSpan, maxEndTime);
      const startTime = Math.min(pt.time, endTime - interval * 18);
      onAddDrawing({
        id: createDrawingId('pos'),
        type: activeTool,
        side,
        startTime,
        endTime,
        entryPrice: pt.price,
        slPrice: side === 'long' ? pt.price - step : pt.price + step,
        tpPrice: side === 'long' ? pt.price + step * 2 : pt.price - step * 2,
        risk: { ...defaultRisk },
        monochrome: false,
        locked: false,
        visible: true,
        style: { color: '#1c1d1f', lineWidth: 1.5, lineStyle: 'solid' },
        createdAt: Date.now(),
      });
      onFinishTool();
      return;
    }

    if (activeTool === 'quick_order') {
      const latestClose = candles[candles.length - 1]?.close ?? pt.price;
      const side = pt.price <= latestClose ? 'long' : 'short';
      onAddDrawing({
        id: createDrawingId('ord'),
        type: 'graphical_order',
        side,
        orderType: 'limit',
        entryPrice: pt.price,
        slPrice: null,
        tpPrice: null,
        createdTime: pt.time,
        risk: { ...defaultRisk },
        monochrome: false,
        locked: false,
        visible: true,
        style: { color: '#1c1d1f', lineWidth: 1.5, lineStyle: 'solid' },
        createdAt: Date.now(),
      });
      onFinishTool();
    }
  };

  const finalizeTwoPointTool = (p1: DrawingPoint, p2: DrawingPoint) => {
    if (activeTool === 'trendline') {
      onAddDrawing({
        id: createDrawingId('tl'),
        type: 'trendline',
        points: [p1, p2],
        extendLeft: false,
        extendRight: false,
        locked: false,
        visible: true,
        style: { color: '#141517', lineWidth: 2, lineStyle: 'solid' },
        createdAt: Date.now(),
      });
    } else if (activeTool === 'ray') {
      onAddDrawing({
        id: createDrawingId('ray'),
        type: 'ray',
        points: [p1, p2],
        extendLeft: false,
        extendRight: true,
        locked: false,
        visible: true,
        style: { color: '#141517', lineWidth: 2, lineStyle: 'solid' },
        createdAt: Date.now(),
      });
    } else if (activeTool === 'fibonacci') {
      onAddDrawing({
        id: createDrawingId('fib'),
        type: 'fibonacci',
        points: [p1, p2],
        fib: cloneFibSettings(fibTemplate),
        locked: false,
        visible: true,
        style: {
          color: '#4b5563',
          lineWidth: fibTemplate.lineWidth,
          lineStyle: fibTemplate.lineStyle,
        },
        createdAt: Date.now(),
      });
    } else if (activeTool === 'rectangle') {
      onAddDrawing({
        id: createDrawingId('rect'),
        type: 'rectangle',
        points: [p1, p2],
        label: '',
        locked: false,
        visible: true,
        style: { color: '#4b5563', lineWidth: 1, lineStyle: 'solid', fillOpacity: 0.14 },
        createdAt: Date.now(),
      });
    } else if (activeTool === 'measure') {
      onAddDrawing({
        id: createDrawingId('msr'),
        type: 'measure',
        points: [p1, p2],
        locked: false,
        visible: true,
        style: { color: '#1c1d1f', lineWidth: 1, lineStyle: 'dashed' },
        createdAt: Date.now(),
      });
    }
    setDraftPoints([]);
    setCursorPoint(null);
    setSnapCoord(null);
    onFinishTool();
  };

  const coordApiRef = useRef<ChartCoordApi | null>(coordApi);
  const magnetModeRef = useRef<MagnetMode>(magnetMode);
  const candlesRef = useRef<Candle[]>(candles);
  const onUpdateDrawingRef = useRef(onUpdateDrawing);
  const onCommitHistorySnapshotRef = useRef(onCommitHistorySnapshot);
  const onDragStateChangeRef = useRef(onDragStateChange);

  useEffect(() => {
    coordApiRef.current = coordApi;
  }, [coordApi]);
  useEffect(() => {
    magnetModeRef.current = magnetMode;
  }, [magnetMode]);
  useEffect(() => {
    candlesRef.current = candles;
  }, [candles]);
  useEffect(() => {
    onUpdateDrawingRef.current = onUpdateDrawing;
  }, [onUpdateDrawing]);
  useEffect(() => {
    onCommitHistorySnapshotRef.current = onCommitHistorySnapshot;
  }, [onCommitHistorySnapshot]);
  useEffect(() => {
    onDragStateChangeRef.current = onDragStateChange;
  }, [onDragStateChange]);

  // Global window pointer handlers for object/handle dragging (mounted once so re-renders never cancel active drags).
  useEffect(() => {
    const finishDrag = () => {
      if (dragRef.current) {
        if (dragDidMoveRef.current && dragSnapshotRef.current) {
          onCommitHistorySnapshotRef.current(dragSnapshotRef.current);
        }
        dragRef.current = null;
        dragPointerIdRef.current = null;
        dragSnapshotRef.current = null;
        dragDidMoveRef.current = false;
        setSnapCoord(null);
        onDragStateChangeRef.current(false);
      }
    };

    const handleWindowMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const el = overlayRef.current;
      const api = coordApiRef.current;
      if (!drag || !el || !api) {
        return;
      }
      if (dragPointerIdRef.current !== null && e.pointerId !== dragPointerIdRef.current) {
        return;
      }
      const rect = el.getBoundingClientRect();
      let x = e.clientX - rect.left;
      let y = e.clientY - rect.top;

      // Shift constrains Trend Line / Ray angle to 45° increments relative to the fixed endpoint.
      if (e.shiftKey && drag.kind === 'point') {
        const currentObj = drawingsRef.current.find((d) => d.id === drag.drawingId);
        if (currentObj && (currentObj.type === 'trendline' || currentObj.type === 'ray')) {
          const otherIdx = drag.pointIndex === 0 ? 1 : 0;
          const anchorScreen = pointToCoordinate(currentObj.points[otherIdx], api);
          if (anchorScreen) {
            const snapped = constrainAngle45(anchorScreen, { x, y });
            x = snapped.x;
            y = snapped.y;
          }
        }
      }

      const conv = coordinateToPoint(x, y, api, magnetModeRef.current);
      if (!conv) return;

      dragDidMoveRef.current = true;
      setSnapCoord(conv.snappedCoord ?? null);
      const pt = conv.point;
      const currentCandles = candlesRef.current;

      onUpdateDrawingRef.current(
        drag.drawingId,
        (obj) => {
          if (drag.kind === 'point') {
            if ('points' in obj) {
              const nextPts = obj.points.slice();
              nextPts[drag.pointIndex] = pt;
              return { ...obj, points: nextPts } as DrawingObject;
            }
            if ('point' in obj) {
              return { ...obj, point: pt } as DrawingObject;
            }
          }
          if (drag.kind === 'move') {
            const dt = pt.time - drag.startPoint.time;
            const dp = pt.price - drag.startPoint.price;
            const orig = drag.original;
            if ('point' in orig && 'point' in obj) {
              return {
                ...obj,
                point: { time: orig.point.time + dt, price: orig.point.price + dp },
              } as DrawingObject;
            }
            if ('points' in orig && 'points' in obj) {
              return {
                ...obj,
                points: orig.points.map((p) => ({ time: p.time + dt, price: p.price + dp })),
              } as DrawingObject;
            }
          }
          if (obj.type === 'fibonacci') {
            if (drag.kind === 'fib_left') {
              const idx = obj.points[0].time <= obj.points[1].time ? 0 : 1;
              const nextPts: [DrawingPoint, DrawingPoint] = [obj.points[0], obj.points[1]];
              nextPts[idx] = { ...nextPts[idx], time: pt.time };
              return {
                ...obj,
                points: nextPts,
                fib: { ...obj.fib, extendLeft: false },
              };
            }
            if (drag.kind === 'fib_right') {
              const idx = obj.points[0].time >= obj.points[1].time ? 0 : 1;
              const nextPts: [DrawingPoint, DrawingPoint] = [obj.points[0], obj.points[1]];
              nextPts[idx] = { ...nextPts[idx], time: pt.time };
              return {
                ...obj,
                points: nextPts,
                fib: { ...obj.fib, extendRight: false },
              };
            }
            if (drag.kind === 'fib_top') {
              const idx = obj.points[0].price >= obj.points[1].price ? 0 : 1;
              const nextPts: [DrawingPoint, DrawingPoint] = [obj.points[0], obj.points[1]];
              nextPts[idx] = { ...nextPts[idx], price: pt.price };
              return { ...obj, points: nextPts };
            }
            if (drag.kind === 'fib_bottom') {
              const idx = obj.points[0].price <= obj.points[1].price ? 0 : 1;
              const nextPts: [DrawingPoint, DrawingPoint] = [obj.points[0], obj.points[1]];
              nextPts[idx] = { ...nextPts[idx], price: pt.price };
              return { ...obj, points: nextPts };
            }
          }
          if (obj.type === 'long_position' || obj.type === 'short_position') {
            if (drag.kind === 'pos_entry') {
              const diff = pt.price - obj.entryPrice;
              return {
                ...obj,
                entryPrice: pt.price,
                slPrice: obj.slPrice + diff,
                tpPrice: obj.tpPrice + diff,
              };
            }
            if (drag.kind === 'pos_sl') return { ...obj, slPrice: pt.price };
            if (drag.kind === 'pos_tp') return { ...obj, tpPrice: pt.price };
            if (drag.kind === 'pos_left') {
              return {
                ...obj,
                startTime: Math.min(pt.time, obj.endTime - inferBarIntervalSeconds(currentCandles)),
              };
            }
            if (drag.kind === 'pos_right') {
              return {
                ...obj,
                endTime: Math.max(pt.time, obj.startTime + inferBarIntervalSeconds(currentCandles)),
              };
            }
            if (drag.kind === 'pos_move') {
              const dt = pt.time - drag.startTime;
              const dp = pt.price - drag.startPrice;
              return {
                ...obj,
                startTime: drag.original.startTime + dt,
                endTime: drag.original.endTime + dt,
                entryPrice: drag.original.entryPrice + dp,
                slPrice: drag.original.slPrice + dp,
                tpPrice: drag.original.tpPrice + dp,
              };
            }
          }
          if (obj.type === 'graphical_order') {
            if (drag.kind === 'ord_entry') return { ...obj, entryPrice: pt.price };
            if (drag.kind === 'ord_sl') return { ...obj, slPrice: pt.price };
            if (drag.kind === 'ord_tp') return { ...obj, tpPrice: pt.price };
          }
          return obj;
        },
        false,
      );
    };

    const handleWindowUp = (e: PointerEvent) => {
      if (dragPointerIdRef.current !== null && e.pointerId !== dragPointerIdRef.current) {
        return;
      }
      finishDrag();
    };

    window.addEventListener('pointermove', handleWindowMove);
    window.addEventListener('pointerup', handleWindowUp);
    window.addEventListener('pointercancel', handleWindowUp);
    window.addEventListener('blur', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', handleWindowUp);
      window.removeEventListener('pointercancel', handleWindowUp);
      window.removeEventListener('blur', finishDrag);
      if (dragRef.current) {
        dragRef.current = null;
        dragPointerIdRef.current = null;
        onDragStateChangeRef.current(false);
      }
    };
  }, []);

  const startDrag = (mode: DragMode, e: ReactPointerEvent, obj: DrawingObject) => {
    if (isDrawingMode) {
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    onSelectDrawing(obj.id);

    // Support quick double-tap to open settings on touch devices.
    const now = Date.now();
    if (
      lastTapRef.current &&
      lastTapRef.current.drawingId === obj.id &&
      now - lastTapRef.current.time < 320 &&
      (obj.type === 'fibonacci' ||
        obj.type === 'long_position' ||
        obj.type === 'short_position' ||
        obj.type === 'graphical_order' ||
        obj.type === 'rectangle' ||
        obj.type === 'text')
    ) {
      lastTapRef.current = null;
      onOpenSettings(obj.id);
      return;
    }
    lastTapRef.current = { drawingId: obj.id, time: now };

    if (lockAll || obj.locked) {
      return;
    }

    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture.
    }

    dragRef.current = mode;
    dragPointerIdRef.current = e.pointerId;
    dragSnapshotRef.current = JSON.parse(JSON.stringify(drawings)) as DrawingObject[];
    dragDidMoveRef.current = false;
    onDragStateChange(true);
  };

  const getLocalPoint = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!coordApi) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;

    if (
      e.shiftKey &&
      (activeTool === 'trendline' || activeTool === 'ray') &&
      draftPoints.length === 1
    ) {
      const anchorScreen = pointToCoordinate(draftPoints[0], coordApi);
      if (anchorScreen) {
        const snapped = constrainAngle45(anchorScreen, { x, y });
        x = snapped.x;
        y = snapped.y;
      }
    }

    const conv = coordinateToPoint(x, y, coordApi, magnetMode);
    if (!conv) return null;
    return { x, y, ...conv };
  };

  // Unified Pointer Event handlers supporting BOTH press->drag->release AND tap 1->tap 2.
  const handleOverlayPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!coordApi || !isDrawingMode) {
      return;
    }
    // Ignore clicks on the cancel status banner inside the overlay.
    if ((e.target as Element | null)?.closest('[data-drawing-keep-active="true"]')) {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    e.stopPropagation();
    e.preventDefault();

    const local = getLocalPoint(e);
    if (!local) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture failures.
    }

    setCursorPoint(local.point);
    setSnapCoord(local.snappedCoord ?? null);

    // 1-point tools & price picking complete on tap immediately on pointerdown/up cleanly.
    if (
      pricePick ||
      activeTool === 'horizontal_line' ||
      activeTool === 'horizontal_ray' ||
      activeTool === 'vertical_line' ||
      activeTool === 'text' ||
      activeTool === 'long_position' ||
      activeTool === 'short_position' ||
      activeTool === 'quick_order'
    ) {
      drawPointerRef.current = {
        pointerId: e.pointerId,
        downX: local.x,
        downY: local.y,
        startPoint: local.point,
        isSecondStage: false,
      };
      return;
    }

    // 2-point tools: either start first point or finalize on tap 2.
    if (isTwoPointTool(activeTool)) {
      if (draftPoints.length === 0) {
        setDraftPoints([local.point]);
        drawPointerRef.current = {
          pointerId: e.pointerId,
          downX: local.x,
          downY: local.y,
          startPoint: local.point,
          isSecondStage: false,
        };
      } else {
        drawPointerRef.current = {
          pointerId: e.pointerId,
          downX: local.x,
          downY: local.y,
          startPoint: local.point,
          isSecondStage: true,
        };
      }
      return;
    }

    // 3-point tool: parallel channel.
    if (activeTool === 'parallel_channel') {
      if (draftPoints.length === 0) {
        setDraftPoints([local.point]);
      }
      drawPointerRef.current = {
        pointerId: e.pointerId,
        downX: local.x,
        downY: local.y,
        startPoint: local.point,
        isSecondStage: draftPoints.length > 0,
      };
    }
  };

  const handleOverlayPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!coordApi || !isDrawingMode) {
      return;
    }
    const local = getLocalPoint(e);
    if (!local) {
      setCursorPoint(null);
      setSnapCoord(null);
      return;
    }
    setCursorPoint(local.point);
    setSnapCoord(local.snappedCoord ?? null);
  };

  const handleOverlayPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const active = drawPointerRef.current;
    if (!active || active.pointerId !== e.pointerId) {
      return;
    }
    drawPointerRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture already released.
    }

    e.stopPropagation();
    const local = getLocalPoint(e);
    const pt = local?.point ?? active.startPoint;
    const upX = local?.x ?? active.downX;
    const upY = local?.y ?? active.downY;
    const dragDist = Math.hypot(upX - active.downX, upY - active.downY);

    // 1-point tools & price pick
    if (
      pricePick ||
      activeTool === 'horizontal_line' ||
      activeTool === 'horizontal_ray' ||
      activeTool === 'vertical_line' ||
      activeTool === 'text' ||
      activeTool === 'long_position' ||
      activeTool === 'short_position' ||
      activeTool === 'quick_order'
    ) {
      finalizeOnePointTool(pt, upX, upY);
      return;
    }

    // 2-point tools: drag (>8px) finishes in one gesture; short tap waits for tap 2.
    if (isTwoPointTool(activeTool)) {
      if (active.isSecondStage && draftPoints.length >= 1) {
        finalizeTwoPointTool(draftPoints[0], pt);
      } else if (dragDist > DRAG_THRESHOLD_PX) {
        finalizeTwoPointTool(active.startPoint, pt);
      } else {
        setDraftPoints([active.startPoint]);
      }
      return;
    }

    // 3-point tool: parallel channel
    if (activeTool === 'parallel_channel') {
      if (draftPoints.length === 1) {
        if (dragDist > DRAG_THRESHOLD_PX) {
          setDraftPoints([draftPoints[0], pt]);
        }
      } else if (draftPoints.length === 2) {
        const ch: ParallelChannelDrawing = {
          id: createDrawingId('ch'),
          type: 'parallel_channel',
          points: [draftPoints[0], draftPoints[1], pt],
          locked: false,
          visible: true,
          style: { color: '#4b5563', lineWidth: 1.5, lineStyle: 'solid', fillOpacity: 0.1 },
          createdAt: Date.now(),
        };
        onAddDrawing(ch);
        setDraftPoints([]);
        setCursorPoint(null);
        setSnapCoord(null);
        onFinishTool();
      }
    }
  };

  const handleOverlayPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drawPointerRef.current?.pointerId === e.pointerId) {
      drawPointerRef.current = null;
    }
    setSnapCoord(null);
  };

  if (!coordApi) {
    return null;
  }

  const visibleDrawings = hideAll
    ? []
    : drawings.filter((d) => d.visible && (!marketKey || !d.marketKey || d.marketKey === marketKey));
  const visibleHandleRadius = isCoarsePointer ? 6 : 4.5;

  // Axis badges rendered cleanly in the right Y-axis and bottom X-axis strips.
  const yBadges: Array<{ id: string; y: number; text: string; bg: string; fg: string }> = [];
  const xBadges: Array<{ id: string; x: number; text: string; bg: string; fg: string }> = [];

  for (const d of visibleDrawings) {
    if (d.type === 'horizontal_line' || d.type === 'horizontal_ray') {
      const y = priceToCoordinate(d.point.price, coordApi);
      if (y !== null && y >= 0 && y <= plotHeight) {
        yBadges.push({
          id: d.id,
          y,
          text: formatPrice(d.point.price, precision),
          bg: d.style.color || '#1c1d1f',
          fg: '#ffffff',
        });
      }
    } else if (d.type === 'vertical_line') {
      const x = timeToCoordinate(d.point.time, coordApi);
      if (x !== null && x >= 0 && x <= plotWidth) {
        xBadges.push({
          id: d.id,
          x,
          text: formatShortTimestamp(d.point.time),
          bg: d.style.color || '#4b5563',
          fg: '#ffffff',
        });
      }
    } else if (d.type === 'long_position' || d.type === 'short_position') {
      if (d.id === selectedId) {
        const yEntry = priceToCoordinate(d.entryPrice, coordApi);
        if (yEntry !== null && yEntry >= 0 && yEntry <= plotHeight) {
          yBadges.push({
            id: `${d.id}_pos_e`,
            y: yEntry,
            text: formatPrice(d.entryPrice, precision),
            bg: '#1c1d1f',
            fg: '#ffffff',
          });
        }
      }
    } else if (d.type === 'graphical_order') {
      const isLong = d.side === 'long';
      const entryY = priceToCoordinate(d.entryPrice, coordApi);
      if (entryY !== null && entryY >= 0 && entryY <= plotHeight) {
        yBadges.push({
          id: `${d.id}_e`,
          y: entryY,
          text: formatPrice(d.entryPrice, precision),
          bg: d.monochrome ? MONO_STROKE : isLong ? LONG_STROKE : SHORT_STROKE,
          fg: '#ffffff',
        });
      }
      if (d.slPrice !== null) {
        const slY = priceToCoordinate(d.slPrice, coordApi);
        if (slY !== null && slY >= 0 && slY <= plotHeight) {
          yBadges.push({
            id: `${d.id}_sl`,
            y: slY,
            text: formatPrice(d.slPrice, precision),
            bg: d.monochrome ? '#374151' : SHORT_STROKE,
            fg: '#ffffff',
          });
        }
      }
      if (d.tpPrice !== null) {
        const tpY = priceToCoordinate(d.tpPrice, coordApi);
        if (tpY !== null && tpY >= 0 && tpY <= plotHeight) {
          yBadges.push({
            id: `${d.id}_tp`,
            y: tpY,
            text: formatPrice(d.tpPrice, precision),
            bg: d.monochrome ? '#111214' : LONG_STROKE,
            fg: '#ffffff',
          });
        }
      }
    }
  }

  const renderHandle = (
    cx: number,
    cy: number,
    key: string,
    onPointerDown: (e: ReactPointerEvent) => void,
    cursor = 'move',
  ) => (
    <g key={key} data-drawing-interactive="true">
      <circle
        cx={cx}
        cy={cy}
        r={HANDLE_HIT_RADIUS}
        fill="transparent"
        data-drawing-interactive="true"
        style={{ pointerEvents: 'auto', cursor, touchAction: 'none' }}
        onPointerDown={onPointerDown}
      />
      <circle
        cx={cx}
        cy={cy}
        r={visibleHandleRadius}
        fill="#ffffff"
        stroke="#1c1d1f"
        strokeWidth={1.5}
        style={{ pointerEvents: 'none' }}
      />
    </g>
  );

  const getStartPointFromEvent = (e: ReactPointerEvent, fallback: DrawingPoint): DrawingPoint => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return fallback;
    return coordinateToPoint(e.clientX - rect.left, e.clientY - rect.top, coordApi, 'off')?.point ?? fallback;
  };

  const renderDrawing = (d: DrawingObject) => {
    const isSelected = d.id === selectedId;
    const isLocked = lockAll || d.locked;
    const dash = getLineDashArray(d.style.lineStyle, d.style.lineWidth);
    const interactiveStyle = {
      pointerEvents: 'auto' as const,
      cursor: isLocked ? 'default' : 'move',
      touchAction: 'none' as const,
    };
    const hitStrokeStyle = {
      pointerEvents: 'stroke' as const,
      cursor: isLocked ? 'default' : 'pointer',
      touchAction: 'none' as const,
    };

    if (d.type === 'trendline' || d.type === 'ray') {
      const p1 = pointToCoordinate(d.points[0], coordApi);
      const p2 = pointToCoordinate(d.points[1], coordApi);
      if (!p1 || !p2) return null;
      const extLeft = Boolean(d.extendLeft);
      const extRight = d.type === 'ray' ? (d.extendRight ?? true) : Boolean(d.extendRight);
      const { start, end } = clipRaySegmentToBounds(
        p1,
        p2,
        plotWidth,
        plotHeight,
        extLeft,
        extRight,
      );
      return (
        <g key={d.id} data-drawing-interactive="true">
          <line
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            stroke="transparent"
            strokeWidth={HIT_LINE_WIDTH}
            data-drawing-interactive="true"
            style={hitStrokeStyle}
            onPointerDown={(e) =>
              startDrag(
                {
                  kind: 'move',
                  drawingId: d.id,
                  startPoint: getStartPointFromEvent(e, d.points[0]),
                  original: d,
                },
                e,
                d,
              )
            }
          />
          <line
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            stroke={d.style.color}
            strokeWidth={d.style.lineWidth}
            strokeDasharray={dash}
            style={{ pointerEvents: 'none' }}
          />
          {isSelected && !isLocked && (
            <>
              {renderHandle(p1.x, p1.y, 'h1', (e) =>
                startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d),
              )}
              {renderHandle(p2.x, p2.y, 'h2', (e) =>
                startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d),
              )}
            </>
          )}
        </g>
      );
    }

    if (d.type === 'horizontal_line') {
      const y = priceToCoordinate(d.point.price, coordApi);
      if (y === null) return null;
      return (
        <g key={d.id} data-drawing-interactive="true">
          <line
            x1={0}
            y1={y}
            x2={plotWidth}
            y2={y}
            stroke="transparent"
            strokeWidth={HIT_LINE_WIDTH}
            data-drawing-interactive="true"
            style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize', touchAction: 'none' }}
            onPointerDown={(e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d)}
          />
          <line
            x1={0}
            y1={y}
            x2={plotWidth}
            y2={y}
            stroke={d.style.color}
            strokeWidth={isSelected ? d.style.lineWidth + 0.5 : d.style.lineWidth}
            strokeDasharray={dash}
            style={{ pointerEvents: 'none' }}
          />
          {isSelected &&
            !isLocked &&
            renderHandle(
              plotWidth * 0.5,
              y,
              'hc',
              (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d),
              'ns-resize',
            )}
        </g>
      );
    }

    if (d.type === 'horizontal_ray') {
      const p = pointToCoordinate(d.point, coordApi);
      if (!p) return null;
      return (
        <g key={d.id} data-drawing-interactive="true">
          <line
            x1={p.x}
            y1={p.y}
            x2={plotWidth}
            y2={p.y}
            stroke="transparent"
            strokeWidth={HIT_LINE_WIDTH}
            data-drawing-interactive="true"
            style={hitStrokeStyle}
            onPointerDown={(e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d)}
          />
          <line
            x1={p.x}
            y1={p.y}
            x2={plotWidth}
            y2={p.y}
            stroke={d.style.color}
            strokeWidth={d.style.lineWidth}
            strokeDasharray={dash}
            style={{ pointerEvents: 'none' }}
          />
          {isSelected &&
            !isLocked &&
            renderHandle(p.x, p.y, 'h1', (e) =>
              startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d),
            )}
        </g>
      );
    }

    if (d.type === 'vertical_line') {
      const x = timeToCoordinate(d.point.time, coordApi);
      if (x === null) return null;
      return (
        <g key={d.id} data-drawing-interactive="true">
          <line
            x1={x}
            y1={0}
            x2={x}
            y2={plotHeight}
            stroke="transparent"
            strokeWidth={HIT_LINE_WIDTH}
            data-drawing-interactive="true"
            style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ew-resize', touchAction: 'none' }}
            onPointerDown={(e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d)}
          />
          <line
            x1={x}
            y1={0}
            x2={x}
            y2={plotHeight}
            stroke={d.style.color}
            strokeWidth={d.style.lineWidth}
            strokeDasharray={dash}
            style={{ pointerEvents: 'none' }}
          />
          {isSelected &&
            !isLocked &&
            renderHandle(
              x,
              plotHeight * 0.5,
              'hc',
              (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d),
              'ew-resize',
            )}
        </g>
      );
    }

    if (d.type === 'parallel_channel') {
      const p1 = pointToCoordinate(d.points[0], coordApi);
      const p2 = pointToCoordinate(d.points[1], coordApi);
      const p3 = pointToCoordinate(d.points[2], coordApi);
      if (!p1 || !p2 || !p3) return null;
      const baseSpanX = p2.x - p1.x;
      const t = Math.abs(baseSpanX) > 0.001 ? (p3.x - p1.x) / baseSpanX : 0.5;
      const dy = p3.y - (p1.y + (p2.y - p1.y) * t);
      const q1 = { x: p1.x, y: p1.y + dy };
      const q2 = { x: p2.x, y: p2.y + dy };
      const poly = `${p1.x},${p1.y} ${p2.x},${p2.y} ${q2.x},${q2.y} ${q1.x},${q1.y}`;
      const mid1 = { x: p1.x, y: p1.y + dy / 2 };
      const mid2 = { x: p2.x, y: p2.y + dy / 2 };
      return (
        <g key={d.id} data-drawing-interactive="true">
          <polygon
            points={poly}
            fill={d.style.color}
            fillOpacity={d.style.fillOpacity ?? 0.1}
            data-drawing-interactive="true"
            style={interactiveStyle}
            onPointerDown={(e) =>
              startDrag(
                {
                  kind: 'move',
                  drawingId: d.id,
                  startPoint: getStartPointFromEvent(e, d.points[0]),
                  original: d,
                },
                e,
                d,
              )
            }
          />
          <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={d.style.color} strokeWidth={d.style.lineWidth} strokeDasharray={dash} style={{ pointerEvents: 'none' }} />
          <line x1={q1.x} y1={q1.y} x2={q2.x} y2={q2.y} stroke={d.style.color} strokeWidth={d.style.lineWidth} strokeDasharray={dash} style={{ pointerEvents: 'none' }} />
          <line x1={mid1.x} y1={mid1.y} x2={mid2.x} y2={mid2.y} stroke={d.style.color} strokeWidth={1} strokeDasharray="4 4" opacity={0.55} style={{ pointerEvents: 'none' }} />
          {isSelected && !isLocked && (
            <>
              {renderHandle(p1.x, p1.y, 'h1', (e) =>
                startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d),
              )}
              {renderHandle(p2.x, p2.y, 'h2', (e) =>
                startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d),
              )}
              {renderHandle(
                p3.x,
                p3.y,
                'h3',
                (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 2 }, e, d),
                'ns-resize',
              )}
            </>
          )}
        </g>
      );
    }

    if (d.type === 'fibonacci') {
      const p1 = pointToCoordinate(d.points[0], coordApi);
      const p2 = pointToCoordinate(d.points[1], coordApi);
      if (!p1 || !p2) return null;

      const xStart = d.fib.extendLeft ? 0 : Math.min(p1.x, p2.x);
      const xEnd = d.fib.extendRight ? plotWidth : Math.max(p1.x, p2.x);
      const startPrice = d.fib.reversed ? d.points[1].price : d.points[0].price;
      const endPrice = d.fib.reversed ? d.points[0].price : d.points[1].price;
      const priceDiff = endPrice - startPrice;
      const fibDash = getLineDashArray(d.fib.lineStyle, d.fib.lineWidth);

      const enabledLevels = d.fib.levels
        .filter((l) => l.enabled)
        .slice()
        .sort((a, b) => a.ratio - b.ratio);

      const renderedLevels = enabledLevels
        .map((lvl, idx) => {
          const levelPrice = startPrice + priceDiff * lvl.ratio;
          const y = priceToCoordinate(levelPrice, coordApi);
          if (y === null) return null;
          const color = d.fib.monochrome
            ? FIB_GRAY_PALETTE[idx % FIB_GRAY_PALETTE.length]
            : lvl.color;
          return { ...lvl, levelPrice, y, color };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      const labelX =
        d.fib.labelAlign === 'left'
          ? xStart + 4
          : d.fib.labelAlign === 'right'
            ? xEnd - 4
            : (xStart + xEnd) / 2;
      const textAnchor =
        d.fib.labelAlign === 'left' ? 'start' : d.fib.labelAlign === 'right' ? 'end' : 'middle';

      return (
        <g key={d.id} data-drawing-interactive="true">
          {d.fib.fillOpacity > 0 &&
            renderedLevels.slice(0, -1).map((lvl, idx) => {
              const nextLvl = renderedLevels[idx + 1];
              const topY = Math.min(lvl.y, nextLvl.y);
              const bandH = Math.abs(nextLvl.y - lvl.y);
              return (
                <rect
                  key={`band_${lvl.id}_${nextLvl.id}`}
                  x={xStart}
                  y={topY}
                  width={Math.max(0, xEnd - xStart)}
                  height={bandH}
                  fill={lvl.color}
                  fillOpacity={idx % 2 === 0 ? d.fib.fillOpacity : d.fib.fillOpacity * 0.55}
                  data-drawing-interactive="true"
                  style={{ pointerEvents: 'auto', cursor: isLocked ? 'default' : 'pointer', touchAction: 'none' }}
                  onPointerDown={(e) =>
                    startDrag(
                      {
                        kind: 'move',
                        drawingId: d.id,
                        startPoint: getStartPointFromEvent(e, d.points[0]),
                        original: d,
                      },
                      e,
                      d,
                    )
                  }
                />
              );
            })}

          <line
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            stroke="#6b7280"
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.7}
            style={{ pointerEvents: 'none' }}
          />

          {renderedLevels.map((lvl) => {
            const parts: string[] = [];
            if (d.fib.showRatio) parts.push(String(lvl.ratio));
            if (d.fib.showPrice) parts.push(`(${formatPrice(lvl.levelPrice, precision)})`);
            const label = parts.join(' ');
            return (
              <g key={lvl.id}>
                <line
                  x1={xStart}
                  y1={lvl.y}
                  x2={xEnd}
                  y2={lvl.y}
                  stroke="transparent"
                  strokeWidth={HIT_LINE_WIDTH}
                  data-drawing-interactive="true"
                  style={hitStrokeStyle}
                  onPointerDown={(e) =>
                    startDrag(
                      {
                        kind: 'move',
                        drawingId: d.id,
                        startPoint: getStartPointFromEvent(e, d.points[0]),
                        original: d,
                      },
                      e,
                      d,
                    )
                  }
                />
                <line
                  x1={xStart}
                  y1={lvl.y}
                  x2={xEnd}
                  y2={lvl.y}
                  stroke={lvl.color}
                  strokeWidth={d.fib.lineWidth}
                  strokeDasharray={fibDash}
                  style={{ pointerEvents: 'none' }}
                />
                {label && (
                  <text
                    x={labelX}
                    y={lvl.y - 3}
                    fill={lvl.color}
                    fontSize={10}
                    fontWeight={600}
                    textAnchor={textAnchor}
                    style={{ pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}

          {isSelected && !isLocked && (() => {
            const minY = Math.min(p1.y, p2.y);
            const maxY = Math.max(p1.y, p2.y);
            const bandHeight = Math.max(24, maxY - minY);
            const leftHandleX = Math.max(8, Math.min(plotWidth - 8, xStart));
            const rightHandleX = Math.max(8, Math.min(plotWidth - 8, xEnd));
            const midX = Math.max(16, Math.min(plotWidth - 16, (leftHandleX + rightHandleX) / 2));
            const midY = (minY + maxY) / 2;
            return (
              <>
                <rect
                  x={leftHandleX - 8}
                  y={minY}
                  width={16}
                  height={bandHeight}
                  fill="transparent"
                  data-drawing-interactive="true"
                  style={{ pointerEvents: 'auto', cursor: 'ew-resize', touchAction: 'none' }}
                  onPointerDown={(e) => startDrag({ kind: 'fib_left', drawingId: d.id }, e, d)}
                />
                <rect
                  x={rightHandleX - 8}
                  y={minY}
                  width={16}
                  height={bandHeight}
                  fill="transparent"
                  data-drawing-interactive="true"
                  style={{ pointerEvents: 'auto', cursor: 'ew-resize', touchAction: 'none' }}
                  onPointerDown={(e) => startDrag({ kind: 'fib_right', drawingId: d.id }, e, d)}
                />
                {renderHandle(p1.x, p1.y, 'h1', (e) =>
                  startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d),
                )}
                {renderHandle(p2.x, p2.y, 'h2', (e) =>
                  startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d),
                )}
                {renderHandle(
                  leftHandleX,
                  midY,
                  'h_fib_left',
                  (e) => startDrag({ kind: 'fib_left', drawingId: d.id }, e, d),
                  'ew-resize',
                )}
                {renderHandle(
                  rightHandleX,
                  midY,
                  'h_fib_right',
                  (e) => startDrag({ kind: 'fib_right', drawingId: d.id }, e, d),
                  'ew-resize',
                )}
                {renderHandle(
                  midX,
                  minY,
                  'h_fib_top',
                  (e) => startDrag({ kind: 'fib_top', drawingId: d.id }, e, d),
                  'ns-resize',
                )}
                {renderHandle(
                  midX,
                  maxY,
                  'h_fib_bottom',
                  (e) => startDrag({ kind: 'fib_bottom', drawingId: d.id }, e, d),
                  'ns-resize',
                )}
              </>
            );
          })()}
        </g>
      );
    }

    if (d.type === 'rectangle') {
      const p1 = pointToCoordinate(d.points[0], coordApi);
      const p2 = pointToCoordinate(d.points[1], coordApi);
      if (!p1 || !p2) return null;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.abs(p2.x - p1.x);
      const h = Math.abs(p2.y - p1.y);
      return (
        <g key={d.id} data-drawing-interactive="true">
          <rect
            x={x}
            y={y}
            width={Math.max(2, w)}
            height={Math.max(2, h)}
            fill={d.style.color}
            fillOpacity={d.style.fillOpacity ?? 0.14}
            stroke={d.style.color}
            strokeWidth={d.style.lineWidth}
            strokeDasharray={dash}
            data-drawing-interactive="true"
            style={interactiveStyle}
            onPointerDown={(e) =>
              startDrag(
                {
                  kind: 'move',
                  drawingId: d.id,
                  startPoint: getStartPointFromEvent(e, d.points[0]),
                  original: d,
                },
                e,
                d,
              )
            }
          />
          {d.label && (
            <text
              x={x + w / 2}
              y={y + h / 2}
              fill={d.style.color}
              fontSize={11}
              fontWeight={600}
              textAnchor="middle"
              dominantBaseline="middle"
              style={{ pointerEvents: 'none' }}
            >
              {d.label}
            </text>
          )}
          {isSelected && !isLocked && (
            <>
              {renderHandle(p1.x, p1.y, 'h1', (e) =>
                startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d),
              )}
              {renderHandle(p2.x, p2.y, 'h2', (e) =>
                startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d),
              )}
            </>
          )}
        </g>
      );
    }

    if (d.type === 'text') {
      const p = pointToCoordinate(d.point, coordApi);
      if (!p) return null;
      return (
        <g key={d.id} data-drawing-interactive="true">
          <text
            x={p.x}
            y={p.y}
            fill={d.style.color}
            fontSize={d.fontSize}
            fontWeight={600}
            data-drawing-interactive="true"
            style={{
              pointerEvents: 'auto',
              cursor: isLocked ? 'default' : 'move',
              userSelect: 'none',
              touchAction: 'none',
            }}
            onPointerDown={(e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d)}
          >
            {d.text}
          </text>
          {isSelected && (
            <circle cx={p.x - 6} cy={p.y - 4} r={2.5} fill={d.style.color} style={{ pointerEvents: 'none' }} />
          )}
        </g>
      );
    }

    if (d.type === 'measure') {
      const p1 = pointToCoordinate(d.points[0], coordApi);
      const p2 = pointToCoordinate(d.points[1], coordApi);
      if (!p1 || !p2) return null;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.abs(p2.x - p1.x);
      const h = Math.abs(p2.y - p1.y);
      const deltaPrice = d.points[1].price - d.points[0].price;
      const deltaPct = d.points[0].price > 0 ? (deltaPrice / d.points[0].price) * 100 : 0;
      const bars = countBarsBetween(d.points[0].time, d.points[1].time, candles);
      const duration = formatDuration(d.points[1].time - d.points[0].time);
      const isUp = deltaPrice >= 0;
      const fill = isUp ? 'rgba(46, 204, 113, 0.14)' : 'rgba(229, 115, 115, 0.16)';
      const stroke = isUp ? '#1f8a5b' : '#b84a4a';
      const labelY = isUp ? Math.max(26, y - 6) : Math.min(plotHeight - 4, y + h + 28);
      const measureLabel = `${deltaPrice >= 0 ? '+' : ''}${formatPrice(deltaPrice, precision)} (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(2)}%) · ${bars}b · ${duration}`;
      const pillWidth = Math.max(152, Math.ceil(measureLabel.length * 6.1 + 18));
      const clampedLabelX = Math.max(pillWidth / 2 + 4, Math.min(plotWidth - pillWidth / 2 - 4, x + w / 2));
      return (
        <g key={d.id} data-drawing-interactive="true">
          <rect
            x={x}
            y={y}
            width={Math.max(2, w)}
            height={Math.max(2, h)}
            fill={fill}
            stroke={stroke}
            strokeWidth={1}
            strokeDasharray="4 3"
            data-drawing-interactive="true"
            style={interactiveStyle}
            onPointerDown={(e) =>
              startDrag(
                {
                  kind: 'move',
                  drawingId: d.id,
                  startPoint: getStartPointFromEvent(e, d.points[0]),
                  original: d,
                },
                e,
                d,
              )
            }
          />
          <g transform={`translate(${clampedLabelX}, ${labelY})`} style={{ pointerEvents: 'none' }}>
            <rect x={-pillWidth / 2} y={-24} width={pillWidth} height={24} rx={4} fill="#1c1d1f" />
            <text
              x={0}
              y={-9}
              fill="#ffffff"
              fontSize={10}
              fontWeight={600}
              textAnchor="middle"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {measureLabel}
            </text>
          </g>
          {isSelected && !isLocked && (
            <>
              {renderHandle(p1.x, p1.y, 'h1', (e) =>
                startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d),
              )}
              {renderHandle(p2.x, p2.y, 'h2', (e) =>
                startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d),
              )}
            </>
          )}
        </g>
      );
    }

    if (d.type === 'long_position' || d.type === 'short_position') {
      const x1 = timeToCoordinate(d.startTime, coordApi);
      const x2 = timeToCoordinate(d.endTime, coordApi);
      const yEntry = priceToCoordinate(d.entryPrice, coordApi);
      const ySl = priceToCoordinate(d.slPrice, coordApi);
      const yTp = priceToCoordinate(d.tpPrice, coordApi);
      if (x1 === null || x2 === null || yEntry === null || ySl === null || yTp === null) {
        return null;
      }

      const leftX = Math.min(x1, x2);
      const rightX = Math.max(x1, x2);
      const width = Math.max(28, rightX - leftX);
      if (leftX + width < -40 || leftX > plotWidth + 40) {
        return null;
      }
      const visLeft = Math.max(0, leftX);
      const visRight = Math.min(plotWidth, leftX + width);
      const visCenterX = (visLeft + visRight) / 2;
      const tpTop = Math.min(yEntry, yTp);
      const tpH = Math.max(1, Math.abs(yTp - yEntry));
      const slTop = Math.min(yEntry, ySl);
      const slH = Math.max(1, Math.abs(ySl - yEntry));
      const boxTop = Math.min(tpTop, slTop);

      const tpFill = d.monochrome ? MONO_TP_FILL : LONG_FILL;
      const tpStroke = d.monochrome ? MONO_STROKE : LONG_STROKE;
      const slFill = d.monochrome ? MONO_SL_FILL : SHORT_FILL;
      const slStroke = d.monochrome ? '#4b5563' : SHORT_STROKE;

      const m = calculatePositionMetrics({
        side: d.side,
        entryPrice: d.entryPrice,
        slPrice: d.slPrice,
        tpPrice: d.tpPrice,
        risk: d.risk,
      });

      const tpLabel = `TP: ${m.tpDistancePct !== null ? `${m.tpDistancePct >= 0 ? '+' : ''}${m.tpDistancePct.toFixed(2)}%` : '—'}${m.netProfitUsd !== null ? ` (${formatUsd(m.netProfitUsd, true)})` : ''}`;
      const slLabel = `SL: ${m.slDistancePct !== null ? `${m.slDistancePct >= 0 ? '+' : ''}${m.slDistancePct.toFixed(2)}%` : '—'}${m.netLossUsd !== null ? ` (${formatUsd(-m.netLossUsd, true)})` : ''}`;
      const sizeText = m.positionQty !== null ? `${formatQty(m.positionQty)} ${baseAsset}` : '—';
      const entryLabel = t('overlay.entryPill', {
        entry: formatPrice(d.entryPrice, precision),
        rr: m.riskReward !== null ? m.riskReward.toFixed(2) : '—',
        size: sizeText,
      });
      const pillW = Math.max(196, Math.ceil(entryLabel.length * 5.8 + 18));
      const pillH = 18;

      const showScorePill = scannerReport !== null && scannerReport.orderId === d.id;
      const scoreLabel = showScorePill ? t('overlay.scorePill', { score: scannerReport.score }) : '';
      const scorePillW = showScorePill ? Math.max(76, Math.ceil(scoreLabel.length * 6.0 + 16)) : 0;
      const scoreGap = showScorePill ? 5 : 0;
      const totalHeaderW = pillW + scoreGap + scorePillW;

      // Always keep the Entry/R:R/Size pill and Score pill ABOVE the box — never on the Entry divider line.
      let pillLeft = Math.max(6, Math.min(plotWidth - totalHeaderW - 6, visCenterX - totalHeaderW / 2));
      let pillTop = boxTop - pillH - 7;
      let stackScoreAbove = false;
      if (totalHeaderW > plotWidth - 16) {
        pillLeft = Math.max(6, Math.min(plotWidth - pillW - 6, visCenterX - pillW / 2));
        stackScoreAbove = true;
      }
      if (pillTop < (stackScoreAbove && showScorePill ? 24 : 4)) {
        pillTop = 4;
        if (leftX - totalHeaderW - 8 >= 6) {
          pillLeft = leftX - totalHeaderW - 8;
          stackScoreAbove = false;
        } else if (leftX + width + 8 + totalHeaderW <= plotWidth - 6) {
          pillLeft = leftX + width + 8;
          stackScoreAbove = false;
        } else {
          pillLeft = Math.max(6, Math.min(plotWidth - totalHeaderW - 6, visCenterX - totalHeaderW / 2));
        }
      }

      const scorePillLeft = stackScoreAbove ? pillLeft : pillLeft + pillW + scoreGap;
      const scorePillTop = stackScoreAbove
        ? pillTop >= 24
          ? pillTop - pillH - 3
          : pillTop + pillH + 3
        : pillTop;

      const startPosMove = (e: ReactPointerEvent) => {
        const sp = getStartPointFromEvent(e, { time: d.startTime, price: d.entryPrice });
        startDrag(
          {
            kind: 'pos_move',
            drawingId: d.id,
            startTime: sp.time,
            startPrice: sp.price,
            original: d,
          },
          e,
          d,
        );
      };

      return (
        <g key={d.id} data-drawing-interactive="true">
          {/* TP zone */}
          <rect
            x={leftX}
            y={tpTop}
            width={width}
            height={tpH}
            fill={tpFill}
            stroke={tpStroke}
            strokeWidth={isSelected ? 1.5 : 1}
            data-drawing-interactive="true"
            style={interactiveStyle}
            onPointerDown={startPosMove}
          />
          {/* SL zone */}
          <rect
            x={leftX}
            y={slTop}
            width={width}
            height={slH}
            fill={slFill}
            stroke={slStroke}
            strokeWidth={isSelected ? 1.5 : 1}
            data-drawing-interactive="true"
            style={interactiveStyle}
            onPointerDown={startPosMove}
          />
          {/* Clean, unobstructed Entry divider line */}
          <line
            x1={leftX}
            y1={yEntry}
            x2={leftX + width}
            y2={yEntry}
            stroke="#1c1d1f"
            strokeWidth={1.75}
            style={{ pointerEvents: 'none' }}
          />
          {/* Draggable hit band for Entry */}
          <line
            x1={leftX}
            y1={yEntry}
            x2={leftX + width}
            y2={yEntry}
            stroke="transparent"
            strokeWidth={12}
            data-drawing-interactive="true"
            style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize', touchAction: 'none' }}
            onPointerDown={(e) => startDrag({ kind: 'pos_entry', drawingId: d.id }, e, d)}
          />

          {/* TP & SL zone labels kept cleanly away from the Entry boundary */}
          {tpH >= 20 && (
            <text
              x={visCenterX}
              y={d.side === 'long' ? tpTop + 13 : tpTop + tpH - 6}
              fill={d.monochrome ? '#141517' : '#145c3c'}
              fontSize={10}
              fontWeight={700}
              textAnchor="middle"
              style={{ pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}
            >
              {tpLabel}
            </text>
          )}
          {slH >= 20 && (
            <text
              x={visCenterX}
              y={d.side === 'long' ? slTop + slH - 6 : slTop + 13}
              fill={d.monochrome ? '#141517' : '#8a2d2d'}
              fontSize={10}
              fontWeight={700}
              textAnchor="middle"
              style={{ pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}
            >
              {slLabel}
            </text>
          )}

          {/* Info pill strictly ABOVE the position box */}
          <g
            transform={`translate(${pillLeft}, ${pillTop})`}
            data-drawing-interactive="true"
            style={interactiveStyle}
            onPointerDown={startPosMove}
          >
            <rect x={0} y={0} width={pillW} height={pillH} rx={4} fill="#1c1d1f" />
            <text
              x={pillW / 2}
              y={12}
              fill="#ffffff"
              fontSize={9.5}
              fontWeight={600}
              textAnchor="middle"
              style={{ fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}
            >
              {entryLabel}
            </text>
          </g>

          {/* Clickable Confluence Score pill alongside header pill (never on Entry divider line) */}
          {showScorePill && scannerReport && (
            <g
              id="chart-scanner-score-pill"
              transform={`translate(${scorePillLeft}, ${scorePillTop})`}
              data-drawing-interactive="true"
              style={{ pointerEvents: 'auto', cursor: 'pointer', touchAction: 'none' }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenScanner?.(d.id);
              }}
            >
              <title>{t('overlay.openScannerTitle')}</title>
              <rect
                x={0}
                y={0}
                width={scorePillW}
                height={pillH}
                rx={4}
                fill={getScannerBadgeColor(scannerReport.verdict)}
              />
              <text
                x={scorePillW / 2}
                y={12}
                fill="#ffffff"
                fontSize={9.5}
                fontWeight={700}
                textAnchor="middle"
                style={{ fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}
              >
                {scoreLabel}
              </text>
            </g>
          )}

          {(m.slInvalid || m.tpInvalid) && (
            <text
              x={pillLeft}
              y={Math.max(12, Math.min(pillTop, scorePillTop) - 4)}
              fill="#b84a4a"
              fontSize={10}
              fontWeight={700}
              style={{ pointerEvents: 'none' }}
            >
              ⚠ {t('overlay.invertedWarning')}
            </text>
          )}

          {isSelected && !isLocked && (
            <>
              {renderHandle(
                visCenterX,
                yTp,
                'tp',
                (e) => startDrag({ kind: 'pos_tp', drawingId: d.id }, e, d),
                'ns-resize',
              )}
              {renderHandle(
                visCenterX,
                ySl,
                'sl',
                (e) => startDrag({ kind: 'pos_sl', drawingId: d.id }, e, d),
                'ns-resize',
              )}
              {renderHandle(
                leftX,
                tpTop + tpH / 2,
                'l',
                (e) => startDrag({ kind: 'pos_left', drawingId: d.id }, e, d),
                'ew-resize',
              )}
              {renderHandle(
                leftX + width,
                tpTop + tpH / 2,
                'r',
                (e) => startDrag({ kind: 'pos_right', drawingId: d.id }, e, d),
                'ew-resize',
              )}
            </>
          )}
        </g>
      );
    }

    if (d.type === 'graphical_order') {
      const yEntry = priceToCoordinate(d.entryPrice, coordApi);
      if (yEntry === null) return null;
      const isLong = d.side === 'long';
      const entryColor = d.monochrome ? MONO_STROKE : isLong ? LONG_STROKE : SHORT_STROKE;
      const slColor = d.monochrome ? '#4b5563' : SHORT_STROKE;
      const tpColor = d.monochrome ? '#111214' : LONG_STROKE;

      const m = calculatePositionMetrics({
        side: d.side,
        entryPrice: d.entryPrice,
        slPrice: d.slPrice,
        tpPrice: d.tpPrice,
        risk: d.risk,
      });

      const visRange = getVisiblePriceRange(coordApi);
      const defaultStep = visRange ? visRange.span * 0.08 : d.entryPrice * 0.015;

      const orderTypeLabel = t(`orderType.${d.orderType}`).toUpperCase();
      const badgeText = `${d.side.toUpperCase()} ${orderTypeLabel} · R:R ${
        m.riskReward !== null ? m.riskReward.toFixed(2) : '—'
      }${m.positionQty !== null ? ` · ${formatQty(m.positionQty)} ${baseAsset}` : ''}`;
      const showOrderScore = scannerReport !== null && scannerReport.orderId === d.id;

      const slBadgeText = `SL ${m.slDistancePct !== null ? `${m.slDistancePct.toFixed(2)}%` : ''} ${m.netLossUsd !== null ? formatUsd(-m.netLossUsd, true) : ''}${m.slInvalid ? ' ⚠' : ''}`;
      const tpBadgeText = `TP ${m.tpDistancePct !== null ? `+${m.tpDistancePct.toFixed(2)}%` : ''} ${m.netProfitUsd !== null ? formatUsd(m.netProfitUsd, true) : ''}${m.tpInvalid ? ' ⚠' : ''}`;
      const slBadgeW = Math.max(120, Math.ceil(slBadgeText.length * 6.0 + 16));
      const tpBadgeW = Math.max(120, Math.ceil(tpBadgeText.length * 6.0 + 16));

      const ySl = d.slPrice !== null ? priceToCoordinate(d.slPrice, coordApi) : null;
      const yTp = d.tpPrice !== null ? priceToCoordinate(d.tpPrice, coordApi) : null;

      return (
        <g key={d.id} data-drawing-interactive="true">
          {/* SL Line */}
          {ySl !== null && d.slPrice !== null && (
            <g>
              <line
                x1={0}
                y1={ySl}
                x2={plotWidth}
                y2={ySl}
                stroke="transparent"
                strokeWidth={HIT_LINE_WIDTH}
                data-drawing-interactive="true"
                style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize', touchAction: 'none' }}
                onPointerDown={(e) => startDrag({ kind: 'ord_sl', drawingId: d.id }, e, d)}
              />
              <line x1={0} y1={ySl} x2={plotWidth} y2={ySl} stroke={slColor} strokeWidth={1.25} strokeDasharray="5 3" style={{ pointerEvents: 'none' }} />
              <g
                transform={`translate(12, ${Math.max(2, ySl - 21)})`}
                data-drawing-interactive="true"
                style={{ pointerEvents: 'auto', cursor: isLocked ? 'default' : 'ns-resize', touchAction: 'none' }}
                onPointerDown={(e) => startDrag({ kind: 'ord_sl', drawingId: d.id }, e, d)}
              >
                <rect x={0} y={0} width={slBadgeW} height={18} rx={3} fill={slColor} />
                <text x={6} y={12} fill="#fff" fontSize={10} fontWeight={600} style={{ fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}>
                  {slBadgeText}
                </text>
              </g>
            </g>
          )}

          {/* TP Line */}
          {yTp !== null && d.tpPrice !== null && (
            <g>
              <line
                x1={0}
                y1={yTp}
                x2={plotWidth}
                y2={yTp}
                stroke="transparent"
                strokeWidth={HIT_LINE_WIDTH}
                data-drawing-interactive="true"
                style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize', touchAction: 'none' }}
                onPointerDown={(e) => startDrag({ kind: 'ord_tp', drawingId: d.id }, e, d)}
              />
              <line x1={0} y1={yTp} x2={plotWidth} y2={yTp} stroke={tpColor} strokeWidth={1.25} strokeDasharray="5 3" style={{ pointerEvents: 'none' }} />
              <g
                transform={`translate(12, ${Math.max(2, yTp - 21)})`}
                data-drawing-interactive="true"
                style={{ pointerEvents: 'auto', cursor: isLocked ? 'default' : 'ns-resize', touchAction: 'none' }}
                onPointerDown={(e) => startDrag({ kind: 'ord_tp', drawingId: d.id }, e, d)}
              >
                <rect x={0} y={0} width={tpBadgeW} height={18} rx={3} fill={tpColor} />
                <text x={6} y={12} fill="#fff" fontSize={10} fontWeight={600} style={{ fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}>
                  {tpBadgeText}
                </text>
              </g>
            </g>
          )}

          {/* Entry Line (unobstructed) */}
          <line
            x1={0}
            y1={yEntry}
            x2={plotWidth}
            y2={yEntry}
            stroke="transparent"
            strokeWidth={HIT_LINE_WIDTH}
            data-drawing-interactive="true"
            style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize', touchAction: 'none' }}
            onPointerDown={(e) => startDrag({ kind: 'ord_entry', drawingId: d.id }, e, d)}
          />
          <line
            x1={0}
            y1={yEntry}
            x2={plotWidth}
            y2={yEntry}
            stroke={entryColor}
            strokeWidth={isSelected ? 2 : 1.75}
            style={{ pointerEvents: 'none' }}
          />

          {/* Interactive Entry Badge positioned cleanly ABOVE the Entry line */}
          <foreignObject
            x={12}
            y={Math.max(4, yEntry - 26)}
            width={Math.max(280, plotWidth - 24)}
            height={24}
            style={{ pointerEvents: 'none' }}
          >
            <div
              data-drawing-interactive="true"
              className="inline-flex items-center gap-1 rounded-[4px] bg-[#1c1d1f] px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm tabular-nums pointer-events-auto"
            >
              <span
                onPointerDown={(e) => startDrag({ kind: 'ord_entry', drawingId: d.id }, e, d)}
                className="cursor-ns-resize whitespace-nowrap"
              >
                {badgeText}
              </span>
              {showOrderScore && scannerReport && (
                <button
                  id="chart-order-score-pill"
                  type="button"
                  title={t('overlay.openScannerTitle')}
                  data-drawing-interactive="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenScanner?.(d.id);
                  }}
                  style={{ backgroundColor: getScannerBadgeColor(scannerReport.verdict) }}
                  className="ml-1 rounded px-1.5 py-0.5 text-[9px] font-bold text-white hover:brightness-110 whitespace-nowrap"
                >
                  {t('overlay.scorePill', { score: scannerReport.score })}
                </button>
              )}
              {d.tpPrice === null && (
                <button
                  type="button"
                  data-drawing-interactive="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateDrawing(d.id, (obj) =>
                      obj.type === 'graphical_order'
                        ? {
                            ...obj,
                            tpPrice: isLong
                              ? obj.entryPrice + defaultStep * 2
                              : obj.entryPrice - defaultStep * 2,
                          }
                        : obj,
                    );
                  }}
                  className="ml-1 rounded bg-white/15 px-1.5 py-0.5 text-[9px] hover:bg-white/25"
                >
                  +TP
                </button>
              )}
              {d.slPrice === null && (
                <button
                  type="button"
                  data-drawing-interactive="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateDrawing(d.id, (obj) =>
                      obj.type === 'graphical_order'
                        ? {
                            ...obj,
                            slPrice: isLong
                              ? obj.entryPrice - defaultStep
                              : obj.entryPrice + defaultStep,
                          }
                        : obj,
                    );
                  }}
                  className="rounded bg-white/15 px-1.5 py-0.5 text-[9px] hover:bg-white/25"
                >
                  +SL
                </button>
              )}
              <button
                type="button"
                aria-label={t('overlay.deleteOrderAria')}
                data-drawing-interactive="true"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveDrawing(d.id);
                }}
                className="ml-0.5 rounded px-1 py-0.5 text-[10px] text-[#e5e7eb] hover:bg-white/20"
              >
                ✕
              </button>
            </div>
          </foreignObject>
        </g>
      );
    }

    return null;
  };

  // Live preview for in-progress multi-point drawing tools.
  const renderDraftPreview = () => {
    if (draftPoints.length === 0 || !cursorPoint) return null;
    const p1 = pointToCoordinate(draftPoints[0], coordApi);
    const p2 = pointToCoordinate(cursorPoint, coordApi);
    if (!p1 || !p2) return null;

    if (activeTool === 'trendline' || activeTool === 'fibonacci') {
      return (
        <g style={{ pointerEvents: 'none' }}>
          <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#1c1d1f" strokeWidth={1.5} strokeDasharray="4 3" />
          <circle cx={p1.x} cy={p1.y} r={4} fill="#fff" stroke="#1c1d1f" strokeWidth={1.5} />
          <circle cx={p2.x} cy={p2.y} r={4} fill="#fff" stroke="#1c1d1f" strokeWidth={1.5} />
        </g>
      );
    }
    if (activeTool === 'ray') {
      const far = extendRayToBounds(p1, p2, plotWidth, plotHeight);
      return (
        <g style={{ pointerEvents: 'none' }}>
          <line x1={p1.x} y1={p1.y} x2={far.x} y2={far.y} stroke="#1c1d1f" strokeWidth={1.5} strokeDasharray="4 3" />
          <circle cx={p1.x} cy={p1.y} r={4} fill="#fff" stroke="#1c1d1f" strokeWidth={1.5} />
          <circle cx={p2.x} cy={p2.y} r={4} fill="#fff" stroke="#1c1d1f" strokeWidth={1.5} />
        </g>
      );
    }
    if (activeTool === 'rectangle' || activeTool === 'measure') {
      return (
        <rect
          x={Math.min(p1.x, p2.x)}
          y={Math.min(p1.y, p2.y)}
          width={Math.abs(p2.x - p1.x)}
          height={Math.abs(p2.y - p1.y)}
          fill="rgba(28, 29, 31, 0.08)"
          stroke="#1c1d1f"
          strokeWidth={1}
          strokeDasharray="4 3"
          style={{ pointerEvents: 'none' }}
        />
      );
    }
    if (activeTool === 'parallel_channel') {
      if (draftPoints.length === 1) {
        return (
          <line
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            stroke="#4b5563"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            style={{ pointerEvents: 'none' }}
          />
        );
      }
      const b2 = pointToCoordinate(draftPoints[1], coordApi);
      if (!b2) return null;
      const baseSpanX = b2.x - p1.x;
      const t = Math.abs(baseSpanX) > 0.001 ? (p2.x - p1.x) / baseSpanX : 0.5;
      const dy = p2.y - (p1.y + (b2.y - p1.y) * t);
      return (
        <polygon
          points={`${p1.x},${p1.y} ${b2.x},${b2.y} ${b2.x},${b2.y + dy} ${p1.x},${p1.y + dy}`}
          fill="rgba(75, 85, 99, 0.12)"
          stroke="#4b5563"
          strokeWidth={1}
          strokeDasharray="4 3"
          style={{ pointerEvents: 'none' }}
        />
      );
    }
    return null;
  };

  // Status banner text while drawing or picking an order price.
  let bannerText: string | null = null;
  if (pricePick) {
    bannerText = t('overlay.pickPriceBanner', { field: pricePick.field.toUpperCase() });
  } else if (activeTool !== 'cursor') {
    const name = t(TOOL_STATUS_KEYS[activeTool]);
    if (isTwoPointTool(activeTool)) {
      bannerText =
        draftPoints.length === 0
          ? t('overlay.twoPointFirst', { name })
          : t('overlay.twoPointSecond', { name });
    } else if (activeTool === 'parallel_channel') {
      bannerText =
        draftPoints.length === 0
          ? t('overlay.channelFirst')
          : draftPoints.length === 1
            ? t('overlay.channelSecond')
            : t('overlay.channelThird');
    } else {
      bannerText = t('overlay.placeOnePoint', { name });
    }
  }

  return (
    <>
      <div
        ref={overlayRef}
        onPointerDown={handleOverlayPointerDown}
        onPointerMove={handleOverlayPointerMove}
        onPointerUp={handleOverlayPointerUp}
        onPointerCancel={handleOverlayPointerCancel}
        style={{
          top: 0,
          left: 0,
          width: `${plotWidth}px`,
          height: `${plotHeight}px`,
          pointerEvents: isDrawingMode ? 'auto' : 'none',
          cursor: isDrawingMode ? 'crosshair' : 'default',
          touchAction: isDrawingMode ? 'none' : 'auto',
        }}
        className="chart-no-select absolute z-10 overflow-hidden"
      >
        <svg width={plotWidth} height={plotHeight} style={{ display: 'block', pointerEvents: 'none' }}>
          {visibleDrawings.map(renderDrawing)}
          {renderDraftPreview()}
          {snapCoord && (
            <circle
              cx={snapCoord.x}
              cy={snapCoord.y}
              r={5.5}
              fill="none"
              stroke="#1c1d1f"
              strokeWidth={1.5}
              style={{ pointerEvents: 'none' }}
            />
          )}
        </svg>

        {/* Inline text/label editor */}
        {textEditor && (
          <input
            ref={textInputRef}
            id="inline-drawing-text-input"
            type="text"
            data-drawing-keep-active="true"
            value={textEditor.value}
            placeholder={
              textEditor.target === 'text'
                ? t('shape.textPlaceholder')
                : t('overlay.zonePlaceholder')
            }
            onChange={(e) => setTextEditor({ ...textEditor, value: e.target.value })}
            onBlur={commitTextEditor}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTextEditor();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setTextEditor(null);
              }
            }}
            style={{
              left: `${Math.max(4, textEditor.screen.x)}px`,
              top: `${Math.max(4, textEditor.screen.y)}px`,
            }}
            className="absolute z-30 w-44 rounded-[var(--radius-sm)] border border-[var(--accent-dark)] bg-[var(--bg-surface)] px-2 py-1 text-[12px] font-medium text-[var(--text-primary)] shadow-md focus:outline-none"
          />
        )}

      </div>

      {/* Prominent active drawing / price-pick status banner with Cancel (outside z-10 stack so it stays above ChartLegend) */}
      {bannerText && (
        <div
          id="active-tool-banner"
          data-drawing-keep-active="true"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${Math.max(0, plotWidth / 2)}px`,
            maxWidth: `${Math.max(180, plotWidth - 16)}px`,
          }}
          className="pointer-events-auto absolute top-[78px] z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--accent-dark)] px-3 py-1 text-[11px] font-medium text-white shadow-md sm:top-2.5"
        >
          <span className="truncate">{bannerText}</span>
          <button
            id="btn-cancel-mode"
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDraftPoints([]);
              setCursorPoint(null);
              setSnapCoord(null);
              onCancelMode();
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-white/25"
          >
            <span>{t('common.cancel')}</span>
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Y-axis badges strip (non-blocking) */}
      <div
        style={{
          top: 0,
          right: 0,
          width: `${rightAxisWidth}px`,
          height: `${plotHeight}px`,
        }}
        className="pointer-events-none absolute z-10 overflow-hidden"
      >
        {yBadges.map((b) => (
          <div
            key={b.id}
            style={{
              top: `${b.y}px`,
              backgroundColor: b.bg,
              color: b.fg,
            }}
            className="absolute right-0 left-0 flex h-[17px] -translate-y-1/2 items-center px-1.5 text-[10px] font-semibold leading-none tabular-nums"
          >
            <span className="truncate">{b.text}</span>
          </div>
        ))}
      </div>

      {/* X-axis badges strip (non-blocking) */}
      <div
        style={{
          bottom: 0,
          left: 0,
          width: `${plotWidth}px`,
          height: `${bottomAxisHeight}px`,
        }}
        className="pointer-events-none absolute z-10 overflow-hidden"
      >
        {xBadges.map((b) => (
          <div
            key={b.id}
            style={{
              left: `${Math.max(36, Math.min(plotWidth - 36, b.x))}px`,
              backgroundColor: b.bg,
              color: b.fg,
            }}
            className="absolute top-1 -translate-x-1/2 rounded-[2px] px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums whitespace-nowrap"
          >
            {b.text}
          </div>
        ))}
      </div>
    </>
  );
}
