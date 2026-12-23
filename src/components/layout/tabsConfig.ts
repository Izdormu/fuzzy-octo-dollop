import type { AppTabConfig } from '../../types/market';

// Single registry for terminal tabs; add future modules (Monte Carlo, Risk, Journal) here.
export const APP_TABS: AppTabConfig[] = [
  { id: 'charts', label: 'Графіки' },
  { id: 'analytics', label: 'Аналітика' },
];
