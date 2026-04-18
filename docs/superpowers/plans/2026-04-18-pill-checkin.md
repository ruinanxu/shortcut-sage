# Pill + 打卡系统 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an always-on-top pill window for daily shortcut reminders and one-click check-in, plus redesign the app home page to a "今日" (Today) view with streak tracking.

**Architecture:** Dual-window Tauri app — a transparent always-on-top pill (label: `pill`) communicates with the existing app window (label: `main`) via Tauri events (`checkin:recorded`, `schedule:updated`). Two new SQLite tables (`daily_schedule`, `checkins`) store the daily rotation and check-in records. Sequential strategy (Phase 1) auto-picks today's shortcut from the user's active targets in round-robin order.

**Tech Stack:** Tauri 2, React 18 + TypeScript, Rust/rusqlite, CSS custom properties (existing design tokens)

---

## File Map

### New files
- `src-tauri/src/db/schedule.rs` — daily_schedule + checkins table CRUD
- `src/windows/pill/PillApp.tsx` — root component for pill window
- `src/windows/pill/PillApp.css` — pill-specific styles (transparent bg, no borders)
- `src/windows/pill/index.html` — HTML entry for pill window (Tauri multi-window)
- `src/windows/pill/main.tsx` — React mount point for pill
- `src/pages/Today.tsx` — new home page replacing Dashboard.tsx in the tab router

### Modified files
- `src-tauri/src/db/mod.rs` — add `pub mod schedule;`, extend `migrate()` with new tables
- `src-tauri/src/lib.rs` — add schedule/checkin Tauri commands, emit events, create pill window in setup
- `src-tauri/tauri.conf.json` — add pill window config (always-on-top, transparent, no decorations)
- `vite.config.ts` — add `pill` input so Vite bundles a second HTML entry point
- `src/App.tsx` — replace `Dashboard` tab with `Today` page; rename tab value `"dashboard"` → `"today"`
- `src/types.ts` — add `DailySchedule`, `CheckinRecord` types

---

## Task 1: DB migration — daily_schedule + checkins tables

**Files:**
- Create: `src-tauri/src/db/schedule.rs`
- Modify: `src-tauri/src/db/mod.rs`

- [ ] **Step 1: Write the failing tests**

Add to end of `src-tauri/src/db/mod.rs`, inside the existing `#[cfg(test)]` block:

```rust
#[test]
fn test_migrate_creates_schedule_tables() {
    let conn = test_conn();
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('daily_schedule','checkins')",
        [],
        |row| row.get(0),
    ).unwrap();
    assert_eq!(count, 2);
}
```

- [ ] **Step 2: Run test to verify it fails**

```
cd src-tauri && cargo test test_migrate_creates_schedule_tables -- --nocapture
```

Expected: FAIL — tables don't exist yet.

- [ ] **Step 3: Extend `migrate()` in `src-tauri/src/db/mod.rs`**

Replace the `migrate` function body:

```rust
pub fn migrate(conn: &Connection) -> Result<()> {
    conn.execute_batch("
        BEGIN;

        CREATE TABLE IF NOT EXISTS shortcut_targets (
            id TEXT PRIMARY KEY,
            shortcut_id TEXT NOT NULL,
            app TEXT NOT NULL,
            platform TEXT NOT NULL,
            added_at TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            UNIQUE(shortcut_id, app, platform)
        );

        CREATE TABLE IF NOT EXISTS usage_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shortcut_id TEXT NOT NULL,
            date TEXT NOT NULL,
            hits INTEGER NOT NULL DEFAULT 0,
            misses INTEGER NOT NULL DEFAULT 0,
            UNIQUE(shortcut_id, date)
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS daily_schedule (
            date        TEXT PRIMARY KEY,
            shortcut_id TEXT NOT NULL,
            strategy    TEXT NOT NULL DEFAULT 'sequential'
        );

        CREATE TABLE IF NOT EXISTS checkins (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            shortcut_id TEXT NOT NULL,
            checked_at  TEXT NOT NULL
        );

        COMMIT;
    ")
}
```

