---
description: Pre-release QA verification checklist covering tests, build, i18n hygiene, safety, and core interactive flows
---

# QA Check

1. **Automated Tests & Production Build**
   - Run `npm test` and confirm all Vitest unit tests pass.
   - Run `npm run build` (`tsc -b && vite build`) and confirm zero TypeScript or bundle errors.

2. **i18n Hygiene Check**
   - Run `rg -n '[А-Яа-яІіЇїЄєҐґ]' src index.html -g '!src/i18n/translations.ts'` and confirm zero stray Cyrillic matches outside `src/i18n/translations.ts`.

3. **Repository & Safety Check**
   - Run `git status` and review `git diff` to confirm:
     - `BybitView.html` is untouched (do not modify or recreate it).
     - No API keys, trading secrets, or temporary debug files were added.
     - Only intended task files are modified.

4. **Core Interactive Browser Flows**
   - **Timeframe anchoring:** Place a `Long` position box on `BTCUSDT` `Futures` `15m`; switch `5m` → `1h` → `4h` → `15m` and confirm the box stays anchored to the same time/price with selection preserved.
   - **Symbol & market isolation:** Switch `BTCUSDT` ↔ `ETHUSDT` and `Futures` ↔ `Spot`; confirm drawings/orders never leak across `market:symbol` pairs.
   - **Live SL/TP drag scoring:** Open `Order Analysis` and drag **TP** and **SL** handles individually; confirm overall score, `Entry Context` / `SL Quality` / `TP Quality` sub-scores, Red Flags, chart pill, and Mini-Backtest `Hit %` / `EV` update live. Confirm headers stay strictly above the box (never overlapping the `Entry` divider line).
   - **Language toggle:** Toggle `EN | UA` and verify full translation across headers, toolbar, scanner, callouts, and Red Flags; confirm preference persists across reload.
   - **Touch viewport:** Confirm page zoom stays locked while chart pinch/scroll zoom works normally and enlarged drawing handles drag cleanly.
   - Confirm zero console or uncaught page errors.

5. **Final Gate**
   - Do **not** run `git commit` or `git push` unless explicitly requested by the user.
