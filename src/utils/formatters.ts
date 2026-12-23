const priceFormatterCache = new Map<number, Intl.NumberFormat>();

const volumeSmallFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const volumeMediumFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function getPriceFormatter(precision: number): Intl.NumberFormat {
  const clamped = Math.min(8, Math.max(2, Math.round(precision)));
  let formatter = priceFormatterCache.get(clamped);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: clamped,
      maximumFractionDigits: clamped,
    });
    priceFormatterCache.set(clamped, formatter);
  }
  return formatter;
}

export function detectPricePrecision(rawPrices: string[], samplePrice: number): number {
  let maxDecimals = 0;

  for (let i = 0; i < rawPrices.length; i += 1) {
    const raw = rawPrices[i];
    const dotIndex = raw.indexOf('.');
    if (dotIndex === -1) {
      continue;
    }
    const decimals = raw.length - dotIndex - 1;
    if (decimals > maxDecimals) {
      maxDecimals = decimals;
    }
  }

  if (maxDecimals === 0 && samplePrice > 0 && samplePrice < 1) {
    return 4;
  }

  return Math.min(8, Math.max(2, maxDecimals));
}

export function formatPrice(value: number, precision: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  return getPriceFormatter(precision).format(value);
}

export function formatAxisPrice(value: number, precision: number): string {
  if (!Number.isFinite(value)) {
    return '';
  }
  return value.toFixed(Math.min(8, Math.max(2, Math.round(precision))));
}

export function formatVolume(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  if (Math.abs(value) >= 1_000_000) {
    return formatCompactVolume(value);
  }
  if (Math.abs(value) >= 10_000) {
    return volumeMediumFormatter.format(value);
  }
  return volumeSmallFormatter.format(value);
}

export function formatCompactVolume(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(2)}B`;
  }
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toFixed(2)}K`;
  }
  return volumeSmallFormatter.format(value);
}

export function formatPercentChange(percent: number): string {
  if (!Number.isFinite(percent)) {
    return '0.00%';
  }
  const sign = percent > 0 ? '+' : '';
  return `${sign}${percent.toFixed(2)}%`;
}