Also add `pub mod schedule;` after `pub mod usage;` at the top of the file.

- [ ] **Step 4: Create `src-tauri/src/db/schedule.rs`**

```rust
use rusqlite::{Connection, Result};
use chrono::{Local, Utc};

#[derive(Debug, serde::Serialize, serde::Deserialize, Clone)]
pub struct DailySchedule {
    pub date: String,
    pub shortcut_id: String,
    pub strategy: String,
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct CheckinRecord {
    pub id: i64,
    pub shortcut_id: String,
    pub checked_at: String,
}

/// Returns today's schedule row, or None if not yet assigned.
pub fn get_today(conn: &Connection) -> Result<Option<DailySchedule>> {
    let today = Local::now().format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare(
        "SELECT date, shortcut_id, strategy FROM daily_schedule WHERE date = ?1",
    )?;
    let mut rows = stmt.query_map(rusqlite::params![today], |row| {
        Ok(DailySchedule {
            date: row.get(0)?,
            shortcut_id: row.get(1)?,
            strategy: row.get(2)?,
        })
    })?;
    Ok(rows.next().transpose()?)
}

/// Assigns today's shortcut using the sequential strategy.
/// Picks the active target that comes after the most-recently-scheduled one.
/// `active_shortcut_ids` must be ordered by `added_at ASC`.
pub fn assign_sequential(
    conn: &Connection,
    active_shortcut_ids: &[String],
) -> Result<Option<DailySchedule>> {
    if active_shortcut_ids.is_empty() {
        return Ok(None);
    }
    let today = Local::now().format("%Y-%m-%d").to_string();

    // Find the last scheduled shortcut_id (from any past date).
    let last: Option<String> = conn
        .query_row(
            "SELECT shortcut_id FROM daily_schedule ORDER BY date DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .ok();

    let next_id = match last {
        None => active_shortcut_ids[0].clone(),
        Some(last_id) => {
            let pos = active_shortcut_ids
                .iter()
                .position(|id| id == &last_id)
                .unwrap_or(0);
            let next_pos = (pos + 1) % active_shortcut_ids.len();
            active_shortcut_ids[next_pos].clone()
        }
    };

    conn.execute(
        "INSERT INTO daily_schedule (date, shortcut_id, strategy)
         VALUES (?1, ?2, 'sequential')
         ON CONFLICT(date) DO NOTHING",
        rusqlite::params![today, next_id],
    )?;

    get_today(conn)
}

/// Records a check-in for the given shortcut.
pub fn record_checkin(conn: &Connection, shortcut_id: &str) -> Result<i64> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO checkins (shortcut_id, checked_at) VALUES (?1, ?2)",
        rusqlite::params![shortcut_id, now],
    )?;
    Ok(conn.last_insert_rowid())
}

/// Count of checkins today for the given shortcut.
pub fn today_checkin_count(conn: &Connection, shortcut_id: &str) -> Result<i64> {
    let today = Local::now().format("%Y-%m-%d").to_string();
    conn.query_row(
        "SELECT COUNT(*) FROM checkins WHERE shortcut_id = ?1 AND date(checked_at) = ?2",
        rusqlite::params![shortcut_id, today],
        |row| row.get(0),
    )
}

/// Streak: consecutive calendar days (including today) that have at least one checkin.
pub fn streak(conn: &Connection) -> Result<i64> {
    // Pull all distinct dates with checkins, ordered DESC.
    let mut stmt =
        conn.prepare("SELECT DISTINCT date(checked_at) as d FROM checkins ORDER BY d DESC")?;
    let dates: Vec<String> = stmt
        .query_map([], |row| row.get(0))?
        .collect::<Result<Vec<_>>>()?;

    if dates.is_empty() {
        return Ok(0);
    }

    let today = Local::now().format("%Y-%m-%d").to_string();
    // Streak only counts if today (or yesterday as grace) has a record.
    // We count consecutive days starting from the most recent.
    let mut count = 0i64;
    let mut expected = today.clone();
    for date in &dates {
        if *date == expected {
            count += 1;
            // Move expected back one day.
            let d = chrono::NaiveDate::parse_from_str(&expected, "%Y-%m-%d").unwrap();
            expected = (d - chrono::Duration::days(1))
                .format("%Y-%m-%d")
                .to_string();
        } else {
            break;
        }
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrate;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        migrate(&c).unwrap();
        c
    }

    #[test]
    fn test_assign_sequential_empty() {
        let c = conn();
        let result = assign_sequential(&c, &[]).unwrap();
        assert!(result.is_none());
    }

    #[test]
    fn test_assign_sequential_picks_first_when_no_history() {
        let c = conn();
        let ids = vec!["a".to_string(), "b".to_string(), "c".to_string()];
        let sched = assign_sequential(&c, &ids).unwrap().unwrap();
        assert_eq!(sched.shortcut_id, "a");
    }

    #[test]
    fn test_checkin_and_count() {
        let c = conn();
        record_checkin(&c, "vscode-delete-line").unwrap();
        record_checkin(&c, "vscode-delete-line").unwrap();
        let count = today_checkin_count(&c, "vscode-delete-line").unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn test_streak_zero_with_no_checkins() {
        let c = conn();
        assert_eq!(streak(&c).unwrap(), 0);
    }

    #[test]
    fn test_streak_one_today() {
        let c = conn();
        // Insert a checkin with today's date.
        let today = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S%.3f+00:00").to_string();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', ?1)",
            rusqlite::params![today],
        ).unwrap();
        assert_eq!(streak(&c).unwrap(), 1);
    }
}
```

