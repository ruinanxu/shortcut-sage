# ShortcutSage Phase 1: Scaffold + Hook Engine + Data Layer

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bootstrap the Tauri project, implement the global keyboard hook engine, and set up the SQLite data layer — resulting in a working background process that detects target shortcuts and records hits to a local database.

**Architecture:** Tauri app with a Rust backend handling all system-level concerns (hook, storage, recommendation logic) exposed to the React frontend via Tauri commands. The hook engine runs on a dedicated thread and communicates with the main thread via channels.

**Tech Stack:** Rust, Tauri v2, rdev, rusqlite, React + TypeScript (scaffold only in Phase 1)

---

## File Structure

```
shortcut-sage/
├── src-tauri/
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── src/
│       ├── main.rs                  # Tauri app entry, command registration
│       ├── hook/
│       │   ├── mod.rs               # Hook engine: start/stop, event loop
│       │   └── matcher.rs           # Match key events against active targets
│       ├── db/
│       │   ├── mod.rs               # SQLite connection, migrations
│       │   ├── targets.rs           # CRUD for shortcut_targets table
│       │   └── usage.rs             # CRUD for usage_records table
│       └── shortcuts/
│           ├── mod.rs               # Load JSON shortcut libraries
│           └── schema.rs            # Rust structs for shortcut JSON format
├── shortcut-data/
│   ├── vscode-windows.json
│   └── windows-system.json
├── src/                             # React frontend (scaffold only)
│   ├── main.tsx
│   └── App.tsx
└── docs/
    └── superpowers/
        ├── specs/
        └── plans/
```

---

### Task 1: Bootstrap Tauri Project

**Files:**
- Create: `src-tauri/Cargo.toml`
- Create: `src-tauri/src/main.rs`
- Create: `src-tauri/tauri.conf.json`
- Create: `src/main.tsx`
- Create: `src/App.tsx`
- Create: `package.json`

- [ ] **Step 1: Install prerequisites**

Ensure the following are installed:
```bash
# Install Rust (if not already)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Install Tauri CLI
cargo install tauri-cli --version "^2.0"

# Install Node.js 18+ and pnpm
npm install -g pnpm
```

- [ ] **Step 2: Scaffold Tauri + React project**

```bash
cd /c/Users/ruinanxu/Documents/github-projects
pnpm create tauri-app shortcut-sage --template react-ts
cd shortcut-sage
pnpm install
```

- [ ] **Step 3: Verify scaffold runs**

```bash
pnpm tauri dev
```
Expected: A window opens with the default Tauri + React template. Close the window.

- [ ] **Step 4: Commit scaffold**

```bash
git init
git add .
git commit -m "chore: scaffold Tauri + React project"
```

---

### Task 2: Add Dependencies

**Files:**
- Modify: `src-tauri/Cargo.toml`

- [ ] **Step 1: Add Rust dependencies**

Edit `src-tauri/Cargo.toml` — replace the `[dependencies]` section with:

```toml
[dependencies]
tauri = { version = "2", features = [] }
tauri-build = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
rdev = "0.5"
rusqlite = { version = "0.31", features = ["bundled"] }
dirs = "5"
chrono = { version = "0.4", features = ["serde"] }
tokio = { version = "1", features = ["full"] }
```

- [ ] **Step 2: Verify dependencies compile**

```bash
cd src-tauri
cargo check
```
Expected: `Finished` with no errors. Warnings are acceptable.

- [ ] **Step 3: Commit**

```bash
git add src-tauri/Cargo.toml
git commit -m "chore: add rdev, rusqlite, chrono dependencies"
```

---

### Task 3: Shortcut JSON Schema

**Files:**
- Create: `src-tauri/src/shortcuts/schema.rs`
- Create: `src-tauri/src/shortcuts/mod.rs`
- Create: `shortcut-data/vscode-windows.json`
- Create: `shortcut-data/windows-system.json`

- [ ] **Step 1: Write failing test for JSON loading**

Create `src-tauri/src/shortcuts/mod.rs`:

