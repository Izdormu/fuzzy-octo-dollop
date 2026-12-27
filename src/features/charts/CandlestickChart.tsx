import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import type {
  Candle,
  IndicatorSettings,
  LegendSnapshot,
  MarketType,
  PeriodStats,
} from '../../types/market';
import { formatVolume } from '../../utils/formatters';
import { calculateEMA, calculateSMA, computePeriodStats } from '../../utils/indicators';
import type { ChartOverlayBridge } from '../drawings/ChartOverlay';
import type { PriceScaleModeId } from '../drawings/types';
import { ChartLegend } from './ChartLegend';

const SMA_PERIOD = 20;
const EMA_PERIOD = 50;
const DEFAULT_VISIBLE_BARS_MOBILE = 60;
const DEFAULT_VISIBLE_BARS_DESKTOP = 140;
const MOBILE_BREAKPOINT_PX = 640;

const NORMAL_SCROLL = {
  mouseWheel: true,
  pressedMouseMove: true,
  horzTouchDrag: true,
  vertTouchDrag: true,
} as const;

const NORMAL_SCALE = {
  axisPressedMouseMove: {
    time: true,
    price: true,
  },
  axisDoubleClickReset: {
    time: true,
    price: true,
  },
  mouseWheel: true,
  pinch: true,
} as const;

function toLightweightPriceScaleMode(mode: PriceScaleModeId): PriceScaleMode {
  if (mode === 'log') {
    return PriceScaleMode.Logarithmic;
  }
  if (mode === 'percent') {
    return PriceScaleMode.Percentage;
  }
  return PriceScaleMode.Normal;
}

export interface CandlestickChartHandle {
  applyLiveCandle: (candle: Candle) => void;
}

interface CandlestickChartProps {
  symbol: string;
  marketType: MarketType;
  timeframeLabel: string;
  precision: number;
  candles: Candle[];
  datasetKey: string;
  datasetVersion: number;
  indicators: IndicatorSettings;
  priceScaleMode: PriceScaleModeId;
  autoScaleSignal: number;
  onAutoScaleChange?: (auto: boolean) => void;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onPeriodStatsChange: (stats: PeriodStats | null) => void;
  interactionLocked?: boolean;
  onEmptyPlotTap?: () => void;
  renderOverlay?: (bridge: ChartOverlayBridge) => ReactNode;
}

interface AxisDimensions {
  rightWidth: number;
  bottomHeight: number;
  totalWidth: number;
  totalHeight: number;
}

