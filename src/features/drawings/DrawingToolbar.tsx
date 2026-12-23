import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  ListOrdered,
  Lock,
  Magnet,
  Minus,
  MousePointer2,
  MoveRight,
  Redo2,
  Ruler,
  SeparatorVertical,
  Square,
  Trash2,
  TrendingUp,
  Type,
  Undo2,
  Unlock,
  XCircle,
} from 'lucide-react';
import type { DrawingToolId, LineToolId } from './types';

interface DrawingToolbarProps {
  activeTool: DrawingToolId;
  onSelectTool: (tool: DrawingToolId) => void;
  magnetEnabled: boolean;
  onToggleMagnet: () => void;
  hideAll: boolean;
  onToggleHideAll: () => void;
  lockAll: boolean;
  onToggleLockAll: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  hasSelection: boolean;
  onDeleteSelected: () => void;
  drawingsCount: number;
  onClearAll: () => void;
}

const LINE_TOOLS: Array<{ id: LineToolId; label: string; icon: typeof TrendingUp }> = [
  { id: 'trendline', label: 'Trend Line', icon: TrendingUp },
  { id: 'ray', label: 'Ray', icon: MoveRight },
  { id: 'horizontal_line', label: 'Horizontal Line', icon: Minus },
  { id: 'horizontal_ray', label: 'Horizontal Ray', icon: ArrowUpRight },
  { id: 'vertical_line', label: 'Vertical Line', icon: SeparatorVertical },
  { id: 'parallel_channel', label: 'Parallel Channel', icon: ListOrdered },
];

function FibIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <line x1="2" y1="3" x2="14" y2="3" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <line x1="2" y1="6.3" x2="14" y2="6.3" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" opacity="0.7" />
      <line x1="2" y1="9.7" x2="14" y2="9.7" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" opacity="0.7" />
      <line x1="2" y1="13" x2="14" y2="13" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}

