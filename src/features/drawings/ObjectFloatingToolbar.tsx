import { Copy, Lock, Settings, Trash2, Unlock } from 'lucide-react';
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
}: ObjectFloatingToolbarProps) {
  const supportsMonochrome = drawing.type === 'fibonacci' || isPositionOrOrder(drawing);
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
      aria-label="Selected drawing options"
      className="absolute top-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-1.5 py-1 shadow-md backdrop-blur-sm max-w-[calc(100%-24px)] overflow-x-auto no-scrollbar"
    >
      {/* Color swatches */}
      {!isPositionOrOrder(drawing) && (
        <div className="flex items-center gap-1 pr-1 border-r border-[var(--border-subtle)]">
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
                  active ? 'scale-110 border-[var(--accent-dark)] ring-1 ring-[var(--accent-dark)]/40' : 'border-black/15'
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
        <div className="flex items-center gap-0.5 pr-1 border-r border-[var(--border-subtle)]">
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
                      ? { ...obj, fib: { ...obj.fib, lineWidth: w }, style: { ...obj.style, lineWidth: w } }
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
        <div className="flex items-center gap-0.5 pr-1 border-r border-[var(--border-subtle)]">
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
          className={`rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap border transition-colors ${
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
          className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-black/5"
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
        className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]"
      >
        <Copy className="h-3.5 w-3.5" />
      </button>

      <button
        id="btn-object-lock"
        type="button"
        title={drawing.locked ? 'Unlock' : 'Lock'}
        aria-label={drawing.locked ? 'Unlock' : 'Lock'}
        onClick={() => onUpdate((obj) => ({ ...obj, locked: !obj.locked }))}
        className={`flex h-6 w-6 items-center justify-center rounded transition-colors ${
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
        className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-black/5 hover:text-[#b84a4a]"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
