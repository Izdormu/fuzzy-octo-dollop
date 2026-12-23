import { ClipboardList } from 'lucide-react';
import { TIMEFRAMES } from '../../services/bybit';
import type { IndicatorSettings, TimeframeId } from '../../types/market';

interface ChartToolbarProps {
  timeframe: TimeframeId;
  onTimeframeChange: (timeframe: TimeframeId) => void;
  indicators: IndicatorSettings;
  onToggleIndicator: (key: keyof IndicatorSettings) => void;
  onAutoScale: () => void;
  isOrderPanelOpen: boolean;
  onToggleOrderPanel: () => void;
}

interface IndicatorPillConfig {
  key: keyof IndicatorSettings;
  label: string;
  dotColor: string;
  activeBorder: string;
}

const INDICATOR_PILLS: IndicatorPillConfig[] = [
  { key: 'sma20', label: 'SMA 20', dotColor: '#374151', activeBorder: '#6b7280' },
  { key: 'ema50', label: 'EMA 50', dotColor: '#9ca3af', activeBorder: '#9ca3af' },
  { key: 'volume', label: 'Volume', dotColor: '#1c1d1f', activeBorder: '#6b7280' },
];

export function ChartToolbar({
  timeframe,
  onTimeframeChange,
  indicators,
  onToggleIndicator,
  onAutoScale,
  isOrderPanelOpen,
  onToggleOrderPanel,
}: ChartToolbarProps) {
  return (
    <div className="no-scrollbar flex shrink-0 items-center justify-start gap-1.5 overflow-x-auto border-y border-[var(--border-subtle)] bg-[var(--bg-chrome)] py-1.5 pr-[max(12px,env(safe-area-inset-right))] pl-[max(12px,env(safe-area-inset-left))] whitespace-nowrap sm:flex-wrap sm:justify-between sm:gap-2 sm:overflow-visible">
      <div className="flex shrink-0 items-center gap-1">
        <span className="mr-1 hidden text-[12px] text-[var(--text-muted)] sm:inline">
          Timeframe:
        </span>
        {TIMEFRAMES.map((tf) => {
          const isActive = tf.id === timeframe;
          return (
            <button
              key={tf.id}
              id={`tf-${tf.id}`}
              type="button"
              aria-pressed={isActive}
              onClick={() => onTimeframeChange(tf.id)}
              className={`min-h-[34px] min-w-[38px] shrink-0 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[12px] leading-none transition-transform active:scale-[0.97] sm:min-h-0 sm:min-w-0 sm:px-2 sm:py-1 ${
                isActive
                  ? 'bg-[var(--accent-dark)] font-semibold text-white'
                  : 'font-medium text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
              }`}
            >
              {tf.label}
            </button>
          );
        })}
      </div>

      <span className="h-5 w-px shrink-0 bg-[var(--border-subtle)] sm:hidden" aria-hidden="true" />

      <div className="flex shrink-0 items-center gap-1.5 sm:flex-wrap">
        <span className="mr-0.5 hidden text-[12px] text-[var(--text-muted)] sm:inline">
          Indicators:
        </span>

        {INDICATOR_PILLS.map((pill) => {
          const isActive = indicators[pill.key];
          return (
            <button
              key={pill.key}
              id={`toggle-${pill.key}`}
              type="button"
              aria-pressed={isActive}
              onClick={() => onToggleIndicator(pill.key)}
              style={isActive ? { borderColor: pill.activeBorder } : undefined}
              className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border px-2.5 py-1.5 text-[12px] font-medium leading-none transition-transform active:scale-[0.97] sm:min-h-0 sm:py-1 ${
                isActive
                  ? 'bg-[#e5e7eb]/70 text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]'
              }`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full transition-opacity"
                style={{
                  backgroundColor: isActive ? pill.dotColor : '#cbd5e1',
                }}
                aria-hidden="true"
              />
              {pill.label}
            </button>
          );
        })}

        <button
          id="btn-autoscale"
          type="button"
          onClick={onAutoScale}
          className="min-h-[34px] shrink-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium leading-none text-[var(--text-primary)] transition-transform active:scale-[0.97] hover:bg-black/5 sm:min-h-0 sm:px-2.5 sm:py-1"
        >
          Auto
        </button>

        <button
          id="btn-order-panel"
          type="button"
          aria-pressed={isOrderPanelOpen}
          onClick={onToggleOrderPanel}
          className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border px-3 py-1.5 text-[12px] font-medium leading-none transition-transform active:scale-[0.97] sm:min-h-0 sm:px-2.5 sm:py-1 ${
            isOrderPanelOpen
              ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-black/5'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
          Order
        </button>
      </div>
    </div>
  );
}
