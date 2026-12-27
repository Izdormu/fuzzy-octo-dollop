import { useCallback, useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  BybitApiError,
  fetchKlines,
  fetchTicker,
  getTimeframeOption,
  subscribeToKline,
  type BybitApiErrorKind,
} from '../../services/bybit';
import type {
  Candle,
  ConnectionStatus,
  IndicatorSettings,
  MarketType,
  PeriodStats,
  TimeframeId,
} from '../../types/market';
import { ChartOverlay, type ChartOverlayBridge } from '../drawings/ChartOverlay';
import { DrawingToolbar } from '../drawings/DrawingToolbar';
import { FibSettingsModal } from '../drawings/FibSettingsModal';
import { ObjectFloatingToolbar } from '../drawings/ObjectFloatingToolbar';
import { ObjectTreePanel } from '../drawings/ObjectTreePanel';
import { OrdersPanel, type OrdersPanelTab } from '../drawings/OrdersPanel';
import { PositionSettingsModal } from '../drawings/PositionSettingsModal';
import { useDrawingsStore } from '../drawings/store';
import {
  isPositionOrOrder,
  type DrawingObject,
  type GraphicalOrderDrawing,
  type PositionDrawing,
  type PricePickRequest,
  type PriceScaleModeId,
} from '../drawings/types';
import { inferBarIntervalSeconds } from '../drawings/utils/geometry';
import { useOrderScanner } from '../scanner/useOrderScanner';
import { CandlestickChart, type CandlestickChartHandle } from './CandlestickChart';
import { ChartToolbar } from './ChartToolbar';
import { LivePriceBadge } from './LivePriceBadge';

interface ChartsTabProps {
  marketType: MarketType;
  symbol: string;
  timeframe: TimeframeId;
  onTimeframeChange: (timeframe: TimeframeId) => void;
  indicators: IndicatorSettings;
  onToggleIndicator: (key: keyof IndicatorSettings) => void;
  onPeriodStatsChange: (stats: PeriodStats | null) => void;
  onPrecisionChange: (precision: number) => void;
}

interface ChartErrorState {
  kind: BybitApiErrorKind | 'unknown';
  httpStatus?: number;
  symbol?: string;
  category?: MarketType;
  apiMessage?: string;
}

