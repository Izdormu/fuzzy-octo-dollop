---
description: Step-by-step checklist for adding a new pattern or filter detector to the Order Confluence Scanner
---

# Add Scanner Detector

1. **Precompute Structure (if needed)**
   - Add any expensive, chart-wide indicator series, pivots, liquidity pools, or zones to `MarketStructureMap` in `src/features/scanner/structureModel.ts` so drag-time Entry/SL/TP re-scoring remains instant.
   - Reuse existing helpers from `src/features/scanner/indicators.ts`.

2. **Implement Pure Detector**
   - Add a pure, side-effect-free analyzer function in `src/features/scanner/detectors.ts` accepting `DetectorContext` (which provides `structureMap`, `candles`, `htfCandles`, `order`, `marketType`, `futuresMetrics`, and `precision`).
   - Return a `DetectorResult` with `id`, `group` (`'entry' | 'sl' | 'tp'`), `labelKey`, `category`, `status` (`'pass' | 'neutral' | 'warn' | 'fail' | 'na'`), `score`, `maxScore`, `summaryKey`, optional `summaryParams` / `calloutKey` / `calloutParams` / `calloutTone`, and `redFlags`.

3. **Register Type, Weights & Defaults**
   - Add the new detector ID to `DetectorId`, `ALL_DETECTOR_IDS`, and `createDefaultScannerSettings()` in `src/features/scanner/types.ts`.
   - Rebalance `maxScore` weights across `src/features/scanner/detectors.ts` so Futures weights sum cleanly to `100` (Spot automatically excludes `na` detectors and normalizes to `100`).
   - Wire the detector into `evaluateAllDetectors` and confirm `computeConfluenceScore` accounts for it in the right `subScores` group (`entry`, `sl`, or `tp`).
   - If replacing or renaming an existing detector, migrate stored toggles cleanly inside `loadScannerSettings()` in `src/features/scanner/useOrderScanner.ts`.

4. **Add Translations (`EN` & `UA`)**
   - Add matching `en` and `uk` keys in `src/i18n/translations.ts` for the detector label, all summary states, optional callout pills, and Red Flag messages.
   - Update factor count strings (`scanner.factorsTitle`, `scanner.packet.factors`) if the total number of detectors changed.
   - Keep zero Cyrillic characters outside `src/i18n/translations.ts`.

5. **Unit Test & Verify**
   - Add deterministic unit tests in `src/features/scanner/__tests__/` covering `pass`, `warn`, `fail`, Red Flags, Spot `na` normalization (if applicable), and live score changes when dragging SL/TP.
   - Run `npm test` and `npm run build` — both must exit cleanly with zero errors.
