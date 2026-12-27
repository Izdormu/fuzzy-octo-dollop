import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchFuturesPositioning,
  fetchHtfKlines,
  getHigherTimeframe,
  type FuturesPositioningMetrics,
} from '../../services/bybit';
import type { Candle, MarketType, TimeframeId } from '../../types/market';
import type {
  DrawingObject,
  GraphicalOrderDrawing,
  PositionDrawing,
} from '../drawings/types';
import { computeConfluenceScore, evaluateAllDetectors } from './detectors';
import { runLocalMiniBacktest } from './miniBacktest';
import { buildMarketStructureMap } from './structureModel';
import {
  ALL_DETECTOR_IDS,
  createDefaultScannerSettings,
  type DetectorId,
  type OrderScannerReport,
  type ScannerOrderInput,
  type ScannerSettings,
} from './types';

const SCANNER_SETTINGS_KEY = 'bybitview:scanner-settings:v2';
const LEGACY_SCANNER_SETTINGS_KEY = 'bybitview:scanner-settings:v1';
const DRAG_THROTTLE_MS = 90;

function loadScannerSettings(): ScannerSettings {
  const defaults = createDefaultScannerSettings();
  try {
    const raw =
      window.localStorage.getItem(SCANNER_SETTINGS_KEY) ??
      window.localStorage.getItem(LEGACY_SCANNER_SETTINGS_KEY);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw) as {
      enabledDetectors?: Record<string, unknown>;
      lookaheadBars?: unknown;
    };
    const enabled = { ...defaults.enabledDetectors };
    if (parsed.enabledDetectors && typeof parsed.enabledDetectors === 'object') {
      const legacyAtr = parsed.enabledDetectors.atr_rr;
      for (const id of ALL_DETECTOR_IDS) {
        if (typeof parsed.enabledDetectors[id] === 'boolean') {
          enabled[id] = parsed.enabledDetectors[id] as boolean;
        } else if ((id === 'sl_structure' || id === 'tp_obstacles') && typeof legacyAtr === 'boolean') {
          enabled[id] = legacyAtr;
        }
      }
    }
    const lookaheadBars =
      typeof parsed.lookaheadBars === 'number' &&
      Number.isFinite(parsed.lookaheadBars) &&
      parsed.lookaheadBars >= 10 &&
      parsed.lookaheadBars <= 120
        ? Math.round(parsed.lookaheadBars)
        : defaults.lookaheadBars;

    return { enabledDetectors: enabled, lookaheadBars };
  } catch {
    return defaults;
  }
}

function toOrderInput(obj: PositionDrawing | GraphicalOrderDrawing): ScannerOrderInput {
  if (obj.type === 'graphical_order') {
    return {
      id: obj.id,
      sourceType: 'order',
      orderType: obj.orderType,
      direction: obj.side,
      entry: obj.entryPrice,
      sl: obj.slPrice,
      tp: obj.tpPrice,
      risk: obj.risk,
    };
  }
  return {
    id: obj.id,
    sourceType: 'position',
    direction: obj.side,
    entry: obj.entryPrice,
    sl: obj.slPrice,
    tp: obj.tpPrice,
    risk: obj.risk,
  };
}

export interface UseOrderScannerParams {
  marketType: MarketType;
  symbol: string;
  timeframe: TimeframeId;
  precision: number;
  candles: Candle[];
  drawings: DrawingObject[];
  selectedId: string | null;
  isDragging: boolean;
}

export interface UseOrderScannerResult {
  report: OrderScannerReport | null;
  targetDrawing: PositionDrawing | GraphicalOrderDrawing | null;
  isFetchingContext: boolean;
  htfTimeframe: TimeframeId;
  settings: ScannerSettings;
  toggleDetector: (id: DetectorId) => void;
}

