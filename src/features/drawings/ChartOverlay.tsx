import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import type { Candle } from '../../types/market';
import { formatPrice } from '../../utils/formatters';
import {
  FIB_GRAY_PALETTE,
  cloneFibSettings,
  createDrawingId,
  getLineDashArray,
  type DrawingObject,
  type DrawingPoint,
  type DrawingToolId,
  type FibSettings,
  type ParallelChannelDrawing,
  type PositionDrawing,
  type PricePickRequest,
  type RiskConfig,
} from './types';
import {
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
  symbol: string;
  precision: number;
  drawings: DrawingObject[];
  activeTool: DrawingToolId;
  selectedId: string | null;
  magnetEnabled: boolean;
  hideAll: boolean;
  lockAll: boolean;
  fibTemplate: FibSettings;
  defaultRisk: RiskConfig;
  pricePick: PricePickRequest | null;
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
  onOpenSettings: (id: string) => void;
}

type DragMode =
  | { kind: 'point'; drawingId: string; pointIndex: number }
  | { kind: 'move'; drawingId: string; startPoint: DrawingPoint; original: DrawingObject }
  | { kind: 'pos_entry'; drawingId: string }
  | { kind: 'pos_sl'; drawingId: string }
  | { kind: 'pos_tp'; drawingId: string }
  | { kind: 'pos_left'; drawingId: string }
  | { kind: 'pos_right'; drawingId: string }
  | { kind: 'pos_move'; drawingId: string; startTime: number; startPrice: number; original: PositionDrawing }
  | { kind: 'ord_entry'; drawingId: string }
  | { kind: 'ord_sl'; drawingId: string }
  | { kind: 'ord_tp'; drawingId: string };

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

