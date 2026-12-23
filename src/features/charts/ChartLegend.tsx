import { useTranslation } from '../../i18n/LanguageContext';
import type { IndicatorSettings, LegendSnapshot, MarketType } from '../../types/market';
import { formatPrice, formatVolume } from '../../utils/formatters';

interface ChartLegendProps {
  symbol: string;
  timeframeLabel: string;
  marketType: MarketType;
  precision: number;
  indicators: IndicatorSettings;
  snapshot: LegendSnapshot;
}

export function ChartLegend({
  symbol,
  timeframeLabel,
  marketType,
  precision,
  indicators,
  snapshot,
}: ChartLegendProps) {
  const { t } = useTranslation();
  const { candle, sma20, ema50 } = snapshot;
  const showSma = indicators.sma20 && sma20 !== null;
  const showEma = indicators.ema50 && ema50 !== null;

  return (
    <div
      id="chart-legend"
      className="pointer-events-none absolute top-1.5 left-1.5 z-10 max-w-[calc(100%-64px)] rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-legend)] px-2 py-1 backdrop-blur-sm shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:top-2.5 sm:left-2.5 sm:max-w-[calc(100%-84px)] sm:px-3 sm:py-1.5"
    >
      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[10px] leading-snug sm:gap-x-2.5 sm:text-[11px]">
        <span className="text-[11px] font-bold tracking-tight text-[var(--text-primary)] sm:text-[13px]">
          {symbol}
        </span>
        <span className="text-[var(--text-muted)]">
          {timeframeLabel} · {marketType === 'linear' ? t('market.bybitFutures') : t('market.bybitSpot')}
        </span>

        {candle && (
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 tabular-nums sm:gap-x-2">
            <span>
              <span className="text-[var(--text-muted)]">O: </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatPrice(candle.open, precision)}
              </span>
            </span>
            <span>
              <span className="text-[var(--text-muted)]">H: </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatPrice(candle.high, precision)}
              </span>
            </span>
            <span>
              <span className="text-[var(--text-muted)]">L: </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatPrice(candle.low, precision)}
              </span>
            </span>
            <span>
              <span className="text-[var(--text-muted)]">C: </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatPrice(candle.close, precision)}
              </span>
            </span>
            <span>
              <span className="text-[var(--text-muted)]">{t('legend.vol')} </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatVolume(candle.volume)}
              </span>
            </span>
          </div>
        )}
      </div>

      {(showSma || showEma) && (
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] leading-snug tabular-nums sm:gap-x-3 sm:text-[11px]">
          {showSma && (
            <span>
              <span className="text-[var(--text-secondary)]">SMA(20): </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatPrice(sma20, precision)}
              </span>
            </span>
          )}
          {showEma && (
            <span>
              <span className="text-[var(--text-muted)]">EMA(50): </span>
              <span className="font-semibold text-[var(--text-secondary)]">
                {formatPrice(ema50, precision)}
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
