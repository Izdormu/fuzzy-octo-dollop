import { useEffect, useState } from 'react';
import { Check, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import type { TranslationKey } from '../../i18n/translations';
import {
  cloneFibSettings,
  createDefaultFibSettings,
  createDrawingId,
  type FibLabelAlign,
  type FibSettings,
  type LineStyleType,
} from './types';

interface FibSettingsModalProps {
  initialSettings: FibSettings;
  onChange: (next: FibSettings) => void;
  onSaveAsDefault: (template: FibSettings) => void;
  onResetDefaults: () => FibSettings;
  onSaveAndExit: () => void;
  onClose: () => void;
}

const LINE_STYLES: Array<{ id: LineStyleType; labelKey: TranslationKey }> = [
  { id: 'solid', labelKey: 'lineStyle.solid' },
  { id: 'dashed', labelKey: 'lineStyle.dashed' },
  { id: 'dotted', labelKey: 'lineStyle.dotted' },
];

const ALIGN_OPTIONS: Array<{ id: FibLabelAlign; labelKey: TranslationKey }> = [
  { id: 'left', labelKey: 'common.left' },
  { id: 'center', labelKey: 'common.center' },
  { id: 'right', labelKey: 'common.right' },
];

export function FibSettingsModal({
  initialSettings,
  onChange,
  onSaveAsDefault,
  onResetDefaults,
  onSaveAndExit,
  onClose,
}: FibSettingsModalProps) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<FibSettings>(() => cloneFibSettings(initialSettings));
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const apply = (next: FibSettings) => {
    setSettings(next);
    onChange(next);
    if (savedFeedback) setSavedFeedback(false);
  };

  const handleToggleLevel = (id: string) => {
    apply({
      ...settings,
      levels: settings.levels.map((l) => (l.id === id ? { ...l, enabled: !l.enabled } : l)),
    });
  };

  const handleRatioChange = (id: string, raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      return;
    }
    apply({
      ...settings,
      levels: settings.levels.map((l) => (l.id === id ? { ...l, ratio: parsed } : l)),
    });
  };

  const handleColorChange = (id: string, color: string) => {
    apply({
      ...settings,
      monochrome: false,
      levels: settings.levels.map((l) => (l.id === id ? { ...l, color } : l)),
    });
  };

  const handleAddLevel = () => {
    apply({
      ...settings,
      levels: [
        ...settings.levels,
        { id: createDrawingId('fib'), ratio: 0.886, enabled: true, color: '#4b5563' },
      ],
    });
  };

  const handleRemoveLevel = (id: string) => {
    if (settings.levels.length <= 1) return;
    apply({
      ...settings,
      levels: settings.levels.filter((l) => l.id !== id),
    });
  };

  const handleSaveDefault = () => {
    onSaveAsDefault(settings);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2000);
  };

  const handleReset = () => {
    const defaults = onResetDefaults() ?? createDefaultFibSettings();
    apply(cloneFibSettings(defaults));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
      />
      <div
        id="fib-settings-modal"
        data-drawing-keep-active="true"
        role="dialog"
        aria-modal="true"
        aria-label={t('fib.title')}
        onPointerDown={(e) => e.stopPropagation()}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-4 py-2.5">
          <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
            {t('fib.title')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('fib.closeAria')}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-4">
          {/* Behavior toggles */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[12px]">
              <input
                id="fib-reverse-toggle"
                type="checkbox"
                checked={settings.reversed}
                onChange={(e) => apply({ ...settings, reversed: e.target.checked })}
                className="accent-[var(--accent-dark)]"
              />
              <span>{t('fib.reverse')}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[12px]">
              <input
                id="fib-extend-left"
                type="checkbox"
                checked={settings.extendLeft}
                onChange={(e) => apply({ ...settings, extendLeft: e.target.checked })}
                className="accent-[var(--accent-dark)]"
              />
              <span>{t('fib.extendLeft')}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[12px]">
              <input
                id="fib-extend-right"
                type="checkbox"
                checked={settings.extendRight}
                onChange={(e) => apply({ ...settings, extendRight: e.target.checked })}
                className="accent-[var(--accent-dark)]"
              />
              <span>{t('fib.extendRight')}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[12px]">
              <input
                id="fib-monochrome"
                type="checkbox"
                checked={settings.monochrome}
                onChange={(e) => apply({ ...settings, monochrome: e.target.checked })}
                className="accent-[var(--accent-dark)]"
              />
              <span>{t('fib.monochrome')}</span>
            </label>
          </div>

          {/* Appearance */}
          <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-page)]/60 p-3 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>{t('fib.fillOpacity')}</span>
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                  {Math.round(settings.fillOpacity * 100)}%
                </span>
              </div>
              <input
                id="fib-fill-opacity"
                type="range"
                min={0}
                max={0.4}
                step={0.02}
                value={settings.fillOpacity}
                onChange={(e) => apply({ ...settings, fillOpacity: Number(e.target.value) })}
                className="w-full accent-[var(--accent-dark)]"
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] text-[var(--text-secondary)]">
                {t('fib.lineWidthStyle')}
              </span>
              <div className="flex items-center gap-1">
                {[1, 2, 3].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => apply({ ...settings, lineWidth: w })}
                    className={`h-6 w-7 rounded text-[11px] font-medium border ${
                      settings.lineWidth === w
                        ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {w}px
                  </button>
                ))}
                {LINE_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => apply({ ...settings, lineStyle: st.id })}
                    className={`h-6 flex-1 rounded text-[11px] font-medium border ${
                      settings.lineStyle === st.id
                        ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {t(st.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[12px]">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={settings.showRatio}
                  onChange={(e) => apply({ ...settings, showRatio: e.target.checked })}
                  className="accent-[var(--accent-dark)]"
                />
                <span>{t('fib.showRatio')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={settings.showPrice}
                  onChange={(e) => apply({ ...settings, showPrice: e.target.checked })}
                  className="accent-[var(--accent-dark)]"
                />
                <span>{t('fib.showPrice')}</span>
              </label>
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-[var(--text-secondary)]">{t('fib.labels')}</span>
              {ALIGN_OPTIONS.map((al) => (
                <button
                  key={al.id}
                  type="button"
                  onClick={() => apply({ ...settings, labelAlign: al.id })}
                  className={`rounded border px-2 py-0.5 font-medium ${
                    settings.labelAlign === al.id
                      ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {t(al.labelKey)}
                </button>
              ))}
            </div>
          </div>

          {/* Levels list */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                {t('fib.levelsCount', {
                  enabled: settings.levels.filter((l) => l.enabled).length,
                  total: settings.levels.length,
                })}
              </span>
              <button
                id="btn-fib-add-level"
                type="button"
                onClick={handleAddLevel}
                className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-black/5"
              >
                <Plus className="h-3 w-3" />
                {t('fib.addLevel')}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {settings.levels.map((lvl) => (
                <div
                  key={lvl.id}
                  className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
                >
                  <input
                    type="checkbox"
                    checked={lvl.enabled}
                    aria-label={t('fib.enableLevel', { ratio: lvl.ratio })}
                    onChange={() => handleToggleLevel(lvl.id)}
                    className="accent-[var(--accent-dark)]"
                  />
                  <input
                    type="number"
                    step="0.001"
                    value={lvl.ratio}
                    aria-label={t('fib.ratioForLevel', { ratio: lvl.ratio })}
                    onChange={(e) => handleRatioChange(lvl.id, e.target.value)}
                    className="w-full min-w-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1.5 py-0.5 text-[12px] font-medium tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
                  />
                  <input
                    type="color"
                    value={settings.monochrome ? '#4b5563' : lvl.color}
                    aria-label={t('fib.colorForLevel', { ratio: lvl.ratio })}
                    onChange={(e) => handleColorChange(lvl.id, e.target.value)}
                    className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <button
                    type="button"
                    title={t('fib.removeLevel')}
                    aria-label={t('fib.removeLevelAria', { ratio: lvl.ratio })}
                    disabled={settings.levels.length <= 1}
                    onClick={() => handleRemoveLevel(lvl.id)}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[#b84a4a] disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              id="btn-fib-save-default"
              type="button"
              onClick={handleSaveDefault}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-black/5"
            >
              {savedFeedback && <Check className="h-3.5 w-3.5 text-[#1f8a5b]" />}
              {savedFeedback ? t('fib.savedDefault') : t('fib.saveDefault')}
            </button>
            <button
              id="btn-fib-reset"
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t('fib.resetDefaults')}
            </button>
          </div>
          <button
            id="btn-fib-save-exit"
            type="button"
            title={t('common.saveAndExit')}
            aria-label={t('common.saveAndExit')}
            onClick={onSaveAndExit}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-dark)] px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[var(--accent-dark-hover)]"
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            <span>{t('common.saveAndExit')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
