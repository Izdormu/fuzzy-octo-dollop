import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_RISK_CONFIG,
  cloneFibSettings,
  createDefaultFibSettings,
  createDrawingId,
  type DrawingObject,
  type DrawingToolId,
  type FibSettings,
  type GraphicalOrderDrawing,
  type MagnetMode,
  type PositionDrawing,
  type RiskConfig,
  type StoredMarketDrawingsRecord,
} from './types';

const DRAWINGS_KEY_PREFIX = 'bybitview:drawings:v1:';
const FIB_TEMPLATE_KEY = 'bybitview:fib-template:v1';
const RISK_DEFAULTS_KEY = 'bybitview:risk-defaults:v1';
const MAX_HISTORY = 50;

function safeReadJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode failures.
  }
}

function loadMarketDrawings(marketKey: string): DrawingObject[] {
  const data = safeReadJson<DrawingObject[]>(`${DRAWINGS_KEY_PREFIX}${marketKey}`);
  return Array.isArray(data) ? data : [];
}

function loadFibTemplate(): FibSettings {
  const data = safeReadJson<FibSettings>(FIB_TEMPLATE_KEY);
  if (data && Array.isArray(data.levels) && data.levels.length > 0) {
    return cloneFibSettings(data);
  }
  return createDefaultFibSettings();
}

function loadRiskDefaults(): RiskConfig {
  const data = safeReadJson<Partial<RiskConfig>>(RISK_DEFAULTS_KEY);
  if (data && typeof data === 'object') {
    return {
      depositUsdt:
        typeof data.depositUsdt === 'number' && data.depositUsdt > 0
          ? data.depositUsdt
          : DEFAULT_RISK_CONFIG.depositUsdt,
      riskMode: data.riskMode === 'usd' ? 'usd' : 'percent',
      riskValue:
        typeof data.riskValue === 'number' && data.riskValue > 0
          ? data.riskValue
          : DEFAULT_RISK_CONFIG.riskValue,
      leverage:
        typeof data.leverage === 'number' && data.leverage >= 1
          ? data.leverage
          : DEFAULT_RISK_CONFIG.leverage,
      feePercent:
        typeof data.feePercent === 'number' && data.feePercent >= 0
          ? data.feePercent
          : DEFAULT_RISK_CONFIG.feePercent,
    };
  }
  return { ...DEFAULT_RISK_CONFIG };
}

/**
 * Utility exposed for the future Analytics tab to read all saved planned orders/positions.
 */
export function loadAllStoredPositionsAndOrders(): StoredMarketDrawingsRecord[] {
  const results: StoredMarketDrawingsRecord[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(DRAWINGS_KEY_PREFIX)) {
        continue;
      }
      const marketKey = key.slice(DRAWINGS_KEY_PREFIX.length);
      const list = loadMarketDrawings(marketKey);
      const ordersAndPositions = list.filter(
        (d) =>
          d.type === 'long_position' ||
          d.type === 'short_position' ||
          d.type === 'graphical_order',
      );
      if (ordersAndPositions.length > 0) {
        results.push({ marketKey, objects: ordersAndPositions });
      }
    }
  } catch {
    return results;
  }
  return results;
}

function cloneDrawings(list: DrawingObject[]): DrawingObject[] {
  return JSON.parse(JSON.stringify(list)) as DrawingObject[];
}