```rust
use std::path::Path;
use crate::shortcuts::schema::ShortcutLibrary;

pub fn load_library(path: &Path) -> Result<ShortcutLibrary, String> {
    let content = std::fs::read_to_string(path)
        .map_err(|e| format!("Failed to read {}: {}", path.display(), e))?;
    serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse {}: {}", path.display(), e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn test_load_vscode_library() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent().unwrap()
            .join("shortcut-data/vscode-windows.json");
        let lib = load_library(&path).expect("Should load vscode library");
        assert_eq!(lib.app, "vscode");
        assert_eq!(lib.platform, "windows");
        assert!(!lib.shortcuts.is_empty());
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd src-tauri
cargo test test_load_vscode_library -- --nocapture
```
Expected: FAIL — `shortcuts/schema.rs` not yet defined.

- [ ] **Step 3: Create schema structs**

Create `src-tauri/src/shortcuts/schema.rs`:

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ShortcutLibrary {
    pub app: String,
    pub platform: String,
    pub version: String,
    pub shortcuts: Vec<Shortcut>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Shortcut {
    pub id: String,
    pub action: String,
    pub action_zh: Option<String>,
    pub keys: Vec<String>,
    pub category: String,
    pub difficulty: u8,
    pub mouse_equivalent: Option<MouseEquivalent>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MouseEquivalent {
    pub description: String,
    pub detectable: bool,
}
```

- [ ] **Step 4: Create sample shortcut data files**

Create `shortcut-data/vscode-windows.json`:

```json
{
  "app": "vscode",
  "platform": "windows",
  "version": "1.0.0",
  "shortcuts": [
    {
      "id": "vscode-command-palette",
      "action": "Open Command Palette",
      "action_zh": "打开命令面板",
      "keys": ["Ctrl", "Shift", "P"],
      "category": "navigation",
      "difficulty": 1,
      "mouse_equivalent": {
        "description": "View > Command Palette",
        "detectable": false
      }
    },
    {
      "id": "vscode-quick-open",
      "action": "Quick Open File",
      "action_zh": "快速打开文件",
      "keys": ["Ctrl", "P"],
      "category": "navigation",
      "difficulty": 1,
      "mouse_equivalent": {
        "description": "File > Open Recent",
        "detectable": false
      }
    },
    {
      "id": "vscode-toggle-terminal",
      "action": "Toggle Terminal",
      "action_zh": "切换终端",
      "keys": ["Ctrl", "`"],
      "category": "navigation",
      "difficulty": 1,
      "mouse_equivalent": {
        "description": "View > Terminal",
        "detectable": false
      }
    }
  ]
}
```

Create `shortcut-data/windows-system.json`:

```json
{
  "app": "windows-system",
  "platform": "windows",
  "version": "1.0.0",
  "shortcuts": [
    {
      "id": "win-virtual-desktop-new",
      "action": "New Virtual Desktop",
      "action_zh": "新建虚拟桌面",
      "keys": ["Ctrl", "Win", "D"],
      "category": "desktop",
      "difficulty": 2,
      "mouse_equivalent": null
    },
    {
      "id": "win-switch-window",
      "action": "Switch Window",
      "action_zh": "切换窗口",
      "keys": ["Alt", "Tab"],
      "category": "desktop",
      "difficulty": 1,
      "mouse_equivalent": {
        "description": "Click taskbar icon",
        "detectable": false
      }
    }
  ]
}
```

- [ ] **Step 5: Wire up schema module in main.rs**

Edit `src-tauri/src/main.rs` to declare the module:

```rust
mod shortcuts;

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

- [ ] **Step 6: Run test to verify it passes**

```bash
cd src-tauri
cargo test test_load_vscode_library -- --nocapture
```
Expected: PASS — `test_load_vscode_library ok`

- [ ] **Step 7: Commit**

```bash
git add src-tauri/src/shortcuts/ shortcut-data/
git commit -m "feat: shortcut JSON schema and sample data files"
```

---

### Task 4: SQLite Data Layer

**Files:**
- Create: `src-tauri/src/db/mod.rs`
- Create: `src-tauri/src/db/targets.rs`
- Create: `src-tauri/src/db/usage.rs`

- [ ] **Step 1: Write failing tests for DB initialization**

Create `src-tauri/src/db/mod.rs`:

```rust
use rusqlite::{Connection, Result};
use dirs::data_dir;
use std::path::PathBuf;

pub mod targets;
pub mod usage;

pub fn db_path() -> PathBuf {
    data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("shortcut-sage")
        .join("data.db")
}

pub fn open() -> Result<Connection> {
    let path = db_path();
    std::fs::create_dir_all(path.parent().unwrap()).ok();
    let conn = Connection::open(&path)?;
    migrate(&conn)?;
    Ok(conn)
}

fn migrate(conn: &Connection) -> Result<()> {
    conn.execute_batch("
        CREATE TABLE IF NOT EXISTS shortcut_targets (
            id TEXT PRIMARY KEY,
            shortcut_id TEXT NOT NULL,
            app TEXT NOT NULL,
            platform TEXT NOT NULL,
            added_at TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active'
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
    ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn test_migrate_creates_tables() {
        let conn = test_conn();
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('shortcut_targets','usage_records','settings')",
            [],
            |row| row.get(0),
        ).unwrap();
        assert_eq!(count, 3);
    }
}
```

- [ ] **Step 2: Run test to verify it passes**

```bash
cd src-tauri
cargo test test_migrate_creates_tables -- --nocapture
```
Expected: PASS

- [ ] **Step 3: Write failing tests for targets CRUD**

Create `src-tauri/src/db/targets.rs`:

```rust
use rusqlite::{Connection, Result};
use chrono::Utc;

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct ShortcutTarget {
    pub id: String,
    pub shortcut_id: String,
    pub app: String,
    pub platform: String,
    pub added_at: String,
    pub status: String,
}

pub fn add_target(conn: &Connection, shortcut_id: &str, app: &str, platform: &str) -> Result<()> {
    let id = format!("{}-{}", shortcut_id, Utc::now().timestamp());
    conn.execute(
        "INSERT OR IGNORE INTO shortcut_targets (id, shortcut_id, app, platform, added_at, status)
         VALUES (?1, ?2, ?3, ?4, ?5, 'active')",
        rusqlite::params![id, shortcut_id, app, platform, Utc::now().to_rfc3339()],
    )?;
    Ok(())
}

pub fn get_active_targets(conn: &Connection) -> Result<Vec<ShortcutTarget>> {
    let mut stmt = conn.prepare(
        "SELECT id, shortcut_id, app, platform, added_at, status
         FROM shortcut_targets WHERE status = 'active'"
    )?;
    let targets = stmt.query_map([], |row| {
        Ok(ShortcutTarget {
            id: row.get(0)?,
            shortcut_id: row.get(1)?,
            app: row.get(2)?,
            platform: row.get(3)?,
            added_at: row.get(4)?,
            status: row.get(5)?,
        })
    })?.collect::<Result<Vec<_>>>()?;
    Ok(targets)
}

pub fn archive_target(conn: &Connection, shortcut_id: &str) -> Result<()> {
    conn.execute(
        "UPDATE shortcut_targets SET status = 'mastered' WHERE shortcut_id = ?1",
        rusqlite::params![shortcut_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use crate::db::migrate;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn test_add_and_get_targets() {
        let conn = test_conn();
        add_target(&conn, "vscode-command-palette", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].shortcut_id, "vscode-command-palette");
    }

    #[test]
    fn test_archive_target() {
        let conn = test_conn();
        add_target(&conn, "vscode-quick-open", "vscode", "windows").unwrap();
        archive_target(&conn, "vscode-quick-open").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 0);
    }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd src-tauri
cargo test db::targets -- --nocapture
```
Expected: Both tests PASS

- [ ] **Step 5: Write failing tests for usage records**

Create `src-tauri/src/db/usage.rs`:

```rust
use rusqlite::{Connection, Result};
use chrono::Utc;

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct UsageRecord {
    pub shortcut_id: String,
    pub date: String,
    pub hits: i64,
    pub misses: i64,
}

pub fn record_hit(conn: &Connection, shortcut_id: &str) -> Result<()> {
    let date = Utc::now().format("%Y-%m-%d").to_string();
    conn.execute(
        "INSERT INTO usage_records (shortcut_id, date, hits, misses)
         VALUES (?1, ?2, 1, 0)
         ON CONFLICT(shortcut_id, date) DO UPDATE SET hits = hits + 1",
        rusqlite::params![shortcut_id, date],
    )?;
    Ok(())
}

pub fn get_usage(conn: &Connection, shortcut_id: &str, days: u32) -> Result<Vec<UsageRecord>> {
    let since = (Utc::now() - chrono::Duration::days(days as i64))
        .format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare(
        "SELECT shortcut_id, date, hits, misses FROM usage_records
         WHERE shortcut_id = ?1 AND date >= ?2 ORDER BY date DESC"
    )?;
    let records = stmt.query_map(rusqlite::params![shortcut_id, since], |row| {
        Ok(UsageRecord {
            shortcut_id: row.get(0)?,
            date: row.get(1)?,
            hits: row.get(2)?,
            misses: row.get(3)?,
        })
    })?.collect::<Result<Vec<_>>>()?;
    Ok(records)
}

pub fn usage_rate(conn: &Connection, shortcut_id: &str, days: u32) -> Result<f64> {
    let records = get_usage(conn, shortcut_id, days)?;
    let total_hits: i64 = records.iter().map(|r| r.hits).sum();
    let total_misses: i64 = records.iter().map(|r| r.misses).sum();
    let total = total_hits + total_misses;
    if total == 0 { return Ok(0.0); }
    Ok(total_hits as f64 / total as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use crate::db::migrate;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn test_record_hit_accumulates() {
        let conn = test_conn();
        record_hit(&conn, "vscode-command-palette").unwrap();
        record_hit(&conn, "vscode-command-palette").unwrap();
        let records = get_usage(&conn, "vscode-command-palette", 7).unwrap();
        assert_eq!(records[0].hits, 2);
    }

    #[test]
    fn test_usage_rate_zero_when_no_data() {
        let conn = test_conn();
        let rate = usage_rate(&conn, "nonexistent", 7).unwrap();
        assert_eq!(rate, 0.0);
    }

    #[test]
    fn test_usage_rate_calculation() {
        let conn = test_conn();
        record_hit(&conn, "vscode-quick-open").unwrap();
        record_hit(&conn, "vscode-quick-open").unwrap();
        // Manually insert a miss for same date
        let date = Utc::now().format("%Y-%m-%d").to_string();
        conn.execute(
            "UPDATE usage_records SET misses = 2 WHERE shortcut_id = 'vscode-quick-open' AND date = ?1",
            rusqlite::params![date],
        ).unwrap();
        let rate = usage_rate(&conn, "vscode-quick-open", 7).unwrap();
        assert!((rate - 0.5).abs() < 0.001);
    }
}
```

- [ ] **Step 6: Run tests to verify they pass**

```bash
cd src-tauri
cargo test db::usage -- --nocapture
```
Expected: All 3 tests PASS

- [ ] **Step 7: Declare db module in main.rs**

Edit `src-tauri/src/main.rs`:

```rust
mod shortcuts;
mod db;

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

- [ ] **Step 8: Commit**

```bash
git add src-tauri/src/db/
git commit -m "feat: SQLite data layer with targets and usage records"
```

---

### Task 5: Hook Engine

**Files:**
- Create: `src-tauri/src/hook/mod.rs`
- Create: `src-tauri/src/hook/matcher.rs`

- [ ] **Step 1: Write failing tests for key matcher**

Create `src-tauri/src/hook/matcher.rs`:

```rust
use rdev::Key;

/// Normalized key name — maps rdev Key variants to our JSON key strings
pub fn key_to_str(key: &Key) -> Option<&'static str> {
    match key {
        Key::ControlLeft | Key::ControlRight => Some("Ctrl"),
        Key::ShiftLeft | Key::ShiftRight => Some("Shift"),
        Key::Alt | Key::AltGr => Some("Alt"),
        Key::MetaLeft | Key::MetaRight => Some("Win"),
        Key::KeyA => Some("A"), Key::KeyB => Some("B"),
        Key::KeyC => Some("C"), Key::KeyD => Some("D"),
        Key::KeyE => Some("E"), Key::KeyF => Some("F"),
        Key::KeyG => Some("G"), Key::KeyH => Some("H"),
        Key::KeyI => Some("I"), Key::KeyJ => Some("J"),
        Key::KeyK => Some("K"), Key::KeyL => Some("L"),
        Key::KeyM => Some("M"), Key::KeyN => Some("N"),
        Key::KeyO => Some("O"), Key::KeyP => Some("P"),
        Key::KeyQ => Some("Q"), Key::KeyR => Some("R"),
        Key::KeyS => Some("S"), Key::KeyT => Some("T"),
        Key::KeyU => Some("U"), Key::KeyV => Some("V"),
        Key::KeyW => Some("W"), Key::KeyX => Some("X"),
        Key::KeyY => Some("Y"), Key::KeyZ => Some("Z"),
        Key::BackQuote => Some("`"),
        Key::Space => Some("Space"),
        Key::Return => Some("Enter"),
        Key::Escape => Some("Escape"),
        Key::Tab => Some("Tab"),
        Key::F1 => Some("F1"), Key::F2 => Some("F2"),
        Key::F3 => Some("F3"), Key::F4 => Some("F4"),
        Key::F5 => Some("F5"), Key::F6 => Some("F6"),
        Key::F7 => Some("F7"), Key::F8 => Some("F8"),
        Key::F9 => Some("F9"), Key::F10 => Some("F10"),
        Key::F11 => Some("F11"), Key::F12 => Some("F12"),
        _ => None,
    }
}

/// Returns the shortcut_id if the current held keys match a target's key combo
pub fn match_shortcut(
    held_keys: &std::collections::HashSet<String>,
    target_keys: &[String],
) -> bool {
    let target_set: std::collections::HashSet<&str> =
        target_keys.iter().map(|s| s.as_str()).collect();
    let held_set: std::collections::HashSet<&str> =
        held_keys.iter().map(|s| s.as_str()).collect();
    target_set == held_set
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn test_match_ctrl_shift_p() {
        let held: HashSet<String> = ["Ctrl", "Shift", "P"]
            .iter().map(|s| s.to_string()).collect();
        assert!(match_shortcut(&held, &["Ctrl".into(), "Shift".into(), "P".into()]));
    }

    #[test]
    fn test_no_match_missing_key() {
        let held: HashSet<String> = ["Ctrl", "P"]
            .iter().map(|s| s.to_string()).collect();
        assert!(!match_shortcut(&held, &["Ctrl".into(), "Shift".into(), "P".into()]));
    }

    #[test]
    fn test_no_match_extra_key() {
        let held: HashSet<String> = ["Ctrl", "Shift", "P", "Alt"]
            .iter().map(|s| s.to_string()).collect();
        assert!(!match_shortcut(&held, &["Ctrl".into(), "Shift".into(), "P".into()]));
    }
}
```

- [ ] **Step 2: Run tests to verify they pass**

```bash
cd src-tauri
cargo test hook::matcher -- --nocapture
```
Expected: All 3 tests PASS

- [ ] **Step 3: Create hook engine**

Create `src-tauri/src/hook/mod.rs`:

```rust
pub mod matcher;

use rdev::{listen, Event, EventType, Key};
use std::collections::HashSet;
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct ActiveTarget {
    pub shortcut_id: String,
    pub keys: Vec<String>,
}

pub type HitCallback = Arc<dyn Fn(String) + Send + Sync>;

/// Starts the global keyboard hook on a background thread.
/// Calls `on_hit` with the shortcut_id whenever a target combo is detected.
pub fn start(targets: Arc<Mutex<Vec<ActiveTarget>>>, on_hit: HitCallback) {
    std::thread::spawn(move || {
        let held_keys: Arc<Mutex<HashSet<String>>> = Arc::new(Mutex::new(HashSet::new()));

        let held_clone = held_keys.clone();
        let targets_clone = targets.clone();
        let cb_clone = on_hit.clone();

        listen(move |event: Event| {
            match event.event_type {
                EventType::KeyPress(key) => {
                    if let Some(k) = matcher::key_to_str(&key) {
                        let mut held = held_clone.lock().unwrap();
                        held.insert(k.to_string());

                        let targets = targets_clone.lock().unwrap();
                        for target in targets.iter() {
                            if matcher::match_shortcut(&held, &target.keys) {
                                cb_clone(target.shortcut_id.clone());
                            }
                        }
                    }
                }
                EventType::KeyRelease(key) => {
                    if let Some(k) = matcher::key_to_str(&key) {
                        held_clone.lock().unwrap().remove(k);
                    }
                }
                _ => {}
            }
        }).ok();
    });
}
```

- [ ] **Step 4: Declare hook module in main.rs**

Edit `src-tauri/src/main.rs`:

```rust
mod shortcuts;
mod db;
mod hook;

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

- [ ] **Step 5: Verify it compiles**

```bash
cd src-tauri
cargo check
```
Expected: `Finished` with no errors.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/hook/
git commit -m "feat: global keyboard hook engine with shortcut matcher"
```

---

### Task 6: Wire Hook + DB into Tauri Commands

**Files:**
- Modify: `src-tauri/src/main.rs`

- [ ] **Step 1: Write the wired-up main.rs**

Replace the entire `src-tauri/src/main.rs`:

```rust
mod shortcuts;
mod db;
mod hook;

use hook::ActiveTarget;
use std::sync::{Arc, Mutex};
use tauri::Manager;

#[tauri::command]
fn get_active_targets() -> Vec<db::targets::ShortcutTarget> {
    let conn = db::open().expect("DB open failed");
    db::targets::get_active_targets(&conn).unwrap_or_default()
}

#[tauri::command]
fn add_target(shortcut_id: String, app: String, platform: String) {
    let conn = db::open().expect("DB open failed");
    db::targets::add_target(&conn, &shortcut_id, &app, &platform).ok();
}

#[tauri::command]
fn get_usage(shortcut_id: String, days: u32) -> Vec<db::usage::UsageRecord> {
    let conn = db::open().expect("DB open failed");
    db::usage::get_usage(&conn, &shortcut_id, days).unwrap_or_default()
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let targets = Arc::new(Mutex::new(Vec::<ActiveTarget>::new()));
            let targets_for_hook = targets.clone();

            // Load active targets from DB into hook engine
            if let Ok(conn) = db::open() {
                if let Ok(db_targets) = db::targets::get_active_targets(&conn) {
                    // Load shortcut keys from JSON libraries
                    let data_dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                        .parent().unwrap()
                        .join("shortcut-data");

                    let mut active = targets.lock().unwrap();
                    for target in &db_targets {
                        let json_path = data_dir.join(
                            format!("{}-{}.json", target.app, target.platform)
                        );
                        if let Ok(lib) = shortcuts::load_library(&json_path) {
                            if let Some(sc) = lib.shortcuts.iter().find(|s| s.id == target.shortcut_id) {
                                active.push(ActiveTarget {
                                    shortcut_id: sc.id.clone(),
                                    keys: sc.keys.clone(),
                                });
                            }
                        }
                    }
                }
            }

            let on_hit: hook::HitCallback = Arc::new(move |shortcut_id: String| {
                if let Ok(conn) = db::open() {
                    db::usage::record_hit(&conn, &shortcut_id).ok();
                }
            });

            hook::start(targets_for_hook, on_hit);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_active_targets,
            add_target,
            get_usage,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

- [ ] **Step 2: Verify it compiles**

```bash
cd src-tauri
cargo check
```
Expected: `Finished` with no errors.

- [ ] **Step 3: Run all tests**

```bash
cd src-tauri
cargo test -- --nocapture
```
Expected: All tests pass (matcher, db::targets, db::usage, shortcuts).

- [ ] **Step 4: Smoke test the running app**

```bash
pnpm tauri dev
```
Expected: App window opens. In the browser console (DevTools → F12), run:
```js
const { invoke } = window.__TAURI__.core;
await invoke('add_target', { shortcutId: 'vscode-command-palette', app: 'vscode', platform: 'windows' });
await invoke('get_active_targets');
// Should return array with one target
```

Press `Ctrl+Shift+P` — the hit should be recorded. Verify with:
```js
await invoke('get_usage', { shortcutId: 'vscode-command-palette', days: 7 });
// Should show hits: 1
```

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/main.rs
git commit -m "feat: wire hook engine and DB into Tauri commands"
```

---

## Phase 1 Complete

At this point you have:
- ✅ Tauri project scaffolded and running
- ✅ Shortcut JSON schema with sample data
- ✅ SQLite data layer (targets + usage records)
- ✅ Global keyboard hook engine
- ✅ Three Tauri commands: `add_target`, `get_active_targets`, `get_usage`
- ✅ All units tested

**Next:** Phase 2 — React UI, recommendation system, notification system.
