---
trigger: always_on
---

# BybitView Project Rules

These rules apply to every task in `fuzzy-octo-dollop`.

## Scope
- Only modify the main React + TypeScript + Vite app in `fuzzy-octo-dollop`.
- Never modify or recreate the standalone `BybitView.html` artifact.

## Design System
- Follow the strict monochrome BybitView aesthetic: light-gray surfaces, crisp thin borders, charcoal active states, and `tabular-nums` on all numeric values.
- Use only muted micro-accents for semantics:
  - Emerald `#2E7D5B` (positive confluence, Long/TP zones, live status)
  - Amber `#9A6B20` (neutral/caution, warnings)
  - Crimson `#A63A3A` (Short/SL zones, scanner Red Flags, errors)

## i18n (`EN | UA`)
- Default language is English (`en`), persisted in `localStorage` (`bybitview_lang`), with full Ukrainian (`uk`) support via `useTranslation()`.
- Add every new visible UI string to **both** `en` and `uk` dictionaries in `src/i18n/translations.ts`.
- Keep zero stray Cyrillic characters outside `src/i18n/translations.ts`. Keep universal trading tokens (`BTCUSDT`, `SMA 20`, `EMA 50`, `VWAP`, `ATR`, `R:R`) untranslated.

## Chart & Touch Invariants
- Anchor all drawings and orders to canonical Unix timestamps + exact prices (never raw pixels or timeframe-specific bar indices). Use resilient timestamp interpolation across timeframes (`timestampToX` / `timeToFractionalLogical` in `src/features/drawings/utils/geometry.ts`).
- Strictly isolate drawings and orders per `market:symbol` (e.g., `linear:BTCUSDT`). Clear selection when switching `market:symbol`, preserve selection when switching only `timeframe`.
- Keep position info headers (`Entry / R:R / Size` and scanner score pill) strictly **above** the position box — never overlapping the `Entry` divider line.
- Preserve touch optimization: unified `Pointer Events`, enlarged hit targets on coarse pointers, temporary chart scroll/scale lock while drawing or dragging handles, and page zoom locked while chart zoom works normally.

## TypeScript Hygiene
- Respect `tsconfig.app.json` strict settings: `verbatimModuleSyntax` (always use `import type` for type-only imports), `erasableSyntaxOnly` (no enums/namespaces/parameter properties), `noUnusedLocals`, and `noUnusedParameters`.

## Safety & Verification
- This is strictly a client-side planning and analytics tool using public Bybit API v5 endpoints only (no trading API keys, no live order execution).
- Always run `npm test` and `npm run build` before finishing any change.
- Never run `git commit` or `git push` unless explicitly requested by the user.
