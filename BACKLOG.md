# Backlog

Tracked follow-ups that are deliberately deferred. Each entry: when it surfaced, what triggers prioritization, what NOT to do prematurely.

## My Targets MVP — known follow-ups (logged 2026-04-24)

### B1. Degrade-don't-fail page mount on `get_today_status` failure
- **Where:** `src/pages/MyTargets.tsx` `loadAll()`
- **Today:** `Promise.all([get_active_targets, list_all_shortcuts_cmd, get_today_status])` — any rejection drops the whole page into the AC-5 error branch.
- **Better:** await targets+shortcuts first, render the list; let `get_today_status` fail silently (just skip the "in today" dot). Listing > indicator.
- **Trigger to act:** any user / dogfood report of "page won't load but I know I have targets".
- **Don't do early because:** widens test surface; AC-5 already covers a coherent fallback.

### B2. Locale-aware relative time for `added_at`
- **Where:** `src/pages/MyTargets.tsx` `formatRelative()` and i18n key `myTargets.row.added`.
- **Today:** English unit literals (`3d ago`, `2w ago`) interpolated into a partly Chinese template → `"3d ago添加"` reads half-translated.
- **Better:** `Intl.RelativeTimeFormat(i18n.language)` driving `rtf.format(-3, 'day')`; flatten the i18n key to `"added {{rel}}"` / `"添加于 {{rel}}"`.
- **Trigger to act:** any zh user friction report; or before any localized marketing push.
- **Don't do early because:** needs language-change re-render wiring + test cases for plural forms.

### B3. NavBar 5-tab layout under narrow widths
- **Where:** `src/components/NavBar.tsx`, `tauri.conf.json` window config.
- **Today:** 5 tabs share flex space with no enforced minimum window width. Default Tauri main window is comfortable; cramped sub-720px window will squeeze labels.
- **Better:** decide minWidth (likely 720-800px), set in `tauri.conf.json`, OR shorten "My Targets" → "Targets" / icon+label compact mode.
- **Trigger to act:** first user report of clipped/wrapped tab labels, or any explicit min-width product decision.
- **Don't do early because:** correct fix wants a mini UX pass; not blocking MVP.