function formatTickMark(time: Time, tickMarkType: TickMarkType): string | null {
  if (typeof time !== 'number') {
    return null;
  }
  const date = new Date(time * 1000);
  if (tickMarkType === TickMarkType.Year) {
    return String(date.getFullYear());
  }
  if (tickMarkType === TickMarkType.Month) {
    return date.toLocaleDateString('en-US', { month: 'short' });
  }
  if (tickMarkType === TickMarkType.DayOfMonth) {
    return String(date.getDate());
  }
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export const CandlestickChart = forwardRef<CandlestickChartHandle, CandlestickChartProps>(
  function CandlestickChart(
    {
      symbol,
      marketType,
      timeframeLabel,
      precision,
      candles,
      datasetKey,
      datasetVersion,
      indicators,
      priceScaleMode,
      autoScaleSignal,
      onAutoScaleChange,
      isLoading,
      error,
      onRetry,
      onPeriodStatsChange,
      interactionLocked = false,
      onEmptyPlotTap,
      renderOverlay,
    },
    ref,
  ) {
    const { t } = useTranslation();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const smaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const emaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const priceLineRef = useRef<IPriceLine | null>(null);

    const candlesRef = useRef<Candle[]>([]);
    const lookupRef = useRef<Map<number, LegendSnapshot>>(new Map());
    const hoveredTimeRef = useRef<number | null>(null);
    const lastSmaRef = useRef<number | null>(null);
    const lastEmaRef = useRef<number | null>(null);
    const prevEmaRef = useRef<number | null>(null);
    const syncRafRef = useRef<number | null>(null);
    const onEmptyPlotTapRef = useRef(onEmptyPlotTap);
    const onAutoScaleChangeRef = useRef(onAutoScaleChange);
    const interactionLockedRef = useRef(interactionLocked);
    const emptyTapDownRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
    const lastPriceAxisTapRef = useRef<{ time: number; y: number } | null>(null);
    const resetCameraToLatestPriceRef = useRef<() => void>(() => {});
    const axisDimsRef = useRef<AxisDimensions>({
      rightWidth: 68,
      bottomHeight: 26,
      totalWidth: 0,
      totalHeight: 0,
    });

    const [legend, setLegend] = useState<LegendSnapshot>({
      candle: null,
      sma20: null,
      ema50: null,
    });
    const [latestVolume, setLatestVolume] = useState<number | null>(null);
    const [axisDims, setAxisDims] = useState<AxisDimensions>({
      rightWidth: 68,
      bottomHeight: 26,
      totalWidth: 0,
      totalHeight: 0,
    });
    const [viewportTick, setViewportTick] = useState(0);
    const [appliedDataset, setAppliedDataset] = useState<{ key: string; version: number }>({
      key: '',
      version: -1,
    });

    const syncAutoScaleState = useCallback(() => {
      const chart = chartRef.current;
      if (!chart) {
        return;
      }
      const auto = Boolean(chart.priceScale('right').options().autoScale);
      onAutoScaleChangeRef.current?.(auto);
    }, []);

    const syncAxisDimensions = useCallback(() => {
      const chart = chartRef.current;
      const container = containerRef.current;
      if (!chart || !container) {
        return;
      }
      const rightWidth = Math.max(56, Math.round(chart.priceScale('right').width()));
      const bottomHeight = Math.max(22, Math.round(chart.timeScale().height()));
      const totalWidth = Math.floor(container.clientWidth);
      const totalHeight = Math.floor(container.clientHeight);
      axisDimsRef.current = { rightWidth, bottomHeight, totalWidth, totalHeight };
      setAxisDims((prev) =>
        prev.rightWidth === rightWidth &&
        prev.bottomHeight === bottomHeight &&
        prev.totalWidth === totalWidth &&
        prev.totalHeight === totalHeight
          ? prev
          : { rightWidth, bottomHeight, totalWidth, totalHeight },
      );
    }, []);

    useEffect(() => {
      onEmptyPlotTapRef.current = onEmptyPlotTap;
    }, [onEmptyPlotTap]);

    useEffect(() => {
      onAutoScaleChangeRef.current = onAutoScaleChange;
    }, [onAutoScaleChange]);

    useEffect(() => {
      interactionLockedRef.current = interactionLocked;
    }, [interactionLocked]);

    const scheduleOverlaySync = useCallback(() => {
      if (syncRafRef.current !== null) {
        return;
      }
      syncRafRef.current = window.requestAnimationFrame(() => {
        syncRafRef.current = null;
        syncAxisDimensions();
        syncAutoScaleState();
        setViewportTick((t) => t + 1);
      });
    }, [syncAxisDimensions, syncAutoScaleState]);

    const resetCameraToLatestPrice = useCallback(() => {
      const chart = chartRef.current;
      if (!chart) {
        return;
      }
      const list = candlesRef.current;
      chart.priceScale('right').applyOptions({ autoScale: true });
      chart.priceScale('volume').applyOptions({ autoScale: true });

      if (list.length > 0) {
        const containerWidth = containerRef.current?.clientWidth ?? 1280;
        const visibleBars =
          containerWidth < MOBILE_BREAKPOINT_PX
            ? DEFAULT_VISIBLE_BARS_MOBILE
            : DEFAULT_VISIBLE_BARS_DESKTOP;
        const halfBars = Math.max(10, Math.round(visibleBars / 2));
        const lastIdx = list.length - 1;
        chart.timeScale().setVisibleLogicalRange({
          from: lastIdx - halfBars,
          to: lastIdx + halfBars,
        });
      }

      chart.priceScale('right').applyOptions({ autoScale: true });
      window.requestAnimationFrame(() => {
        syncAxisDimensions();
        syncAutoScaleState();
        setViewportTick((t) => t + 1);
        window.requestAnimationFrame(() => {
          syncAxisDimensions();
          syncAutoScaleState();
          setViewportTick((t) => t + 1);
        });
      });
    }, [syncAxisDimensions, syncAutoScaleState]);

    useEffect(() => {
      resetCameraToLatestPriceRef.current = resetCameraToLatestPrice;
    }, [resetCameraToLatestPrice]);

    const getLatestSnapshot = (): LegendSnapshot => {
      const list = candlesRef.current;
      if (list.length === 0) {
        return { candle: null, sma20: null, ema50: null };
      }
      const latest = list[list.length - 1];
      return lookupRef.current.get(latest.time) ?? {
        candle: latest,
        sma20: lastSmaRef.current,
        ema50: lastEmaRef.current,
      };
    };

    // Initialize chart instance once and keep it resized via ResizeObserver.
    useEffect(() => {
      const container = containerRef.current;
      if (!container) {
        return;
      }

      const chart = createChart(container, {
        width: container.clientWidth,
        height: container.clientHeight,
        layout: {
          background: { type: ColorType.Solid, color: '#f0f1f3' },
          textColor: '#4b5563',
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          fontSize: 11,
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: '#e2e4e7' },
          horzLines: { color: '#e2e4e7' },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: {
            color: '#9ca3af',
            width: 1,
            style: LineStyle.Dashed,
            labelBackgroundColor: '#1c1d1f',
          },
          horzLine: {
            color: '#9ca3af',
            width: 1,
            style: LineStyle.Dashed,
            labelBackgroundColor: '#1c1d1f',
          },
        },
        rightPriceScale: {
          borderColor: '#c5c9d0',
          minimumWidth: container.clientWidth < MOBILE_BREAKPOINT_PX ? 58 : 68,
          scaleMargins: {
            top: 0.08,
            bottom: 0.16,
          },
        },
        handleScroll: NORMAL_SCROLL,
        handleScale: NORMAL_SCALE,
        timeScale: {
          borderColor: '#c5c9d0',
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 6,
          tickMarkFormatter: formatTickMark,
        },
      });

      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceScaleId: 'volume',
        priceFormat: { type: 'volume' },
        color: 'rgba(140, 145, 155, 0.30)',
        priceLineVisible: false,
        lastValueVisible: false,
      });

      chart.priceScale('volume').applyOptions({
        scaleMargins: {
          top: 0.78,
          bottom: 0,
        },
      });

      const smaSeries = chart.addSeries(LineSeries, {
        color: '#4b5563',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 3,
      });

      const emaSeries = chart.addSeries(LineSeries, {
        color: '#9ca3af',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 3,
      });

      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#ffffff',
        downColor: '#1a1b1d',
        borderVisible: true,
        borderUpColor: '#1a1b1d',
        borderDownColor: '#1a1b1d',
        wickUpColor: '#1a1b1d',
        wickDownColor: '#1a1b1d',
        priceLineVisible: false,
        lastValueVisible: false,
      });

      chartRef.current = chart;
      candleSeriesRef.current = candleSeries;
      volumeSeriesRef.current = volumeSeries;
      smaSeriesRef.current = smaSeries;
      emaSeriesRef.current = emaSeries;

      const handleCrosshairMove = (param: { time?: Time }) => {
        if (typeof param.time !== 'number') {
          hoveredTimeRef.current = null;
          setLegend(getLatestSnapshot());
          return;
        }
        hoveredTimeRef.current = param.time;
        const point = lookupRef.current.get(param.time);
        if (point) {
          setLegend(point);
        }
      };

      const handleVisibleRangeChange = () => {
        scheduleOverlaySync();
      };

      // Sync SVG overlay during vertical Y-axis dragging (mouse & touch) and wheel zooming.
      const handlePointerDrag = (event: PointerEvent) => {
        if (event.buttons > 0 || event.pointerType === 'touch') {
          scheduleOverlaySync();
        }
      };
      const handleTouchMove = () => {
        scheduleOverlaySync();
      };
      const handleWheel = (event: WheelEvent) => {
        if (!interactionLockedRef.current) {
          const rect = container.getBoundingClientRect();
          const localX = event.clientX - rect.left;
          const localY = event.clientY - rect.top;
          const dims = axisDimsRef.current;
          const plotW = Math.max(0, dims.totalWidth - dims.rightWidth);
          const plotH = Math.max(0, dims.totalHeight - dims.bottomHeight);
          if (localX > plotW && localY >= 0 && localY < plotH) {
            const ps = chart.priceScale('right');
            const range = ps.getVisibleRange();
            if (range && Number.isFinite(range.from) && Number.isFinite(range.to) && range.to > range.from) {
              event.preventDefault();
              event.stopPropagation();
              const center = (range.from + range.to) / 2;
              const half = (range.to - range.from) / 2;
              const factor = event.deltaY > 0 ? 1.12 : 1 / 1.12;
              const nextHalf = Math.max(1e-8, half * factor);
              ps.setAutoScale(false);
              ps.setVisibleRange({
                from: center - nextHalf,
                to: center + nextHalf,
              });
              syncAutoScaleState();
              scheduleOverlaySync();
              return;
            }
          }
        }
        scheduleOverlaySync();
      };
      const handleDblClick = (event: MouseEvent) => {
        const rect = container.getBoundingClientRect();
        const localX = event.clientX - rect.left;
        const localY = event.clientY - rect.top;
        const dims = axisDimsRef.current;
        const plotW = Math.max(0, dims.totalWidth - dims.rightWidth);
        const plotH = Math.max(0, dims.totalHeight - dims.bottomHeight);
        if (!interactionLockedRef.current && localX > plotW && localY >= 0 && localY < plotH) {
          resetCameraToLatestPriceRef.current();
          window.requestAnimationFrame(() => {
            resetCameraToLatestPriceRef.current();
          });
          return;
        }
        window.requestAnimationFrame(() => {
          syncAutoScaleState();
          scheduleOverlaySync();
        });
      };

      const handleContainerPointerDown = (event: PointerEvent) => {
        const target = event.target as Element | null;
        if (target && target.closest('[data-drawing-interactive="true"]')) {
          emptyTapDownRef.current = null;
          return;
        }
        emptyTapDownRef.current = {
          x: event.clientX,
          y: event.clientY,
          pointerId: event.pointerId,
        };
      };

      const handleContainerPointerUp = (event: PointerEvent) => {
        syncAutoScaleState();
        scheduleOverlaySync();
        const down = emptyTapDownRef.current;
        emptyTapDownRef.current = null;
        if (!down || down.pointerId !== event.pointerId) {
          return;
        }
        const dist = Math.hypot(event.clientX - down.x, event.clientY - down.y);
        const rect = container.getBoundingClientRect();
        const localX = event.clientX - rect.left;
        const localY = event.clientY - rect.top;
        const dims = axisDimsRef.current;
        const maxPlotX = Math.max(0, dims.totalWidth - dims.rightWidth);
        const maxPlotY = Math.max(0, dims.totalHeight - dims.bottomHeight);

        if (
          !interactionLockedRef.current &&
          event.pointerType !== 'mouse' &&
          dist < 10 &&
          localX > maxPlotX &&
          localY >= 0 &&
          localY <= maxPlotY
        ) {
          const now = Date.now();
          const prev = lastPriceAxisTapRef.current;
          if (prev && now - prev.time < 360 && Math.abs(localY - prev.y) < 36) {
            lastPriceAxisTapRef.current = null;
            resetCameraToLatestPriceRef.current();
            return;
          }
          lastPriceAxisTapRef.current = { time: now, y: localY };
          return;
        }

        if (dist >= 7) {
          return;
        }
        if (localX >= 0 && localX <= maxPlotX && localY >= 0 && localY <= maxPlotY) {
          onEmptyPlotTapRef.current?.();
        }
      };

      const handleContainerPointerCancel = () => {
        emptyTapDownRef.current = null;
      };

      chart.subscribeCrosshairMove(handleCrosshairMove);
      chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleRangeChange);
      container.addEventListener('pointerdown', handleContainerPointerDown);
      container.addEventListener('pointermove', handlePointerDrag);
      container.addEventListener('pointerup', handleContainerPointerUp);
      container.addEventListener('pointercancel', handleContainerPointerCancel);
      container.addEventListener('touchmove', handleTouchMove, { passive: true });
      container.addEventListener('wheel', handleWheel, { passive: false });
      container.addEventListener('dblclick', handleDblClick);

      const resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) {
          return;
        }
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({
            width: Math.floor(width),
            height: Math.floor(height),
            rightPriceScale: {
              minimumWidth: width < MOBILE_BREAKPOINT_PX ? 58 : 68,
            },
          });
          scheduleOverlaySync();
        }
      });

      resizeObserver.observe(container);
      scheduleOverlaySync();

      return () => {
        if (syncRafRef.current !== null) {
          window.cancelAnimationFrame(syncRafRef.current);
          syncRafRef.current = null;
        }
        resizeObserver.disconnect();
        chart.unsubscribeCrosshairMove(handleCrosshairMove);
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleRangeChange);
        container.removeEventListener('pointerdown', handleContainerPointerDown);
        container.removeEventListener('pointermove', handlePointerDrag);
        container.removeEventListener('pointerup', handleContainerPointerUp);
        container.removeEventListener('pointercancel', handleContainerPointerCancel);
        container.removeEventListener('touchmove', handleTouchMove);
        container.removeEventListener('wheel', handleWheel);
        container.removeEventListener('dblclick', handleDblClick);
        priceLineRef.current = null;
        chart.remove();
        chartRef.current = null;
        candleSeriesRef.current = null;
        volumeSeriesRef.current = null;
        smaSeriesRef.current = null;
        emaSeriesRef.current = null;
      };
    }, [scheduleOverlaySync, syncAutoScaleState]);

    // Temporarily lock chart pan/zoom while drawing, picking an order price, or dragging handles.
    useEffect(() => {
      const chart = chartRef.current;
      if (!chart) {
        return;
      }

      const restoreChartInteraction = () => {
        if (chartRef.current) {
          chartRef.current.applyOptions({
            handleScroll: NORMAL_SCROLL,
            handleScale: NORMAL_SCALE,
          });
        }
      };

      if (interactionLocked) {
        chart.applyOptions({ handleScroll: false, handleScale: false });
      } else {
        restoreChartInteraction();
      }

      window.addEventListener('blur', restoreChartInteraction);
      return () => {
        window.removeEventListener('blur', restoreChartInteraction);
        restoreChartInteraction();
      };
    }, [interactionLocked]);

    // Load historical dataset when REST response arrives.
    useEffect(() => {
      const chart = chartRef.current;
      const candleSeries = candleSeriesRef.current;
      const volumeSeries = volumeSeriesRef.current;
      const smaSeries = smaSeriesRef.current;
      const emaSeries = emaSeriesRef.current;

      if (!chart || !candleSeries || !volumeSeries || !smaSeries || !emaSeries) {
        return;
      }

      if (candles.length === 0) {
        candlesRef.current = [];
        lookupRef.current.clear();
        hoveredTimeRef.current = null;
        lastSmaRef.current = null;
        lastEmaRef.current = null;
        prevEmaRef.current = null;
        candleSeries.setData([]);
        volumeSeries.setData([]);
        smaSeries.setData([]);
        emaSeries.setData([]);
        if (priceLineRef.current) {
          candleSeries.removePriceLine(priceLineRef.current);
          priceLineRef.current = null;
        }
        chart.priceScale('right').applyOptions({ autoScale: true });
        syncAutoScaleState();
        setLegend({ candle: null, sma20: null, ema50: null });
        setLatestVolume(null);
        setAppliedDataset({ key: '', version: -1 });
        scheduleOverlaySync();
        return;
      }

      const minMove = Number((1 / Math.pow(10, precision)).toFixed(precision));
      candleSeries.applyOptions({
        priceFormat: { type: 'price', precision, minMove },
      });
      smaSeries.applyOptions({
        priceFormat: { type: 'price', precision, minMove },
      });
      emaSeries.applyOptions({
        priceFormat: { type: 'price', precision, minMove },
      });

      const clonedCandles = candles.slice();
      const latest = clonedCandles[clonedCandles.length - 1];
      const smaPoints = calculateSMA(clonedCandles, SMA_PERIOD);
      const emaPoints = calculateEMA(clonedCandles, EMA_PERIOD);

      const smaByTime = new Map<number, number>();
      for (let i = 0; i < smaPoints.length; i += 1) {
        smaByTime.set(smaPoints[i].time, smaPoints[i].value);
      }
      const emaByTime = new Map<number, number>();
      for (let i = 0; i < emaPoints.length; i += 1) {
        emaByTime.set(emaPoints[i].time, emaPoints[i].value);
      }

      const lookup = new Map<number, LegendSnapshot>();
      for (let i = 0; i < clonedCandles.length; i += 1) {
        const c = clonedCandles[i];
        lookup.set(c.time, {
          candle: c,
          sma20: smaByTime.get(c.time) ?? null,
          ema50: emaByTime.get(c.time) ?? null,
        });
      }

      candlesRef.current = clonedCandles;
      lookupRef.current = lookup;
      hoveredTimeRef.current = null;
      lastSmaRef.current = smaPoints.length > 0 ? smaPoints[smaPoints.length - 1].value : null;
      lastEmaRef.current = emaPoints.length > 0 ? emaPoints[emaPoints.length - 1].value : null;
      prevEmaRef.current = emaPoints.length > 1 ? emaPoints[emaPoints.length - 2].value : null;

      // Update the existing price line before setData so the previous symbol's price never skews scaling.
      if (priceLineRef.current) {
        priceLineRef.current.applyOptions({ price: latest.close });
      }

      candleSeries.setData(
        clonedCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );
      volumeSeries.setData(
        clonedCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: 'rgba(140, 145, 155, 0.30)',
        })),
      );
      smaSeries.setData(
        smaPoints.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        })),
      );
      emaSeries.setData(
        emaPoints.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        })),
      );

      if (!priceLineRef.current) {
        priceLineRef.current = candleSeries.createPriceLine({
          price: latest.close,
          color: '#6b7280',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          axisLabelColor: '#6b7280',
          axisLabelTextColor: '#ffffff',
          title: '',
        });
      }

      resetCameraToLatestPrice();
      setAppliedDataset({ key: datasetKey, version: datasetVersion });
      setLegend(getLatestSnapshot());
      setLatestVolume(latest.volume);
      onPeriodStatsChange(computePeriodStats(clonedCandles));
    }, [
      candles,
      datasetKey,
      datasetVersion,
      precision,
      onPeriodStatsChange,
      scheduleOverlaySync,
      syncAutoScaleState,
      resetCameraToLatestPrice,
    ]);

    // Toggle series visibility without resetting zoom or data.
    useEffect(() => {
      smaSeriesRef.current?.applyOptions({ visible: indicators.sma20 });
      emaSeriesRef.current?.applyOptions({ visible: indicators.ema50 });
      volumeSeriesRef.current?.applyOptions({ visible: indicators.volume });
    }, [indicators]);

    // Apply Normal / Logarithmic / Percentage right price scale mode.
    useEffect(() => {
      const chart = chartRef.current;
      if (!chart) {
        return;
      }
      chart.priceScale('right').applyOptions({
        mode: toLightweightPriceScaleMode(priceScaleMode),
      });
      scheduleOverlaySync();
    }, [priceScaleMode, scheduleOverlaySync]);

    // Re-enable auto-scaling and center the latest candle on user demand ("Auto").
    useEffect(() => {
      if (autoScaleSignal === 0) {
        return;
      }
      resetCameraToLatestPrice();
    }, [autoScaleSignal, resetCameraToLatestPrice]);

    // Expose imperative WS tick handler so updates never re-render the full candle array.
    useImperativeHandle(ref, () => ({
      applyLiveCandle(incoming: Candle) {
        const candleSeries = candleSeriesRef.current;
        const volumeSeries = volumeSeriesRef.current;
        const smaSeries = smaSeriesRef.current;
        const emaSeries = emaSeriesRef.current;
        const list = candlesRef.current;

        if (!candleSeries || !volumeSeries || !smaSeries || !emaSeries || list.length === 0) {
          return;
        }

        const last = list[list.length - 1];
        if (incoming.time < last.time) {
          return;
        }

        const isNewBar = incoming.time > last.time;
        if (isNewBar) {
          if (lastEmaRef.current !== null) {
            prevEmaRef.current = lastEmaRef.current;
          }
          list.push(incoming);
        } else {
          list[list.length - 1] = incoming;
        }

        const timestamp = incoming.time as UTCTimestamp;
        candleSeries.update({
          time: timestamp,
          open: incoming.open,
          high: incoming.high,
          low: incoming.low,
          close: incoming.close,
        });
        volumeSeries.update({
          time: timestamp,
          value: incoming.volume,
          color: 'rgba(140, 145, 155, 0.30)',
        });

        let nextSma: number | null = null;
        if (list.length >= SMA_PERIOD) {
          let sum = 0;
          for (let i = list.length - SMA_PERIOD; i < list.length; i += 1) {
            sum += list[i].close;
          }
          nextSma = sum / SMA_PERIOD;
          smaSeries.update({ time: timestamp, value: nextSma });
        }

        let nextEma: number | null = null;
        if (list.length >= EMA_PERIOD) {
          if (prevEmaRef.current !== null) {
            const multiplier = 2 / (EMA_PERIOD + 1);
            nextEma = (incoming.close - prevEmaRef.current) * multiplier + prevEmaRef.current;
          } else {
            let sum = 0;
            for (let i = list.length - EMA_PERIOD; i < list.length; i += 1) {
              sum += list[i].close;
            }
            nextEma = sum / EMA_PERIOD;
          }
          emaSeries.update({ time: timestamp, value: nextEma });
        }

        lastSmaRef.current = nextSma;
        lastEmaRef.current = nextEma;

        const snapshot: LegendSnapshot = {
          candle: incoming,
          sma20: nextSma,
          ema50: nextEma,
        };
        lookupRef.current.set(incoming.time, snapshot);

        if (priceLineRef.current) {
          priceLineRef.current.applyOptions({ price: incoming.close });
        }

        if (hoveredTimeRef.current === null || hoveredTimeRef.current === incoming.time) {
          setLegend(snapshot);
        }

        setLatestVolume(incoming.volume);
        onPeriodStatsChange(computePeriodStats(list));
        scheduleOverlaySync();
      },
    }));

    const plotWidth = Math.max(0, axisDims.totalWidth - axisDims.rightWidth);
    const plotHeight = Math.max(0, axisDims.totalHeight - axisDims.bottomHeight);

    return (
      <div
        data-chart-canvas="true"
        className="chart-no-select relative flex-1 min-w-0 min-h-0 overflow-hidden bg-[var(--bg-canvas)]"
      >
        <div
          ref={containerRef}
          className="h-full w-full touch-none"
        />

        {renderOverlay &&
          candlesRef.current.length > 0 &&
          appliedDataset.version === datasetVersion &&
          appliedDataset.key === datasetKey &&
          renderOverlay({
            chart: chartRef.current,
            series: candleSeriesRef.current,
            candles: candlesRef.current,
            plotWidth,
            plotHeight,
            rightAxisWidth: axisDims.rightWidth,
            bottomAxisHeight: axisDims.bottomHeight,
            viewportTick,
          })}

        <ChartLegend
          symbol={symbol}
          timeframeLabel={timeframeLabel}
          marketType={marketType}
          precision={precision}
          indicators={indicators}
          snapshot={legend}
        />

        {indicators.volume && latestVolume !== null && !error && (
          <div
            id="volume-axis-badge"
            style={{
              width: `${axisDims.rightWidth}px`,
              bottom: `${axisDims.bottomHeight}px`,
            }}
            className="pointer-events-none absolute right-0 z-10 flex h-[18px] items-center justify-start bg-[var(--accent-black)] px-1.5 text-[11px] font-bold leading-none text-white tabular-nums"
          >
            <span className="truncate">{formatVolume(latestVolume)}</span>
          </div>
        )}

        {isLoading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--bg-canvas)]/70 backdrop-blur-[1px]">
            <div className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-[12px] font-medium text-[var(--text-primary)] shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--text-muted)]" />
              <span>{t('chart.loading')}</span>
            </div>
          </div>
        )}

        {error && !isLoading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--bg-canvas)]/90 px-4">
            <div className="flex max-w-md flex-col items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4 text-center shadow-sm">
              <AlertCircle className="h-6 w-6 text-[var(--text-muted)]" aria-hidden="true" />
              <p className="text-[13px] font-medium text-[var(--text-primary)]">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-dark)] px-4 py-2 text-[13px] font-semibold text-white transition-transform active:scale-[0.97] hover:bg-[var(--accent-dark-hover)] sm:min-h-0 sm:px-3.5 sm:py-1.5 sm:text-[12px]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {t('chart.tryAgain')}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  },
);
