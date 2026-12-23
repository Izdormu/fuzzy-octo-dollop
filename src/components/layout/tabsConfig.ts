import type { AppTabConfig } from '../../types/market';

// Single registry for terminal tabs; add future modules (Monte Carlo, Risk, Journal) here.
export const APP_TABS: AppTabConfig[] = [
  { id: 'charts', label: 'Charts' },
  { id: 'analytics', label: 'Analytics' },
];
