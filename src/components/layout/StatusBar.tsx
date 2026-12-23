import type { AppTabId, PeriodStats } from '../../types/market';
import { formatCompactVolume, formatPrice } from '../../utils/formatters';

interface StatusBarProps {
  activeTab: AppTabId;
  stats: PeriodStats | null;
  precision: number;
  streamTopic: string;
}

export function StatusBar({ activeTab, stats, precision, streamTopic }: StatusBarProps) {
  return (
    <footer className="flex min-h-7 shrink-0 items-center justify-between gap-2 bg-[var(--accent-dark)] py-1 pt-1 pr-[max(12px,env(safe-area-inset-right))] pb-[max(4px,env(safe-area-inset-bottom))] pl-[max(12px,env(safe-area-inset-left))] text-[10px] text-[#d1d5db] tabular-nums sm:h-7 sm:py-0 sm:gap-4 sm:text-[11px]">
      <div className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap sm:gap-4">
        {activeTab === 'charts' ? (
          stats ? (
            <>
              <span className="shrink-0">
                <span className="text-[#9ca3af] sm:hidden">Макс: </span>
                <span className="hidden text-[#9ca3af] sm:inline">Макс (період): </span>
                <span className="font-semibold text-white">
                  {formatPrice(stats.maxHigh, precision)}
                </span>
              </span>
              <span className="shrink-0">
                <span className="text-[#9ca3af] sm:hidden">Мін: </span>
                <span className="hidden text-[#9ca3af] sm:inline">Мін (період): </span>
                <span className="font-semibold text-white">
                  {formatPrice(stats.minLow, precision)}
                </span>
              </span>
              <span className="shrink-0">
                <span className="text-[#9ca3af] sm:hidden">Об'єм: </span>
                <span className="hidden text-[#9ca3af] sm:inline">Сумарний об'єм: </span>
                <span className="font-semibold text-white">
                  {formatCompactVolume(stats.totalVolume)}
                </span>
              </span>
              <span className="shrink-0">
                <span className="text-[#9ca3af]">Свічок: </span>
                <span className="font-semibold text-white">{stats.candleCount}</span>
              </span>
            </>
          ) : (
            <span className="text-[#9ca3af]">Очікування ринкових даних...</span>
          )
        ) : (
          <span className="text-[#9ca3af]">Аналітика</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
        {activeTab === 'charts' && (
          <>
            <span className="hidden text-[#9ca3af] sm:inline">
              Підписано: <span className="text-[#e5e7eb]">{streamTopic}</span>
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
