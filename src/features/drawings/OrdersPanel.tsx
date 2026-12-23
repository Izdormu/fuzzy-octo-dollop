import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ClipboardList,
  Crosshair,
  Eye,
  EyeOff,
  Radar,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatPrice } from '../../utils/formatters';
import { OrderScannerPanel } from '../scanner/OrderScannerPanel';
import type { DetectorId, OrderScannerReport, ScannerSettings } from '../scanner/types';
import {
  createDrawingId,
  type DrawingObject,
  type GraphicalOrderDrawing,
  type OrderType,
  type PositionDrawing,
  type PositionSide,
  type PricePickRequest,
  type RiskConfig,
} from './types';
import {
  calculatePositionMetrics,
  extractBaseAsset,
  formatQty,
  formatUsd,
} from './utils/positionMath';

export type OrdersPanelTab = 'analysis' | 'plan';

interface OrdersPanelProps {
  symbol: string;
  precision: number;
  latestPrice: number | null;
  latestTime: number;
  drawings: DrawingObject[];
  selectedId: string | null;
  activeTab: OrdersPanelTab;
  onActiveTabChange: (tab: OrdersPanelTab) => void;
  defaultRisk: RiskConfig;
  onDefaultRiskChange: (risk: RiskConfig) => void;
  onAddOrder: (order: GraphicalOrderDrawing) => void;
  onSelectDrawing: (id: string) => void;
  onAnalyzeDrawing: (id: string) => void;
  onToggleVisibility: (id: string) => void;
  onConvert: (obj: PositionDrawing | GraphicalOrderDrawing) => void;
  onOpenSettings: (id: string) => void;
  onDelete: (id: string) => void;
  activePick: PricePickRequest | null;
  onStartPick: (req: PricePickRequest | null) => void;
  scannerReport: OrderScannerReport | null;
  scannerTarget: PositionDrawing | GraphicalOrderDrawing | null;
  isScannerSyncing: boolean;
  scannerSettings: ScannerSettings;
  onToggleDetector: (id: DetectorId) => void;
  onClose: () => void;
}

function getScoreColor(score: number): string {
  if (score >= 70) return '#2E7D5B';
  if (score >= 45) return '#9A6B20';
  return '#A63A3A';
}

