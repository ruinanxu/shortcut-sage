# Decision: Rename `pill` → `hud`

**Date**: 2026-04-22
**Status**: Done
**Scope**: Codebase-wide rename (Rust + frontend + tests + docs)

## Context

The small always-on-top window started life as a "pill" — literally a horizontal capsule that floated on screen. Over a few iterations the design grew:

1. Multi-row layout for 3 daily targets
2. Right-click context menu (now native Tauri Menu)
3. Cold-start onboarding state
4. Path 2 redesign: **abandoned the capsule shape entirely**, the window now fills 360×220 as a card with header/body sections (commit `e98bdc9`)

After the Path 2 refactor the name `pill` no longer described the artifact. CSS class `.pill-card` was an actual self-contradiction. New contributors (and future-me) reading `pill` would expect a horizontal capsule and find a card.

## Decision

Rename **everywhere** to `hud` — heads-up display.

| Why `hud` (vs alternatives) |
|---|
| 3 letters, easy to type |
| Matches purpose: a small overlay that surfaces ambient state without stealing focus |
| Pairs cleanly with `main` window (`main` + `hud` reads naturally) |
| Genre-neutral; doesn't imply a particular shape (capsule, card, bar, …) so future redesigns won't make it lie again |

Rejected: `card` (too generic), `dock` (implies edge attachment), `widget` (industry-overloaded).

## What changed

### Code
- **Tauri window label**: `pill` → `hud` (`tauri.conf.json`, `capabilities/default.json`, `lib.rs::get_webview_window`)
- **Rust command**: `show_pill_menu` → `show_hud_menu`
- **Menu item IDs**: `pill_open_app` / `pill_quit` → `hud_open_app` / `hud_quit`
- **Frontend entry**: `pill.html` → `hud.html`, `vite.config.ts` rollup input
- **Directory**: `src/windows/pill/` → `src/windows/hud/` (via `git mv`, history preserved)
- **Component**: `PillApp` → `HudApp` (file + class + import)
- **CSS classes**: `.pill` / `.pill-card` / `.pill-header` / `.pill-body` / `.pill-row` / `.pill-error-text` → `.hud-*` equivalents
- **i18n namespace**: `pill.*` → `hud.*` in both `zh.json` and `en.json`

### Tests
- `src/windows/hud/HudApp.test.tsx` (renamed; describe blocks renamed)
- `e2e/hud.spec.ts` (renamed Playwright spec)
- `desktop-e2e/hud-window.spec.ts` (renamed WebDriver spec)
- `desktop-e2e/checkin-flow.spec.ts` (URL + selectors)
- `desktop-e2e/cross-window.spec.ts` (URL + selectors)

### Scripts / docs
- `scripts/check-regressions.sh`: all greps now match `hud` patterns
- `docs/superpowers/BUGS.md`: RISK-B title, all body refs (active watchlist)
- `ux-walkthrough.py`: page 6 URL + screenshot label

## What did NOT change

- **`docs/superpowers/BUGS_RESOLVED.md`** — historical log. BUG-001..BUG-008 were filed when it was called Pill. Keeping original titles preserves context for anyone searching the history.
- **`docs/superpowers/specs/2026-04-18-pill-checkin-design.md`** and matching `plans/`. These are time-stamped artifacts; renaming would falsify the historical record of what we believed and shipped at that point.
- **BUG numbers** (`BUG-002`, `BUG-007`, …). They're stable identifiers referenced from the regression script + reviewer checklist.

## How this lands safely

We're pre-1.0 with no users in the wild, so the Tauri window label change (`pill` → `hud`) is free — normally that would break persisted window position/size for existing installs.

CI gates that must stay green after rename:
- `bash scripts/check-regressions.sh` — greps now scoped to `src/windows/hud/`
- `pnpm tsc --noEmit`
- `pnpm test:unit` — 18 tests, two `Hud*` describe blocks
- `cargo test --manifest-path src-tauri/Cargo.toml --lib db::`

## If the name needs to change again

Keep the chain: `pill` → `hud` → `<next>`. Each rename should:

1. Be a single atomic commit (no logic mixed in)
2. Use `git mv` for files so blame survives
3. Add a new decision doc in `docs/superpowers/decisions/` referencing this one
4. Update the regression-guard greps in `scripts/check-regressions.sh` (the strings `hud` and `.hud` are hard-coded there)
