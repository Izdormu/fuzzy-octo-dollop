import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  ListOrdered,
  Lock,
  Magnet,
  Minus,
  MousePointer2,
  MoveRight,
  Pin,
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
import type { DrawingToolId, LineToolId, MagnetMode } from './types';

type MenuKind = 'lines' | 'shapes' | 'positions' | 'clear';
type ShapeToolId = 'rectangle' | 'text';
type PositionToolId = 'long_position' | 'short_position' | 'quick_order';

interface DrawingToolbarProps {
  activeTool: DrawingToolId;
  onSelectTool: (tool: DrawingToolId) => void;
  magnetMode: MagnetMode;
  onCycleMagnet: () => void;
  stayInDrawingMode: boolean;
  onToggleStayInDrawingMode: () => void;
  isObjectTreeOpen: boolean;
  onToggleObjectTree: () => void;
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

interface ToolDef<T extends DrawingToolId> {
  id: T;
  label: string;
  shortcut?: string;
  icon: typeof TrendingUp;
}

const LINE_TOOLS: Array<ToolDef<LineToolId>> = [
  { id: 'trendline', label: 'Trend Line', shortcut: 'Alt+T', icon: TrendingUp },
  { id: 'ray', label: 'Ray', icon: MoveRight },
  { id: 'horizontal_line', label: 'Horizontal Line', shortcut: 'Alt+H', icon: Minus },
  { id: 'horizontal_ray', label: 'Horizontal Ray', icon: ArrowUpRight },
  { id: 'vertical_line', label: 'Vertical Line', shortcut: 'Alt+V', icon: SeparatorVertical },
  { id: 'parallel_channel', label: 'Parallel Channel', icon: ListOrdered },
];

const SHAPE_TOOLS: Array<ToolDef<ShapeToolId>> = [
  { id: 'rectangle', label: 'Rectangle / Zone', shortcut: 'Alt+R', icon: Square },
  { id: 'text', label: 'Text / Note', icon: Type },
];

const POSITION_TOOLS: Array<ToolDef<PositionToolId>> = [
  { id: 'long_position', label: 'Long Position', icon: ArrowUpRight },
  { id: 'short_position', label: 'Short Position', icon: ArrowDownRight },
  { id: 'quick_order', label: 'Quick Order', icon: Crosshair },
];

function FibIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <line x1="2" y1="3" x2="14" y2="3" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <line x1="2" y1="6.3" x2="14" y2="6.3" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" opacity="0.7" />
      <line x1="2" y1="9.7" x2="14" y2="9.7" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" opacity="0.7" />
      <line x1="2" y1="13" x2="14" y2="13" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}

const MENU_WIDTH = 204;

