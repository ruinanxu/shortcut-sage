# Library Enhancement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add app tabs, multi-select category chips, and per-app search to the Library page, backed by two new Tauri commands that load any of the 8 shortcut JSON files.

**Architecture:** Two new Rust commands (`list_apps_cmd`, `list_shortcuts_by_app_cmd`) scan `shortcut-data/` and load by app ID. A new `useLibrary(appId)` hook drives the Library page, keeping `useShortcuts` (used by Dashboard/recommendations) untouched.

**Tech Stack:** Rust/Tauri v2, React 18, TypeScript, `@tauri-apps/api/core`

---

### Task 1: Backend — two new Tauri commands

**Files:**
- Modify: `src-tauri/src/lib.rs`

- [ ] **Step 1: Add `resolve_shortcut_dir` helper and `AppInfo` struct after the existing `resolve_shortcut_data` function (around line 95)**

```rust
#[derive(serde::Serialize)]
pub struct AppInfo {
    pub id: String,
    pub name: String,
    pub platform: String,
}

fn resolve_shortcut_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let resource_dir = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("shortcut-data");
    if resource_dir.exists() {
        return Ok(resource_dir);
    }
    let manifest = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let workspace_root = match manifest.parent() {
        Some(p) => p.to_path_buf(),
        None => std::path::PathBuf::from("."),
    };
    let dev_dir = workspace_root.join("shortcut-data");
    if dev_dir.exists() {
        return Ok(dev_dir);
    }
    Err(format!("shortcut-data directory not found at {resource_dir:?} or {dev_dir:?}"))
}
```

- [ ] **Step 2: Add `list_apps_cmd` after `resolve_shortcut_dir`**

```rust
#[tauri::command]
fn list_apps_cmd(app: tauri::AppHandle) -> Result<Vec<AppInfo>, String> {
    let dir = resolve_shortcut_dir(&app)?;
    let mut apps: Vec<AppInfo> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let path = entry.path();
            if path.extension()?.to_str()? != "json" {
                return None;
            }
            let stem = path.file_stem()?.to_str()?.to_string();
            // Only include files ending in -windows
            let app_id = stem.strip_suffix("-windows")?.to_string();
            let lib = shortcuts::load_library(&path).ok()?;
            Some(AppInfo {
                id: app_id,
                name: lib.app,
                platform: lib.platform,
            })
        })
        .collect();
    apps.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(apps)
}
```

- [ ] **Step 3: Add `list_shortcuts_by_app_cmd` after `list_apps_cmd`**

```rust
#[tauri::command]
fn list_shortcuts_by_app_cmd(
    app: tauri::AppHandle,
    app_id: String,
) -> Result<Vec<ShortcutInfo>, String> {
    let dir = resolve_shortcut_dir(&app)?;
    let filename = format!("{app_id}-windows.json");
    let path = dir.join(&filename);
    if !path.exists() {
        return Err(format!("shortcut file not found: {filename}"));
    }
    let shortcuts = shortcuts::list_all(&path).map_err(|e| e.to_string())?;
    Ok(shortcuts
        .into_iter()
        .map(|s| ShortcutInfo {
            id: s.id,
            action: s.action,
            action_zh: s.action_zh,
            keys: s.keys,
            category: s.category,
            difficulty: s.difficulty,
        })
        .collect())
}
```

- [ ] **Step 4: Register both new commands in `invoke_handler` (around line 421)**

Find:
```rust
        .invoke_handler(tauri::generate_handler![
            get_active_targets,
```

Add `list_apps_cmd,` and `list_shortcuts_by_app_cmd,` to the list:
```rust
        .invoke_handler(tauri::generate_handler![
            get_active_targets,
            add_target_cmd,
            archive_target_cmd,
            get_usage_cmd,
            list_shortcuts_cmd,
            list_apps_cmd,
            list_shortcuts_by_app_cmd,
            get_recommendations_cmd,
            get_today_status,
            ensure_today_schedule,
            record_checkin_cmd,
            change_today_schedule,
            get_schedule_strategy,
            set_schedule_strategy,
            get_checkin_calendar_cmd,
            set_today_manual,
            show_main_window,
        ])
```

- [ ] **Step 5: Build to verify compilation**

