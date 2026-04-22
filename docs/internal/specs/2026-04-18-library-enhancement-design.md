# Library Enhancement Design

**Status:** Draft

## Goal

Upgrade the Library page so users can browse all 8 supported apps, filter by category (multi-select), and search within the selected app.

## Current State

- `list_shortcuts_cmd` hardcodes `vscode-windows.json` — only VSCode shortcuts are shown
- Library page has a search box but no app switching or category filter
- 8 JSON files exist: vscode, chrome, excel, notion, slack, word, emacs, windows-system (452 shortcuts total)

## Design

### Backend

Add two new Tauri commands:

**`list_apps_cmd`** — returns metadata for all available apps in the `shortcut-data/` directory:
```rust
#[derive(Serialize)]
pub struct AppInfo {
    pub id: String,      // e.g. "vscode"
    pub name: String,    // e.g. "VS Code"
    pub platform: String,
}
```
Scans `shortcut-data/` for `*.json` files, loads each, returns list sorted by name. Falls back to dev path (same logic as `resolve_shortcut_data`).

**`list_shortcuts_by_app_cmd(app_id: String)`** — loads shortcuts from `{app_id}-windows.json` (or the matching filename). Returns `Vec<ShortcutInfo>` same shape as current `list_shortcuts_cmd`. Error if file not found.

The existing `list_shortcuts_cmd` (VSCode-only) stays unchanged to avoid breaking the pill and recommendations.

### Frontend — Library page

**App tab bar** (horizontal scrollable row):
- One pill/tab per app returned by `list_apps_cmd`
- First tab selected by default (VSCode, or alphabetical first)
- Selecting a tab calls `list_shortcuts_by_app_cmd(appId)` and replaces the shortcut list
- Loading state shown while fetching

**Category chips** (multi-select, below tab bar):
- Derived from the categories present in the currently loaded app's shortcuts
- "全部" chip: when selected, deselects all others; when any other chip selected, "全部" deselects
- Multiple chips can be active simultaneously
- Chips reset to "全部" when switching apps

**Search box** (top, above tabs):
- Searches only within the currently selected app
- Filters by `action`, `action_zh`, and `category` fields (same as current)
- Does NOT reset when switching apps (user may want to search same term across apps)

**Shortcut list**:
- Filtered by active category chips AND search term (AND logic)
- Shows count "显示 N / M 条" when any filter/search active
- Same `ShortcutRow` component as today

### App display names

Mapping from file stem to display name (frontend constant):
```
vscode → VS Code
chrome → Chrome
excel → Excel
notion → Notion
slack → Slack
word → Word
emacs → Emacs
windows-system → Windows 系统
```

## Files Changed

- `src-tauri/src/lib.rs` — add `list_apps_cmd`, `list_shortcuts_by_app_cmd`, register both
- `src/pages/Library.tsx` — add app tabs, category chips, wire to new commands
- `src/hooks/useShortcuts.ts` — extend or add hook for per-app loading (check if existing hook is reusable)

## Out of Scope

- Cross-app search
- App icons
- Difficulty filter
- Pagination