- [ ] **Step 5: Run all tests**

```
cd src-tauri && cargo test -- --nocapture
```

Expected: all tests pass including the 2 new schedule table tests and all schedule module tests.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/db/mod.rs src-tauri/src/db/schedule.rs
git commit -m "feat(db): add daily_schedule and checkins tables with sequential strategy"
```

---

## Task 2: Tauri commands — get_today_schedule, record_checkin_cmd

**Files:**
- Modify: `src-tauri/src/lib.rs`
- Modify: `src/types.ts`

- [ ] **Step 1: Add types to `src/types.ts`**

Append to the end of the file:

```typescript
export interface DailySchedule {
  date: string;
  shortcut_id: string;
  strategy: string;
}

export interface CheckinRecord {
  id: number;
  shortcut_id: string;
  checked_at: string;
}

export interface TodayStatus {
  schedule: DailySchedule | null;
  checkin_count: number;
  streak: number;
}
```

- [ ] **Step 2: Add Tauri commands to `src-tauri/src/lib.rs`**

After the existing `get_recommendations_cmd` function, add:

```rust
// ---------------------------------------------------------------------------
// Tauri commands — daily schedule + checkins
// ---------------------------------------------------------------------------

#[derive(serde::Serialize, serde::Deserialize)]
pub struct TodayStatus {
    pub schedule: Option<db::schedule::DailySchedule>,
    pub checkin_count: i64,
    pub streak: i64,
}

#[tauri::command]
fn get_today_status(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let schedule = db::schedule::get_today(&conn).map_err(|e| e.to_string())?;
    let checkin_count = match &schedule {
        Some(s) => db::schedule::today_checkin_count(&conn, &s.shortcut_id)
            .map_err(|e| e.to_string())?,
        None => 0,
    };
    let streak = db::schedule::streak(&conn).map_err(|e| e.to_string())?;
    Ok(TodayStatus { schedule, checkin_count, streak })
}

