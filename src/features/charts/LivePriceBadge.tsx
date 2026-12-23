import { AlertCircle, X } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import type { ConnectionStatus } from '../../types/market';
import { formatPercentChange, formatPrice } from '../../utils/formatters';

interface LivePriceBadgeProps {
  status: ConnectionStatus;
  price: number | null;
  precision: number;
  changePercent: number | null;
  notice: string | null;
  onDismissNotice: () => void;
}

export function LivePriceBadge({
  status,
  price,
  precision,
  changePercent,
  notice,
  onDismissNotice,
}: LivePriceBadgeProps) {
  const { t } = useTranslation();
  const isLive = status === 'connected';
  const isNegative = changePercent !== null && changePercent < 0;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 bg-[var(--bg-chrome)] pr-[max(12px,env(safe-area-inset-right))] pb-1 pl-[max(12px,env(safe-area-inset-left))] sm:gap-2.5 sm:pb-2">
      <div
        id="live-price-badge"
        className="inline-flex max-w-full items-center gap-2 rounded-[var(--radius-lg)] bg-[var(--accent-dark)] px-2.5 py-1 text-white whitespace-nowrap shadow-[0_1px_2px_rgba(0,0,0,0.12)] sm:gap-2.5 sm:px-3.5 sm:py-1.5"
      >
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium leading-none">
          <span
            className={`h-2 w-2 rounded-full ${
              isLive ? 'bg-[var(--live-green)]' : 'bg-[#9ca3af]'
            }`}
            aria-hidden="true"
          />
          <span className={isLive ? 'text-[var(--live-green)]' : 'text-[#9ca3af]'}>
            {isLive ? t('live.statusLive') : t('live.statusReconnecting')}
          </span>
        </span>

        <span className="h-3.5 w-px bg-white/15" aria-hidden="true" />

        <span className="text-[14px] font-bold leading-none tracking-tight tabular-nums sm:text-[15px]">
          {price !== null ? formatPrice(price, precision) : '—'}
        </span>

        {changePercent !== null && (
          <span
            className={`rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${
              isNegative
                ? 'bg-[var(--change-neg-bg)] text-[var(--change-neg-text)]'
                : 'bg-[var(--change-pos-bg)] text-[var(--change-pos-text)]'
            }`}
          >
            {formatPercentChange(changePercent)}
          </span>
        )}
      </div>

      {notice && (
        <div
          role="alert"
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] text-[var(--text-primary)]"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <span>{notice}</span>
          <button
            type="button"
            onClick={onDismissNotice}
            aria-label={t('live.dismissNotice')}
            className="ml-0.5 flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-0.5 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