export function useOrderScanner({
  marketType,
  symbol,
  timeframe,
  precision,
  candles,
  drawings,
  selectedId,
  isDragging,
}: UseOrderScannerParams): UseOrderScannerResult {
  const [settings, setSettings] = useState<ScannerSettings>(loadScannerSettings);
  const [htfState, setHtfState] = useState<{
    key: string;
    htf: TimeframeId;
    candles: Candle[];
  }>(() => ({
    key: '',
    htf: getHigherTimeframe(timeframe),
    candles: [],
  }));
  const [futuresState, setFuturesState] = useState<{
    key: string;
    metrics: FuturesPositioningMetrics | null;
  }>({ key: '', metrics: null });
  const [isFetchingContext, setIsFetchingContext] = useState(false);

  const contextKey = `${marketType}:${symbol}:${timeframe}`;
  const htfTimeframe = getHigherTimeframe(timeframe);

  // Pick selected position/order if available; otherwise fall back to the most recent visible one.
  const targetDrawing = useMemo<PositionDrawing | GraphicalOrderDrawing | null>(() => {
    const isTradeObj = (d: DrawingObject): d is PositionDrawing | GraphicalOrderDrawing =>
      d.type === 'long_position' || d.type === 'short_position' || d.type === 'graphical_order';

    if (selectedId) {
      const selected = drawings.find((d) => d.id === selectedId);
      if (selected && isTradeObj(selected)) {
        return selected;
      }
    }

    for (let i = drawings.length - 1; i >= 0; i -= 1) {
      const item = drawings[i];
      if (isTradeObj(item) && item.visible) {
        return item;
      }
    }
    return null;
  }, [drawings, selectedId]);

  // Extract explicit mutable primitive fields so SL/TP/Entry drags always trigger re-scoring.
  const tId = targetDrawing?.id ?? null;
  const tDir = targetDrawing?.side ?? null;
  const tEntry = targetDrawing?.entryPrice ?? null;
  const tSl = targetDrawing?.slPrice ?? null;
  const tTp = targetDrawing?.tpPrice ?? null;
  const tSourceType = targetDrawing
    ? targetDrawing.type === 'graphical_order'
      ? 'order'
      : 'position'
    : null;
  const tOrderType =
    targetDrawing && targetDrawing.type === 'graphical_order' ? targetDrawing.orderType : undefined;

  const rawOrderInput = useMemo<ScannerOrderInput | null>(() => {
    if (!targetDrawing) return null;
    return toOrderInput(targetDrawing);
    // Explicitly keyed on all mutable trade fields + market context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tId, tDir, tEntry, tSl, tTp, tSourceType, tOrderType, marketType, symbol, timeframe, targetDrawing]);

  // Leading + trailing throttle while dragging so SL/TP handles stay 60fps AND scores update live.
  const [throttledOrder, setThrottledOrder] = useState<ScannerOrderInput | null>(rawOrderInput);
  const lastEmitRef = useRef(0);
  const trailingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (trailingTimerRef.current !== null) {
      window.clearTimeout(trailingTimerRef.current);
      trailingTimerRef.current = null;
    }

    if (!rawOrderInput || !isDragging) {
      lastEmitRef.current = Date.now();
      setThrottledOrder(rawOrderInput);
      return;
    }

    const now = Date.now();
    const elapsed = now - lastEmitRef.current;
    if (elapsed >= DRAG_THROTTLE_MS) {
      lastEmitRef.current = now;
      setThrottledOrder(rawOrderInput);
    } else {
      trailingTimerRef.current = window.setTimeout(() => {
        trailingTimerRef.current = null;
        lastEmitRef.current = Date.now();
        setThrottledOrder(rawOrderInput);
      }, DRAG_THROTTLE_MS - elapsed);
    }

    return () => {
      if (trailingTimerRef.current !== null) {
        window.clearTimeout(trailingTimerRef.current);
        trailingTimerRef.current = null;
      }
    };
  }, [
    rawOrderInput,
    isDragging,
    tId,
    tDir,
    tEntry,
    tSl,
    tTp,
    tSourceType,
    tOrderType,
    marketType,
    symbol,
    timeframe,
  ]);

  // Fetch HTF candles and futures positioning metrics per market:symbol:tf.
  useEffect(() => {
    if (!targetDrawing) {
      setIsFetchingContext(false);
      return;
    }

    const abortController = new AbortController();
    let active = true;
    setIsFetchingContext(true);

    const loadContext = async () => {
      try {
        const [htfRes, futuresRes] = await Promise.all([
          fetchHtfKlines({
            category: marketType,
            symbol,
            timeframe,
            signal: abortController.signal,
          }),
          marketType === 'linear'
            ? fetchFuturesPositioning({ symbol, signal: abortController.signal })
            : Promise.resolve(null),
        ]);

        if (!active) {
          return;
        }
        setHtfState({ key: contextKey, htf: htfRes.htf, candles: htfRes.candles });
        setFuturesState({ key: contextKey, metrics: futuresRes });
        setIsFetchingContext(false);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (active) {
          setIsFetchingContext(false);
        }
      }
    };

    void loadContext();

    return () => {
      active = false;
      abortController.abort();
    };
  }, [contextKey, marketType, symbol, timeframe, Boolean(targetDrawing)]);

  const toggleDetector = useCallback((id: DetectorId) => {
    setSettings((prev) => {
      const next: ScannerSettings = {
        ...prev,
        enabledDetectors: {
          ...prev.enabledDetectors,
          [id]: !prev.enabledDetectors[id],
        },
      };
      try {
        window.localStorage.setItem(SCANNER_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const htfCandles = useMemo(
    () => (htfState.key === contextKey ? htfState.candles : []),
    [htfState, contextKey],
  );

  // Pre-compute full-chart structure model ONCE per candles/htfCandles/timeframe change.
  const structureMap = useMemo(
    () => buildMarketStructureMap(candles, htfCandles, timeframe),
    [candles, htfCandles, timeframe],
  );

  const report = useMemo<OrderScannerReport | null>(() => {
    if (!throttledOrder || candles.length === 0) {
      return null;
    }

    const futuresMetrics =
      marketType === 'linear' && futuresState.key === contextKey ? futuresState.metrics : null;

    const { detectors, htfBiasKey } = evaluateAllDetectors({
      candles,
      htfCandles,
      htfTimeframe,
      timeframe,
      marketType,
      futuresMetrics,
      order: throttledOrder,
      structureMap,
      precision,
    });

    const { score, subScores, verdict, verdictKey, redFlags } = computeConfluenceScore(
      detectors,
      settings,
    );

    const backtest = runLocalMiniBacktest({
      candles,
      structureMap,
      order: throttledOrder,
      detectors,
      lookaheadBars: settings.lookaheadBars,
    });

    return {
      orderId: throttledOrder.id,
      marketType,
      symbol,
      timeframe,
      direction: throttledOrder.direction,
      sourceType: throttledOrder.sourceType,
      orderType: throttledOrder.orderType,
      entry: throttledOrder.entry,
      sl: throttledOrder.sl,
      tp: throttledOrder.tp,
      score,
      subScores,
      verdict,
      verdictKey,
      htfTimeframe,
      htfBiasKey,
      detectors,
      redFlags,
      backtest,
    };
  }, [
    throttledOrder,
    candles,
    htfCandles,
    structureMap,
    futuresState,
    contextKey,
    htfTimeframe,
    timeframe,
    marketType,
    symbol,
    precision,
    settings,
  ]);

  return {
    report,
    targetDrawing,
    isFetchingContext,
    htfTimeframe,
    settings,
    toggleDetector,
  };
}
