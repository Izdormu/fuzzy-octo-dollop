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
import {
  ALL_DETECTOR_IDS,
  createDefaultScannerSettings,
  type DetectorId,
  type OrderScannerReport,
  type ScannerOrderInput,
  type ScannerSettings,
} from './types';

const SCANNER_SETTINGS_KEY = 'bybitview:scanner-settings:v1';
const DRAG_DEBOUNCE_MS = 150;

function loadScannerSettings(): ScannerSettings {
  const defaults = createDefaultScannerSettings();
  try {
    const raw = window.localStorage.getItem(SCANNER_SETTINGS_KEY);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<ScannerSettings>;
    const enabled = { ...defaults.enabledDetectors };
    if (parsed.enabledDetectors && typeof parsed.enabledDetectors === 'object') {
      for (const id of ALL_DETECTOR_IDS) {
        if (typeof parsed.enabledDetectors[id] === 'boolean') {
          enabled[id] = parsed.enabledDetectors[id];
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

  const rawOrderInput = useMemo<ScannerOrderInput | null>(
    () => (targetDrawing ? toOrderInput(targetDrawing) : null),
    [targetDrawing],
  );

  // Debounce updates while dragging so Entry/SL/TP dragging remains 60fps.
  const [debouncedOrder, setDebouncedOrder] = useState<ScannerOrderInput | null>(rawOrderInput);
  const debounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (!rawOrderInput || !isDragging) {
      setDebouncedOrder(rawOrderInput);
      return;
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      setDebouncedOrder(rawOrderInput);
    }, DRAG_DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [rawOrderInput, isDragging]);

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

  const report = useMemo<OrderScannerReport | null>(() => {
    if (!debouncedOrder || candles.length === 0) {
      return null;
    }

    const htfCandles = htfState.key === contextKey ? htfState.candles : [];
    const futuresMetrics =
      marketType === 'linear' && futuresState.key === contextKey ? futuresState.metrics : null;

    const { detectors, htfBiasKey } = evaluateAllDetectors({
      candles,
      htfCandles,
      htfTimeframe,
      timeframe,
      marketType,
      futuresMetrics,
      order: debouncedOrder,
    });

    const { score, verdict, verdictKey, redFlags } = computeConfluenceScore(detectors, settings);

    const backtest = runLocalMiniBacktest({
      candles,
      order: debouncedOrder,
      detectors,
      lookaheadBars: settings.lookaheadBars,
    });

    return {
      orderId: debouncedOrder.id,
      marketType,
      symbol,
      timeframe,
      direction: debouncedOrder.direction,
      sourceType: debouncedOrder.sourceType,
      orderType: debouncedOrder.orderType,
      entry: debouncedOrder.entry,
      sl: debouncedOrder.sl,
      tp: debouncedOrder.tp,
      score,
      verdict,
      verdictKey,
      htfTimeframe,
      htfBiasKey,
      detectors,
      redFlags,
      backtest,
    };
  }, [
    debouncedOrder,
    candles,
    htfState,
    futuresState,
    contextKey,
    htfTimeframe,
    timeframe,
    marketType,
    symbol,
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