export function useDrawingsStore(marketKey: string) {
  const [drawings, setDrawings] = useState<DrawingObject[]>(() => loadMarketDrawings(marketKey));
  const [activeTool, setActiveTool] = useState<DrawingToolId>('cursor');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [magnetMode, setMagnetMode] = useState<MagnetMode>('off');
  const [stayInDrawingMode, setStayInDrawingMode] = useState(false);
  const [hideAll, setHideAll] = useState(false);
  const [lockAll, setLockAll] = useState(false);

  const cycleMagnetMode = useCallback(() => {
    setMagnetMode((prev) => (prev === 'off' ? 'weak' : prev === 'weak' ? 'strong' : 'off'));
  }, []);
  const [fibTemplate, setFibTemplate] = useState<FibSettings>(() => loadFibTemplate());
  const [defaultRisk, setDefaultRiskState] = useState<RiskConfig>(() => loadRiskDefaults());

  const [historyVersion, setHistoryVersion] = useState(0);
  const pastRef = useRef<DrawingObject[][]>([]);
  const futureRef = useRef<DrawingObject[][]>([]);
  const marketKeyRef = useRef(marketKey);

  // Switch drawing layer seamlessly when market:symbol changes.
  useEffect(() => {
    if (marketKeyRef.current === marketKey) {
      return;
    }
    marketKeyRef.current = marketKey;
    const loaded = loadMarketDrawings(marketKey);
    pastRef.current = [];
    futureRef.current = [];
    setHistoryVersion((v) => v + 1);
    setDrawings(loaded);
    setSelectedId(null);
    setActiveTool('cursor');
  }, [marketKey]);

  // Persist current market drawings to localStorage whenever they change.
  useEffect(() => {
    safeWriteJson(`${DRAWINGS_KEY_PREFIX}${marketKeyRef.current}`, drawings);
  }, [drawings]);

  const pushPast = useCallback((snapshot: DrawingObject[]) => {
    pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), cloneDrawings(snapshot)];
    futureRef.current = [];
    setHistoryVersion((v) => v + 1);
  }, []);

  const commitHistorySnapshot = useCallback(
    (snapshotBeforeChange: DrawingObject[]) => {
      pushPast(snapshotBeforeChange);
    },
    [pushPast],
  );

  const addDrawing = useCallback(
    (drawing: DrawingObject) => {
      setDrawings((prev) => {
        pushPast(prev);
        return [...prev, drawing];
      });
      setSelectedId(drawing.id);
    },
    [pushPast],
  );

  const updateDrawing = useCallback(
    (
      id: string,
      updater: (obj: DrawingObject) => DrawingObject,
      recordHistory = true,
    ) => {
      setDrawings((prev) => {
        const idx = prev.findIndex((item) => item.id === id);
        if (idx === -1) {
          return prev;
        }
        if (recordHistory) {
          pushPast(prev);
        }
        const next = prev.slice();
        next[idx] = updater(prev[idx]);
        return next;
      });
    },
    [pushPast],
  );

  const removeDrawing = useCallback(
    (id: string) => {
      setDrawings((prev) => {
        if (!prev.some((d) => d.id === id)) {
          return prev;
        }
        pushPast(prev);
        return prev.filter((d) => d.id !== id);
      });
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [pushPast],
  );

  const duplicateDrawing = useCallback(
    (id: string, priceOffset = 0, timeOffset = 0) => {
      let clonedId: string | null = null;
      setDrawings((prev) => {
        const source = prev.find((d) => d.id === id);
        if (!source) {
          return prev;
        }
        pushPast(prev);
        const copy = JSON.parse(JSON.stringify(source)) as DrawingObject;
        copy.id = createDrawingId(copy.type);
        copy.createdAt = Date.now();
        copy.locked = false;

        if ('point' in copy) {
          copy.point = {
            time: copy.point.time + timeOffset,
            price: copy.point.price + priceOffset,
          };
        } else if ('points' in copy) {
          copy.points = copy.points.map((p) => ({
            time: p.time + timeOffset,
            price: p.price + priceOffset,
          })) as typeof copy.points;
        } else if (copy.type === 'long_position' || copy.type === 'short_position') {
          copy.startTime += timeOffset;
          copy.endTime += timeOffset;
          copy.entryPrice += priceOffset;
          copy.slPrice += priceOffset;
          copy.tpPrice += priceOffset;
        } else if (copy.type === 'graphical_order') {
          copy.entryPrice += priceOffset;
          if (copy.slPrice !== null) copy.slPrice += priceOffset;
          if (copy.tpPrice !== null) copy.tpPrice += priceOffset;
        }

        clonedId = copy.id;
        return [...prev, copy];
      });
      if (clonedId) {
        setSelectedId(clonedId);
      }
    },
    [pushPast],
  );

  const clearAll = useCallback(() => {
    setDrawings((prev) => {
      if (prev.length === 0) {
        return prev;
      }
      pushPast(prev);
      return [];
    });
    setSelectedId(null);
  }, [pushPast]);

  const undo = useCallback(() => {
    const past = pastRef.current;
    if (past.length === 0) {
      return;
    }
    const previous = past[past.length - 1];
    pastRef.current = past.slice(0, -1);
    setDrawings((current) => {
      futureRef.current = [...futureRef.current.slice(-(MAX_HISTORY - 1)), cloneDrawings(current)];
      return previous;
    });
    setSelectedId(null);
    setHistoryVersion((v) => v + 1);
  }, []);

  const redo = useCallback(() => {
    const future = futureRef.current;
    if (future.length === 0) {
      return;
    }
    const nextState = future[future.length - 1];
    futureRef.current = future.slice(0, -1);
    setDrawings((current) => {
      pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), cloneDrawings(current)];
      return nextState;
    });
    setSelectedId(null);
    setHistoryVersion((v) => v + 1);
  }, []);

  const saveFibTemplate = useCallback((template: FibSettings) => {
    const cloned = cloneFibSettings(template);
    setFibTemplate(cloned);
    safeWriteJson(FIB_TEMPLATE_KEY, cloned);
  }, []);

  const resetFibTemplate = useCallback((): FibSettings => {
    const fresh = createDefaultFibSettings();
    setFibTemplate(fresh);
    safeWriteJson(FIB_TEMPLATE_KEY, fresh);
    return fresh;
  }, []);

  const setDefaultRisk = useCallback((next: RiskConfig) => {
    setDefaultRiskState(next);
    safeWriteJson(RISK_DEFAULTS_KEY, next);
  }, []);

  const convertPositionToOrder = useCallback(
    (id: string) => {
      let newId: string | null = null;
      setDrawings((prev) => {
        const idx = prev.findIndex((d) => d.id === id);
        if (idx === -1) return prev;
        const target = prev[idx];
        if (target.type !== 'long_position' && target.type !== 'short_position') {
          return prev;
        }
        pushPast(prev);
        const order: GraphicalOrderDrawing = {
          id: createDrawingId('ord'),
          type: 'graphical_order',
          side: target.side,
          orderType: 'limit',
          entryPrice: target.entryPrice,
          slPrice: target.slPrice,
          tpPrice: target.tpPrice,
          createdTime: target.startTime,
          risk: { ...target.risk },
          monochrome: target.monochrome,
          locked: target.locked,
          visible: target.visible,
          style: { ...target.style },
          createdAt: Date.now(),
        };
        newId = order.id;
        const next = prev.slice();
        next[idx] = order;
        return next;
      });
      if (newId) setSelectedId(newId);
    },
    [pushPast],
  );

  const convertOrderToPosition = useCallback(
    (id: string, defaultSpanSec: number, defaultPriceStep: number) => {
      let newId: string | null = null;
      setDrawings((prev) => {
        const idx = prev.findIndex((d) => d.id === id);
        if (idx === -1) return prev;
        const target = prev[idx];
        if (target.type !== 'graphical_order') {
          return prev;
        }
        pushPast(prev);
        const fallbackSl =
          target.side === 'long'
            ? target.entryPrice - defaultPriceStep
            : target.entryPrice + defaultPriceStep;
        const fallbackTp =
          target.side === 'long'
            ? target.entryPrice + defaultPriceStep * 2
            : target.entryPrice - defaultPriceStep * 2;
        const pos: PositionDrawing = {
          id: createDrawingId('pos'),
          type: target.side === 'long' ? 'long_position' : 'short_position',
          side: target.side,
          startTime: target.createdTime,
          endTime: target.createdTime + defaultSpanSec,
          entryPrice: target.entryPrice,
          slPrice: target.slPrice ?? fallbackSl,
          tpPrice: target.tpPrice ?? fallbackTp,
          risk: { ...target.risk },
          monochrome: target.monochrome,
          locked: target.locked,
          visible: target.visible,
          style: { ...target.style },
          createdAt: Date.now(),
        };
        newId = pos.id;
        const next = prev.slice();
        next[idx] = pos;
        return next;
      });
      if (newId) setSelectedId(newId);
    },
    [pushPast],
  );

  const selectedDrawing = drawings.find((d) => d.id === selectedId) ?? null;

  // historyVersion ensures canUndo/canRedo re-evaluate when ref stacks change.
  void historyVersion;

  return {
    drawings,
    activeTool,
    setActiveTool,
    selectedId,
    setSelectedId,
    selectedDrawing,
    magnetMode,
    setMagnetMode,
    cycleMagnetMode,
    stayInDrawingMode,
    setStayInDrawingMode,
    hideAll,
    setHideAll,
    lockAll,
    setLockAll,
    fibTemplate,
    saveFibTemplate,
    resetFibTemplate,
    defaultRisk,
    setDefaultRisk,
    addDrawing,
    updateDrawing,
    commitHistorySnapshot,
    removeDrawing,
    duplicateDrawing,
    clearAll,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    convertPositionToOrder,
    convertOrderToPosition,
  };
}
