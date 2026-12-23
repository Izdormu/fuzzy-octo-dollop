import { useCallback, useEffect, useState } from 'react';
import { Header } from './components/layout/Header';
import { StatusBar } from './components/layout/StatusBar';
import { AnalyticsTab } from './features/analytics/AnalyticsTab';
import { ChartsTab } from './features/charts/ChartsTab';
import { getStreamTopic, getTimeframeOption } from './services/bybit';
import type {
  AppTabId,
  IndicatorSettings,
  MarketType,
  PeriodStats,
  TimeframeId,
} from './types/market';

const INITIAL_INDICATORS: IndicatorSettings = {
  sma20: true,
  ema50: true,
  volume: true,
};

function isInsideChartCanvas(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-chart-canvas="true"]'));
}

export function App() {
  const [activeTab, setActiveTab] = useState<AppTabId>('charts');
  const [marketType, setMarketType] = useState<MarketType>('linear');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [timeframe, setTimeframe] = useState<TimeframeId>('15m');
  const [indicators, setIndicators] = useState<IndicatorSettings>(INITIAL_INDICATORS);
  const [periodStats, setPeriodStats] = useState<PeriodStats | null>(null);
  const [precision, setPrecision] = useState(2);

  // Prevent browser page zoom outside the chart canvas (iOS Safari gestures, trackpad ctrl+wheel, multi-touch pinch).
  useEffect(() => {
    const preventGesture = (event: Event) => {
      if (!isInsideChartCanvas(event.target)) {
        event.preventDefault();
      }
    };

    const preventCtrlWheel = (event: WheelEvent) => {
      if (event.ctrlKey && !isInsideChartCanvas(event.target)) {
        event.preventDefault();
      }
    };

    const preventMultiTouchMove = (event: TouchEvent) => {
      if (event.touches.length > 1 && !isInsideChartCanvas(event.target)) {
        event.preventDefault();
      }
    };

    document.addEventListener('gesturestart', preventGesture, { passive: false });
    document.addEventListener('gesturechange', preventGesture, { passive: false });
    document.addEventListener('gestureend', preventGesture, { passive: false });
    window.addEventListener('wheel', preventCtrlWheel, { passive: false });
    document.addEventListener('touchmove', preventMultiTouchMove, { passive: false });

    return () => {
      document.removeEventListener('gesturestart', preventGesture);
      document.removeEventListener('gesturechange', preventGesture);
      document.removeEventListener('gestureend', preventGesture);
      window.removeEventListener('wheel', preventCtrlWheel);
      document.removeEventListener('touchmove', preventMultiTouchMove);
    };
  }, []);

  const handleToggleIndicator = useCallback((key: keyof IndicatorSettings) => {
    setIndicators((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }, []);

  const streamTopic = getStreamTopic(getTimeframeOption(timeframe).bybitInterval, symbol);

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden bg-[var(--bg-page)]">
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        marketType={marketType}
        onMarketTypeChange={setMarketType}
        symbol={symbol}
        onSymbolChange={setSymbol}
      />

      {activeTab === 'charts' ? (
        <ChartsTab
          marketType={marketType}
          symbol={symbol}
          timeframe={timeframe}
          onTimeframeChange={setTimeframe}
          indicators={indicators}
          onToggleIndicator={handleToggleIndicator}
          onPeriodStatsChange={setPeriodStats}
          onPrecisionChange={setPrecision}
        />
      ) : (
        <AnalyticsTab />
      )}

      <StatusBar
        activeTab={activeTab}
        stats={periodStats}
        precision={precision}
        streamTopic={streamTopic}
      />
    </div>
  );
}

export default App;
