import { Check, Copy, Lock, Settings, Trash2, Unlock } from 'lucide-react';
import {
  DEFAULT_DRAWING_COLORS,
  isPositionOrOrder,
  type DrawingObject,
  type LineStyleType,
} from './types';

interface ObjectFloatingToolbarProps {
  drawing: DrawingObject;
  onUpdate: (updater: (obj: DrawingObject) => DrawingObject) => void;
  onOpenSettings: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onSaveAndExit: () => void;
}

const LINE_WIDTHS = [1, 2, 3] as const;
const LINE_STYLES: Array<{ id: LineStyleType; label: string }> = [
  { id: 'solid', label: 'Solid' },
  { id: 'dashed', label: 'Dashed' },
  { id: 'dotted', label: 'Dotted' },
];

export function ObjectFloatingToolbar({
  drawing,
  onUpdate,
  onOpenSettings,
  onDuplicate,
  onDelete,
  onSaveAndExit,
}: ObjectFloatingToolbarProps) {
  const supportsMonochrome = drawing.type === 'fibonacci' || isPositionOrOrder(drawing);
  const supportsExtend =
    drawing.type === 'trendline' || drawing.type === 'ray' || drawing.type === 'fibonacci';
  const isExtLeft =
    drawing.type === 'fibonacci'
      ? Boolean(drawing.fib.extendLeft)
      : drawing.type === 'trendline' || drawing.type === 'ray'
        ? Boolean(drawing.extendLeft)
        : false;
  const isExtRight =
    drawing.type === 'fibonacci'
      ? Boolean(drawing.fib.extendRight)
      : drawing.type === 'ray'
        ? (drawing.extendRight ?? true)
        : drawing.type === 'trendline'
          ? Boolean(drawing.extendRight)
          : false;
  const isFib = drawing.type === 'fibonacci';
  const isFibReversed = isFib ? Boolean(drawing.fib.reversed) : false;

  const isMono =
    drawing.type === 'fibonacci'
      ? drawing.fib.monochrome
      : isPositionOrOrder(drawing)
        ? drawing.monochrome
        : false;

  const hasSettingsModal =
    drawing.type === 'fibonacci' ||
    isPositionOrOrder(drawing) ||
    drawing.type === 'rectangle' ||
    drawing.type === 'text';

  return (
    <div
      id="object-floating-toolbar"
      role="toolbar"
      data-drawing-keep-active="true"
      aria-label="Selected drawing options"
      onPointerDown={(e) => e.stopPropagation()}
      className="no-scrollbar pointer-events-auto absolute bottom-2 left-1/2 z-30 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-1.5 py-1 shadow-md backdrop-blur-sm"
    >
      {/* Color swatches */}
      {!isPositionOrOrder(drawing) && (
        <div className="flex shrink-0 items-center gap-1 border-r border-[var(--border-subtle)] pr-1">
          {DEFAULT_DRAWING_COLORS.map((swatch) => {
            const active = drawing.style.color.toLowerCase() === swatch.toLowerCase();
            return (
              <button
                key={swatch}
                type="button"
                title={`Color ${swatch}`}
                aria-label={`Color ${swatch}`}
                onClick={() =>
                  onUpdate((obj) => ({
                    ...obj,
                    style: { ...obj.style, color: swatch },
                  }))
                }
                style={{ backgroundColor: swatch }}
                className={`h-4 w-4 rounded-full border transition-transform ${
                  active
                    ? 'scale-110 border-[var(--accent-dark)] ring-1 ring-[var(--accent-dark)]/40'
                    : 'border-black/15'
                }`}
              />
            );
          })}
          <input
            type="color"
            title="Custom color"
            aria-label="Custom color"
            value={drawing.style.color}
            onChange={(e) =>
              onUpdate((obj) => ({
                ...obj,
                style: { ...obj.style, color: e.target.value },
              }))
            }
            className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
          />
        </div>
      )}

      {/* Line width */}
      {!isPositionOrOrder(drawing) && drawing.type !== 'text' && (
        <div className="flex shrink-0 items-center gap-0.5 border-r border-[var(--border-subtle)] pr-1">
          {LINE_WIDTHS.map((w) => {
            const active =
              drawing.type === 'fibonacci'
                ? drawing.fib.lineWidth === w
                : drawing.style.lineWidth === w;
            return (
              <button
                key={w}
                type="button"
                title={`Width ${w}px`}
                onClick={() =>
                  onUpdate((obj) =>
                    obj.type === 'fibonacci'
                      ? {
                          ...obj,
                          fib: { ...obj.fib, lineWidth: w },
                          style: { ...obj.style, lineWidth: w },
                        }
                      : { ...obj, style: { ...obj.style, lineWidth: w } },
                  )
                }
                className={`flex h-6 w-6 items-center justify-center rounded text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--accent-dark)] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-black/5'
                }`}
              >
                {w}
              </button>
            );
          })}
        </div>
      )}

      {/* Line style */}
      {!isPositionOrOrder(drawing) && drawing.type !== 'text' && (
        <div className="flex shrink-0 items-center gap-0.5 border-r border-[var(--border-subtle)] pr-1">
          {LINE_STYLES.map((st) => {
            const active =
              drawing.type === 'fibonacci'
                ? drawing.fib.lineStyle === st.id
                : drawing.style.lineStyle === st.id;
            return (
              <button
                key={st.id}
                type="button"
                title={`Line style: ${st.label}`}
                onClick={() =>
                  onUpdate((obj) =>
                    obj.type === 'fibonacci'
                      ? {
                          ...obj,
                          fib: { ...obj.fib, lineStyle: st.id },
                          style: { ...obj.style, lineStyle: st.id },
                        }
                      : { ...obj, style: { ...obj.style, lineStyle: st.id } },
                  )
                }
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--accent-dark)] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-black/5'
                }`}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Extend Left / Right toggles for Trend Lines, Rays, and Fibonacci */}
      {supportsExtend && (
        <div className="flex shrink-0 items-center gap-0.5 border-r border-[var(--border-subtle)] pr-1">
          <button
            id="btn-extend-left"
            type="button"
            title="Extend Left"
            aria-pressed={isExtLeft}
            onClick={() =>
              onUpdate((obj) => {
                if (obj.type === 'fibonacci') {
                  return { ...obj, fib: { ...obj.fib, extendLeft: !obj.fib.extendLeft } };
                }
                if (obj.type === 'trendline' || obj.type === 'ray') {
                  return { ...obj, extendLeft: !Boolean(obj.extendLeft) };
                }
                return obj;
              })
            }
            className={`rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              isExtLeft
                ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-black/5'
            }`}
          >
            Ext L
          </button>
          <button
            id="btn-extend-right"
            type="button"
            title="Extend Right"
            aria-pressed={isExtRight}
            onClick={() =>
              onUpdate((obj) => {
                if (obj.type === 'fibonacci') {
                  return { ...obj, fib: { ...obj.fib, extendRight: !obj.fib.extendRight } };
                }
                if (obj.type === 'trendline') {
                  return { ...obj, extendRight: !Boolean(obj.extendRight) };
                }
                if (obj.type === 'ray') {
                  return { ...obj, extendRight: !(obj.extendRight ?? true) };
                }
                return obj;
              })
            }
            className={`rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              isExtRight
                ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-black/5'
            }`}
          >
            Ext R
          </button>
          {isFib && (
            <button
              id="btn-fib-reverse"
              type="button"
              title="Reverse Fibonacci levels (swap 0 and 1)"
              aria-pressed={isFibReversed}
              onClick={() =>
                onUpdate((obj) =>
                  obj.type === 'fibonacci'
                    ? { ...obj, fib: { ...obj.fib, reversed: !obj.fib.reversed } }
                    : obj,
                )
              }
              className={`rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                isFibReversed
                  ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-black/5'
              }`}
            >
              Rev
            </button>
          )}
        </div>
      )}

      {/* Monochrome toggle for Fib / Positions / Orders */}
      {supportsMonochrome && (
        <button
          id="btn-toggle-object-mono"
          type="button"
          title="Toggle monochrome display"
          onClick={() =>
            onUpdate((obj) => {
              if (obj.type === 'fibonacci') {
                return { ...obj, fib: { ...obj.fib, monochrome: !obj.fib.monochrome } };
              }
              if (isPositionOrOrder(obj)) {
                return { ...obj, monochrome: !obj.monochrome };
              }
              return obj;
            })
          }
          className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
            isMono
              ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
              : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-black/5'
          }`}
        >
          Mono
        </button>
      )}

      {/* Settings */}
      {hasSettingsModal && (
        <button
          id="btn-object-settings"
          type="button"
          title="Settings"
          aria-label="Settings"
          onClick={onOpenSettings}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-black/5"
        >
          <Settings className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Settings</span>
        </button>
      )}

      <button
        id="btn-object-clone"
        type="button"
        title="Clone"
        aria-label="Clone"
        onClick={onDuplicate}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]"
      >
        <Copy className="h-3.5 w-3.5" />
      </button>

      <button
        id="btn-object-lock"
        type="button"
        title={drawing.locked ? 'Unlock' : 'Lock'}
        aria-label={drawing.locked ? 'Unlock' : 'Lock'}
        onClick={() => onUpdate((obj) => ({ ...obj, locked: !obj.locked }))}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors ${
          drawing.locked
            ? 'bg-[var(--accent-dark)] text-white'
            : 'text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
        }`}
      >
        {drawing.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
      </button>

      <button
        id="btn-object-delete"
        type="button"
        title="Delete (Delete)"
        aria-label="Delete"
        onClick={onDelete}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-black/5 hover:text-[#b84a4a]"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>

      <button
        id="btn-object-save-exit"
        type="button"
        title="Save & Exit"
        aria-label="Save & Exit"
        onClick={onSaveAndExit}
        className="ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[var(--accent-dark)] text-white transition-colors hover:bg-[var(--accent-dark-hover)]"
      >
        <Check className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