#[tauri::command]
fn ensure_today_schedule(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<Option<db::schedule::DailySchedule>, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    if let Some(existing) = db::schedule::get_today(&conn).map_err(|e| e.to_string())? {
        return Ok(Some(existing));
    }
    // Collect active targets ordered by added_at for sequential strategy.
    let targets = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let ids: Vec<String> = targets.into_iter().map(|t| t.shortcut_id).collect();
    db::schedule::assign_sequential(&conn, &ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn record_checkin_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
    shortcut_id: String,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::schedule::record_checkin(&conn, &shortcut_id).map_err(|e| e.to_string())?;
    let checkin_count = db::schedule::today_checkin_count(&conn, &shortcut_id)
        .map_err(|e| e.to_string())?;
    let streak = db::schedule::streak(&conn).map_err(|e| e.to_string())?;
    let schedule = db::schedule::get_today(&conn).map_err(|e| e.to_string())?;
    // Notify the main window to refresh.
    let _ = app_handle.emit("checkin:recorded", ());
    Ok(TodayStatus { schedule, checkin_count, streak })
}
```

- [ ] **Step 3: Register new commands in the invoke handler**

In `src-tauri/src/lib.rs`, update the `invoke_handler` macro to include the new commands:

```rust
.invoke_handler(tauri::generate_handler![
    get_active_targets,
    add_target_cmd,
    archive_target_cmd,
    get_usage_cmd,
    list_shortcuts_cmd,
    get_recommendations_cmd,
    get_today_status,
    ensure_today_schedule,
    record_checkin_cmd,
])
```

- [ ] **Step 4: Compile check**

```
cd src-tauri && cargo build 2>&1 | head -40
```

Expected: compiles with no errors.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/lib.rs src/types.ts
git commit -m "feat(commands): add get_today_status, ensure_today_schedule, record_checkin_cmd"
```

---

## Task 3: Pill window — Tauri config + Vite entry + React shell

**Files:**
- Modify: `src-tauri/tauri.conf.json`
- Modify: `vite.config.ts`
- Create: `src/windows/pill/index.html`
- Create: `src/windows/pill/main.tsx`
- Create: `src/windows/pill/PillApp.tsx`
- Create: `src/windows/pill/PillApp.css`

- [ ] **Step 1: Add pill window to `src-tauri/tauri.conf.json`**

Replace the `"windows"` array:

```json
"windows": [
  {
    "label": "main",
    "title": "ShortcutSage",
    "width": 800,
    "height": 700
  },
  {
    "label": "pill",
    "title": "ShortcutSage",
    "decorations": false,
    "transparent": true,
    "alwaysOnTop": true,
    "skipTaskbar": true,
    "width": 300,
    "height": 50,
    "resizable": false,
    "url": "pill.html"
  }
]
```

- [ ] **Step 2: Check existing `vite.config.ts`**

Read the file to understand the current build configuration, then add a `pill` input.

Read: `vite.config.ts`

If the file uses `defineConfig` with a single `build.rollupOptions.input` pointing to `index.html`, update it to include both entry points:

```typescript
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        pill: "src/windows/pill/index.html",
      },
      output: {
        entryFileNames: "[name].js",
      },
    },
  },
}));
```

- [ ] **Step 3: Create `src/windows/pill/index.html`**

```html
<!DOCTYPE html>
<html lang="zh">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ShortcutSage</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 4: Create `src/windows/pill/main.tsx`**

```typescript
import React from "react";
import ReactDOM from "react-dom/client";
import { PillApp } from "./PillApp";
import "./PillApp.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <PillApp />
  </React.StrictMode>
);
```

- [ ] **Step 5: Create `src/windows/pill/PillApp.tsx`** (skeleton — full implementation in Task 4)

```typescript
import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { TodayStatus } from "../../types";