export function ChartsTab({
  marketType,
  symbol,
  timeframe,
  onTimeframeChange,
  indicators,
  onToggleIndicator,
  onPeriodStatsChange,
  onPrecisionChange,
}: ChartsTabProps) {
  const { t } = useTranslation();
  const timeframeOption = getTimeframeOption(timeframe);
  const marketKey = `${marketType}:${symbol}`;

  const chartRef = useRef<CandlestickChartHandle | null>(null);
  const requestSeqRef = useRef(0);
  const referencePriceRef = useRef<number | null>(null);
  const wsCleanupRef = useRef<(() => void) | null>(null);
  const prevMarketKeyRef = useRef(marketKey);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [datasetVersion, setDatasetVersion] = useState(0);
  const [precision, setPrecision] = useState(2);
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<ChartErrorState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [changePercent, setChangePercent] = useState<number | null>(null);
  const [autoScaleSignal, setAutoScaleSignal] = useState(0);
  const [priceScaleMode, setPriceScaleMode] = useState<PriceScaleModeId>('normal');
  const [isAutoScale, setIsAutoScale] = useState(true);
  const [isOrderPanelOpen, setIsOrderPanelOpen] = useState(false);
  const [ordersPanelTab, setOrdersPanelTab] = useState<OrdersPanelTab>('plan');
  const [isObjectTreeOpen, setIsObjectTreeOpen] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const [settingsModalId, setSettingsModalId] = useState<string | null>(null);
  const [pricePick, setPricePick] = useState<PricePickRequest | null>(null);
  const [isDraggingDrawing, setIsDraggingDrawing] = useState(false);

  const modalSnapshotRef = useRef<DrawingObject[] | null>(null);

  const store = useDrawingsStore(marketKey);

  const scanner = useOrderScanner({
    marketType,
    symbol,
    timeframe,
    precision,
    candles,
    drawings: store.drawings,
    selectedId: store.selectedId,
    isDragging: isDraggingDrawing,
  });

  const error = errorState
    ? errorState.kind === 'network'
      ? t('error.network')
      : errorState.kind === 'http'
        ? t('error.http', { status: errorState.httpStatus ?? '' })
        : errorState.kind === 'invalid_symbol'
          ? t('error.invalidSymbol', {
              symbol: errorState.symbol ?? symbol,
              market:
                errorState.category === 'spot'
                  ? t('market.bybitSpot')
                  : t('market.bybitFutures'),
            })
          : errorState.kind === 'api'
            ? t('error.api', { message: errorState.apiMessage ?? '' })
            : t('error.loadFailed')
    : null;

  const interactionLocked =
    store.activeTool !== 'cursor' || pricePick !== null || isDraggingDrawing;

  const handleOpenScannerForDrawing = useCallback(
    (drawingId: string) => {
      store.setSelectedId(drawingId);
      setPricePick(null);
      store.setActiveTool('cursor');
      setIsObjectTreeOpen(false);
      setIsOrderPanelOpen(true);
      setOrdersPanelTab('analysis');
      window.requestAnimationFrame(() => {
        document.getElementById('order-scanner-panel')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    },
    [store],
  );

  const handleRetry = useCallback(() => {
    setRetryToken((prev) => prev + 1);
  }, []);

  const handleAutoScale = useCallback(() => {
    setIsAutoScale(true);
    setAutoScaleSignal((prev) => prev + 1);
  }, []);

  const handleDismissNotice = useCallback(() => {
    setNotice(null);
  }, []);

  const handleFinishTool = useCallback(() => {
    if (!store.stayInDrawingMode) {
      store.setActiveTool('cursor');
    }
  }, [store]);

  const handleCancelMode = useCallback(() => {
    setPricePick(null);
    store.setActiveTool('cursor');
  }, [store]);

  const handleEmptyPlotTap = useCallback(() => {
    store.setSelectedId(null);
  }, [store]);

  const openSettingsModal = useCallback(
    (id: string) => {
      modalSnapshotRef.current = JSON.parse(JSON.stringify(store.drawings)) as DrawingObject[];
      setSettingsModalId(id);
    },
    [store.drawings],
  );

  const handleCloseSettings = useCallback(() => {
    modalSnapshotRef.current = null;
    setSettingsModalId(null);
  }, []);

  const handleSaveAndExitSettings = useCallback(() => {
    const before = modalSnapshotRef.current;
    if (before && JSON.stringify(before) !== JSON.stringify(store.drawings)) {
      store.commitHistorySnapshot(before);
    }
    modalSnapshotRef.current = null;
    setSettingsModalId(null);
    setPricePick(null);
    store.setSelectedId(null);
    store.setActiveTool('cursor');
  }, [store]);

  // Clicking outside the chart and drawing controls safely cancels any active drawing/pick mode.
  useEffect(() => {
    if ((store.activeTool === 'cursor' && pricePick === null) || settingsModalId !== null) {
      return;
    }

    const handleDocPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      if (
        target.closest(
          '[data-drawing-keep-active="true"], [data-chart-canvas="true"], #btn-order-panel',
        )
      ) {
        return;
      }
      handleCancelMode();
    };

    document.addEventListener('pointerdown', handleDocPointerDown, true);
    return () => document.removeEventListener('pointerdown', handleDocPointerDown, true);
  }, [store.activeTool, pricePick, settingsModalId, handleCancelMode]);

  // Global keyboard shortcuts: Esc, Delete/Backspace, Ctrl/Cmd+Z/Y, and TradingView Alt shortcuts.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        if (settingsModalId) {
          handleCloseSettings();
          return;
        }
        if (pricePick || store.activeTool !== 'cursor') {
          handleCancelMode();
          return;
        }
        if (!isEditable) {
          store.setSelectedId(null);
        }
        return;
      }

      if (isEditable) {
        return;
      }

      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        const key = event.key.toLowerCase();
        const shortcutMap: Record<string, () => void> = {
          t: () => {
            setPricePick(null);
            store.setActiveTool('trendline');
          },
          h: () => {
            setPricePick(null);
            store.setActiveTool('horizontal_line');
          },
          v: () => {
            setPricePick(null);
            store.setActiveTool('vertical_line');
          },
          f: () => {
            setPricePick(null);
            store.setActiveTool('fibonacci');
          },
          r: () => {
            setPricePick(null);
            store.setActiveTool('rectangle');
          },
          m: () => {
            store.cycleMagnetMode();
          },
        };
        const action = shortcutMap[key];
        if (action) {
          event.preventDefault();
          action();
          return;
        }
      }

      const isMod = event.metaKey || event.ctrlKey;
      if (isMod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          store.redo();
        } else {
          store.undo();
        }
        return;
      }
      if (isMod && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        store.redo();
        return;
      }

      if ((event.key === 'Delete' || event.key === 'Backspace') && store.selectedId) {
        event.preventDefault();
        store.removeDrawing(store.selectedId);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [store, settingsModalId, pricePick, handleCloseSettings, handleCancelMode]);

  useEffect(() => {
    requestSeqRef.current += 1;
    const currentRequestId = requestSeqRef.current;
    const abortController = new AbortController();

    if (wsCleanupRef.current) {
      wsCleanupRef.current();
      wsCleanupRef.current = null;
    }

    if (prevMarketKeyRef.current !== marketKey) {
      prevMarketKeyRef.current = marketKey;
      setCandles([]);
      setLivePrice(null);
      setChangePercent(null);
    }

    setIsLoading(true);
    setErrorState(null);
    setNotice(null);
    setConnectionStatus('connecting');

    const loadMarketData = async () => {
      try {
        const [klineResult, tickerResult] = await Promise.all([
          fetchKlines({
            category: marketType,
            symbol,
            interval: timeframeOption.bybitInterval,
            limit: 500,
            signal: abortController.signal,
          }),
          fetchTicker({
            category: marketType,
            symbol,
            signal: abortController.signal,
          }),
        ]);

        if (currentRequestId !== requestSeqRef.current) {
          return;
        }

        const loadedCandles = klineResult.candles;
        const lastCandle = loadedCandles[loadedCandles.length - 1];
        const firstCandle = loadedCandles[0];
        const prev24h =
          tickerResult && tickerResult.prevPrice24h > 0
            ? tickerResult.prevPrice24h
            : firstCandle.open;

        referencePriceRef.current = prev24h;

        setCandles(loadedCandles);
        setPrecision(klineResult.precision);
        onPrecisionChange(klineResult.precision);
        setDatasetVersion((prev) => prev + 1);
        setLivePrice(lastCandle.close);
        setChangePercent(
          tickerResult
            ? tickerResult.price24hPcnt
            : prev24h > 0
              ? ((lastCandle.close - prev24h) / prev24h) * 100
              : 0,
        );
        setIsLoading(false);

        wsCleanupRef.current = subscribeToKline({
          category: marketType,
          symbol,
          interval: timeframeOption.bybitInterval,
          onStatusChange: (status) => {
            if (currentRequestId === requestSeqRef.current) {
              setConnectionStatus(status);
            }
          },
          onCandle: (candle) => {
            if (currentRequestId !== requestSeqRef.current) {
              return;
            }
            chartRef.current?.applyLiveCandle(candle);
            setLivePrice(candle.close);
            const basePrice = referencePriceRef.current;
            if (basePrice !== null && basePrice > 0) {
              setChangePercent(((candle.close - basePrice) / basePrice) * 100);
            }
          },
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (currentRequestId !== requestSeqRef.current) {
          return;
        }

        if (err instanceof BybitApiError) {
          setErrorState({
            kind: err.errorKind,
            httpStatus: err.httpStatus,
            symbol: err.symbol,
            category: err.category,
            apiMessage: err.apiMessage ?? err.message,
          });
        } else {
          setErrorState({ kind: 'unknown' });
        }

        setIsLoading(false);
        setCandles([]);
        setLivePrice(null);
        setChangePercent(null);
        setConnectionStatus('disconnected');
        onPeriodStatsChange(null);
      }
    };

    void loadMarketData();

    return () => {
      abortController.abort();
      if (wsCleanupRef.current) {
        wsCleanupRef.current();
        wsCleanupRef.current = null;
      }
    };
  }, [
    marketType,
    symbol,
    timeframeOption.bybitInterval,
    retryToken,
    onPeriodStatsChange,
    onPrecisionChange,
  ]);

  const settingsTarget = settingsModalId
    ? store.drawings.find((d) => d.id === settingsModalId) ?? null
    : null;

  const latestTime = candles[candles.length - 1]?.time ?? Math.floor(Date.now() / 1000);
  const barIntervalSec = inferBarIntervalSeconds(candles);

  const handleConvertOrderOrPos = (obj: PositionDrawing | GraphicalOrderDrawing) => {
    if (obj.type === 'graphical_order') {
      const step = (livePrice ?? obj.entryPrice) * 0.015;
      store.convertOrderToPosition(obj.id, barIntervalSec * 20, step);
    } else {
      store.convertPositionToOrder(obj.id);
    }
  };

  const renderOverlay = useCallback(
    (bridge: ChartOverlayBridge) => (
      <>
        <ChartOverlay
          bridge={bridge}
          marketKey={marketKey}
          symbol={symbol}
          precision={precision}
          drawings={store.drawings}
          activeTool={store.activeTool}
          selectedId={store.selectedId}
          magnetMode={store.magnetMode}
          hideAll={store.hideAll}
          lockAll={store.lockAll}
          fibTemplate={store.fibTemplate}
          defaultRisk={store.defaultRisk}
          pricePick={pricePick}
          scannerReport={scanner.report}
          onOpenScanner={handleOpenScannerForDrawing}
          onAddDrawing={store.addDrawing}
          onUpdateDrawing={store.updateDrawing}
          onCommitHistorySnapshot={store.commitHistorySnapshot}
          onRemoveDrawing={store.removeDrawing}
          onSelectDrawing={store.setSelectedId}
          onFinishTool={handleFinishTool}
          onCancelMode={handleCancelMode}
          onOpenSettings={openSettingsModal}
          onDragStateChange={setIsDraggingDrawing}
        />
        {store.selectedDrawing &&
          !store.hideAll &&
          store.activeTool === 'cursor' &&
          pricePick === null && (
            <div
              style={{
                width: `${bridge.plotWidth}px`,
                height: `${bridge.plotHeight}px`,
              }}
              className="pointer-events-none absolute top-0 left-0 z-30 overflow-hidden"
            >
              <ObjectFloatingToolbar
                drawing={store.selectedDrawing}
                onUpdate={(updater) => store.updateDrawing(store.selectedDrawing!.id, updater)}
                onOpenSettings={() => openSettingsModal(store.selectedDrawing!.id)}
                onDuplicate={() =>
                  store.duplicateDrawing(
                    store.selectedDrawing!.id,
                    (livePrice ?? 0) * 0.005,
                    barIntervalSec * 3,
                  )
                }
                onDelete={() => store.removeDrawing(store.selectedDrawing!.id)}
                onSaveAndExit={() => {
                  store.setSelectedId(null);
                  store.setActiveTool('cursor');
                  setPricePick(null);
                }}
              />
            </div>
          )}
      </>
    ),
    [
      marketKey,
      symbol,
      precision,
      store,
      pricePick,
      scanner.report,
      handleOpenScannerForDrawing,
      handleFinishTool,
      handleCancelMode,
      openSettingsModal,
      livePrice,
      barIntervalSec,
    ],
  );

  return (
    <main
      id="panel-charts"
      role="tabpanel"
      aria-labelledby="tab-charts"
      className="flex flex-1 min-h-0 flex-col overflow-hidden"
    >
      <LivePriceBadge
        status={connectionStatus}
        price={livePrice}
        precision={precision}
        changePercent={changePercent}
        notice={notice}
        onDismissNotice={handleDismissNotice}
      />

      <ChartToolbar
        timeframe={timeframe}
        onTimeframeChange={onTimeframeChange}
        indicators={indicators}
        onToggleIndicator={onToggleIndicator}
        priceScaleMode={priceScaleMode}
        onPriceScaleModeChange={setPriceScaleMode}
        isAutoScale={isAutoScale}
        onAutoScale={handleAutoScale}
        isOrderPanelOpen={isOrderPanelOpen}
        onToggleOrderPanel={() => {
          const nextOpen = !isOrderPanelOpen;
          setPricePick(null);
          if (nextOpen) {
            setIsObjectTreeOpen(false);
            if (store.selectedDrawing && isPositionOrOrder(store.selectedDrawing)) {
              setOrdersPanelTab('analysis');
            } else if (!scanner.targetDrawing) {
              setOrdersPanelTab('plan');
            }
          }
          if (!nextOpen || pricePick !== null || store.activeTool === 'quick_order') {
            store.setActiveTool('cursor');
          }
          setIsOrderPanelOpen(nextOpen);
        }}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <DrawingToolbar
          activeTool={store.activeTool}
          onSelectTool={(tool) => {
            setPricePick(null);
            store.setActiveTool(tool);
          }}
          magnetMode={store.magnetMode}
          onCycleMagnet={store.cycleMagnetMode}
          stayInDrawingMode={store.stayInDrawingMode}
          onToggleStayInDrawingMode={() => store.setStayInDrawingMode((prev) => !prev)}
          isObjectTreeOpen={isObjectTreeOpen}
          onToggleObjectTree={() => {
            const nextOpen = !isObjectTreeOpen;
            if (nextOpen) {
              setPricePick(null);
              setIsOrderPanelOpen(false);
            }
            setIsObjectTreeOpen(nextOpen);
          }}
          hideAll={store.hideAll}
          onToggleHideAll={() => store.setHideAll((prev) => !prev)}
          lockAll={store.lockAll}
          onToggleLockAll={() => store.setLockAll((prev) => !prev)}
          canUndo={store.canUndo}
          canRedo={store.canRedo}
          onUndo={store.undo}
          onRedo={store.redo}
          hasSelection={store.selectedId !== null}
          onDeleteSelected={() => {
            if (store.selectedId) store.removeDrawing(store.selectedId);
          }}
          drawingsCount={store.drawings.length}
          onClearAll={store.clearAll}
        />

        <CandlestickChart
          ref={chartRef}
          symbol={symbol}
          marketType={marketType}
          timeframeLabel={timeframeOption.label}
          precision={precision}
          candles={candles}
          datasetKey={`${marketKey}:${timeframe}`}
          datasetVersion={datasetVersion}
          indicators={indicators}
          priceScaleMode={priceScaleMode}
          autoScaleSignal={autoScaleSignal}
          onAutoScaleChange={setIsAutoScale}
          isLoading={isLoading}
          error={error}
          interactionLocked={interactionLocked}
          onEmptyPlotTap={handleEmptyPlotTap}
          onRetry={handleRetry}
          onPeriodStatsChange={onPeriodStatsChange}
          renderOverlay={renderOverlay}
        />

        {isOrderPanelOpen && (
          <OrdersPanel
            symbol={symbol}
            precision={precision}
            latestPrice={livePrice}
            latestTime={latestTime}
            drawings={store.drawings}
            selectedId={store.selectedId}
            activeTab={ordersPanelTab}
            onActiveTabChange={setOrdersPanelTab}
            defaultRisk={store.defaultRisk}
            onDefaultRiskChange={store.setDefaultRisk}
            onAddOrder={(order) => {
              store.addDrawing(order);
              setPricePick(null);
              store.setActiveTool('cursor');
              setOrdersPanelTab('analysis');
            }}
            onSelectDrawing={(id) => store.setSelectedId(id)}
            onAnalyzeDrawing={(id) => {
              store.setSelectedId(id);
              setOrdersPanelTab('analysis');
            }}
            onToggleVisibility={(id) =>
              store.updateDrawing(id, (obj) => ({ ...obj, visible: !obj.visible }))
            }
            onConvert={handleConvertOrderOrPos}
            onOpenSettings={openSettingsModal}
            onDelete={(id) => store.removeDrawing(id)}
            activePick={pricePick}
            onStartPick={(req) => {
              if (req) store.setActiveTool('cursor');
              setPricePick(req);
            }}
            scannerReport={scanner.report}
            scannerTarget={scanner.targetDrawing}
            isScannerSyncing={scanner.isFetchingContext}
            scannerSettings={scanner.settings}
            onToggleDetector={scanner.toggleDetector}
            onClose={() => {
              setPricePick(null);
              if (store.activeTool === 'quick_order') {
                store.setActiveTool('cursor');
              }
              setIsOrderPanelOpen(false);
            }}
          />
        )}

        {isObjectTreeOpen && (
          <ObjectTreePanel
            symbol={symbol}
            precision={precision}
            drawings={store.drawings}
            selectedId={store.selectedId}
            hideAll={store.hideAll}
            lockAll={store.lockAll}
            canUndo={store.canUndo}
            canRedo={store.canRedo}
            onSelect={(id) => store.setSelectedId(id)}
            onToggleVisibility={(id) =>
              store.updateDrawing(id, (obj) => ({ ...obj, visible: !obj.visible }))
            }
            onToggleLock={(id) =>
              store.updateDrawing(id, (obj) => ({ ...obj, locked: !obj.locked }))
            }
            onOpenSettings={openSettingsModal}
            onDelete={(id) => store.removeDrawing(id)}
            onToggleHideAll={() => store.setHideAll((prev) => !prev)}
            onToggleLockAll={() => store.setLockAll((prev) => !prev)}
            onUndo={store.undo}
            onRedo={store.redo}
            onClearAll={store.clearAll}
            onClose={() => setIsObjectTreeOpen(false)}
          />
        )}
      </div>

      {/* Settings Modals */}
      {settingsTarget && settingsTarget.type === 'fibonacci' && (
        <FibSettingsModal
          initialSettings={settingsTarget.fib}
          onChange={(nextFib) =>
            store.updateDrawing(
              settingsTarget.id,
              (obj) => (obj.type === 'fibonacci' ? { ...obj, fib: nextFib } : obj),
              false,
            )
          }
          onSaveAsDefault={store.saveFibTemplate}
          onResetDefaults={store.resetFibTemplate}
          onSaveAndExit={handleSaveAndExitSettings}
          onClose={handleCloseSettings}
        />
      )}

      {settingsTarget && isPositionOrOrder(settingsTarget) && (
        <PositionSettingsModal
          drawing={settingsTarget}
          symbol={symbol}
          precision={precision}
          onUpdate={(next) => store.updateDrawing(settingsTarget.id, () => next, false)}
          onSaveAndExit={handleSaveAndExitSettings}
          onClose={handleCloseSettings}
        />
      )}

      {settingsTarget && (settingsTarget.type === 'rectangle' || settingsTarget.type === 'text') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3">
          <div
            aria-hidden="true"
            onClick={handleCloseSettings}
            className="fixed inset-0 bg-black/30"
          />
          <div
            data-drawing-keep-active="true"
            role="dialog"
            aria-modal="true"
            aria-label={
              settingsTarget.type === 'text' ? t('shape.editTextAria') : t('shape.editZoneAria')
            }
            onPointerDown={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-sm rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xl"
          >
            <h2 className="mb-2 text-[14px] font-semibold text-[var(--text-primary)]">
              {settingsTarget.type === 'text' ? t('shape.editTextTitle') : t('shape.editZoneTitle')}
            </h2>
            <input
              type="text"
              autoFocus
              value={settingsTarget.type === 'text' ? settingsTarget.text : settingsTarget.label}
              placeholder={
                settingsTarget.type === 'text'
                  ? t('shape.textPlaceholder')
                  : t('shape.zonePlaceholder')
              }
              onChange={(e) => {
                const value = e.target.value;
                store.updateDrawing(
                  settingsTarget.id,
                  (obj) => {
                    if (obj.type === 'text') return { ...obj, text: value };
                    if (obj.type === 'rectangle') return { ...obj, label: value };
                    return obj;
                  },
                  false,
                );
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  handleSaveAndExitSettings();
                } else if (e.key === 'Escape') {
                  handleCloseSettings();
                }
              }}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] focus:border-[var(--accent-dark)] focus:outline-none"
            />
            {settingsTarget.type === 'rectangle' && (
              <div className="mt-3 space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>{t('shape.fillOpacity')}</span>
                  <span className="font-semibold tabular-nums">
                    {Math.round((settingsTarget.style.fillOpacity ?? 0.14) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.5}
                  step={0.02}
                  value={settingsTarget.style.fillOpacity ?? 0.14}
                  onChange={(e) => {
                    const opacity = Number(e.target.value);
                    store.updateDrawing(
                      settingsTarget.id,
                      (obj) => ({ ...obj, style: { ...obj.style, fillOpacity: opacity } }),
                      false,
                    );
                  }}
                  className="w-full accent-[var(--accent-dark)]"
                />
              </div>
            )}
            <div className="mt-3 flex justify-end">
              <button
                id="btn-shape-save-exit"
                type="button"
                title={t('common.saveAndExit')}
                aria-label={t('common.saveAndExit')}
                onClick={handleSaveAndExitSettings}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-dark)] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[var(--accent-dark-hover)]"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                <span>{t('common.saveAndExit')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