Run: `cd src-tauri && cargo build 2>&1 | tail -20`
Expected: `Finished` with no errors

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/lib.rs
git commit -m "feat(backend): add list_apps_cmd and list_shortcuts_by_app_cmd"
```

---

### Task 2: Frontend hook — `useLibrary`

**Files:**
- Create: `src/hooks/useLibrary.ts`

- [ ] **Step 1: Create `src/hooks/useLibrary.ts`**

```typescript
import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ShortcutInfo } from "../types";

export interface AppInfo {
  id: string;
  name: string;
  platform: string;
}

export function useLibrary() {
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [selectedAppId, setSelectedAppId] = useState<string>("");
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [appsLoading, setAppsLoading] = useState(true);
  const [shortcutsLoading, setShortcutsLoading] = useState(false);

  // Load app list once on mount
  useEffect(() => {
    invoke<AppInfo[]>("list_apps_cmd")
      .then((list) => {
        setApps(list);
        if (list.length > 0) setSelectedAppId(list[0].id);
      })
      .catch((e) => console.error("list_apps_cmd failed:", e))
      .finally(() => setAppsLoading(false));
  }, []);

  // Load shortcuts whenever selectedAppId changes
  useEffect(() => {
    if (!selectedAppId) return;
    setShortcutsLoading(true);
    invoke<ShortcutInfo[]>("list_shortcuts_by_app_cmd", { appId: selectedAppId })
      .then(setShortcuts)
      .catch((e) => console.error("list_shortcuts_by_app_cmd failed:", e))
      .finally(() => setShortcutsLoading(false));
  }, [selectedAppId]);

  return {
    apps,
    selectedAppId,
    setSelectedAppId,
    shortcuts,
    loading: appsLoading || shortcutsLoading,
  };
}
```

- [ ] **Step 2: Check TypeScript compiles**

Run: `pnpm tsc --noEmit 2>&1 | head -30`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useLibrary.ts
git commit -m "feat(frontend): add useLibrary hook for multi-app shortcut loading"
```

---

### Task 3: Frontend — Library page with app tabs + category chips

**Files:**
- Modify: `src/pages/Library.tsx`

- [ ] **Step 1: Replace Library.tsx with the new implementation**