export function PillApp() {
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [checked, setChecked] = useState(false);

  async function load() {
    await invoke("ensure_today_schedule");
    const s = await invoke<TodayStatus>("get_today_status");
    setStatus(s);
  }

  useEffect(() => {
    load();
    const unlisten = listen("schedule:updated", () => load());
    return () => { unlisten.then(f => f()); };
  }, []);

  if (!status?.schedule) {
    return (
      <div className="pill pill--empty">
        <span className="pill__label">去 app 添加快捷键目标</span>
      </div>
    );
  }

  const shortcutId = status.schedule.shortcut_id;

  async function handleCheckin() {
    if (checked) return;
    await invoke("record_checkin_cmd", { shortcutId });
    setChecked(true);
    const s = await invoke<TodayStatus>("get_today_status");
    setStatus(s);
    setTimeout(() => setChecked(false), 2000);
  }

  return (
    <div className={`pill ${checked ? "pill--checked" : ""}`}>
      <span className="pill__key">{shortcutId}</span>
      <span className="pill__divider" />
      <button
        className="pill__btn"
        onClick={handleCheckin}
      >
        {checked ? "✓ 已打卡！" : "✓ 用了"}
      </button>
    </div>
  );
}
```

> Note: `shortcutId` here is the raw DB ID — Task 5 will wire in the human-readable key + name from the shortcut library.

- [ ] **Step 6: Create `src/windows/pill/PillApp.css`**

```css
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

html, body, #root {
  background: transparent;
  overflow: hidden;
  height: 100%;
  width: 100%;
}

