import { useTranslation } from '../../i18n/LanguageContext';
import type { AppTabId, PeriodStats } from '../../types/market';
import { formatCompactVolume, formatPrice } from '../../utils/formatters';

interface StatusBarProps {
  activeTab: AppTabId;
  stats: PeriodStats | null;
  precision: number;
  streamTopic: string;
}

export function StatusBar({ activeTab, stats, precision, streamTopic }: StatusBarProps) {
  const { t } = useTranslation();

  return (
    <footer className="flex min-h-7 shrink-0 items-center justify-between gap-2 bg-[var(--accent-dark)] py-1 pt-1 pr-[max(12px,env(safe-area-inset-right))] pb-[max(4px,env(safe-area-inset-bottom))] pl-[max(12px,env(safe-area-inset-left))] text-[10px] text-[#d1d5db] tabular-nums sm:h-7 sm:py-0 sm:gap-4 sm:text-[11px]">
      <div className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap sm:gap-4">
        {activeTab === 'charts' ? (
          stats ? (
            <>
              <span className="shrink-0">
                <span className="text-[#9ca3af] sm:hidden">{t('status.highShort')}</span>
                <span className="hidden text-[#9ca3af] sm:inline">{t('status.highFull')}</span>
                <span className="font-semibold text-white">
                  {formatPrice(stats.maxHigh, precision)}
                </span>
              </span>
              <span className="shrink-0">
                <span className="text-[#9ca3af] sm:hidden">{t('status.lowShort')}</span>
                <span className="hidden text-[#9ca3af] sm:inline">{t('status.lowFull')}</span>
                <span className="font-semibold text-white">
                  {formatPrice(stats.minLow, precision)}
                </span>
              </span>
              <span className="shrink-0">
                <span className="text-[#9ca3af] sm:hidden">{t('status.volShort')}</span>
                <span className="hidden text-[#9ca3af] sm:inline">{t('status.volFull')}</span>
                <span className="font-semibold text-white">
                  {formatCompactVolume(stats.totalVolume)}
                </span>
              </span>
              <span className="shrink-0">
                <span className="text-[#9ca3af]">{t('status.bars')}</span>
                <span className="font-semibold text-white">{stats.candleCount}</span>
              </span>
            </>
          ) : (
            <span className="text-[#9ca3af]">{t('status.waiting')}</span>
          )
        ) : (
          <span className="text-[#9ca3af]">{t('tabs.analytics')}</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
        {activeTab === 'charts' && (
          <>
            <span className="hidden text-[#9ca3af] sm:inline">
              {t('status.subscribed')}
              <span className="text-[#e5e7eb]">{streamTopic}</span>
            </span>
            <span className="hidden text-white/20 sm:inline" aria-hidden="true">
              |
            </span>
          </>
        )}
        <span className="hidden text-[#9ca3af] sm:inline">© BybitView</span>
      </div>
    </footer>
  );
}
