import { useEffect, useState } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatPrice } from '../../utils/formatters';
import type { GraphicalOrderDrawing, PositionDrawing } from './types';
import {
  calculatePositionMetrics,
  extractBaseAsset,
  formatQty,
  formatUsd,
} from './utils/positionMath';

interface PositionSettingsModalProps {
  drawing: PositionDrawing | GraphicalOrderDrawing;
  symbol: string;
  precision: number;
  onUpdate: (next: PositionDrawing | GraphicalOrderDrawing) => void;
  onSaveAndExit: () => void;
  onClose: () => void;
}

export function PositionSettingsModal({
  drawing,
  symbol,
  precision,
  onUpdate,
  onSaveAndExit,
  onClose,
}: PositionSettingsModalProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<PositionDrawing | GraphicalOrderDrawing>(drawing);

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

  const metrics = calculatePositionMetrics({
    side: draft.side,
    entryPrice: draft.entryPrice,
    slPrice: draft.slPrice,
    tpPrice: draft.tpPrice,
    risk: draft.risk,
  });

  const baseAsset = extractBaseAsset(symbol);

  const patch = (next: PositionDrawing | GraphicalOrderDrawing) => {
    setDraft(next);
    onUpdate(next);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
      />
      <div
        id="position-settings-modal"
        data-drawing-keep-active="true"
        role="dialog"
        aria-modal="true"
        aria-label={t('pos.ariaLabel')}
        onPointerDown={(e) => e.stopPropagation()}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-4 py-2.5">
          <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
            {t('pos.title', {
              side: draft.side === 'long' ? t('side.long') : t('side.short'),
              kind: draft.type === 'graphical_order' ? t('orderKind.order') : t('orderKind.position'),
            })}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('pos.closeAria')}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-3">
          {/* Prices */}
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('pos.entry')}
              </span>
              <input
                type="number"
                step="any"
                value={draft.entryPrice}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val)) patch({ ...draft, entryPrice: val });
                }}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[12px] font-semibold tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('pos.stopLoss')}
              </span>
              <input
                type="number"
                step="any"
                value={draft.slPrice ?? ''}
                placeholder={t('common.none')}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (draft.type === 'graphical_order' && raw === '') {
                    patch({ ...draft, slPrice: null });
                    return;
                  }
                  const val = Number(raw);
                  if (Number.isFinite(val)) patch({ ...draft, slPrice: val });
                }}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[12px] font-semibold tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('pos.takeProfit')}
              </span>
              <input
                type="number"
                step="any"
                value={draft.tpPrice ?? ''}
                placeholder={t('common.none')}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (draft.type === 'graphical_order' && raw === '') {
                    patch({ ...draft, tpPrice: null });
                    return;
                  }
                  const val = Number(raw);
                  if (Number.isFinite(val)) patch({ ...draft, tpPrice: val });
                }}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[12px] font-semibold tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
              />
            </label>
          </div>

          {(metrics.slInvalid || metrics.tpInvalid) && (
            <div className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[#b84a4a]/40 bg-[#3b2326]/10 px-2.5 py-1.5 text-[11px] text-[#8a2d2d]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{draft.side === 'long' ? t('pos.invalidLong') : t('pos.invalidShort')}</span>
            </div>
          )}

          {/* Risk parameters */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('pos.depositUsdt')}
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={draft.risk.depositUsdt}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val)) {
                    patch({ ...draft, risk: { ...draft.risk, depositUsdt: val } });
                  }
                }}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[12px] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
              />
            </label>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {t('pos.riskPerTrade')}
                </span>
                <div className="inline-flex rounded border border-[var(--border-subtle)] p-0.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => patch({ ...draft, risk: { ...draft.risk, riskMode: 'percent' } })}
                    className={`rounded px-1.5 ${
                      draft.risk.riskMode === 'percent'
                        ? 'bg-[var(--accent-dark)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    %
                  </button>
                  <button
                    type="button"
                    onClick={() => patch({ ...draft, risk: { ...draft.risk, riskMode: 'usd' } })}
                    className={`rounded px-1.5 ${
                      draft.risk.riskMode === 'usd'
                        ? 'bg-[var(--accent-dark)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    $
                  </button>
                </div>
              </div>
              <input
                type="number"
                min={0}
                step="any"
                value={draft.risk.riskValue}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val)) {
                    patch({ ...draft, risk: { ...draft.risk, riskValue: val } });
                  }
                }}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[12px] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
              />
            </div>

            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('pos.leverage')}
              </span>
              <input
                type="number"
                min={1}
                max={200}
                step="1"
                value={draft.risk.leverage}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val)) {
                    patch({ ...draft, risk: { ...draft.risk, leverage: Math.max(1, val) } });
                  }
                }}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[12px] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('pos.feePerSide')}
              </span>
              <input
                type="number"
                min={0}
                max={5}
                step="0.005"
                value={draft.risk.feePercent}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val)) {
                    patch({ ...draft, risk: { ...draft.risk, feePercent: Math.max(0, val) } });
                  }
                }}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[12px] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
              />
            </label>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[12px]">
            <input
              type="checkbox"
              checked={draft.monochrome}
              onChange={(e) => patch({ ...draft, monochrome: e.target.checked })}
              className="accent-[var(--accent-dark)]"
            />
            <span>{t('pos.monoDisplay')}</span>
          </label>

          {/* Computed summary */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3 text-[11px] tabular-nums">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">{t('pos.entry')}</span>
              <span className="font-semibold">{formatPrice(draft.entryPrice, precision)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">R:R</span>
              <span className="font-semibold">
                {metrics.riskReward !== null ? metrics.riskReward.toFixed(2) : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">{t('pos.size')}</span>
              <span className="font-semibold">
                {metrics.positionQty !== null
                  ? `${formatQty(metrics.positionQty)} ${baseAsset}`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">{t('pos.estMargin')}</span>
              <span className="font-semibold">
                {metrics.estimatedMargin !== null ? formatUsd(metrics.estimatedMargin) : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">{t('pos.estFee')}</span>
              <span className="font-semibold">
                {metrics.estimatedFeeUsd !== null ? formatUsd(metrics.estimatedFeeUsd) : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">{t('pos.netProfit')}</span>
              <span className="font-semibold">
                {metrics.netProfitUsd !== null ? formatUsd(metrics.netProfitUsd, true) : '—'}
              </span>
            </div>
            <div className="flex justify-between col-span-2 border-t border-[var(--border-subtle)] pt-1">
              <span className="text-[var(--text-muted)]">{t('pos.netLossAtSl')}</span>
              <span className="font-semibold">
                {metrics.netLossUsd !== null ? formatUsd(-metrics.netLossUsd, true) : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-4 py-2.5">
          <button
            id="btn-position-save-exit"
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