.pill {
  display: inline-flex;
  align-items: center;
  height: 40px;
  border-radius: 20px;
  background: linear-gradient(135deg, #6366f1, #4f46e5);
  box-shadow: 0 4px 16px rgba(99, 102, 241, 0.5);
  padding: 0 16px;
  gap: 10px;
  color: white;
  white-space: nowrap;
  user-select: none;
  transition: background 0.3s;
}

.pill--checked {
  background: linear-gradient(135deg, #22c55e, #16a34a);
  box-shadow: 0 4px 16px rgba(34, 197, 94, 0.4);
}

.pill--empty {
  opacity: 0.7;
}

.pill__key {
  font-family: monospace;
  font-size: 13px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.18);
  border-radius: 6px;
  padding: 3px 8px;
  border-bottom: 2px solid rgba(255, 255, 255, 0.3);
}

.pill__name {
  font-size: 13px;
  font-weight: 500;
  opacity: 0.95;
}

.pill__label {
  font-size: 12px;
  opacity: 0.8;
}

.pill__divider {
  width: 1px;
  height: 18px;
  background: rgba(255, 255, 255, 0.3);
}

.pill__btn {
  background: rgba(255, 255, 255, 0.2);
  border: none;
  border-radius: 12px;
  color: white;
  font-size: 12px;
  font-weight: 600;
  padding: 4px 12px;
  cursor: pointer;
  transition: background 0.15s;
}

.pill__btn:hover {
  background: rgba(255, 255, 255, 0.3);
}
```

- [ ] **Step 7: Build check**

```
pnpm build 2>&1 | tail -20
```

Expected: build succeeds, outputs `dist/main.js` and `dist/pill.js` (or similar).

- [ ] **Step 8: Commit**

```bash
git add src-tauri/tauri.conf.json vite.config.ts src/windows/pill/
git commit -m "feat(pill): add pill window config, Vite entry, and React shell"
```

---

## Task 4: Pill window — display shortcut key+name from library

**Files:**
- Modify: `src/windows/pill/PillApp.tsx`
- Modify: `src-tauri/src/lib.rs` (create pill window in setup)

- [ ] **Step 1: Update `PillApp.tsx` to resolve shortcut display info**

Replace the full `PillApp.tsx` content:

```typescript
import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { TodayStatus, ShortcutInfo } from "../../types";

export function PillApp() {
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [shortcut, setShortcut] = useState<ShortcutInfo | null>(null);
  const [checked, setChecked] = useState(false);

  async function load() {
    await invoke("ensure_today_schedule");
    const s = await invoke<TodayStatus>("get_today_status");
    setStatus(s);

    if (s.schedule) {
      const all = await invoke<ShortcutInfo[]>("list_shortcuts_cmd");
      const found = all.find((sc) => sc.id === s.schedule!.shortcut_id) ?? null;
      setShortcut(found);
    } else {
      setShortcut(null);
    }
  }

  useEffect(() => {
    load();
    const unsub1 = listen("schedule:updated", () => load());
    const unsub2 = listen("checkin:recorded", async () => {
      const s = await invoke<TodayStatus>("get_today_status");
      setStatus(s);
    });
    return () => {
      unsub1.then((f) => f());
      unsub2.then((f) => f());
    };
  }, []);

  async function handleCheckin() {
    if (checked || !status?.schedule) return;
    await invoke("record_checkin_cmd", {
      shortcutId: status.schedule.shortcut_id,
    });
    setChecked(true);
    setTimeout(() => setChecked(false), 2000);
  }

  async function handleKeyAreaClick() {
    await invoke("show_main_window");
  }

  if (!status?.schedule || !shortcut) {
    return (
      <div className="pill pill--empty" data-tauri-drag-region>
        <span className="pill__label">去 app 添加目标</span>
      </div>
    );
  }

  const displayKey = shortcut.keys[0] ?? status.schedule.shortcut_id;
  const displayName = shortcut.action_zh ?? shortcut.action;

  return (
    <div
      className={`pill ${checked ? "pill--checked" : ""}`}
      data-tauri-drag-region
    >
      <span className="pill__key-area" onClick={handleKeyAreaClick}>
        <span className="pill__key">{displayKey}</span>
        <span className="pill__name">{displayName}</span>
      </span>
      <span className="pill__divider" />
      <button className="pill__btn" onClick={handleCheckin}>
        {checked ? "✓ 已打卡！" : "✓ 用了"}
      </button>
    </div>
  );
}
```

- [ ] **Step 2: Add `.pill__key-area` style to `PillApp.css`**

Append:

```css
.pill__key-area {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
```

- [ ] **Step 3: Add `show_main_window` command to `src-tauri/src/lib.rs`**

After the existing commands, add:

```rust
#[tauri::command]
fn show_main_window(app_handle: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app_handle.get_webview_window("main") {
        win.show().map_err(|e| e.to_string())?;
        win.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}
```

Add `show_main_window` to the `invoke_handler` macro.

- [ ] **Step 4: Create pill window in setup in `src-tauri/src/lib.rs`**

Inside the `.setup(|app| { ... })` closure, after `app.manage(conn.clone());`, add:

```rust
// Create the pill window. It is defined in tauri.conf.json (label: "pill")
// so Tauri already creates it — no manual creation needed. But we need to
// position it in the top-right corner of the primary monitor.
if let Some(pill) = app.get_webview_window("pill") {
    if let Ok(Some(monitor)) = pill.primary_monitor() {
        let size = monitor.size();
        let scale = monitor.scale_factor();
        let win_w = 300_f64;
        let win_h = 50_f64;
        let x = (size.width as f64 / scale) - win_w - 20.0;
        let y = 40.0;
        let _ = pill.set_position(tauri::PhysicalPosition::new(
            (x * scale) as i32,
            (y * scale) as i32,
        ));
    }
}
```

- [ ] **Step 5: Compile check**

```
cd src-tauri && cargo build 2>&1 | head -40
```

Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/windows/pill/PillApp.tsx src/windows/pill/PillApp.css src-tauri/src/lib.rs
git commit -m "feat(pill): wire shortcut key+name display, show main window on click"
```

---

## Task 5: App window — "今日" home page (Today.tsx)

**Files:**
- Create: `src/pages/Today.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: Create `src/pages/Today.tsx`**

```typescript
import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { TodayStatus, ShortcutInfo } from "../types";
import type { Tab } from "../App";

interface Props {
  onChange: (tab: Tab) => void;
}

export function Today({ onChange }: Props) {
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [shortcut, setShortcut] = useState<ShortcutInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    await invoke("ensure_today_schedule");
    const s = await invoke<TodayStatus>("get_today_status");
    setStatus(s);

    if (s.schedule) {
      const all = await invoke<ShortcutInfo[]>("list_shortcuts_cmd");
      setShortcut(all.find((sc) => sc.id === s.schedule!.shortcut_id) ?? null);
    } else {
      setShortcut(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const unsub = listen("checkin:recorded", () => load());
    return () => { unsub.then((f) => f()); };
  }, [load]);

  async function handleCheckin() {
    if (!status?.schedule) return;
    const updated = await invoke<TodayStatus>("record_checkin_cmd", {
      shortcutId: status.schedule.shortcut_id,
    });
    setStatus(updated);
    setToast("✓ 已打卡！");
    setTimeout(() => setToast(null), 2000);
  }

  if (loading) return <div className="page dim">加载中…</div>;

  // Empty state: no shortcuts added yet
  if (!status?.schedule) {
    return (
      <div className="page">
        <h2>今日练习</h2>
        <div className="card" style={{ textAlign: "center", padding: 32 }}>
          <p className="dim" style={{ marginBottom: 12 }}>
            还没有学习目标，先去快捷键库挑一个
          </p>
          <button className="btn" onClick={() => onChange("library")}>
            去快捷键库
          </button>
        </div>
      </div>
    );
  }

  const displayKey = shortcut?.keys[0] ?? status.schedule.shortcut_id;
  const displayName = shortcut?.action_zh ?? shortcut?.action ?? "";
  const displayApp = shortcut?.category ?? "";

  return (
    <div className="page">
      <h2>今日练习</h2>

      <div className="card today-card">
        <div className="today-key-display">
          <kbd className="kbd kbd--lg">{displayKey}</kbd>
        </div>
        <div className="today-name">{displayName}</div>
        {displayApp && <div className="today-app dim">{displayApp}</div>}
      </div>

      <div className="today-stats">
        {status.streak > 0 && (
          <span className="today-streak">🔥 连续 {status.streak} 天</span>
        )}
        <span className="dim today-count">
          今日已打卡 {status.checkin_count} 次
        </span>
      </div>

      <div className="today-actions">
        <button className="btn btn--primary" onClick={handleCheckin}>
          ✓ 用了
        </button>
        <button className="btn" onClick={() => onChange("library")}>
          更换今日目标
        </button>
        <button className="btn" onClick={() => onChange("history")}>
          查看历史
        </button>
      </div>

      {toast && (
        <div className="toast">{toast}</div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Add Today-specific CSS to `src/styles.css`**

Append to `src/styles.css`:

```css
/* Today page */
.today-card {
  text-align: center;
  padding: 28px 24px;
}

.today-key-display {
  margin-bottom: 12px;
}

.kbd--lg {
  font-size: 22px;
  padding: 8px 18px;
  border-radius: 8px;
  border-bottom-width: 4px;
}

.today-name {
  font-size: 20px;
  font-weight: 700;
  color: var(--text);
}

.today-app {
  font-size: 13px;
  margin-top: 4px;
}

.today-stats {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 16px 0;
}

.today-streak {
  font-size: 18px;
  font-weight: 700;
  color: #f59e0b;
}

.today-count {
  font-size: 13px;
}

.today-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.btn--primary {
  background: #6366f1;
  color: white;
  border-color: #4f46e5;
}

.btn--primary:hover {
  background: #4f46e5;
}

.toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  background: #1f2133;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  padding: 10px 20px;
  color: #f1f5f9;
  z-index: 1000;
  pointer-events: none;
}
```

- [ ] **Step 3: Update `src/App.tsx` to use `Today` instead of `Dashboard`**

Replace the full `App.tsx`:

```typescript
import { useState } from "react";
import { NavBar } from "./components/NavBar";
import { Today } from "./pages/Today";
import { Library } from "./pages/Library";
import { History } from "./pages/History";
import { Settings } from "./pages/Settings";

export type Tab = "today" | "library" | "history" | "settings";

function App() {
  const [tab, setTab] = useState<Tab>("today");

  const renderPage = () => {
    switch (tab) {
      case "today": return <Today onChange={setTab} />;
      case "library": return <Library />;
      case "history": return <History />;
      case "settings": return <Settings />;
      default: return null;
    }
  };

  return (
    <div className="app">
      <NavBar active={tab} onChange={(t) => setTab(t as Tab)} />
      {renderPage()}
    </div>
  );
}

export default App;
```

- [ ] **Step 4: Update NavBar to show "今日" tab**

Read `src/components/NavBar.tsx`. Find the tab label for "dashboard" and change it to show "今日" with value `"today"`. If the NavBar renders tabs as an array or object, update:
- Old: `{ label: "Dashboard" | "本周" | similar, value: "dashboard" }`
- New: `{ label: "今日", value: "today" }`

- [ ] **Step 5: TypeScript build check**

```
pnpm tsc --noEmit 2>&1 | head -30
```

Expected: no type errors.

- [ ] **Step 6: Commit**

```bash
git add src/pages/Today.tsx src/App.tsx src/styles.css src/components/NavBar.tsx
git commit -m "feat(app): replace Dashboard with Today page, add streak and checkin count display"
```

---

## Task 6: Integration smoke test and final wiring

**Files:**
- Modify: `src-tauri/src/lib.rs` (emit `schedule:updated` when targets change)

- [ ] **Step 1: Emit `schedule:updated` when targets change**

In `lib.rs`, update `add_target_cmd` to emit an event after adding a target (so the pill refreshes when user adds a shortcut):

```rust
#[tauri::command]
fn add_target_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
    shortcut_id: String,
    app: String,
    platform: String,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::targets::add_target(&conn, &shortcut_id, &app, &platform)
        .map_err(|e| e.to_string())?;
    let _ = app_handle.emit("schedule:updated", ());
    Ok(())
}
```

Update the call site in the existing frontend (`useTargets` hook) — it already calls `add_target_cmd` with `(shortcut_id, app, platform)`, which now has an extra `app_handle` parameter on the Rust side (Tauri injects this automatically, no frontend change needed).

- [ ] **Step 2: Compile + full test run**

```
cd src-tauri && cargo test -- --nocapture 2>&1 | tail -20
```

Expected: all tests pass.

```
pnpm build 2>&1 | tail -10
```

Expected: build succeeds.

- [ ] **Step 3: Dev run (manual smoke test)**

```
pnpm tauri dev
```

Manual verification checklist:
- [ ] App window opens with "今日" tab as default
- [ ] Pill window appears in top-right corner, always on top
- [ ] Pill shows today's shortcut key + action name
- [ ] Clicking "✓ 用了" in pill → 2s green flash → reverts
- [ ] Clicking key area in pill → main window gains focus
- [ ] "今日" tab in app shows same shortcut, streak counter, checkin count
- [ ] After adding a new shortcut in Library, pill refreshes

- [ ] **Step 4: Commit**

```bash
git add src-tauri/src/lib.rs
git commit -m "feat(events): emit schedule:updated on target add to refresh pill"
```

---

## Self-Review Checklist

**Spec coverage:**
- [x] Pill window (always-on-top, transparent) — Task 3
- [x] Key badge + name + checkin button in pill — Task 4
- [x] Green flash 2s feedback on checkin — Task 4 (CSS transition + state)
- [x] Click key area → open app window — Task 4 (`show_main_window`)
- [x] daily_schedule + checkins DB tables — Task 1
- [x] Sequential strategy — Task 1 (`assign_sequential`)
- [x] Streak calculation — Task 1 (`streak()`)
- [x] App home redesigned as "今日" view — Task 5
- [x] Empty state with Library CTA — Task 5
- [x] `checkin:recorded` + `schedule:updated` events — Tasks 2 and 6
- [ ] Right-click context menu on pill — **out of scope for Phase 1**, noted in spec as interaction option

**Placeholder scan:** No TBDs. All code blocks complete.

**Type consistency:**
- `TodayStatus` struct matches in both Rust (`lib.rs`) and TypeScript (`types.ts`)
- `DailySchedule` field names match between `schedule.rs` and `types.ts`
- `record_checkin_cmd` takes `shortcut_id: String` in Rust and `{ shortcutId }` in TS (Tauri converts camelCase ↔ snake_case automatically)
