import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  ListOrdered,
  Lock,
  Minus,
  MoveRight,
  Redo2,
  Ruler,
  SeparatorVertical,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingUp,
  Type,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import { useTranslation, type TranslateFn } from '../../i18n/LanguageContext';
import type { TranslationKey } from '../../i18n/translations';
import { formatPrice } from '../../utils/formatters';
import { isPositionOrOrder, type DrawingObject } from './types';
import { calculatePositionMetrics } from './utils/positionMath';

interface ObjectTreePanelProps {
  symbol: string;
  precision: number;
  drawings: DrawingObject[];
  selectedId: string | null;
  hideAll: boolean;
  lockAll: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onSelect: (id: string) => void;
  onToggleVisibility: (id: string) => void;
  onToggleLock: (id: string) => void;
  onOpenSettings: (id: string) => void;
  onDelete: (id: string) => void;
  onToggleHideAll: () => void;
  onToggleLockAll: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

function getDrawingIcon(d: DrawingObject) {
  switch (d.type) {
    case 'trendline':
      return TrendingUp;
    case 'ray':
      return MoveRight;
    case 'horizontal_line':
      return Minus;
    case 'horizontal_ray':
      return ArrowUpRight;
    case 'vertical_line':
      return SeparatorVertical;
    case 'parallel_channel':
      return ListOrdered;
    case 'fibonacci':
      return Layers;
    case 'rectangle':
      return Square;
    case 'text':
      return Type;
    case 'measure':
      return Ruler;
    case 'long_position':
      return ArrowUpRight;
    case 'short_position':
      return ArrowDownRight;
    case 'graphical_order':
      return Crosshair;
  }
}

const ORDER_TYPE_KEYS: Record<'limit' | 'stop' | 'market', TranslationKey> = {
  limit: 'orderType.limit',
  stop: 'orderType.stop',
  market: 'orderType.market',
};

function getDrawingTitle(d: DrawingObject, t: TranslateFn): string {
  switch (d.type) {
    case 'trendline':
      return t('tool.trendline');
    case 'ray':
      return t('tool.ray');
    case 'horizontal_line':
      return t('tool.horizontal_line');
    case 'horizontal_ray':
      return t('tool.horizontal_ray');
    case 'vertical_line':
      return t('tool.vertical_line');
    case 'parallel_channel':
      return t('tool.parallel_channel');
    case 'fibonacci':
      return t('tool.fibonacci');
    case 'rectangle':
      return d.label.trim() ? t('tree.zonePrefix', { label: d.label.trim() }) : t('tool.rectangle');
    case 'text':
      return d.text.trim() ? d.text.trim() : t('tree.textNote');
    case 'measure':
      return t('tool.measureShort');
    case 'long_position':
      return t('tool.long_position');
    case 'short_position':
      return t('tool.short_position');
    case 'graphical_order':
      return `${d.side.toUpperCase()} ${t(ORDER_TYPE_KEYS[d.orderType]).toUpperCase()}`;
  }
}

function getDrawingSubtitle(d: DrawingObject, precision: number, t: TranslateFn): string {
  if (d.type === 'horizontal_line' || d.type === 'horizontal_ray') {
    return formatPrice(d.point.price, precision);
  }
  if (d.type === 'vertical_line') {
    const dt = new Date(d.point.time * 1000);
    return dt.toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  if (d.type === 'text') {
    return formatPrice(d.point.price, precision);
  }
  if (
    d.type === 'trendline' ||
    d.type === 'ray' ||
    d.type === 'fibonacci' ||
    d.type === 'rectangle' ||
    d.type === 'measure' ||
    d.type === 'parallel_channel'
  ) {
    return `${formatPrice(d.points[0].price, precision)} → ${formatPrice(d.points[1].price, precision)}`;
  }
  const metrics = calculatePositionMetrics({
    side: d.side,
    entryPrice: d.entryPrice,
    slPrice: d.slPrice,
    tpPrice: d.tpPrice,
    risk: d.risk,
  });
  const rr = metrics.riskReward !== null ? ` · R:R ${metrics.riskReward.toFixed(2)}` : '';
  return `${t('tree.entrySubtitle', { price: formatPrice(d.entryPrice, precision) })}${rr}`;
}

function supportsSettings(d: DrawingObject): boolean {
  return d.type === 'fibonacci' || isPositionOrOrder(d) || d.type === 'rectangle' || d.type === 'text';
}

export function ObjectTreePanel({
  symbol,
  precision,
  drawings,
  selectedId,
  hideAll,
  lockAll,
  canUndo,
  canRedo,
  onSelect,
  onToggleVisibility,
  onToggleLock,
  onOpenSettings,
  onDelete,
  onToggleHideAll,
  onToggleLockAll,
  onUndo,
  onRedo,
  onClearAll,
  onClose,
}: ObjectTreePanelProps) {
  const { t } = useTranslation();
  const [confirmClear, setConfirmClear] = useState(false);

  const ordered = drawings.slice().reverse();

  return (
    <>
      <div
        aria-hidden="true"
        data-drawing-keep-active="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-black/30 sm:hidden"
      />
      <aside
        id="object-tree-panel"
        data-drawing-keep-active="true"
        aria-label={t('tree.ariaLabel')}
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[70dvh] shrink-0 flex-col rounded-t-2xl border-t border-[var(--border-subtle)] bg-[#f5f6f7] pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.16)] sm:static sm:z-auto sm:max-h-none sm:w-64 sm:rounded-none sm:border-t-0 sm:border-l sm:pb-0 sm:shadow-none"
      >
        <div
          className="mx-auto mt-2 h-1 w-9 rounded-full bg-[var(--border-axis)] sm:hidden"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-2">
          <div className="flex flex-col">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
              <Layers className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              {t('toolbar.objectTreeCount', { count: drawings.length })}
            </span>
            <span className="mt-0.5 text-[10px] font-medium text-[var(--text-muted)]">
              {t('tree.layers', { symbol })}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('tree.closeAria')}
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-black/5 hover:text-[var(--text-primary)] sm:min-h-0 sm:min-w-0 sm:rounded sm:p-1"
          >
            <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
        </div>

        {/* Utility row */}
        <div className="flex items-center justify-between gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-2.5 py-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              title={t('toolbar.undoShortcut')}
              aria-label={t('common.undo')}
              disabled={!canUndo}
              onClick={onUndo}
              className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-black/5 disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('toolbar.redoShortcut')}
              aria-label={t('common.redo')}
              disabled={!canRedo}
              onClick={onRedo}
              className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-black/5 disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={hideAll ? t('toolbar.showAllDrawings') : t('toolbar.hideAllDrawings')}
              aria-label={hideAll ? t('toolbar.showAllDrawings') : t('toolbar.hideAllDrawings')}
              aria-pressed={hideAll}
              onClick={onToggleHideAll}
              className={`flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border transition-colors ${
                hideAll
                  ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-black/5'
              }`}
            >
              {hideAll ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              title={lockAll ? t('toolbar.unlockAllDrawings') : t('toolbar.lockAllDrawings')}
              aria-label={lockAll ? t('toolbar.unlockAllDrawings') : t('toolbar.lockAllDrawings')}
              aria-pressed={lockAll}
              onClick={onToggleLockAll}
              className={`flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border transition-colors ${
                lockAll
                  ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-black/5'
              }`}
            >
              {lockAll ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            </button>
          </div>

          {confirmClear ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[10px] font-medium text-[var(--text-secondary)]"
              >
                {t('common.no')}
              </button>
              <button
                id="btn-tree-confirm-clear"
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                className="rounded-[var(--radius-sm)] bg-[var(--accent-dark)] px-2 py-1 text-[10px] font-semibold text-white"
              >
                {t('common.clear')}
              </button>
            </div>
          ) : (
            <button
              id="btn-tree-clear-all"
              type="button"
              disabled={drawings.length === 0}
              onClick={() => setConfirmClear(true)}
              className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] font-semibold text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              {t('common.clearAll')}
            </button>
          )}
        </div>

        {/* Layers list */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-1">
          {ordered.length === 0 ? (
            <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-3 py-5 text-center text-[11px] text-[var(--text-muted)]">
              {t('tree.empty', { symbol })}
            </p>
          ) : (
            ordered.map((item) => {
              const Icon = getDrawingIcon(item);
              const isSelected = item.id === selectedId;
              const isDimmed = hideAll || !item.visible;
              return (
                <div
                  key={item.id}
                  onClick={() => onSelect(item.id)}
                  className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-[var(--radius-md)] border bg-[var(--bg-surface)] px-2 py-1.5 transition-colors ${
                    isSelected
                      ? 'border-[var(--accent-dark)] ring-1 ring-[var(--accent-dark)]/20'
                      : 'border-[var(--border-subtle)] hover:border-[var(--border-axis)]'
                  } ${isDimmed ? 'opacity-55' : ''}`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[var(--bg-page)] text-[var(--text-secondary)]">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
                        {getDrawingTitle(item, t)}
                      </div>
                      <div className="truncate text-[10px] text-[var(--text-muted)] tabular-nums">
                        {getDrawingSubtitle(item, precision, t)}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex shrink-0 items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      title={item.visible ? t('common.hide') : t('common.show')}
                      aria-label={item.visible ? t('tree.hideDrawing') : t('tree.showDrawing')}
                      onClick={() => onToggleVisibility(item.id)}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
                    >
                      {item.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      title={item.locked ? t('common.unlock') : t('common.lock')}
                      aria-label={item.locked ? t('tree.unlockDrawing') : t('tree.lockDrawing')}
                      onClick={() => onToggleLock(item.id)}
                      className={`rounded p-1 hover:bg-black/5 ${
                        item.locked ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {item.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    </button>
                    {supportsSettings(item) && (
                      <button
                        type="button"
                        title={t('common.settings')}
                        aria-label={t('tree.drawingSettings')}
                        onClick={() => onOpenSettings(item.id)}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      title={t('common.delete')}
                      aria-label={t('tree.deleteDrawing')}
                      onClick={() => onDelete(item.id)}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[#b84a4a]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </>
  );
}
