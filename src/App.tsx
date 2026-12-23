import { useCallback, useState } from 'react';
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

export function App() {
  const [activeTab, setActiveTab] = useState<AppTabId>('charts');
  const [marketType, setMarketType] = useState<MarketType>('linear');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [timeframe, setTimeframe] = useState<TimeframeId>('15m');
  const [indicators, setIndicators] = useState<IndicatorSettings>(INITIAL_INDICATORS);
  const [periodStats, setPeriodStats] = useState<PeriodStats | null>(null);
  const [precision, setPrecision] = useState(2);

  const handleToggleIndicator = useCallback((key: keyof IndicatorSettings) => {
    setIndicators((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }, []);

  const streamTopic = getStreamTopic(getTimeframeOption(timeframe).bybitInterval, symbol);

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[var(--bg-page)]">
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
