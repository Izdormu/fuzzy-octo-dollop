import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Search, X } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { QUICK_SYMBOLS } from '../../services/bybit';
import type { AppTabId, MarketType } from '../../types/market';
import { TabsBar } from './TabsBar';

interface HeaderProps {
  activeTab: AppTabId;
  onTabChange: (tabId: AppTabId) => void;
  marketType: MarketType;
  onMarketTypeChange: (marketType: MarketType) => void;
  symbol: string;
  onSymbolChange: (symbol: string) => void;
}

export function Header({
  activeTab,
  onTabChange,
  marketType,
  onMarketTypeChange,
  symbol,
  onSymbolChange,
}: HeaderProps) {
  const { lang, setLang, t } = useTranslation();
  const [tickerInput, setTickerInput] = useState('');
  const [mobileTickerInput, setMobileTickerInput] = useState('');
  const [isTickerSheetOpen, setIsTickerSheetOpen] = useState(false);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isTickerSheetOpen) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      mobileInputRef.current?.focus();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsTickerSheetOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isTickerSheetOpen]);

  const handleDesktopSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = tickerInput.trim().toUpperCase();
    if (!cleaned) {
      return;
    }
    onSymbolChange(cleaned);
    setTickerInput('');
  };

  const handleMobileSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = mobileTickerInput.trim().toUpperCase();
    if (!cleaned) {
      return;
    }
    onSymbolChange(cleaned);
    setMobileTickerInput('');
    setIsTickerSheetOpen(false);
  };

  const handleSelectQuickPair = (pair: string) => {
    onSymbolChange(pair);
    setIsTickerSheetOpen(false);
  };

  return (
    <>
      <header className="shrink-0 bg-[var(--bg-chrome)] pt-[max(6px,env(safe-area-inset-top))] pr-[max(12px,env(safe-area-inset-right))] pb-1 pl-[max(12px,env(safe-area-inset-left))] sm:pt-[max(8px,env(safe-area-inset-top))] sm:pb-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 lg:justify-start lg:gap-x-2.5 lg:gap-y-2">
          {/* Logo + Tabs */}
          <div className="order-1 flex min-w-0 items-center gap-2 sm:gap-2.5">
            <div className="flex items-center gap-2">
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] bg-[var(--accent-dark)]"
                aria-hidden="true"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <line
                    x1="3.5"
                    y1="3"
                    x2="3.5"
                    y2="13"
                    stroke="#D1D5DB"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                  <rect x="2.2" y="6.2" width="2.6" height="4.2" rx="0.4" fill="#FFFFFF" />
                  <line
                    x1="8"
                    y1="2.2"
                    x2="8"
                    y2="12.5"
                    stroke="#9CA3AF"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                  <rect x="6.7" y="4.5" width="2.6" height="5.2" rx="0.4" fill="#9CA3AF" />
                  <line
                    x1="12.5"
                    y1="4"
                    x2="12.5"
                    y2="13.8"
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                  <rect x="11.2" y="6.4" width="2.6" height="4.8" rx="0.4" fill="#FFFFFF" />
                </svg>
              </span>
              <h1 className="text-[15px] font-bold tracking-tight leading-none whitespace-nowrap">
                <span className="text-[var(--text-primary)]">Bybit</span>
                <span className="font-semibold text-[var(--text-muted)]">View</span>
              </h1>
            </div>

            <span className="hidden h-4 w-px bg-[var(--border-subtle)] lg:inline-block" aria-hidden="true" />
            <TabsBar activeTab={activeTab} onTabChange={onTabChange} />
          </div>

          {/* Language Switcher EN | UA */}
          <div
            role="group"
            data-drawing-keep-active="true"
            aria-label={t('header.languageAria')}
            className="order-2 inline-flex shrink-0 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 lg:order-3 lg:ml-auto"
          >
            <button
              id="lang-en"
              type="button"
              aria-pressed={lang === 'en'}
              onClick={() => setLang('en')}
              className={`min-h-[28px] rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-semibold leading-none whitespace-nowrap transition-transform active:scale-[0.97] sm:min-h-0 sm:px-2 sm:py-1 ${
                lang === 'en'
                  ? 'bg-[var(--accent-dark)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
              }`}
            >
              EN
            </button>
            <button
              id="lang-uk"
              type="button"
              aria-pressed={lang === 'uk'}
              onClick={() => setLang('uk')}
              className={`min-h-[28px] rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-semibold leading-none whitespace-nowrap transition-transform active:scale-[0.97] sm:min-h-0 sm:px-2 sm:py-1 ${
                lang === 'uk'
                  ? 'bg-[var(--accent-dark)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
              }`}
            >
              UA
            </button>
          </div>

          {/* Market Type & Ticker Controls */}
          {activeTab === 'charts' && (
            <div className="no-scrollbar order-3 -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-1 overflow-x-auto px-3 pb-0.5 sm:gap-1.5 lg:order-2 lg:mx-0 lg:w-auto lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0 lg:gap-x-2 lg:gap-y-1.5">
              <span
                className="hidden h-4 w-px bg-[var(--border-subtle)] lg:inline-block"
                aria-hidden="true"
              />

              <div
                role="group"
                aria-label={t('header.marketTypeAria')}
                className="inline-flex shrink-0 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
              >
                <button
                  id="market-linear"
                  type="button"
                  aria-pressed={marketType === 'linear'}
                  onClick={() => onMarketTypeChange('linear')}
                  className={`min-h-[30px] rounded-[var(--radius-sm)] px-2.5 py-1 text-[12px] font-medium leading-none whitespace-nowrap transition-transform active:scale-[0.97] sm:min-h-0 sm:px-2.5 sm:py-1 ${
                    marketType === 'linear'
                      ? 'bg-[var(--accent-dark)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t('market.futures')}
                </button>
                <button
                  id="market-spot"
                  type="button"
                  aria-pressed={marketType === 'spot'}
                  onClick={() => onMarketTypeChange('spot')}
                  className={`min-h-[30px] rounded-[var(--radius-sm)] px-2.5 py-1 text-[12px] font-medium leading-none whitespace-nowrap transition-transform active:scale-[0.97] sm:min-h-0 sm:px-2.5 sm:py-1 ${
                    marketType === 'spot'
                      ? 'bg-[var(--accent-dark)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t('market.spot')}
                </button>
              </div>

              <button
                id="btn-mobile-ticker"
                type="button"
                aria-haspopup="dialog"
                aria-expanded={isTickerSheetOpen}
                onClick={() => setIsTickerSheetOpen(true)}
                className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium leading-none whitespace-nowrap text-[var(--text-primary)] transition-transform active:scale-[0.97] sm:hidden"
              >
                <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                <span>{t('header.ticker')}</span>
              </button>

              <div
                role="group"
                aria-label={t('header.quickPairsAria')}
                className="flex shrink-0 items-center gap-1 sm:gap-0.5 lg:flex-wrap"
              >
                {QUICK_SYMBOLS.map((pair) => {
                  const isSelected = symbol === pair;
                  return (
                    <button
                      key={pair}
                      id={`pair-${pair}`}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onSymbolChange(pair)}
                      className={`min-h-[30px] shrink-0 rounded-[var(--radius-sm)] px-2.5 py-1 text-[12px] leading-none whitespace-nowrap transition-transform active:scale-[0.97] sm:min-h-0 sm:px-2.5 sm:py-1 ${
                        isSelected
                          ? 'bg-[var(--accent-dark)] font-semibold text-white'
                          : 'font-medium text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {pair}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleDesktopSubmit} className="hidden shrink-0 items-stretch sm:inline-flex">
                <input
                  id="custom-ticker-input"
                  type="text"
                  value={tickerInput}
                  onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                  placeholder={t('header.customTickerPlaceholder')}
                  aria-label={t('header.customTickerAria')}
                  autoComplete="off"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  className="w-[88px] appearance-none rounded-l-[var(--radius-md)] border border-r-0 border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[16px] font-medium uppercase text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-dark)] focus:outline-none sm:text-[12px]"
                />
                <button
                  id="custom-ticker-submit"
                  type="submit"
                  className="rounded-r-[var(--radius-md)] bg-[var(--accent-dark)] px-2.5 py-1 text-[12px] font-semibold leading-none text-white transition-colors hover:bg-[var(--accent-dark-hover)]"
                >
                  OK
                </button>
              </form>
            </div>
          )}
        </div>
      </header>

      {isTickerSheetOpen && activeTab === 'charts' && (
        <div className="fixed inset-0 z-50 sm:hidden">
          <div
            aria-hidden="true"
            onClick={() => setIsTickerSheetOpen(false)}
            className="fixed inset-0 bg-black/30"
          />
          <div
            id="ticker-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={t('header.searchTickerAria')}
            className="fixed inset-x-0 bottom-0 flex flex-col gap-3 rounded-t-2xl border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 pt-2 pb-[max(20px,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.16)]"
          >
            <div className="mx-auto h-1 w-9 rounded-full bg-[var(--border-axis)]" aria-hidden="true" />

            <div className="flex items-center justify-between">
              <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                {t('header.selectTicker')}
              </span>
              <button
                type="button"
                onClick={() => setIsTickerSheetOpen(false)}
                aria-label={t('header.closeTickerSearch')}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-[var(--text-muted)] active:bg-black/5"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleMobileSubmit} className="flex items-stretch gap-2">
              <input
                ref={mobileInputRef}
                id="mobile-ticker-input"
                type="text"
                inputMode="text"
                value={mobileTickerInput}
                onChange={(e) => setMobileTickerInput(e.target.value.toUpperCase())}
                placeholder={t('header.mobileTickerPlaceholder')}
                aria-label={t('header.customTickerAria')}
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                className="h-11 min-w-0 flex-1 appearance-none rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-[16px] font-medium uppercase text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-dark)] focus:bg-[var(--bg-surface)] focus:outline-none"
              />
              <button
                id="mobile-ticker-submit"
                type="submit"
                className="h-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--accent-dark)] px-5 text-[14px] font-semibold text-white transition-transform active:scale-[0.97]"
              >
                OK
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              {QUICK_SYMBOLS.map((pair) => {
                const isSelected = symbol === pair;
                return (
                  <button
                    key={pair}
                    type="button"
                    onClick={() => handleSelectQuickPair(pair)}
                    className={`h-11 rounded-[var(--radius-md)] border text-[13px] transition-transform active:scale-[0.97] ${
                      isSelected
                        ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] font-semibold text-white'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-page)] font-medium text-[var(--text-primary)]'
                    }`}
                  >
                    {pair}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
