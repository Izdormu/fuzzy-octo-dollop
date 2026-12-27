import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  History,
  Loader2,
  Radar,
  ShieldAlert,
} from 'lucide-react';
import { useTranslation, type TranslateFn } from '../../i18n/LanguageContext';
import type { TranslationKey } from '../../i18n/translations';
import { formatPrice } from '../../utils/formatters';
import type { GraphicalOrderDrawing, PositionDrawing } from '../drawings/types';
import { calculatePositionMetrics, extractBaseAsset, formatQty } from '../drawings/utils/positionMath';
import type {
  ConfluenceVerdict,
  DetectorGroup,
  DetectorId,
  DetectorResult,
  DetectorStatus,
  OrderScannerReport,
  ScannerSettings,
} from './types';

interface OrderScannerPanelProps {
  symbol: string;
  precision: number;
  report: OrderScannerReport | null;
  targetDrawing: PositionDrawing | GraphicalOrderDrawing | null;
  allTargets: Array<PositionDrawing | GraphicalOrderDrawing>;
  isFetchingContext: boolean;
  settings: ScannerSettings;
  onToggleDetector: (id: DetectorId) => void;
  onSelectTarget: (id: string) => void;
  onSwitchToPlan: () => void;
}

const VERDICT_STYLES: Record<
  ConfluenceVerdict,
  { text: string; bg: string; border: string; bar: string }
> = {
  strong: {
    text: '#2E7D5B',
    bg: 'rgba(46, 125, 91, 0.12)',
    border: 'rgba(46, 125, 91, 0.28)',
    bar: '#2E7D5B',
  },
  neutral: {
    text: '#9A6B20',
    bg: 'rgba(154, 107, 32, 0.12)',
    border: 'rgba(154, 107, 32, 0.28)',
    bar: '#9A6B20',
  },
  high_risk: {
    text: '#A63A3A',
    bg: 'rgba(166, 58, 58, 0.10)',
    border: 'rgba(166, 58, 58, 0.28)',
    bar: '#A63A3A',
  },
};

const GROUP_ORDER: ReadonlyArray<{ group: DetectorGroup; labelKey: TranslationKey }> = [
  { group: 'entry', labelKey: 'scanner.group.entry' },
  { group: 'sl', labelKey: 'scanner.group.sl' },
  { group: 'tp', labelKey: 'scanner.group.tp' },
];

function getSubScoreColor(score: number): string {
  if (score >= 70) return '#2E7D5B';
  if (score >= 45) return '#9A6B20';
  return '#A63A3A';
}

function getCalloutStyle(tone: DetectorResult['calloutTone']): {
  color: string;
  bg: string;
  border: string;
} {
  if (tone === 'positive') {
    return {
      color: '#2E7D5B',
      bg: 'rgba(46, 125, 91, 0.10)',
      border: 'rgba(46, 125, 91, 0.26)',
    };
  }
  if (tone === 'danger') {
    return {
      color: '#A63A3A',
      bg: 'rgba(166, 58, 58, 0.10)',
      border: 'rgba(166, 58, 58, 0.26)',
    };
  }
  if (tone === 'warn') {
    return {
      color: '#9A6B20',
      bg: 'rgba(154, 107, 32, 0.10)',
      border: 'rgba(154, 107, 32, 0.26)',
    };
  }
  return {
    color: '#4B5563',
    bg: 'rgba(107, 114, 128, 0.10)',
    border: 'rgba(107, 114, 128, 0.24)',
  };
}

function getDotColor(status: DetectorStatus, enabled: boolean): string {
  if (!enabled || status === 'na') {
    return '#9CA3AF';
  }
  if (status === 'pass') return '#2E7D5B';
  if (status === 'warn') return '#9A6B20';
  if (status === 'fail') return '#A63A3A';
  return '#6B7280';
}

function localizeParams(
  params: Record<string, string | number> | undefined,
  t: TranslateFn,
): Record<string, string | number> | undefined {
  if (!params) return undefined;
  const next: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string' && (key === 'bias' || key === 'dir')) {
      if (value === 'Bull' || value === 'Bullish') {
        next[key] = t('scanner.bias.bullish');
        continue;
      }
      if (value === 'Bear' || value === 'Bearish') {
        next[key] = t('scanner.bias.bearish');
        continue;
      }
    }
    next[key] = value;
  }
  return next;
}