```typescript
import { useState, useMemo } from "react";
import { useLibrary } from "../hooks/useLibrary";
import { useTargets } from "../hooks/useTargets";
import { useDefaultTarget } from "../hooks/useDefaultTarget";
import { ShortcutRow } from "../components/ShortcutRow";

export function Library() {
  const { apps, selectedAppId, setSelectedAppId, shortcuts, loading } = useLibrary();
  const { targets, addTarget, loading: targetsLoading } = useTargets();
  const { defaultApp, defaultPlatform } = useDefaultTarget();
  const [search, setSearch] = useState("");
  const [activeCategories, setActiveCategories] = useState<Set<string>>(new Set());

  const activeIds = new Set(targets.map((t) => t.shortcut_id));

  // Derive categories from current app's shortcuts
  const categories = useMemo(() => {
    const cats = Array.from(new Set(shortcuts.map((s) => s.category)));
    return cats.sort();
  }, [shortcuts]);

  function selectApp(appId: string) {
    setSelectedAppId(appId);
    setActiveCategories(new Set()); // reset to "全部"
  }

  function toggleCategory(cat: string) {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return shortcuts.filter((s) => {
      const matchesSearch =
        !q ||
        s.action.toLowerCase().includes(q) ||
        (s.action_zh ?? "").toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q);
      const matchesCategory =
        activeCategories.size === 0 || activeCategories.has(s.category);
      return matchesSearch && matchesCategory;
    });
  }, [shortcuts, search, activeCategories]);

  const isFiltered = search.length > 0 || activeCategories.size > 0;

  if (loading || targetsLoading) return <div className="page dim">加载中…</div>;

  return (
    <div className="page" style={{ padding: 0 }}>
      {/* Search */}
      <div style={{ padding: "12px 16px 8px", position: "relative" }}>
        <h2 style={{ margin: "0 0 8px" }}>快捷键库</h2>
        <div style={{ position: "relative" }}>
          <input
            type="text"
            placeholder="搜索…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: "100%",
              padding: "8px 36px 8px 12px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--surface2)",
              background: "var(--surface)",
              color: "var(--text)",
              fontSize: 14,
              boxSizing: "border-box",
            }}
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              style={{
                position: "absolute",
                right: 8,
                top: "50%",
                transform: "translateY(-50%)",
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "var(--dim)",
                fontSize: 16,
                lineHeight: 1,
                padding: "0 4px",
              }}
              aria-label="清除搜索"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* App tabs */}
      <div
        style={{
          display: "flex",
          gap: 4,
          padding: "0 16px 10px",
          overflowX: "auto",
          flexWrap: "nowrap",
          borderBottom: "1px solid var(--surface2)",
        }}
      >
        {apps.map((a) => (
          <button
            key={a.id}
            onClick={() => selectApp(a.id)}
            style={{
              padding: "5px 12px",
              borderRadius: 20,
              border: "1px solid var(--surface2)",
              background: a.id === selectedAppId ? "var(--accent)" : "var(--surface)",
              color: a.id === selectedAppId ? "#fff" : "var(--dim)",
              fontSize: 13,
              cursor: "pointer",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {a.name}
          </button>
        ))}
      </div>

      {/* Category chips */}
      {categories.length > 0 && (
        <div style={{ display: "flex", gap: 6, padding: "10px 16px 8px", flexWrap: "wrap" }}>
          <button
            onClick={() => setActiveCategories(new Set())}
            style={{
              padding: "3px 10px",
              borderRadius: 12,
              border: `1px solid ${activeCategories.size === 0 ? "var(--accent)" : "var(--surface2)"}`,
              background:
                activeCategories.size === 0
                  ? "color-mix(in srgb, var(--accent) 15%, transparent)"
                  : "var(--surface)",
              color: activeCategories.size === 0 ? "var(--accent)" : "var(--dim)",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            全部
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => toggleCategory(cat)}
              style={{
                padding: "3px 10px",
                borderRadius: 12,
                border: `1px solid ${activeCategories.has(cat) ? "var(--accent)" : "var(--surface2)"}`,
                background: activeCategories.has(cat)
                  ? "color-mix(in srgb, var(--accent) 15%, transparent)"
                  : "var(--surface)",
                color: activeCategories.has(cat) ? "var(--accent)" : "var(--dim)",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Count */}
      {isFiltered && (
        <div className="dim" style={{ fontSize: 12, padding: "0 16px 8px" }}>
          显示 {filtered.length} / {shortcuts.length} 条
        </div>
      )}

      {/* Shortcut list */}
      <div style={{ padding: "0 16px 16px" }}>
        {filtered.map((s) => (
          <ShortcutRow
            key={s.id}
            shortcut={s}
            added={activeIds.has(s.id)}
            onAdd={(id) => addTarget(id, defaultApp, defaultPlatform)}
          />
        ))}
        {filtered.length === 0 && (
          <p className="dim">没有匹配的快捷键。</p>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Check TypeScript compiles**

Run: `pnpm tsc --noEmit 2>&1 | head -30`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/pages/Library.tsx
git commit -m "feat(library): app tabs, multi-select category chips, per-app search"
```

---

### Task 4: Commit pill bug fixes

The pill→main window fix and `visible: false` for the main window were implemented in `src-tauri/src/lib.rs` and `src-tauri/tauri.conf.json` in the previous session but never committed.

**Files:**
- `src-tauri/src/lib.rs` (show_main_window fix)
- `src-tauri/tauri.conf.json` (visible: false)

- [ ] **Step 1: Check git status to confirm the changes exist**

Run: `git diff HEAD -- src-tauri/src/lib.rs src-tauri/tauri.conf.json`
Expected: Shows `always_on_top` hack in `show_main_window` and `"visible": false` in conf

- [ ] **Step 2: If changes are present, stage and show to user for confirmation**

```bash
git add src-tauri/src/lib.rs src-tauri/tauri.conf.json
```

Then show draft commit message to user:
> feat(pill): fix main window not opening on Windows
>
> - Temporarily set always_on_top=true before set_focus() to bypass Windows focus-steal prevention
> - Add unminimize() before show()  
> - Set main window visible=false so pill is the entry point

- [ ] **Step 3: Commit after user confirms**

```bash
git commit -m "fix(pill): fix main window not opening on Windows

- Temporarily set always_on_top=true before set_focus() to bypass
  Windows focus-steal prevention silently blocking cross-window focus
- Add unminimize() before show()
- Set main window visible=false so pill is the entry point"
```

> Note: Per git conventions, show draft to user and ask "Create this commit? (y/n)" before executing.
