import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BybitApiError,
  fetchKlines,
  fetchTicker,
  getTimeframeOption,
  subscribeToKline,
} from '../../services/bybit';
import type {
  Candle,
  ConnectionStatus,
  IndicatorSettings,
  MarketType,
  PeriodStats,
  TimeframeId,
} from '../../types/market';
import { CandlestickChart, type CandlestickChartHandle } from './CandlestickChart';
import { ChartToolbar } from './ChartToolbar';
import { LivePriceBadge } from './LivePriceBadge';
import { OrderDrawerPlaceholder } from './OrderDrawerPlaceholder';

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
  const timeframeOption = getTimeframeOption(timeframe);
  const chartRef = useRef<CandlestickChartHandle | null>(null);
  const requestSeqRef = useRef(0);
  const referencePriceRef = useRef<number | null>(null);
  const wsCleanupRef = useRef<(() => void) | null>(null);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [datasetVersion, setDatasetVersion] = useState(0);
  const [precision, setPrecision] = useState(2);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [changePercent, setChangePercent] = useState<number | null>(null);
  const [autoScaleSignal, setAutoScaleSignal] = useState(0);
  const [isOrderPanelOpen, setIsOrderPanelOpen] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const handleRetry = useCallback(() => {
    setRetryToken((prev) => prev + 1);
  }, []);

  const handleAutoScale = useCallback(() => {
    setAutoScaleSignal((prev) => prev + 1);
  }, []);

  const handleDismissNotice = useCallback(() => {
    setNotice(null);
  }, []);

  useEffect(() => {
    requestSeqRef.current += 1;
    const currentRequestId = requestSeqRef.current;
    const abortController = new AbortController();

    // Tear down any previous WebSocket before loading new market data to prevent race updates.
    if (wsCleanupRef.current) {
      wsCleanupRef.current();
      wsCleanupRef.current = null;
    }

    setIsLoading(true);
    setError(null);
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

        // Open WebSocket only after REST history succeeds so invalid tickers never loop.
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

        const message =
          err instanceof BybitApiError
            ? err.message
            : 'Не вдалося завантажити дані графіка. Спробуйте пізніше.';

        setIsLoading(false);
        setError(message);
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
        onAutoScale={handleAutoScale}
        isOrderPanelOpen={isOrderPanelOpen}
        onToggleOrderPanel={() => setIsOrderPanelOpen((prev) => !prev)}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden border-t-0">
        <CandlestickChart
          ref={chartRef}
          symbol={symbol}
          marketType={marketType}
          timeframeLabel={timeframeOption.label}
          precision={precision}
          candles={candles}
          datasetVersion={datasetVersion}
          indicators={indicators}
          autoScaleSignal={autoScaleSignal}
          isLoading={isLoading}
          error={error}
          onRetry={handleRetry}
          onPeriodStatsChange={onPeriodStatsChange}
        />

        {isOrderPanelOpen && (
          <OrderDrawerPlaceholder onClose={() => setIsOrderPanelOpen(false)} />
        )}
      </div>
    </main>
  );
}