export function DrawingToolbar({
  activeTool,
  onSelectTool,
  magnetEnabled,
  onToggleMagnet,
  hideAll,
  onToggleHideAll,
  lockAll,
  onToggleLockAll,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  hasSelection,
  onDeleteSelected,
  drawingsCount,
  onClearAll,
}: DrawingToolbarProps) {
  const [isLineMenuOpen, setIsLineMenuOpen] = useState(false);
  const [lastLineTool, setLastLineTool] = useState<LineToolId>('trendline');
  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState(false);
  const lineMenuRef = useRef<HTMLDivElement | null>(null);
  const clearRef = useRef<HTMLDivElement | null>(null);

  const isLineToolActive = LINE_TOOLS.some((t) => t.id === activeTool);
  const currentLineDef =
    LINE_TOOLS.find((t) => t.id === (isLineToolActive ? activeTool : lastLineTool)) ??
    LINE_TOOLS[0];
  const ActiveLineIcon = currentLineDef.icon;

  useEffect(() => {
    if (!isLineMenuOpen && !isConfirmClearOpen) {
      return;
    }
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (isLineMenuOpen && lineMenuRef.current && !lineMenuRef.current.contains(target)) {
        setIsLineMenuOpen(false);
      }
      if (isConfirmClearOpen && clearRef.current && !clearRef.current.contains(target)) {
        setIsConfirmClearOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [isLineMenuOpen, isConfirmClearOpen]);

  const btnClass = (active: boolean) =>
    `relative flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] transition-colors ${
      active
        ? 'bg-[var(--accent-dark)] text-white'
        : 'text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
    }`;

  return (
    <aside
      id="drawing-toolbar"
      aria-label="Drawing tools"
      className="z-20 flex w-10 shrink-0 flex-col items-center justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-chrome)] py-1.5 sm:w-11"
    >
      <div className="flex flex-col items-center gap-1">
        {/* Cursor / Crosshair */}
        <button
          id="tool-cursor"
          type="button"
          title="Cursor / Crosshair (Esc)"
          aria-label="Cursor"
          aria-pressed={activeTool === 'cursor'}
          onClick={() => {
            setIsLineMenuOpen(false);
            onSelectTool('cursor');
          }}
          className={btnClass(activeTool === 'cursor')}
        >
          <MousePointer2 className="h-4 w-4" />
        </button>

        <div className="my-0.5 h-px w-6 bg-[var(--border-subtle)]" aria-hidden="true" />

        {/* Lines & Channels dropdown */}
        <div ref={lineMenuRef} className="relative">
          <button
            id="tool-lines-menu"
            type="button"
            title={`Lines & Channels (${currentLineDef.label})`}
            aria-label="Lines & Channels"
            aria-expanded={isLineMenuOpen}
            aria-pressed={isLineToolActive}
            onClick={() => setIsLineMenuOpen((prev) => !prev)}
            className={btnClass(isLineToolActive)}
          >
            <ActiveLineIcon className="h-4 w-4" />
            <ChevronRight
              className="absolute right-0.5 bottom-0.5 h-2.5 w-2.5 opacity-70"
              aria-hidden="true"
            />
          </button>

          {isLineMenuOpen && (
            <div
              id="lines-submenu"
              role="menu"
              className="absolute top-0 left-full z-40 ml-1.5 w-48 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-lg"
            >
              {LINE_TOOLS.map((item) => {
                const Icon = item.icon;
                const selected = activeTool === item.id;
                return (
                  <button
                    key={item.id}
                    id={`tool-${item.id}`}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLastLineTool(item.id);
                      onSelectTool(item.id);
                      setIsLineMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors ${
                      selected
                        ? 'bg-[var(--accent-dark)] text-white'
                        : 'text-[var(--text-primary)] hover:bg-black/5'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Fibonacci Retracement */}
        <button
          id="tool-fibonacci"
          type="button"
          title="Fibonacci Retracement"
          aria-label="Fibonacci Retracement"
          aria-pressed={activeTool === 'fibonacci'}
          onClick={() => onSelectTool('fibonacci')}
          className={btnClass(activeTool === 'fibonacci')}
        >
          <FibIcon />
        </button>

        <div className="my-0.5 h-px w-6 bg-[var(--border-subtle)]" aria-hidden="true" />

        {/* Shapes & Annotations */}
        <button
          id="tool-rectangle"
          type="button"
          title="Rectangle / Zone"
          aria-label="Rectangle / Zone"
          aria-pressed={activeTool === 'rectangle'}
          onClick={() => onSelectTool('rectangle')}
          className={btnClass(activeTool === 'rectangle')}
        >
          <Square className="h-4 w-4" />
        </button>

        <button
          id="tool-text"
          type="button"
          title="Text / Note"
          aria-label="Text / Note"
          aria-pressed={activeTool === 'text'}
          onClick={() => onSelectTool('text')}
          className={btnClass(activeTool === 'text')}
        >
          <Type className="h-4 w-4" />
        </button>

        <button
          id="tool-measure"
          type="button"
          title="Measure Tool"
          aria-label="Measure Tool"
          aria-pressed={activeTool === 'measure'}
          onClick={() => onSelectTool('measure')}
          className={btnClass(activeTool === 'measure')}
        >
          <Ruler className="h-4 w-4" />
        </button>

        <div className="my-0.5 h-px w-6 bg-[var(--border-subtle)]" aria-hidden="true" />

        {/* Positions & Orders */}
        <button
          id="tool-long_position"
          type="button"
          title="Long Position (Entry / SL / TP)"
          aria-label="Long Position"
          aria-pressed={activeTool === 'long_position'}
          onClick={() => onSelectTool('long_position')}
          className={btnClass(activeTool === 'long_position')}
        >
          <ArrowUpRight className="h-4 w-4" />
        </button>

        <button
          id="tool-short_position"
          type="button"
          title="Short Position (Entry / SL / TP)"
          aria-label="Short Position"
          aria-pressed={activeTool === 'short_position'}
          onClick={() => onSelectTool('short_position')}
          className={btnClass(activeTool === 'short_position')}
        >
          <ArrowDownRight className="h-4 w-4" />
        </button>

        <button
          id="tool-quick_order"
          type="button"
          title="Quick Graphical Order"
          aria-label="Quick Graphical Order"
          aria-pressed={activeTool === 'quick_order'}
          onClick={() => onSelectTool('quick_order')}
          className={btnClass(activeTool === 'quick_order')}
        >
          <Crosshair className="h-4 w-4" />
        </button>
      </div>

      {/* Bottom utilities */}
      <div className="flex flex-col items-center gap-1 pt-2">
        <div className="my-0.5 h-px w-6 bg-[var(--border-subtle)]" aria-hidden="true" />

        <button
          id="tool-magnet"
          type="button"
          title="Magnet Mode (snap to OHLC)"
          aria-label="Magnet Mode"
          aria-pressed={magnetEnabled}
          onClick={onToggleMagnet}
          className={btnClass(magnetEnabled)}
        >
          <Magnet className="h-4 w-4" />
        </button>

        <button
          id="tool-toggle-hide"
          type="button"
          title={hideAll ? 'Show all drawings' : 'Hide all drawings'}
          aria-label={hideAll ? 'Show all drawings' : 'Hide all drawings'}
          aria-pressed={hideAll}
          onClick={onToggleHideAll}
          className={btnClass(hideAll)}
        >
          {hideAll ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>

        <button
          id="tool-toggle-lock"
          type="button"
          title={lockAll ? 'Unlock all drawings' : 'Lock all drawings'}
          aria-label={lockAll ? 'Unlock all drawings' : 'Lock all drawings'}
          aria-pressed={lockAll}
          onClick={onToggleLockAll}
          className={btnClass(lockAll)}
        >
          {lockAll ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
        </button>

        <button
          id="tool-undo"
          type="button"
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={onUndo}
          className="flex h-7 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-black/5 hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>

        <button
          id="tool-redo"
          type="button"
          title="Redo (Ctrl+Shift+Z)"
          aria-label="Redo"
          disabled={!canRedo}
          onClick={onRedo}
          className="flex h-7 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-black/5 hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <button
          id="tool-delete-selected"
          type="button"
          title="Delete selected drawing (Delete)"
          aria-label="Delete selected drawing"
          disabled={!hasSelection}
          onClick={onDeleteSelected}
          className="flex h-7 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-black/5 hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>

        <div ref={clearRef} className="relative">
          <button
            id="tool-clear-all"
            type="button"
            title="Clear all drawings"
            aria-label="Clear all drawings"
            disabled={drawingsCount === 0}
            onClick={() => setIsConfirmClearOpen((prev) => !prev)}
            className="flex h-7 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-black/5 hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none"
          >
            <XCircle className="h-3.5 w-3.5" />
          </button>

          {isConfirmClearOpen && (
            <div
              role="dialog"
              aria-label="Confirm clear drawings"
              className="absolute bottom-0 left-full z-40 ml-1.5 w-48 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 shadow-lg"
            >
              <p className="mb-2 text-[12px] font-medium text-[var(--text-primary)]">
                Clear all {drawingsCount} drawing{drawingsCount === 1 ? '' : 's'}?
              </p>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsConfirmClearOpen(false)}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-black/5"
                >
                  Cancel
                </button>
                <button
                  id="btn-confirm-clear-all"
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setIsConfirmClearOpen(false);
                  }}
                  className="rounded-[var(--radius-sm)] bg-[var(--accent-dark)] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-dark-hover)]"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