export function OrdersPanel({
  symbol,
  precision,
  latestPrice,
  latestTime,
  drawings,
  selectedId,
  activeTab,
  onActiveTabChange,
  defaultRisk,
  onDefaultRiskChange,
  onAddOrder,
  onSelectDrawing,
  onAnalyzeDrawing,
  onToggleVisibility,
  onConvert,
  onOpenSettings,
  onDelete,
  activePick,
  onStartPick,
  scannerReport,
  scannerTarget,
  isScannerSyncing,
  scannerSettings,
  onToggleDetector,
  onClose,
}: OrdersPanelProps) {
  const { t } = useTranslation();
  const [side, setSide] = useState<PositionSide>('long');
  const [orderType, setOrderType] = useState<OrderType>('limit');
  const [entryStr, setEntryStr] = useState<string>(() =>
    latestPrice !== null ? latestPrice.toFixed(precision) : '',
  );
  const [slStr, setSlStr] = useState<string>('');
  const [tpStr, setTpStr] = useState<string>('');

  const parsedEntry = Number(entryStr);
  const parsedSl = slStr.trim() === '' ? null : Number(slStr);
  const parsedTp = tpStr.trim() === '' ? null : Number(tpStr);

  const preview = calculatePositionMetrics({
    side,
    entryPrice: Number.isFinite(parsedEntry) && parsedEntry > 0 ? parsedEntry : latestPrice ?? 0,
    slPrice: parsedSl !== null && Number.isFinite(parsedSl) ? parsedSl : null,
    tpPrice: parsedTp !== null && Number.isFinite(parsedTp) ? parsedTp : null,
    risk: defaultRisk,
  });

  const baseAsset = extractBaseAsset(symbol);
  const items = drawings.filter(
    (d): d is PositionDrawing | GraphicalOrderDrawing =>
      d.type === 'graphical_order' || d.type === 'long_position' || d.type === 'short_position',
  );

  const handlePickField = (field: 'entry' | 'sl' | 'tp') => {
    if (activePick?.field === field) {
      onStartPick(null);
      return;
    }
    onStartPick({
      field,
      onPick: (pickedPrice) => {
        const formatted = pickedPrice.toFixed(precision);
        if (field === 'entry') setEntryStr(formatted);
        if (field === 'sl') setSlStr(formatted);
        if (field === 'tp') setTpStr(formatted);
        onStartPick(null);
      },
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const entryPrice =
      Number.isFinite(parsedEntry) && parsedEntry > 0 ? parsedEntry : latestPrice ?? 0;
    if (entryPrice <= 0) {
      return;
    }
    const order: GraphicalOrderDrawing = {
      id: createDrawingId('ord'),
      type: 'graphical_order',
      side,
      orderType,
      entryPrice,
      slPrice: parsedSl !== null && Number.isFinite(parsedSl) && parsedSl > 0 ? parsedSl : null,
      tpPrice: parsedTp !== null && Number.isFinite(parsedTp) && parsedTp > 0 ? parsedTp : null,
      createdTime: latestTime,
      risk: { ...defaultRisk },
      monochrome: false,
      locked: false,
      visible: true,
      style: { color: '#1c1d1f', lineWidth: 1, lineStyle: 'solid' },
      createdAt: Date.now(),
    };
    onAddOrder(order);
    onStartPick(null);
  };

  const orderFieldLabel = (id: 'entry' | 'sl' | 'tp') =>
    id === 'entry' ? t('pos.entry') : id === 'sl' ? 'SL' : 'TP';

  return (
    <>
      <div
        aria-hidden="true"
        data-drawing-keep-active="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-black/30 sm:hidden"
      />
      <aside
        id="order-panel"
        data-drawing-keep-active="true"
        aria-label={t('orders.ariaLabel')}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[78dvh] shrink-0 flex-col rounded-t-2xl border-t border-[var(--border-subtle)] bg-[#f5f6f7] pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.16)] sm:static sm:z-auto sm:max-h-none sm:w-80 sm:rounded-none sm:border-t-0 sm:border-l sm:pb-0 sm:shadow-none"
      >
        <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-[var(--border-axis)] sm:hidden" aria-hidden="true" />

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-2">
          <div className="flex flex-col">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
              <ClipboardList className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              {t('orders.title')}
            </span>
            <span className="mt-0.5 text-[10px] font-medium text-[var(--text-muted)]">
              {t('orders.simulationMode')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('orders.closeAria')}
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-black/5 hover:text-[var(--text-primary)] sm:min-h-0 sm:min-w-0 sm:rounded sm:p-1"
          >
            <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
        </div>

        {/* Sub-tab Switcher: Order Analysis | Order Plan */}
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-3 py-1.5">
          <div
            role="tablist"
            className="grid grid-cols-2 gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            <button
              id="orders-tab-analysis"
              type="button"
              role="tab"
              aria-selected={activeTab === 'analysis'}
              onClick={() => onActiveTabChange('analysis')}
              className={`inline-flex items-center justify-center gap-1 rounded-[3px] px-1.5 py-1 text-[11px] font-semibold leading-none whitespace-nowrap transition-colors ${
                activeTab === 'analysis'
                  ? 'bg-[var(--accent-dark)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-black/5'
              }`}
            >
              <Radar className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{t('orders.tabAnalysis')}</span>
              {scannerReport && (
                <span
                  style={
                    activeTab === 'analysis'
                      ? { backgroundColor: 'rgba(255,255,255,0.18)', color: '#ffffff' }
                      : { backgroundColor: getScoreColor(scannerReport.score), color: '#ffffff' }
                  }
                  className="rounded px-1 py-0.5 text-[9px] font-bold leading-none tabular-nums"
                >
                  {scannerReport.score}
                </span>
              )}
            </button>
            <button
              id="orders-tab-plan"
              type="button"
              role="tab"
              aria-selected={activeTab === 'plan'}
              onClick={() => onActiveTabChange('plan')}
              className={`inline-flex items-center justify-center gap-1 rounded-[3px] px-1.5 py-1 text-[11px] font-semibold leading-none whitespace-nowrap transition-colors ${
                activeTab === 'plan'
                  ? 'bg-[var(--accent-dark)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-black/5'
              }`}
            >
              <ClipboardList className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {t('orders.tabPlan')} ({items.length})
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-2.5 space-y-3">
          {activeTab === 'analysis' ? (
            <OrderScannerPanel
              symbol={symbol}
              precision={precision}
              report={scannerReport}
              targetDrawing={scannerTarget}
              allTargets={items}
              isFetchingContext={isScannerSyncing}
              settings={scannerSettings}
              onToggleDetector={onToggleDetector}
              onSelectTarget={onSelectDrawing}
              onSwitchToPlan={() => onActiveTabChange('plan')}
            />
          ) : (
            <>
              {/* New Planned Order Form */}
              <form
                onSubmit={handleSubmit}
                className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                    {t('orders.newPlannedOrder')}
                  </span>
                  <span className="text-[10px] font-medium text-[var(--text-muted)]">{symbol}</span>
                </div>

                {/* Side */}
                <div className="grid grid-cols-2 gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-0.5">
                  <button
                    id="order-side-long"
                    type="button"
                    onClick={() => setSide('long')}
                    className={`rounded-[3px] py-1 text-[11px] font-semibold transition-colors ${
                      side === 'long'
                        ? 'bg-[#1f362b] text-[#6bd19e]'
                        : 'text-[var(--text-secondary)] hover:bg-black/5'
                    }`}
                  >
                    {t('side.long')}
                  </button>
                  <button
                    id="order-side-short"
                    type="button"
                    onClick={() => setSide('short')}
                    className={`rounded-[3px] py-1 text-[11px] font-semibold transition-colors ${
                      side === 'short'
                        ? 'bg-[#3b2326] text-[#e57373]'
                        : 'text-[var(--text-secondary)] hover:bg-black/5'
                    }`}
                  >
                    {t('side.short')}
                  </button>
                </div>

                {/* Type */}
                <div className="grid grid-cols-3 gap-1">
                  {(['limit', 'stop', 'market'] as OrderType[]).map((orderKind) => (
                    <button
                      key={orderKind}
                      id={`order-type-${orderKind}`}
                      type="button"
                      onClick={() => {
                        setOrderType(orderKind);
                        if (orderKind === 'market' && latestPrice !== null) {
                          setEntryStr(latestPrice.toFixed(precision));
                        }
                      }}
                      className={`rounded-[var(--radius-sm)] border py-1 text-[11px] font-medium transition-colors ${
                        orderType === orderKind
                          ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                          : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-black/5'
                      }`}
                    >
                      {t(`orderType.${orderKind}`)}
                    </button>
                  ))}
                </div>

                {/* Entry / SL / TP */}
                <div className="space-y-1.5">
                  {([
                    { id: 'entry', label: t('pos.entry'), value: entryStr, setter: setEntryStr },
                    { id: 'sl', label: 'SL', value: slStr, setter: setSlStr },
                    { id: 'tp', label: 'TP', value: tpStr, setter: setTpStr },
                  ] as const).map((field) => {
                    const isPicking = activePick?.field === field.id;
                    return (
                      <div key={field.id} className="flex items-center gap-1.5">
                        <span className="w-10 shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
                          {field.label}
                        </span>
                        <input
                          id={`order-input-${field.id}`}
                          type="number"
                          step="any"
                          value={field.value}
                          placeholder={
                            field.id === 'entry' && latestPrice !== null
                              ? latestPrice.toFixed(precision)
                              : t('common.optional')
                          }
                          onChange={(e) => field.setter(e.target.value)}
                          className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[12px] font-medium tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
                        />
                        <button
                          id={`order-pick-${field.id}`}
                          type="button"
                          title={t('orders.pickFieldTitle', { field: field.label })}
                          onClick={() => handlePickField(field.id)}
                          className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] border transition-colors ${
                            isPicking
                              ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-black/5'
                          }`}
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {activePick && (
                  <p className="rounded bg-[var(--accent-dark)] px-2 py-1 text-center text-[10px] font-medium text-white">
                    {t('orders.pickHint', { field: orderFieldLabel(activePick.field) })}
                  </p>
                )}

                {(preview.slInvalid || preview.tpInvalid) && (
                  <div className="flex items-start gap-1.5 rounded bg-[#3b2326]/10 px-2 py-1 text-[10px] text-[#8a2d2d]">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    <span>
                      {side === 'long' ? t('orders.invalidLongShort') : t('orders.invalidShortShort')}
                    </span>
                  </div>
                )}

                {/* Risk Management */}
                <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {t('orders.depositShort')}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={defaultRisk.depositUsdt}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          onDefaultRiskChange({ ...defaultRisk, depositUsdt: val });
                        }
                      }}
                      className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1.5 py-0.5 text-[11px] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
                    />
                  </label>

                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                      <span>{t('orders.risk')}</span>
                      <span className="inline-flex gap-0.5">
                        <button
                          type="button"
                          onClick={() => onDefaultRiskChange({ ...defaultRisk, riskMode: 'percent' })}
                          className={`rounded px-1 ${
                            defaultRisk.riskMode === 'percent'
                              ? 'bg-[var(--accent-dark)] text-white'
                              : ''
                          }`}
                        >
                          %
                        </button>
                        <button
                          type="button"
                          onClick={() => onDefaultRiskChange({ ...defaultRisk, riskMode: 'usd' })}
                          className={`rounded px-1 ${
                            defaultRisk.riskMode === 'usd'
                              ? 'bg-[var(--accent-dark)] text-white'
                              : ''
                          }`}
                        >
                          $
                        </button>
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={defaultRisk.riskValue}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          onDefaultRiskChange({ ...defaultRisk, riskValue: val });
                        }
                      }}
                      className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1.5 py-0.5 text-[11px] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
                    />
                  </div>

                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {t('pos.leverage')}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      step={1}
                      value={defaultRisk.leverage}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          onDefaultRiskChange({ ...defaultRisk, leverage: Math.max(1, val) });
                        }
                      }}
                      className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1.5 py-0.5 text-[11px] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {t('orders.feeShort')}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step="0.005"
                      value={defaultRisk.feePercent}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          onDefaultRiskChange({ ...defaultRisk, feePercent: Math.max(0, val) });
                        }
                      }}
                      className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1.5 py-0.5 text-[11px] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
                    />
                  </label>
                </div>

                {/* Live Preview */}
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 rounded bg-[var(--bg-page)] px-2 py-1.5 text-[10px] tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">R:R</span>
                    <span className="font-semibold">
                      {preview.riskReward !== null ? preview.riskReward.toFixed(2) : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">{t('orders.risk')}</span>
                    <span className="font-semibold">{formatUsd(preview.riskUsd)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">{t('pos.size')}</span>
                    <span className="font-semibold">
                      {preview.positionQty !== null ? `${formatQty(preview.positionQty)} ${baseAsset}` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">{t('orders.margin')}</span>
                    <span className="font-semibold">
                      {preview.estimatedMargin !== null ? formatUsd(preview.estimatedMargin) : '—'}
                    </span>
                  </div>
                </div>

                <div className="flex gap-1.5">
                  <button
                    id="btn-order-pick-on-chart"
                    type="button"
                    aria-pressed={activePick?.field === 'entry'}
                    onClick={() => handlePickField('entry')}
                    className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--radius-md)] border px-2 text-[11px] font-medium transition-colors ${
                      activePick?.field === 'entry'
                        ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)] text-white'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:bg-black/5'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    {activePick?.field === 'entry' ? t('orders.cancelPick') : t('orders.pickOnChart')}
                  </button>
                  <button
                    id="btn-add-planned-order"
                    type="submit"
                    className="h-8 flex-1 rounded-[var(--radius-md)] bg-[var(--accent-dark)] px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-[var(--accent-dark-hover)]"
                  >
                    {t('orders.addOrder')}
                  </button>
                </div>
              </form>

              {/* Saved items list */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                    {t('orders.plannedOn', { symbol, count: items.length })}
                  </span>
                </div>

                {items.length === 0 ? (
                  <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
                    {t('orders.empty')}
                  </p>
                ) : (
                  items.map((item) => {
                    const m = calculatePositionMetrics({
                      side: item.side,
                      entryPrice: item.entryPrice,
                      slPrice: item.slPrice,
                      tpPrice: item.tpPrice,
                      risk: item.risk,
                    });
                    const isSelected = item.id === selectedId;
                    const isLong = item.side === 'long';
                    return (
                      <div
                        key={item.id}
                        onClick={() => onSelectDrawing(item.id)}
                        className={`cursor-pointer rounded-[var(--radius-md)] border bg-[var(--bg-surface)] p-2 text-[11px] transition-colors ${
                          isSelected
                            ? 'border-[var(--accent-dark)] ring-1 ring-[var(--accent-dark)]/20'
                            : 'border-[var(--border-subtle)] hover:border-[var(--border-axis)]'
                        } ${!item.visible ? 'opacity-55' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                item.monochrome
                                  ? 'bg-[var(--accent-dark)] text-white'
                                  : isLong
                                    ? 'bg-[#1f362b] text-[#6bd19e]'
                                    : 'bg-[#3b2326] text-[#e57373]'
                              }`}
                            >
                              {item.side}
                            </span>
                            <span className="truncate font-semibold text-[var(--text-primary)] uppercase text-[10px]">
                              {item.type === 'graphical_order'
                                ? t(`orderType.${item.orderType}`)
                                : t('orderKind.box')}
                            </span>
                          </div>

                          <div
                            className="flex items-center gap-0.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              title={t('orders.analyze')}
                              onClick={() => onAnalyzeDrawing(item.id)}
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
                            >
                              <Radar className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title={
                                item.type === 'graphical_order'
                                  ? t('orders.convertToBox')
                                  : t('orders.convertToLines')
                              }
                              onClick={() => onConvert(item)}
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
                            >
                              <ArrowLeftRight className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title={item.visible ? t('common.hide') : t('common.show')}
                              onClick={() => onToggleVisibility(item.id)}
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
                            >
                              {item.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                            </button>
                            <button
                              type="button"
                              title={t('common.settings')}
                              onClick={() => onOpenSettings(item.id)}
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[var(--text-primary)]"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title={t('common.delete')}
                              onClick={() => onDelete(item.id)}
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-black/5 hover:text-[#b84a4a]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-1.5 grid grid-cols-3 gap-1 text-[10px] tabular-nums">
                          <div>
                            <span className="block text-[var(--text-muted)]">{t('pos.entry')}</span>
                            <span className="font-semibold">{formatPrice(item.entryPrice, precision)}</span>
                          </div>
                          <div>
                            <span className="block text-[var(--text-muted)]">SL</span>
                            <span className="font-semibold">
                              {item.slPrice !== null ? formatPrice(item.slPrice, precision) : '—'}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[var(--text-muted)]">TP</span>
                            <span className="font-semibold">
                              {item.tpPrice !== null ? formatPrice(item.tpPrice, precision) : '—'}
                            </span>
                          </div>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 border-t border-[var(--border-subtle)] pt-1 text-[10px] tabular-nums text-[var(--text-secondary)]">
                          <span>
                            R:R:{' '}
                            <strong className="text-[var(--text-primary)]">
                              {m.riskReward !== null ? m.riskReward.toFixed(2) : '—'}
                            </strong>
                          </span>
                          <span>
                            {t('pos.size')}:{' '}
                            <strong className="text-[var(--text-primary)]">
                              {m.positionQty !== null ? `${formatQty(m.positionQty)} ${baseAsset}` : '—'}
                            </strong>
                          </span>
                          <span>
                            {t('orders.margin')}:{' '}
                            <strong className="text-[var(--text-primary)]">
                              {m.estimatedMargin !== null ? formatUsd(m.estimatedMargin) : '—'}
                            </strong>
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