function formatStatusToken(status: DetectorStatus, enabled: boolean, t: TranslateFn): string {
  if (!enabled) return t('scanner.disabled');
  if (status === 'na') return 'N/A';
  if (status === 'pass') return 'PASS';
  if (status === 'warn') return 'WARN';
  if (status === 'fail') return 'FAIL';
  return 'NEUTRAL';
}

function copyTextFallback(text: string): boolean {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function OrderScannerPanel({
  symbol,
  precision,
  report,
  targetDrawing,
  allTargets,
  isFetchingContext,
  settings,
  onToggleDetector,
  onSelectTarget,
  onSwitchToPlan,
}: OrderScannerPanelProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  if (!report || !targetDrawing) {
    return (
      <div
        id="order-scanner-panel"
        className="flex flex-col items-center justify-center gap-2.5 rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-8 text-center"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-page)] text-[var(--text-muted)]">
          <Radar className="h-4 w-4" aria-hidden="true" />
        </span>
        <p className="text-[12px] font-semibold text-[var(--text-primary)]">
          {t('scanner.emptyTitle')}
        </p>
        <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
          {t('scanner.emptyBody')}
        </p>
        <button
          type="button"
          onClick={onSwitchToPlan}
          className="mt-1 rounded-[var(--radius-md)] bg-[var(--accent-dark)] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[var(--accent-dark-hover)]"
        >
          {t('scanner.openPlan')}
        </button>
      </div>
    );
  }

  const verdictStyle = VERDICT_STYLES[report.verdict];
  const baseAsset = extractBaseAsset(symbol);
  const posMetrics = calculatePositionMetrics({
    side: targetDrawing.side,
    entryPrice: targetDrawing.entryPrice,
    slPrice: targetDrawing.slPrice,
    tpPrice: targetDrawing.tpPrice,
    risk: targetDrawing.risk,
  });

  const handleCopyAiPacket = async () => {
    const marketLabel =
      report.marketType === 'linear' ? t('market.futures') : t('market.spot');
    const kindLabel =
      report.sourceType === 'order'
        ? t(`orderType.${report.orderType ?? 'limit'}`)
        : t('orderKind.box');
    const rrStr = posMetrics.riskReward !== null ? posMetrics.riskReward.toFixed(2) : '—';
    const sizeStr =
      posMetrics.positionQty !== null
        ? `${formatQty(posMetrics.positionQty)} ${baseAsset}`
        : '—';

    const flagLines =
      report.redFlags.length > 0
        ? report.redFlags.map(
            (f) => `- [${f.critical ? '!' : 'i'}] ${t(f.messageKey, localizeParams(f.messageParams, t))}`,
          )
        : [`- ${t('scanner.packet.none')}`];

    const factorLines = report.detectors.map((d) => {
      const enabled = settings.enabledDetectors[d.id];
      const scorePart = !enabled
        ? t('scanner.disabled')
        : d.status === 'na'
          ? 'N/A'
          : `${d.score}/${d.maxScore}`;
      const reason = t(d.summaryKey, localizeParams(d.summaryParams, t));
      const calloutText = d.calloutKey
        ? ` [${t(d.calloutKey, localizeParams(d.calloutParams, t))}]`
        : '';
      return `- [${formatStatusToken(d.status, enabled, t)}] ${t(d.labelKey)} (${scorePart}): ${reason}${calloutText}`;
    });

    const bt = report.backtest;
    const evSigned = `${bt.expectancyR >= 0 ? '+' : ''}${bt.expectancyR.toFixed(2)} R`;
    const btLine =
      bt.matchedSetups > 0
        ? `${t('scanner.backtestMatched')}: ${bt.matchedSetups} | ${t('scanner.backtestWinRate')}: ${bt.tpBeforeSlPct.toFixed(1)}% | ${t('scanner.backtestEv')}: ${evSigned}${bt.isSmallSample ? ` (${t('scanner.backtestSmallSample')})` : ''}`
        : t('scanner.backtestNoMatches');

    const subScoreLine = `${t('scanner.group.entry')}: ${report.subScores.entry.score}/100 | ${t('scanner.group.sl')}: ${report.subScores.sl.score}/100 | ${t('scanner.group.tp')}: ${report.subScores.tp.score}/100`;

    const lines = [
      t('scanner.packet.title'),
      `${t('scanner.packet.pair')}: ${report.symbol} (${marketLabel})`,
      `${t('scanner.packet.timeframe')}: ${report.timeframe} | ${t('scanner.htfBadge', { tf: report.htfTimeframe })}`,
      `${t('scanner.packet.htfBias')}: ${t(report.htfBiasKey)}`,
      `${t('scanner.packet.setup')}: ${report.direction.toUpperCase()} ${kindLabel} | R:R ${rrStr} | ${t('pos.size')}: ${sizeStr}`,
      `${t('scanner.packet.levels')}: Entry ${formatPrice(report.entry, precision)} | SL ${report.sl !== null ? formatPrice(report.sl, precision) : '—'} | TP ${report.tp !== null ? formatPrice(report.tp, precision) : '—'}`,
      `${t('scanner.packet.score')}: ${report.score}/100 (${t(report.verdictKey)})`,
      subScoreLine,
      '',
      `${t('scanner.packet.redFlags')}:`,
      ...flagLines,
      '',
      `${t('scanner.packet.factors')}:`,
      ...factorLines,
      '',
      `${t('scanner.packet.backtest')}: ${btLine}`,
      `(${t('scanner.backtestMeta', { bars: bt.lookaheadBars, rr: bt.rrUsed.toFixed(2), pattern: t(bt.patternKey) })})`,
      '',
      t('scanner.packet.note'),
    ];

    const packet = lines.join('\n');
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(packet);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      ok = copyTextFallback(packet);
    }

    setCopied(true);
    window.setTimeout(() => setCopied(false), 1900);
  };

  return (
    <div id="order-scanner-panel" className="space-y-2.5">
      {/* Header Score Card */}
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              {t('scanner.scoreLabel')}
            </span>
            {isFetchingContext && (
              <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                {t('scanner.syncing')}
              </span>
            )}
          </div>
          <span className="shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] tabular-nums">
            {t('scanner.htfBadge', { tf: report.htfTimeframe })} · {t(report.htfBiasKey)}
          </span>
        </div>

        {/* Target switcher when multiple orders/positions exist */}
        {allTargets.length > 1 ? (
          <select
            id="scanner-target-select"
            aria-label={t('scanner.targetLabel')}
            value={targetDrawing.id}
            onChange={(e) => onSelectTarget(e.target.value)}
            className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] tabular-nums focus:border-[var(--accent-dark)] focus:outline-none"
          >
            {allTargets.map((item) => {
              const kind =
                item.type === 'graphical_order'
                  ? t(`orderType.${item.orderType}`)
                  : t('orderKind.box');
              return (
                <option key={item.id} value={item.id}>
                  {item.side.toUpperCase()} {kind} · {formatPrice(item.entryPrice, precision)}
                </option>
              );
            })}
          </select>
        ) : (
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              {report.direction.toUpperCase()}{' '}
              {report.sourceType === 'order'
                ? t(`orderType.${report.orderType ?? 'limit'}`)
                : t('orderKind.box')}
            </span>
            <span>
              {formatPrice(report.entry, precision)} · R:R{' '}
              <strong className="text-[var(--text-primary)]">
                {posMetrics.riskReward !== null ? posMetrics.riskReward.toFixed(2) : '—'}
              </strong>
            </span>
          </div>
        )}

        {/* Score + Verdict */}
        <div className="flex items-baseline justify-between gap-2 pt-0.5">
          <div className="flex items-baseline gap-1 tabular-nums">
            <span
              id="scanner-score-value"
              style={{ color: verdictStyle.text }}
              className="text-[26px] font-bold leading-none tracking-tight"
            >
              {report.score}
            </span>
            <span className="text-[12px] font-semibold text-[var(--text-muted)]">/100</span>
          </div>
          <span
            id="scanner-verdict-badge"
            style={{
              color: verdictStyle.text,
              backgroundColor: verdictStyle.bg,
              borderColor: verdictStyle.border,
            }}
            className="rounded-[var(--radius-sm)] border px-2 py-0.5 text-right text-[10px] font-semibold leading-tight"
          >
            {t(report.verdictKey)}
          </span>
        </div>

        {/* Progress Bar */}
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-page)]">
          <div
            style={{
              width: `${Math.max(0, Math.min(100, report.score))}%`,
              backgroundColor: verdictStyle.bar,
            }}
            className="h-full rounded-full transition-all duration-200"
          />
        </div>

        {/* Sub-score Strip: Entry Context | SL Quality | TP Quality */}
        <div id="scanner-subscores" className="grid grid-cols-3 gap-1.5 pt-0.5 tabular-nums">
          {GROUP_ORDER.map(({ group, labelKey }) => {
            const sub = report.subScores[group];
            const color = sub.max > 0 ? getSubScoreColor(sub.score) : '#9CA3AF';
            return (
              <div
                key={group}
                id={`scanner-subscore-${group}`}
                className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1.5 py-1 text-center"
              >
                <span className="block truncate text-[9px] font-medium text-[var(--text-muted)]">
                  {t(labelKey)}
                </span>
                <span
                  style={{ color }}
                  className="block text-[12px] font-bold leading-tight mt-0.5"
                >
                  {sub.max > 0 ? `${sub.score}` : '—'}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 1. Red Flags (pinned when present) */}
      {report.redFlags.length > 0 && (
        <div
          id="scanner-red-flags"
          style={{
            backgroundColor: 'rgba(166, 58, 58, 0.10)',
            borderColor: 'rgba(166, 58, 58, 0.28)',
          }}
          className="rounded-[var(--radius-md)] border p-2.5 space-y-1.5"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#A63A3A]">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t('scanner.redFlagsTitle')} ({report.redFlags.length})
            </span>
          </div>
          <ul className="space-y-1">
            {report.redFlags.map((flag) => (
              <li
                key={flag.id}
                className="flex items-start gap-1.5 text-[10.5px] leading-snug text-[#7C2929] tabular-nums"
              >
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#A63A3A]" aria-hidden="true" />
                <span>{t(flag.messageKey, localizeParams(flag.messageParams, t))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 2. Grouped Factors (8) Checklist with ON/OFF Toggles */}
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-2.5 py-1.5">
          <span className="text-[11px] font-semibold text-[var(--text-primary)]">
            {t('scanner.factorsTitle')}
          </span>
          <span className="text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
            {report.detectors.filter((d) => settings.enabledDetectors[d.id] && d.status !== 'na').length}/
            {report.detectors.filter((d) => d.status !== 'na').length}
          </span>
        </div>

        <div>
          {GROUP_ORDER.map(({ group, labelKey }) => {
            const items = report.detectors.filter((d) => d.group === group);
            if (items.length === 0) return null;
            const sub = report.subScores[group];
            return (
              <div key={group} className="border-b last:border-b-0 border-[var(--border-subtle)]">
                <div className="flex items-center justify-between bg-[var(--bg-page)]/70 px-2.5 py-1 border-b border-[var(--border-subtle)]/70">
                  <span className="text-[9.5px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    {t(labelKey)}
                  </span>
                  <span
                    className="text-[9.5px] font-bold tabular-nums"
                    style={{ color: sub.max > 0 ? getSubScoreColor(sub.score) : '#9CA3AF' }}
                  >
                    {sub.max > 0 ? `${sub.earned}/${sub.max}` : '—'}
                  </span>
                </div>

                <div className="divide-y divide-[var(--border-subtle)]">
                  {items.map((d) => {
                    const enabled = settings.enabledDetectors[d.id];
                    const isNa = d.status === 'na';
                    const dotColor = getDotColor(d.status, enabled);
                    const scoreText = !enabled
                      ? t('scanner.disabled')
                      : isNa
                        ? t('scanner.det.futures.spotNa')
                        : `${d.score}/${d.maxScore}`;
                    const calloutStyle = d.calloutKey ? getCalloutStyle(d.calloutTone) : null;

                    return (
                      <div
                        key={d.id}
                        className={`px-2.5 py-2 transition-opacity ${enabled ? '' : 'opacity-50'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2">
                            <span
                              style={{ backgroundColor: dotColor }}
                              className="mt-1 h-2 w-2 shrink-0 rounded-full"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                <span className="text-[11px] font-semibold text-[var(--text-primary)] leading-tight">
                                  {t(d.labelKey)}
                                </span>
                                <span
                                  className="text-[10px] font-semibold tabular-nums"
                                  style={{ color: enabled && !isNa ? dotColor : '#6B7280' }}
                                >
                                  {scoreText}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-secondary)] tabular-nums">
                                {t(d.summaryKey, localizeParams(d.summaryParams, t))}
                              </p>
                              {d.calloutKey && calloutStyle && enabled && (
                                <span
                                  style={{
                                    color: calloutStyle.color,
                                    backgroundColor: calloutStyle.bg,
                                    borderColor: calloutStyle.border,
                                  }}
                                  className="mt-1 inline-block rounded border px-1.5 py-0.5 text-[9.5px] font-semibold leading-tight tabular-nums"
                                >
                                  {t(d.calloutKey, localizeParams(d.calloutParams, t))}
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            id={`scanner-toggle-${d.id}`}
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={t('scanner.toggleFactorAria', { name: t(d.labelKey) })}
                            onClick={() => onToggleDetector(d.id)}
                            className={`mt-0.5 relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
                              enabled
                                ? 'border-[var(--accent-dark)] bg-[var(--accent-dark)]'
                                : 'border-[var(--border-axis)] bg-[var(--bg-page)]'
                            }`}
                          >
                            <span
                              className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                                enabled ? 'translate-x-3.5' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Local Historical Check */}
      <div
        id="scanner-backtest"
        className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-1.5"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
          <History className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
          <span>{t('scanner.backtestTitle')}</span>
        </div>

        {report.backtest.matchedSetups === 0 ? (
          <p className="text-[10.5px] text-[var(--text-muted)]">
            {t('scanner.backtestNoMatches')}
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums">
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1 py-1.5">
              <span className="block text-[9px] text-[var(--text-muted)] leading-tight">
                {t('scanner.backtestMatched')}
              </span>
              <span className="mt-0.5 block text-[13px] font-bold text-[var(--text-primary)]">
                {report.backtest.matchedSetups}
              </span>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1 py-1.5">
              <span className="block text-[9px] text-[var(--text-muted)] leading-tight">
                {t('scanner.backtestWinRate')}
              </span>
              <span className="mt-0.5 block text-[13px] font-bold text-[var(--text-primary)]">
                {report.backtest.tpBeforeSlPct.toFixed(0)}%
              </span>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1 py-1.5">
              <span className="block text-[9px] text-[var(--text-muted)] leading-tight">
                {t('scanner.backtestEv')}
              </span>
              <span
                style={{
                  color:
                    report.backtest.expectancyR > 0
                      ? '#2E7D5B'
                      : report.backtest.expectancyR < 0
                        ? '#A63A3A'
                        : '#4B5563',
                }}
                className="mt-0.5 block text-[13px] font-bold"
              >
                {report.backtest.expectancyR >= 0 ? '+' : ''}
                {report.backtest.expectancyR.toFixed(2)}R
              </span>
            </div>
          </div>
        )}

        <p className="text-[10px] text-[var(--text-muted)] tabular-nums">
          {t('scanner.backtestMeta', {
            bars: report.backtest.lookaheadBars,
            rr: report.backtest.rrUsed.toFixed(2),
            pattern: t(report.backtest.patternKey),
          })}
        </p>

        {report.backtest.matchedSetups > 0 && report.backtest.isSmallSample && (
          <p
            style={{
              color: '#9A6B20',
              backgroundColor: 'rgba(154, 107, 32, 0.12)',
              borderColor: 'rgba(154, 107, 32, 0.28)',
            }}
            className="rounded-[var(--radius-sm)] border px-2 py-1 text-[10px] font-medium"
          >
            {t('scanner.backtestSmallSample')}
          </p>
        )}
      </div>

      {/* 4. Copy AI Packet Button */}
      <button
        id="btn-copy-ai-packet"
        type="button"
        onClick={() => void handleCopyAiPacket()}
        className="flex h-9 w-full items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-dark)] px-3 text-[12px] font-semibold text-white transition-colors hover:bg-[var(--accent-dark-hover)] active:scale-[0.99]"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-[#6bd19e]" strokeWidth={2.5} />
            <span>{t('scanner.copied')}</span>
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('scanner.copyAiPacket')}</span>
          </>
        )}
      </button>
    </div>
  );
}