export function ChartOverlay({
  bridge,
  symbol,
  precision,
  drawings,
  activeTool,
  selectedId,
  magnetEnabled,
  hideAll,
  lockAll,
  fibTemplate,
  defaultRisk,
  pricePick,
  onAddDrawing,
  onUpdateDrawing,
  onCommitHistorySnapshot,
  onRemoveDrawing,
  onSelectDrawing,
  onFinishTool,
  onOpenSettings,
}: ChartOverlayProps) {
  const { chart, series, candles, plotWidth, plotHeight, rightAxisWidth, bottomAxisHeight, viewportTick } =
    bridge;

  // Trigger coordinate recomputation on every viewportTick.
  void viewportTick;

  const [draftPoints, setDraftPoints] = useState<DrawingPoint[]>([]);
  const [cursorPoint, setCursorPoint] = useState<DrawingPoint | null>(null);
  const [snapCoord, setSnapCoord] = useState<ScreenPoint | null>(null);
  const [textEditor, setTextEditor] = useState<InlineTextEditorState | null>(null);

  const dragRef = useRef<DragMode | null>(null);
  const dragSnapshotRef = useRef<DrawingObject[] | null>(null);
  const dragDidMoveRef = useRef(false);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const baseAsset = extractBaseAsset(symbol);
  const isDrawingMode = activeTool !== 'cursor' || pricePick !== null;

  const coordApi: ChartCoordApi | null =
    chart && series && candles.length > 0 && plotWidth > 0 && plotHeight > 0
      ? { chart, series, candles, plotWidth, plotHeight }
      : null;

  // Clear in-progress multi-click draft when active tool changes.
  useEffect(() => {
    setDraftPoints([]);
    setCursorPoint(null);
    setSnapCoord(null);
  }, [activeTool, pricePick]);

  // Autofocus inline text input when opened.
  useEffect(() => {
    if (textEditor) {
      window.requestAnimationFrame(() => textInputRef.current?.focus());
    }
  }, [textEditor]);

  // Cancel unfinished multi-click drawing on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftPoints([]);
        setTextEditor(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Expose helper to finish inline text creation or editing.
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

  // Global window pointer handlers for reliable dragging even outside SVG bounds.
  useEffect(() => {
    const handleWindowMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const el = overlayRef.current;
      if (!drag || !el || !coordApi) {
        return;
      }
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const conv = coordinateToPoint(x, y, coordApi, magnetEnabled);
      if (!conv) return;

      dragDidMoveRef.current = true;
      setSnapCoord(conv.snappedCoord ?? null);
      const pt = conv.point;

      onUpdateDrawing(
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
          if (obj.type === 'long_position' || obj.type === 'short_position') {
            if (drag.kind === 'pos_entry') {
              const diff = pt.price - obj.entryPrice;
              return { ...obj, entryPrice: pt.price, slPrice: obj.slPrice + diff, tpPrice: obj.tpPrice + diff };
            }
            if (drag.kind === 'pos_sl') return { ...obj, slPrice: pt.price };
            if (drag.kind === 'pos_tp') return { ...obj, tpPrice: pt.price };
            if (drag.kind === 'pos_left') {
              return { ...obj, startTime: Math.min(pt.time, obj.endTime - inferBarIntervalSeconds(candles)) };
            }
            if (drag.kind === 'pos_right') {
              return { ...obj, endTime: Math.max(pt.time, obj.startTime + inferBarIntervalSeconds(candles)) };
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

    const handleWindowUp = () => {
      if (dragRef.current && dragDidMoveRef.current && dragSnapshotRef.current) {
        onCommitHistorySnapshot(dragSnapshotRef.current);
      }
      dragRef.current = null;
      dragSnapshotRef.current = null;
      dragDidMoveRef.current = false;
      setSnapCoord(null);
    };

    window.addEventListener('pointermove', handleWindowMove);
    window.addEventListener('pointerup', handleWindowUp);
    window.addEventListener('pointercancel', handleWindowUp);
    return () => {
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', handleWindowUp);
      window.removeEventListener('pointercancel', handleWindowUp);
    };
  }, [coordApi, magnetEnabled, candles, onUpdateDrawing, onCommitHistorySnapshot]);

  const startDrag = (mode: DragMode, e: ReactPointerEvent, obj: DrawingObject) => {
    if (lockAll || obj.locked || isDrawingMode) {
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    onSelectDrawing(obj.id);
    dragRef.current = mode;
    dragSnapshotRef.current = JSON.parse(JSON.stringify(drawings)) as DrawingObject[];
    dragDidMoveRef.current = false;
  };

  const handleOverlayPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!coordApi || !isDrawingMode) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const conv = coordinateToPoint(x, y, coordApi, magnetEnabled);
    if (!conv) {
      setCursorPoint(null);
      setSnapCoord(null);
      return;
    }
    setCursorPoint(conv.point);
    setSnapCoord(conv.snappedCoord ?? null);
  };

  const handleOverlayClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!coordApi) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Cursor mode click on empty background deselects active object.
    if (!isDrawingMode) {
      if (e.target === e.currentTarget) {
        onSelectDrawing(null);
      }
      return;
    }

    const conv = coordinateToPoint(x, y, coordApi, magnetEnabled);
    if (!conv) return;
    const pt = conv.point;

    // OrdersPanel "Pick on chart" mode
    if (pricePick) {
      pricePick.onPick(pt.price, pt.time);
      return;
    }

    const interval = inferBarIntervalSeconds(candles);
    const visRange = getVisiblePriceRange(coordApi);
    const step = visRange ? visRange.span * 0.1 : pt.price * 0.015;

    // 1-click tools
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
        screen: { x: Math.min(x, plotWidth - 180), y: Math.min(y, plotHeight - 44) },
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
        style: { color: '#1c1d1f', lineWidth: 1, lineStyle: 'solid' },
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
        style: { color: '#1c1d1f', lineWidth: 1, lineStyle: 'solid' },
        createdAt: Date.now(),
      });
      onFinishTool();
      return;
    }

    // 2-click tools
    if (
      activeTool === 'trendline' ||
      activeTool === 'ray' ||
      activeTool === 'fibonacci' ||
      activeTool === 'rectangle' ||
      activeTool === 'measure'
    ) {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
        return;
      }
      const p1 = draftPoints[0];
      const p2 = pt;
      if (activeTool === 'trendline') {
        onAddDrawing({
          id: createDrawingId('tl'),
          type: 'trendline',
          points: [p1, p2],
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
          style: { color: '#4b5563', lineWidth: fibTemplate.lineWidth, lineStyle: fibTemplate.lineStyle },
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
      onFinishTool();
      return;
    }

    // 3-click tool: Parallel Channel
    if (activeTool === 'parallel_channel') {
      if (draftPoints.length < 2) {
        setDraftPoints([...draftPoints, pt]);
        return;
      }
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
      onFinishTool();
    }
  };

  if (!coordApi || hideAll) {
    return null;
  }

  const visibleDrawings = drawings.filter((d) => d.visible);
  const handleRadius = 4.5;

  // Collect axis badges to render cleanly in the right Y-axis and bottom X-axis strips.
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
    <circle
      key={key}
      cx={cx}
      cy={cy}
      r={handleRadius}
      fill="#ffffff"
      stroke="#1c1d1f"
      strokeWidth={1.5}
      style={{ pointerEvents: 'auto', cursor }}
      onPointerDown={onPointerDown}
    />
  );

  const renderDrawing = (d: DrawingObject) => {
    const isSelected = d.id === selectedId;
    const isLocked = lockAll || d.locked;
    const dash = getLineDashArray(d.style.lineStyle, d.style.lineWidth);
    const interactiveStyle = { pointerEvents: 'auto' as const, cursor: isLocked ? 'default' : 'move' };
    const hitStrokeStyle = { pointerEvents: 'stroke' as const, cursor: isLocked ? 'default' : 'pointer' };

    const handleSelect = (e: ReactMouseEvent) => {
      if (isDrawingMode) return;
      e.stopPropagation();
      onSelectDrawing(d.id);
    };

    if (d.type === 'trendline') {
      const p1 = pointToCoordinate(d.points[0], coordApi);
      const p2 = pointToCoordinate(d.points[1], coordApi);
      if (!p1 || !p2) return null;
      return (
        <g key={d.id} onClick={handleSelect}>
          <line
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            stroke="transparent"
            strokeWidth={12}
            style={hitStrokeStyle}
            onPointerDown={(e) =>
              startDrag({ kind: 'move', drawingId: d.id, startPoint: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point ?? d.points[0], original: d }, e, d)
            }
          />
          <line
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            stroke={d.style.color}
            strokeWidth={d.style.lineWidth}
            strokeDasharray={dash}
            style={{ pointerEvents: 'none' }}
          />
          {isSelected && !isLocked && (
            <>
              {renderHandle(p1.x, p1.y, 'h1', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d))}
              {renderHandle(p2.x, p2.y, 'h2', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d))}
            </>
          )}
        </g>
      );
    }

    if (d.type === 'ray') {
      const p1 = pointToCoordinate(d.points[0], coordApi);
      const p2 = pointToCoordinate(d.points[1], coordApi);
      if (!p1 || !p2) return null;
      const far = extendRayToBounds(p1, p2, plotWidth, plotHeight);
      return (
        <g key={d.id} onClick={handleSelect}>
          <line
            x1={p1.x}
            y1={p1.y}
            x2={far.x}
            y2={far.y}
            stroke="transparent"
            strokeWidth={12}
            style={hitStrokeStyle}
            onPointerDown={(e) =>
              startDrag({ kind: 'move', drawingId: d.id, startPoint: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point ?? d.points[0], original: d }, e, d)
            }
          />
          <line
            x1={p1.x}
            y1={p1.y}
            x2={far.x}
            y2={far.y}
            stroke={d.style.color}
            strokeWidth={d.style.lineWidth}
            strokeDasharray={dash}
            style={{ pointerEvents: 'none' }}
          />
          {isSelected && !isLocked && (
            <>
              {renderHandle(p1.x, p1.y, 'h1', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d))}
              {renderHandle(p2.x, p2.y, 'h2', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d))}
            </>
          )}
        </g>
      );
    }

    if (d.type === 'horizontal_line') {
      const y = priceToCoordinate(d.point.price, coordApi);
      if (y === null) return null;
      return (
        <g key={d.id} onClick={handleSelect}>
          <line
            x1={0}
            y1={y}
            x2={plotWidth}
            y2={y}
            stroke="transparent"
            strokeWidth={12}
            style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize' }}
            onPointerDown={(e) =>
              startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d)
            }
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
          {isSelected && !isLocked && renderHandle(plotWidth * 0.5, y, 'hc', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d), 'ns-resize')}
        </g>
      );
    }

    if (d.type === 'horizontal_ray') {
      const p = pointToCoordinate(d.point, coordApi);
      if (!p) return null;
      return (
        <g key={d.id} onClick={handleSelect}>
          <line
            x1={p.x}
            y1={p.y}
            x2={plotWidth}
            y2={p.y}
            stroke="transparent"
            strokeWidth={12}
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
          {isSelected && !isLocked && renderHandle(p.x, p.y, 'h1', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d))}
        </g>
      );
    }

    if (d.type === 'vertical_line') {
      const x = timeToCoordinate(d.point.time, coordApi);
      if (x === null) return null;
      return (
        <g key={d.id} onClick={handleSelect}>
          <line
            x1={x}
            y1={0}
            x2={x}
            y2={plotHeight}
            stroke="transparent"
            strokeWidth={12}
            style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ew-resize' }}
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
          {isSelected && !isLocked && renderHandle(x, plotHeight * 0.5, 'hc', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d), 'ew-resize')}
        </g>
      );
    }

    if (d.type === 'parallel_channel') {
      const p1 = pointToCoordinate(d.points[0], coordApi);
      const p2 = pointToCoordinate(d.points[1], coordApi);
      const p3 = pointToCoordinate(d.points[2], coordApi);
      if (!p1 || !p2 || !p3) return null;
      // Offset parallel boundary using vertical difference at p3 projected onto baseline.
      const baseSpanX = p2.x - p1.x;
      const t = Math.abs(baseSpanX) > 0.001 ? (p3.x - p1.x) / baseSpanX : 0.5;
      const baseAtP3Y = p1.y + (p2.y - p1.y) * t;
      const dy = p3.y - baseAtP3Y;
      const q1 = { x: p1.x, y: p1.y + dy };
      const q2 = { x: p2.x, y: p2.y + dy };
      const poly = `${p1.x},${p1.y} ${p2.x},${p2.y} ${q2.x},${q2.y} ${q1.x},${q1.y}`;
      const mid1 = { x: p1.x, y: p1.y + dy / 2 };
      const mid2 = { x: p2.x, y: p2.y + dy / 2 };
      return (
        <g key={d.id} onClick={handleSelect}>
          <polygon
            points={poly}
            fill={d.style.color}
            fillOpacity={d.style.fillOpacity ?? 0.1}
            style={interactiveStyle}
            onPointerDown={(e) =>
              startDrag({ kind: 'move', drawingId: d.id, startPoint: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point ?? d.points[0], original: d }, e, d)
            }
          />
          <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={d.style.color} strokeWidth={d.style.lineWidth} strokeDasharray={dash} style={{ pointerEvents: 'none' }} />
          <line x1={q1.x} y1={q1.y} x2={q2.x} y2={q2.y} stroke={d.style.color} strokeWidth={d.style.lineWidth} strokeDasharray={dash} style={{ pointerEvents: 'none' }} />
          <line x1={mid1.x} y1={mid1.y} x2={mid2.x} y2={mid2.y} stroke={d.style.color} strokeWidth={1} strokeDasharray="4 4" opacity={0.55} style={{ pointerEvents: 'none' }} />
          {isSelected && !isLocked && (
            <>
              {renderHandle(p1.x, p1.y, 'h1', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d))}
              {renderHandle(p2.x, p2.y, 'h2', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d))}
              {renderHandle(p3.x, p3.y, 'h3', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 2 }, e, d), 'ns-resize')}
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
        <g
          key={d.id}
          onClick={handleSelect}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onOpenSettings(d.id);
          }}
        >
          {/* Band fills between consecutive enabled levels */}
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
                  style={{ pointerEvents: 'auto', cursor: isLocked ? 'default' : 'pointer' }}
                  onPointerDown={(e) =>
                    startDrag({ kind: 'move', drawingId: d.id, startPoint: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point ?? d.points[0], original: d }, e, d)
                  }
                />
              );
            })}

          {/* Baseline diagonal */}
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

          {/* Horizontal Fib level lines & labels */}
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
                  strokeWidth={8}
                  style={hitStrokeStyle}
                  onPointerDown={(e) =>
                    startDrag({ kind: 'move', drawingId: d.id, startPoint: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point ?? d.points[0], original: d }, e, d)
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

          {isSelected && !isLocked && (
            <>
              {renderHandle(p1.x, p1.y, 'h1', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d))}
              {renderHandle(p2.x, p2.y, 'h2', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d))}
            </>
          )}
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
        <g
          key={d.id}
          onClick={handleSelect}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!isLocked) {
              setTextEditor({
                mode: 'edit',
                drawingId: d.id,
                point: d.points[0],
                screen: { x: x + 8, y: y + h / 2 - 14 },
                value: d.label,
                target: 'rectangle_label',
              });
            }
          }}
        >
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
            style={interactiveStyle}
            onPointerDown={(e) =>
              startDrag({ kind: 'move', drawingId: d.id, startPoint: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point ?? d.points[0], original: d }, e, d)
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
              {renderHandle(p1.x, p1.y, 'h1', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d))}
              {renderHandle(p2.x, p2.y, 'h2', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d))}
            </>
          )}
        </g>
      );
    }

    if (d.type === 'text') {
      const p = pointToCoordinate(d.point, coordApi);
      if (!p) return null;
      return (
        <g
          key={d.id}
          onClick={handleSelect}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!isLocked) {
              setTextEditor({
                mode: 'edit',
                drawingId: d.id,
                point: d.point,
                screen: { x: p.x, y: p.y - 12 },
                value: d.text,
                target: 'text',
              });
            }
          }}
        >
          <text
            x={p.x}
            y={p.y}
            fill={d.style.color}
            fontSize={d.fontSize}
            fontWeight={600}
            style={{ pointerEvents: 'auto', cursor: isLocked ? 'default' : 'move', userSelect: 'none' }}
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
      const labelY = isUp ? y - 6 : y + h + 28;
      const measureLabel = `${deltaPrice >= 0 ? '+' : ''}${formatPrice(deltaPrice, precision)} (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(2)}%) · ${bars}b · ${duration}`;
      const pillWidth = Math.max(152, Math.ceil(measureLabel.length * 6.1 + 18));
      return (
        <g key={d.id} onClick={handleSelect}>
          <rect
            x={x}
            y={y}
            width={Math.max(2, w)}
            height={Math.max(2, h)}
            fill={fill}
            stroke={stroke}
            strokeWidth={1}
            strokeDasharray="4 3"
            style={interactiveStyle}
            onPointerDown={(e) =>
              startDrag({ kind: 'move', drawingId: d.id, startPoint: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point ?? d.points[0], original: d }, e, d)
            }
          />
          <g transform={`translate(${x + w / 2}, ${labelY})`} style={{ pointerEvents: 'none' }}>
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
              {renderHandle(p1.x, p1.y, 'h1', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 0 }, e, d))}
              {renderHandle(p2.x, p2.y, 'h2', (e) => startDrag({ kind: 'point', drawingId: d.id, pointIndex: 1 }, e, d))}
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
      const width = Math.max(60, rightX - leftX);
      const tpTop = Math.min(yEntry, yTp);
      const tpH = Math.max(1, Math.abs(yTp - yEntry));
      const slTop = Math.min(yEntry, ySl);
      const slH = Math.max(1, Math.abs(ySl - yEntry));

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
      const entryLabel = `Entry: ${formatPrice(d.entryPrice, precision)} | R:R ${m.riskReward !== null ? m.riskReward.toFixed(2) : '—'} | Size: ${m.positionQty !== null ? `${formatQty(m.positionQty)} ${baseAsset}` : '—'}`;

      return (
        <g
          key={d.id}
          onClick={handleSelect}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onOpenSettings(d.id);
          }}
        >
          {/* TP zone */}
          <rect
            x={leftX}
            y={tpTop}
            width={width}
            height={tpH}
            fill={tpFill}
            stroke={tpStroke}
            strokeWidth={isSelected ? 1.5 : 1}
            style={interactiveStyle}
            onPointerDown={(e) =>
              startDrag({
                kind: 'pos_move',
                drawingId: d.id,
                startTime: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point.time ?? d.startTime,
                startPrice: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point.price ?? d.entryPrice,
                original: d,
              }, e, d)
            }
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
            style={interactiveStyle}
            onPointerDown={(e) =>
              startDrag({
                kind: 'pos_move',
                drawingId: d.id,
                startTime: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point.time ?? d.startTime,
                startPrice: coordinateToPoint(e.clientX - (overlayRef.current?.getBoundingClientRect().left ?? 0), e.clientY - (overlayRef.current?.getBoundingClientRect().top ?? 0), coordApi, false)?.point.price ?? d.entryPrice,
                original: d,
              }, e, d)
            }
          />
          {/* Entry line */}
          <line x1={leftX} y1={yEntry} x2={leftX + width} y2={yEntry} stroke="#1c1d1f" strokeWidth={1.5} style={{ pointerEvents: 'none' }} />

          {/* Compact pill labels */}
          <text
            x={leftX + width / 2}
            y={tpTop + 12}
            fill={d.monochrome ? '#141517' : '#145c3c'}
            fontSize={10}
            fontWeight={700}
            textAnchor="middle"
            style={{ pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}
          >
            {tpLabel}
          </text>
          <text
            x={leftX + width / 2}
            y={slTop + slH - 5}
            fill={d.monochrome ? '#141517' : '#8a2d2d'}
            fontSize={10}
            fontWeight={700}
            textAnchor="middle"
            style={{ pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}
          >
            {slLabel}
          </text>
          <g transform={`translate(${leftX + width / 2}, ${yEntry})`} style={{ pointerEvents: 'none' }}>
            <rect
              x={-Math.max(196, Math.ceil(entryLabel.length * 5.6 + 16)) / 2}
              y={-9}
              width={Math.max(196, Math.ceil(entryLabel.length * 5.6 + 16))}
              height={18}
              rx={3}
              fill="#1c1d1f"
            />
            <text
              x={0}
              y={3}
              fill="#ffffff"
              fontSize={9.5}
              fontWeight={600}
              textAnchor="middle"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {entryLabel}
            </text>
          </g>

          {(m.slInvalid || m.tpInvalid) && (
            <text
              x={leftX + 4}
              y={Math.min(tpTop, slTop) - 4}
              fill="#b84a4a"
              fontSize={10}
              fontWeight={700}
              style={{ pointerEvents: 'none' }}
            >
              ⚠ Inverted SL/TP
            </text>
          )}

          {isSelected && !isLocked && (
            <>
              {renderHandle(leftX + width / 2, yTp, 'tp', (e) => startDrag({ kind: 'pos_tp', drawingId: d.id }, e, d), 'ns-resize')}
              {renderHandle(leftX + width / 2, ySl, 'sl', (e) => startDrag({ kind: 'pos_sl', drawingId: d.id }, e, d), 'ns-resize')}
              {renderHandle(leftX, tpTop + tpH / 2, 'l', (e) => startDrag({ kind: 'pos_left', drawingId: d.id }, e, d), 'ew-resize')}
              {renderHandle(leftX + width, tpTop + tpH / 2, 'r', (e) => startDrag({ kind: 'pos_right', drawingId: d.id }, e, d), 'ew-resize')}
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

      const badgeText = `${d.side.toUpperCase()} ${d.orderType.toUpperCase()} · R:R ${
        m.riskReward !== null ? m.riskReward.toFixed(2) : '—'
      }${m.positionQty !== null ? ` · ${formatQty(m.positionQty)} ${baseAsset}` : ''}`;

      const slBadgeText = `SL ${m.slDistancePct !== null ? `${m.slDistancePct.toFixed(2)}%` : ''} ${m.netLossUsd !== null ? formatUsd(-m.netLossUsd, true) : ''}${m.slInvalid ? ' ⚠' : ''}`;
      const tpBadgeText = `TP ${m.tpDistancePct !== null ? `+${m.tpDistancePct.toFixed(2)}%` : ''} ${m.netProfitUsd !== null ? formatUsd(m.netProfitUsd, true) : ''}${m.tpInvalid ? ' ⚠' : ''}`;
      const slBadgeW = Math.max(120, Math.ceil(slBadgeText.length * 6.0 + 16));
      const tpBadgeW = Math.max(120, Math.ceil(tpBadgeText.length * 6.0 + 16));

      const ySl = d.slPrice !== null ? priceToCoordinate(d.slPrice, coordApi) : null;
      const yTp = d.tpPrice !== null ? priceToCoordinate(d.tpPrice, coordApi) : null;

      return (
        <g
          key={d.id}
          onClick={handleSelect}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onOpenSettings(d.id);
          }}
        >
          {/* SL Line */}
          {ySl !== null && d.slPrice !== null && (
            <g>
              <line
                x1={0}
                y1={ySl}
                x2={plotWidth}
                y2={ySl}
                stroke="transparent"
                strokeWidth={12}
                style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize' }}
                onPointerDown={(e) => startDrag({ kind: 'ord_sl', drawingId: d.id }, e, d)}
              />
              <line x1={0} y1={ySl} x2={plotWidth} y2={ySl} stroke={slColor} strokeWidth={1.25} strokeDasharray="5 3" style={{ pointerEvents: 'none' }} />
              <g transform={`translate(12, ${ySl})`} style={{ pointerEvents: 'auto', cursor: isLocked ? 'default' : 'ns-resize' }} onPointerDown={(e) => startDrag({ kind: 'ord_sl', drawingId: d.id }, e, d)}>
                <rect x={0} y={-9} width={slBadgeW} height={18} rx={3} fill={slColor} />
                <text x={6} y={3} fill="#fff" fontSize={10} fontWeight={600} style={{ fontVariantNumeric: 'tabular-nums' }}>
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
                strokeWidth={12}
                style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize' }}
                onPointerDown={(e) => startDrag({ kind: 'ord_tp', drawingId: d.id }, e, d)}
              />
              <line x1={0} y1={yTp} x2={plotWidth} y2={yTp} stroke={tpColor} strokeWidth={1.25} strokeDasharray="5 3" style={{ pointerEvents: 'none' }} />
              <g transform={`translate(12, ${yTp})`} style={{ pointerEvents: 'auto', cursor: isLocked ? 'default' : 'ns-resize' }} onPointerDown={(e) => startDrag({ kind: 'ord_tp', drawingId: d.id }, e, d)}>
                <rect x={0} y={-9} width={tpBadgeW} height={18} rx={3} fill={tpColor} />
                <text x={6} y={3} fill="#fff" fontSize={10} fontWeight={600} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {tpBadgeText}
                </text>
              </g>
            </g>
          )}

          {/* Entry Line */}
          <line
            x1={0}
            y1={yEntry}
            x2={plotWidth}
            y2={yEntry}
            stroke="transparent"
            strokeWidth={12}
            style={{ pointerEvents: 'stroke', cursor: isLocked ? 'default' : 'ns-resize' }}
            onPointerDown={(e) => startDrag({ kind: 'ord_entry', drawingId: d.id }, e, d)}
          />
          <line
            x1={0}
            y1={yEntry}
            x2={plotWidth}
            y2={yEntry}
            stroke={entryColor}
            strokeWidth={isSelected ? 2 : 1.5}
            style={{ pointerEvents: 'none' }}
          />

          {/* Interactive Entry Badge (+TP, +SL, Delete) */}
          <foreignObject x={12} y={yEntry - 12} width={Math.max(280, plotWidth - 24)} height={24} style={{ pointerEvents: 'none' }}>
            <div className="inline-flex items-center gap-1 rounded-[4px] bg-[#1c1d1f] px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm tabular-nums pointer-events-auto">
              <span
                onPointerDown={(e) => startDrag({ kind: 'ord_entry', drawingId: d.id }, e, d)}
                className="cursor-ns-resize whitespace-nowrap"
              >
                {badgeText}
              </span>
              {d.tpPrice === null && (
                <button
                  type="button"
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
                aria-label="Delete order"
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

  // Render live preview for in-progress multi-click tools.
  const renderDraftPreview = () => {
    if (draftPoints.length === 0 || !cursorPoint) return null;
    const p1 = pointToCoordinate(draftPoints[0], coordApi);
    const p2 = pointToCoordinate(cursorPoint, coordApi);
    if (!p1 || !p2) return null;

    if (activeTool === 'trendline' || activeTool === 'fibonacci') {
      return (
        <line
          x1={p1.x}
          y1={p1.y}
          x2={p2.x}
          y2={p2.y}
          stroke="#1c1d1f"
          strokeWidth={1.5}
          strokeDasharray="4 3"
          style={{ pointerEvents: 'none' }}
        />
      );
    }
    if (activeTool === 'ray') {
      const far = extendRayToBounds(p1, p2, plotWidth, plotHeight);
      return (
        <line
          x1={p1.x}
          y1={p1.y}
          x2={far.x}
          y2={far.y}
          stroke="#1c1d1f"
          strokeWidth={1.5}
          strokeDasharray="4 3"
          style={{ pointerEvents: 'none' }}
        />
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

  return (
    <>
      {/* Main SVG drawing layer strictly inside chart plot area */}
      <div
        ref={overlayRef}
        onPointerMove={handleOverlayPointerMove}
        onClick={handleOverlayClick}
        style={{
          top: 0,
          left: 0,
          width: `${plotWidth}px`,
          height: `${plotHeight}px`,
          pointerEvents: isDrawingMode ? 'auto' : 'none',
          cursor: isDrawingMode ? 'crosshair' : 'default',
        }}
        className="absolute z-10 overflow-hidden"
      >
        <svg
          width={plotWidth}
          height={plotHeight}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          {visibleDrawings.map(renderDrawing)}
          {renderDraftPreview()}
          {snapCoord && (
            <circle
              cx={snapCoord.x}
              cy={snapCoord.y}
              r={5}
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
            value={textEditor.value}
            placeholder={textEditor.target === 'text' ? 'Enter note...' : 'Zone label...'}
            onChange={(e) => setTextEditor({ ...textEditor, value: e.target.value })}
            onBlur={commitTextEditor}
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

        {/* Active tool / pick hint badge */}
        {pricePick && (
          <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-[var(--accent-dark)] px-3 py-1 text-[11px] font-medium text-white shadow">
            Click chart to pick {pricePick.field.toUpperCase()} price (Esc to cancel)
          </div>
        )}
      </div>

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
