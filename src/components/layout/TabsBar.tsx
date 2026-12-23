import { useTranslation } from '../../i18n/LanguageContext';
import type { TranslationKey } from '../../i18n/translations';
import type { AppTabId } from '../../types/market';
import { APP_TABS } from './tabsConfig';

interface TabsBarProps {
  activeTab: AppTabId;
  onTabChange: (tabId: AppTabId) => void;
}

const TAB_LABEL_KEYS: Record<AppTabId, TranslationKey> = {
  charts: 'tabs.charts',
  analytics: 'tabs.analytics',
};

export function TabsBar({ activeTab, onTabChange }: TabsBarProps) {
  const { t } = useTranslation();

  return (
    <nav
      role="tablist"
      aria-label={t('tabs.ariaLabel')}
      className="inline-flex shrink-0 items-center gap-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
    >
      {APP_TABS.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onTabChange(tab.id)}
            className={`min-h-[34px] rounded-[var(--radius-sm)] px-3 py-1.5 text-[12px] font-medium leading-none transition-transform active:scale-[0.97] sm:min-h-0 sm:px-2.5 sm:py-1 ${
              isActive
                ? 'bg-[var(--accent-dark)] text-white shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                : 'text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
            }`}
          >
            {t(TAB_LABEL_KEYS[tab.id])}
          </button>
        );
      })}
    </nav>
  );
}