export function DrawingToolbar({
  activeTool,
  onSelectTool,
  magnetMode,
  onCycleMagnet,
  stayInDrawingMode,
  onToggleStayInDrawingMode,
  isObjectTreeOpen,
  onToggleObjectTree,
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
  const [openMenu, setOpenMenu] = useState<MenuKind | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const [lastLineTool, setLastLineTool] = useState<LineToolId>('trendline');
  const [lastShapeTool, setLastShapeTool] = useState<ShapeToolId>('rectangle');
  const [lastPositionTool, setLastPositionTool] = useState<PositionToolId>('long_position');
  const [confirmClearArmed, setConfirmClearArmed] = useState(false);

  const asideRef = useRef<HTMLElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Partial<Record<MenuKind, HTMLButtonElement | null>>>({});
  const openedScrollTopRef = useRef(0);

  const isLineActive = LINE_TOOLS.some((t) => t.id === activeTool);
  const isShapeActive = SHAPE_TOOLS.some((t) => t.id === activeTool);
  const isPositionActive = POSITION_TOOLS.some((t) => t.id === activeTool);

  const currentLineDef =
    LINE_TOOLS.find((t) => t.id === (isLineActive ? activeTool : lastLineTool)) ?? LINE_TOOLS[0];
  const currentShapeDef =
    SHAPE_TOOLS.find((t) => t.id === (isShapeActive ? activeTool : lastShapeTool)) ?? SHAPE_TOOLS[0];
  const currentPositionDef =
    POSITION_TOOLS.find((t) => t.id === (isPositionActive ? activeTool : lastPositionTool)) ??
    POSITION_TOOLS[0];

  const ActiveLineIcon = currentLineDef.icon;
  const ActiveShapeIcon = currentShapeDef.icon;
  const ActivePositionIcon = currentPositionDef.icon;

  const closeMenus = () => {
    setOpenMenu(null);
    setConfirmClearArmed(false);
  };

  useEffect(() => {
    if (!openMenu) {
      return;
    }

    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      const triggerEl = triggerRefs.current[openMenu];
      if (triggerEl?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpenMenu(null);
      setConfirmClearArmed(false);
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
        setConfirmClearArmed(false);
      }
    };

    const handleResize = () => {
      setOpenMenu(null);
      setConfirmClearArmed(false);
    };

    const handleScroll = () => {
      const aside = asideRef.current;
      if (!aside) {
        return;
      }
      // Ignore small iOS touch jitter so tapping a menu trigger never immediately closes the flyout.
      if (Math.abs(aside.scrollTop - openedScrollTopRef.current) > 10) {
        setOpenMenu(null);
        setConfirmClearArmed(false);
      }
    };

    const aside = asideRef.current;
    window.addEventListener('pointerdown', handleOutside, true);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleResize);
    aside?.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleOutside, true);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleResize);
      aside?.removeEventListener('scroll', handleScroll);
    };
  }, [openMenu]);

  const toggleMenu = (kind: MenuKind, estimatedHeight: number, alignBottom = false) => {
    setConfirmClearArmed(false);
    if (openMenu === kind) {
      setOpenMenu(null);
      return;
    }
    const triggerEl = triggerRefs.current[kind];
    if (!triggerEl) {
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    const rawLeft = rect.right + 6;
    const clampedLeft = Math.max(8, Math.min(rawLeft, window.innerWidth - MENU_WIDTH - 8));
    const rawTop = alignBottom ? rect.bottom - estimatedHeight : rect.top;
    const clampedTop = Math.max(8, Math.min(rawTop, window.innerHeight - estimatedHeight - 8));
    openedScrollTopRef.current = asideRef.current?.scrollTop ?? 0;
    setPopoverPos({ top: clampedTop, left: clampedLeft });
    setOpenMenu(kind);
  };

  const handleToolClick = (tool: DrawingToolId) => {
    closeMenus();
    if (tool !== 'cursor' && activeTool === tool) {
      onSelectTool('cursor');
    } else {
      onSelectTool(tool);
    }
  };

  const btnClass = (active: boolean) =>
    `relative flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors ${
      active
        ? 'bg-[var(--accent-dark)] text-white'
        : 'text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)]'
    }`;

  const renderMenuPortal = () => {
    if (!openMenu || !popoverPos || typeof document === 'undefined') {
      return null;
    }

    const menuId =
      openMenu === 'lines'
        ? 'lines-submenu'
        : openMenu === 'shapes'
          ? 'shapes-submenu'
          : openMenu === 'positions'
            ? 'positions-submenu'
            : 'clear-submenu';

    return createPortal(
      <div
        ref={popoverRef}
        id={menuId}
        role={openMenu === 'clear' ? 'dialog' : 'menu'}
        aria-label={
          openMenu === 'lines'
            ? 'Lines and Channels'
            : openMenu === 'shapes'
              ? 'Shapes and Text'
              : openMenu === 'positions'
                ? 'Positions and Orders'
                : 'Manage drawings'
        }
        data-drawing-keep-active="true"
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          top: `${popoverPos.top}px`,
          left: `${popoverPos.left}px`,
          width: `${MENU_WIDTH}px`,
        }}
        className="fixed z-50 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-xl"
      >
        {openMenu === 'lines' &&
          LINE_TOOLS.map((item) => {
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
                  handleToolClick(item.id);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors ${
                  selected
                    ? 'bg-[var(--accent-dark)] text-white'
                    : 'text-[var(--text-primary)] hover:bg-black/5'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.shortcut && (
                  <span
                    className={`shrink-0 text-[10px] font-normal ${
                      selected ? 'text-white/75' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {item.shortcut}
                  </span>
                )}
              </button>
            );
          })}

        {openMenu === 'shapes' &&
          SHAPE_TOOLS.map((item) => {
            const Icon = item.icon;
            const selected = activeTool === item.id;
            return (
              <button
                key={item.id}
                id={`tool-${item.id}`}
                type="button"
                role="menuitem"
                onClick={() => {
                  setLastShapeTool(item.id);
                  handleToolClick(item.id);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors ${
                  selected
                    ? 'bg-[var(--accent-dark)] text-white'
                    : 'text-[var(--text-primary)] hover:bg-black/5'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.shortcut && (
                  <span
                    className={`shrink-0 text-[10px] font-normal ${
                      selected ? 'text-white/75' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {item.shortcut}
                  </span>
                )}
              </button>
            );
          })}

        {openMenu === 'positions' &&
          POSITION_TOOLS.map((item) => {
            const Icon = item.icon;
            const selected = activeTool === item.id;
            return (
              <button
                key={item.id}
                id={`tool-${item.id}`}
                type="button"
                role="menuitem"
                onClick={() => {
                  setLastPositionTool(item.id);
                  handleToolClick(item.id);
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

        {openMenu === 'clear' && (
          <div className="space-y-0.5">
            <button
              id="tool-redo"
              type="button"
              disabled={!canRedo}
              onClick={() => {
                onRedo();
                closeMenus();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-black/5 disabled:opacity-35"
            >
              <span className="inline-flex items-center gap-2">
                <Redo2 className="h-3.5 w-3.5" />
                Redo
              </span>
              <span className="text-[10px] text-[var(--text-muted)]">Ctrl+Y</span>
            </button>

            <button
              id="tool-toggle-hide"
              type="button"
              aria-pressed={hideAll}
              onClick={() => {
                onToggleHideAll();
                closeMenus();
              }}
              className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-black/5"
            >
              {hideAll ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span>{hideAll ? 'Show All Drawings' : 'Hide All Drawings'}</span>
            </button>

            <button
              id="tool-toggle-lock"
              type="button"
              aria-pressed={lockAll}
              onClick={() => {
                onToggleLockAll();
                closeMenus();
              }}
              className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-black/5"
            >
              {lockAll ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              <span>{lockAll ? 'Unlock All Drawings' : 'Lock All Drawings'}</span>
            </button>

            <button
              id="tool-delete-selected"
              type="button"
              disabled={!hasSelection}
              onClick={() => {
                onDeleteSelected();
                closeMenus();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-black/5 disabled:opacity-35"
            >
              <span className="inline-flex items-center gap-2">
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected
              </span>
              <span className="text-[10px] text-[var(--text-muted)]">Del</span>
            </button>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            {confirmClearArmed ? (
              <div className="rounded-[var(--radius-sm)] bg-[var(--bg-page)] p-2">
                <p className="mb-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                  Clear all {drawingsCount} drawing{drawingsCount === 1 ? '' : 's'}?
                </p>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmClearArmed(false)}
                    className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-black/5"
                  >
                    Cancel
                  </button>
                  <button
                    id="btn-confirm-clear-all"
                    type="button"
                    onClick={() => {
                      onClearAll();
                      closeMenus();
                    }}
                    className="rounded-[var(--radius-sm)] bg-[var(--accent-dark)] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[var(--accent-dark-hover)]"
                  >
                    Clear
                  </button>
                </div>
              </div>
            ) : (
              <button
                id="tool-clear-all"
                type="button"
                disabled={drawingsCount === 0}
                onClick={() => setConfirmClearArmed(true)}
                className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-[12px] font-medium text-[#8a2d2d] hover:bg-[#3b2326]/10 disabled:opacity-35"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Clear All ({drawingsCount})</span>
              </button>
            )}
          </div>
        )}
      </div>,
      document.body,
    );
  };

  const magnetLabel =
    magnetMode === 'off'
      ? 'Magnet Mode: Off (Alt+M)'
      : magnetMode === 'weak'
        ? 'Magnet Mode: Weak OHLC snap (Alt+M)'
        : 'Magnet Mode: Strong OHLC snap (Alt+M)';

  return (
    <>
      <aside
        ref={asideRef}
        id="drawing-toolbar"
        data-drawing-keep-active="true"
        aria-label="Drawing tools"
        className="no-scrollbar overscroll-contain z-20 flex w-10 shrink-0 flex-col items-center justify-between overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-chrome)] py-1 sm:w-11 sm:py-1.5"
      >
        {/* Top group: 6 compact tool buttons */}
        <div className="flex flex-col items-center gap-0.5 sm:gap-1">
          <button
            id="tool-cursor"
            type="button"
            title="Cursor / Crosshair (Esc)"
            aria-label="Cursor"
            aria-pressed={activeTool === 'cursor'}
            onClick={() => handleToolClick('cursor')}
            className={btnClass(activeTool === 'cursor')}
          >
            <MousePointer2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>

          <div className="my-0.5 h-px w-5 bg-[var(--border-subtle)] sm:w-6" aria-hidden="true" />

          <button
            ref={(el) => {
              triggerRefs.current.lines = el;
            }}
            id="tool-lines-menu"
            type="button"
            title={`Lines & Channels (${currentLineDef.label})`}
            aria-label="Lines & Channels"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'lines'}
            aria-pressed={isLineActive}
            onClick={() => toggleMenu('lines', 216)}
            className={btnClass(isLineActive || openMenu === 'lines')}
          >
            <ActiveLineIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            <ChevronRight
              className="absolute right-0 bottom-0 h-2.5 w-2.5 opacity-70"
              aria-hidden="true"
            />
          </button>

          <button
            id="tool-fibonacci"
            type="button"
            title="Fibonacci Retracement (Alt+F)"
            aria-label="Fibonacci Retracement"
            aria-pressed={activeTool === 'fibonacci'}
            onClick={() => handleToolClick('fibonacci')}
            className={btnClass(activeTool === 'fibonacci')}
          >
            <FibIcon />
          </button>

          <button
            ref={(el) => {
              triggerRefs.current.shapes = el;
            }}
            id="tool-shapes-menu"
            type="button"
            title={`Shapes & Text (${currentShapeDef.label})`}
            aria-label="Shapes & Text"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'shapes'}
            aria-pressed={isShapeActive}
            onClick={() => toggleMenu('shapes', 82)}
            className={btnClass(isShapeActive || openMenu === 'shapes')}
          >
            <ActiveShapeIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            <ChevronRight
              className="absolute right-0 bottom-0 h-2.5 w-2.5 opacity-70"
              aria-hidden="true"
            />
          </button>

          <button
            ref={(el) => {
              triggerRefs.current.positions = el;
            }}
            id="tool-positions-menu"
            type="button"
            title={`Positions & Orders (${currentPositionDef.label})`}
            aria-label="Positions & Orders"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'positions'}
            aria-pressed={isPositionActive}
            onClick={() => toggleMenu('positions', 114)}
            className={btnClass(isPositionActive || openMenu === 'positions')}
          >
            <ActivePositionIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            <ChevronRight
              className="absolute right-0 bottom-0 h-2.5 w-2.5 opacity-70"
              aria-hidden="true"
            />
          </button>

          <button
            id="tool-measure"
            type="button"
            title="Measure Tool"
            aria-label="Measure Tool"
            aria-pressed={activeTool === 'measure'}
            onClick={() => handleToolClick('measure')}
            className={btnClass(activeTool === 'measure')}
          >
            <Ruler className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>
        </div>

        {/* Bottom group: 5 compact utility buttons */}
        <div className="flex flex-col items-center gap-0.5 pt-1 sm:gap-1">
          <div className="my-0.5 h-px w-5 bg-[var(--border-subtle)] sm:w-6" aria-hidden="true" />

          <button
            id="tool-magnet"
            type="button"
            title={magnetLabel}
            aria-label={magnetLabel}
            aria-pressed={magnetMode !== 'off'}
            onClick={onCycleMagnet}
            className={btnClass(magnetMode !== 'off')}
          >
            <Magnet className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            {magnetMode !== 'off' && (
              <span
                className="pointer-events-none absolute right-0 bottom-0 rounded-[2px] bg-[var(--bg-surface)] px-0.5 text-[7px] font-bold leading-[9px] text-[var(--accent-dark)]"
                aria-hidden="true"
              >
                {magnetMode === 'weak' ? 'W' : 'S'}
              </span>
            )}
          </button>

          <button
            id="tool-stay-drawing"
            type="button"
            title="Stay in Drawing Mode"
            aria-label="Stay in Drawing Mode"
            aria-pressed={stayInDrawingMode}
            onClick={onToggleStayInDrawingMode}
            className={btnClass(stayInDrawingMode)}
          >
            <Pin className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>

          <button
            id="tool-object-tree"
            type="button"
            title={`Object Tree (${drawingsCount})`}
            aria-label="Object Tree"
            aria-pressed={isObjectTreeOpen}
            onClick={onToggleObjectTree}
            className={btnClass(isObjectTreeOpen)}
          >
            <Layers className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            {drawingsCount > 0 && (
              <span
                className="pointer-events-none absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-[#1f8a5b]"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            id="tool-undo"
            type="button"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={onUndo}
            className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-black/5 hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>

          <button
            ref={(el) => {
              triggerRefs.current.clear = el;
            }}
            id="tool-clear-menu"
            type="button"
            title="Manage / Clear Drawings"
            aria-label="Manage drawings"
            aria-haspopup="dialog"
            aria-expanded={openMenu === 'clear'}
            onClick={() => toggleMenu('clear', 224, true)}
            className={btnClass(openMenu === 'clear' || hideAll || lockAll)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <ChevronRight
              className="absolute right-0 bottom-0 h-2.5 w-2.5 opacity-70"
              aria-hidden="true"
            />
          </button>
        </div>
      </aside>

      {renderMenuPortal()}
    </>
  );
}
