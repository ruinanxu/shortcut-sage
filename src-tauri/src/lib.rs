pub mod db;
pub mod hook;
pub mod shortcuts;
pub mod recommendation;
pub mod notification;

use std::sync::{Arc, Mutex};
use rusqlite::Connection;
use tauri::{Emitter, Manager};
use chrono::Timelike;

use db::targets::ShortcutTarget;
use db::usage::UsageRecord;

// ---------------------------------------------------------------------------
// Tauri commands — shortcuts
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_active_targets(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<Vec<ShortcutTarget>, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::targets::get_active_targets(&conn).map_err(|e| e.to_string())
}

const MAX_TARGETS: usize = 3;

#[tauri::command]
fn add_target_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
    shortcut_id: String,
    app: String,
    platform: String,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;

    // Enforce max active targets
    let active = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let already_active = active.iter().any(|t| t.shortcut_id == shortcut_id);
    if !already_active && active.len() >= MAX_TARGETS {
        return Err(format!("Maximum {MAX_TARGETS} active targets allowed"));
    }

    db::targets::add_target(&conn, &shortcut_id, &app, &platform)
        .map_err(|e| e.to_string())?;

    // Add a slot for the new target in today's schedule if there's room
    let strategy = db::schedule::get_strategy(&conn).map_err(|e| e.to_string())?;
    let existing_slots = db::schedule::get_today_slots(&conn).map_err(|e| e.to_string())?;
    let scheduled_ids: Vec<String> = existing_slots.iter().map(|s| s.shortcut_id.clone()).collect();

    // If the new shortcut isn't already scheduled and there's room, add a slot.
    // Find the first free slot index in [0, MAX_SLOTS) — using existing_slots.len()
    // as the index breaks when archive left a hole (PK collision on (date, slot)).
    if !scheduled_ids.contains(&shortcut_id) && existing_slots.len() < db::schedule::MAX_SLOTS as usize {
        let used_slots: std::collections::HashSet<u8> = existing_slots.iter().map(|s| s.slot).collect();
        let next_slot = (0..db::schedule::MAX_SLOTS)
            .find(|i| !used_slots.contains(i))
            .ok_or_else(|| "no free schedule slot".to_string())?;
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        conn.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![today, next_slot as i64, shortcut_id, strategy],
        )
        .map_err(|e| e.to_string())?;
    }

    // Notify all windows to refresh
    let _ = app_handle.emit("targets:changed", ());
    let _ = app_handle.emit("schedule:updated", ());
    Ok(())
}

#[tauri::command]
fn archive_target_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
    target_id: String,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let shortcut_id = {
        let targets = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
        targets.iter().find(|t| t.id == target_id).map(|t| t.shortcut_id.clone())
    };
    db::targets::archive_target(&conn, &target_id).map_err(|e| e.to_string())?;

    // Remove the archived target's slot from today's schedule, but only if it
    // hasn't been checked in yet — preserve done slots so today's completion
    // history and streak stay intact.
    if let Some(sid) = &shortcut_id {
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let count = db::schedule::today_checkin_count(&conn, sid).map_err(|e| e.to_string())?;
        if count == 0 {
            conn.execute(
                "DELETE FROM daily_schedule WHERE date = ?1 AND shortcut_id = ?2",
                rusqlite::params![today, sid],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    let _ = app_handle.emit("targets:changed", ());
    let _ = app_handle.emit("schedule:updated", ());
    Ok(())
}

#[tauri::command]
fn get_usage_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    shortcut_id: String,
    days: u32,
) -> Result<Vec<UsageRecord>, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::usage::get_usage(&conn, &shortcut_id, days).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Tauri commands — list shortcuts
// ---------------------------------------------------------------------------

#[derive(serde::Serialize, serde::Deserialize)]
pub struct ShortcutInfo {
    pub id: String,
    pub action: String,
    pub action_zh: Option<String>,
    pub keys: Vec<String>,
    pub category: String,
    pub difficulty: u8,
    pub app: String,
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

#[derive(serde::Serialize)]
pub struct AppInfo {
    pub id: String,
    pub name: String,
    pub platform: String,
}

/// Walk every JSON library in `dir` for the current host platform and call
/// `f` with each `(path, ShortcutLibrary)`. Files tagged for the other OS
/// (`*-windows.json` on mac, `*-mac.json` on windows) and unparseable files
/// are skipped silently (parse errors are logged).
fn for_each_library<F: FnMut(&std::path::Path, shortcuts::schema::ShortcutLibrary)>(
    dir: &std::path::Path,
    mut f: F,
) -> Result<(), String> {
    let current = shortcuts::current_platform();
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
            if stem.ends_with("-windows") && current != "windows" { continue; }
            if stem.ends_with("-mac") && current != "mac" { continue; }
        }
        match shortcuts::load_library(&path) {
            Ok(lib) => f(&path, lib),
            Err(e) => eprintln!("[shortcut-data] failed to load {:?}: {e}", path),
        }
    }
    Ok(())
}

#[tauri::command]
fn list_apps_cmd(app: tauri::AppHandle) -> Result<Vec<AppInfo>, String> {
    let dir = resolve_shortcut_dir(&app)?;
    let mut apps: Vec<AppInfo> = Vec::new();
    for_each_library(&dir, |path, lib| {
        // Cross-platform files may yield zero shortcuts on a platform if every
        // entry is platform-specific for the other OS — hide those.
        if lib.shortcuts.is_empty() { return; }
        let stem = match path.file_stem().and_then(|s| s.to_str()) {
            Some(s) => s.to_string(),
            None => return,
        };
        // Strip platform suffix from filename to derive app id; otherwise use stem as-is.
        let app_id = stem
            .strip_suffix("-windows")
            .or_else(|| stem.strip_suffix("-mac"))
            .map(|s| s.to_string())
            .unwrap_or(stem);
        apps.push(AppInfo { id: app_id, name: lib.app, platform: lib.platform });
    })?;
    apps.sort_by(|a, b| a.name.cmp(&b.name));
    // Deduplicate by app id (old renamed files may linger in build output)
    apps.dedup_by(|a, b| a.id == b.id);
    Ok(apps)
}

#[tauri::command]
fn list_shortcuts_by_app_cmd(
    app: tauri::AppHandle,
    app_id: String,
) -> Result<Vec<ShortcutInfo>, String> {
    let dir = resolve_shortcut_dir(&app)?;
    let current = shortcuts::current_platform();
    // Probe filename variants in priority order: platform-specific first
    // (matches what `list_apps_cmd` advertised), then cross-platform.
    let candidates = [
        format!("{app_id}-{current}.json"),
        format!("{app_id}.json"),
    ];
    let path = candidates
        .iter()
        .map(|name| dir.join(name))
        .find(|p| p.exists())
        .ok_or_else(|| format!("shortcut file not found for app: {app_id}"))?;
    let lib = shortcuts::load_library(&path).map_err(|e| e.to_string())?;
    let app_name = lib.app;
    Ok(lib.shortcuts
        .into_iter()
        .map(|s| ShortcutInfo {
            id: s.id,
            action: s.action,
            action_zh: s.action_zh,
            keys: s.keys,
            category: s.category,
            difficulty: s.difficulty,
            app: app_name.clone(),
        })
        .collect())
}

/// Load shortcuts from ALL app JSON files for the current platform.
/// Used by Dashboard, History, and HUD to resolve shortcut ids → display info.
fn load_all_shortcuts(app: &tauri::AppHandle) -> Result<Vec<ShortcutInfo>, String> {
    let dir = resolve_shortcut_dir(app)?;
    let mut all: Vec<ShortcutInfo> = Vec::new();
    for_each_library(&dir, |_path, lib| {
        let app_name = lib.app;
        for s in lib.shortcuts {
            all.push(ShortcutInfo {
                id: s.id,
                action: s.action,
                action_zh: s.action_zh,
                keys: s.keys,
                category: s.category,
                difficulty: s.difficulty,
                app: app_name.clone(),
            });
        }
    })?;
    Ok(all)
}

#[tauri::command]
fn list_shortcuts_cmd(app: tauri::AppHandle) -> Result<Vec<ShortcutInfo>, String> {
    load_all_shortcuts(&app)
}

#[tauri::command]
fn list_all_shortcuts_cmd(app: tauri::AppHandle) -> Result<Vec<ShortcutInfo>, String> {
    load_all_shortcuts(&app)
}

#[tauri::command]
fn get_recommendations_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app: tauri::AppHandle,
) -> Result<Vec<recommendation::Recommendation>, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let active = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let all_usage = db::usage::get_all_usage(&conn, 7).map_err(|e| e.to_string())?;
    // Issue #15: determine new-user status from total historical count, not the 7-day window.
    let total_records = db::usage::total_usage_count(&conn).map_err(|e| e.to_string())?;
    let dir = resolve_shortcut_dir(&app)?;
    let mut shortcuts_list: Vec<shortcuts::schema::Shortcut> = Vec::new();
    let mut id_to_app: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    for_each_library(&dir, |_path, lib| {
        let app_name = lib.app.clone();
        for s in &lib.shortcuts {
            id_to_app.insert(s.id.clone(), app_name.clone());
        }
        shortcuts_list.extend(lib.shortcuts);
    })?;
    let mut recs = recommendation::recommend(&shortcuts_list, &active, &all_usage, total_records);
    for r in &mut recs {
        if let Some(app_name) = id_to_app.get(&r.shortcut_id) {
            r.app = app_name.clone();
        }
    }
    Ok(recs)
}

// ---------------------------------------------------------------------------
// Tauri commands — daily schedule + checkins
// ---------------------------------------------------------------------------

#[derive(serde::Serialize, serde::Deserialize)]
pub struct TodayStatus {
    pub slots: Vec<SlotStatus>,
    pub streak: i64,
    pub is_complete: bool,
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct SlotStatus {
    pub slot: u8,
    pub shortcut_id: String,
    pub strategy: String,
    pub checkin_count: i64,
}

fn build_today_status(conn: &Connection) -> Result<TodayStatus, String> {
    // If there are no active targets, garbage-collect any leftover slots from
    // earlier today so the HUD doesn't show shortcuts the user has archived.
    // Slots that already have check-ins are preserved to keep streak/history.
    let active = db::targets::get_active_targets(conn).map_err(|e| e.to_string())?;
    if active.is_empty() {
        db::schedule::clear_today_unchecked_slots(conn).map_err(|e| e.to_string())?;
    }

    let slots = db::schedule::get_today_slots(conn).map_err(|e| e.to_string())?;
    let mut slot_statuses = Vec::with_capacity(slots.len());
    for s in slots {
        let count = db::schedule::today_checkin_count(conn, &s.shortcut_id).map_err(|e| e.to_string())?;
        slot_statuses.push(SlotStatus {
            slot: s.slot,
            shortcut_id: s.shortcut_id,
            strategy: s.strategy,
            checkin_count: count,
        });
    }
    let streak = db::schedule::streak(conn).map_err(|e| e.to_string())?;
    let is_complete = !slot_statuses.is_empty() && slot_statuses.iter().all(|s| s.checkin_count > 0);
    Ok(TodayStatus { slots: slot_statuses, streak, is_complete })
}

#[tauri::command]
fn get_today_status(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    build_today_status(&conn)
}

#[tauri::command]
fn ensure_today_schedule(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let targets = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let ids: Vec<String> = targets.into_iter().map(|t| t.shortcut_id).collect();
    let strategy = db::schedule::get_strategy(&conn).map_err(|e| e.to_string())?;
    db::schedule::ensure_today_slots(&conn, &ids, &strategy).map_err(|e| e.to_string())?;
    build_today_status(&conn)
}

#[tauri::command]
fn record_checkin_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
    shortcut_id: String,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::schedule::record_checkin(&conn, &shortcut_id).map_err(|e| e.to_string())?;
    let status = build_today_status(&conn)?;
    let _ = app_handle.emit("checkin:recorded", ());
    Ok(status)
}

#[tauri::command]
fn replace_today_slot_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
    slot: u8,
    shortcut_id: String,
    app: String,
    platform: String,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;

    // Swap targets so the Library view stays in sync with what the user is
    // actually practicing today. Find the target currently at this slot
    // (if any) and archive it; then add the new shortcut as a target.
    let active = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let current_slot = db::schedule::get_today_slots(&conn)
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|s| s.slot == slot);

    if let Some(cur) = &current_slot {
        if let Some(old_target) = active.iter().find(|t| t.shortcut_id == cur.shortcut_id) {
            // Archive only if we're actually changing shortcut id (Replace into
            // the same id should be a no-op for targets).
            if old_target.shortcut_id != shortcut_id {
                db::targets::archive_target(&conn, &old_target.id).map_err(|e| e.to_string())?;
            }
        }
    }

    // Idempotent: no-op when the shortcut is already an active target.
    db::targets::add_target(&conn, &shortcut_id, &app, &platform)
        .map_err(|e| e.to_string())?;

    db::schedule::set_today_slot(&conn, slot, &shortcut_id).map_err(|e| e.to_string())?;

    let status = build_today_status(&conn)?;
    let _ = app_handle.emit("targets:changed", ());
    let _ = app_handle.emit("schedule:updated", ());
    Ok(status)
}

#[tauri::command]
fn get_schedule_strategy(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<String, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::schedule::get_strategy(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_schedule_strategy(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
    strategy: String,
) -> Result<(), String> {
    if !["sequential", "weakest"].contains(&strategy.as_str()) {
        return Err(format!("invalid strategy: {strategy}"));
    }
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::schedule::set_strategy(&conn, &strategy).map_err(|e| e.to_string())?;
    let _ = app_handle.emit("schedule:updated", ());
    Ok(())
}

#[tauri::command]
fn get_checkin_calendar_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<Vec<String>, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::schedule::get_checkin_calendar(&conn).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Tauri commands — window management
// ---------------------------------------------------------------------------

#[tauri::command]
fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        // Skip if already visible and focused to avoid flicker
        let visible = window.is_visible().unwrap_or(false);
        let focused = window.is_focused().unwrap_or(false);
        if visible && focused {
            return Ok(());
        }
        let _ = window.unminimize();
        window.show().map_err(|e| e.to_string())?;
        let _ = window.set_always_on_top(true);
        let focus_result = window.set_focus();
        let _ = window.set_always_on_top(false);
        focus_result.map_err(|e| e.to_string())?;
    } else {
        return Err("main window not found".into());
    }
    Ok(())
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn show_hud_menu(window: tauri::WebviewWindow) -> Result<(), String> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
    let app_handle = window.app_handle();
    let open = MenuItemBuilder::with_id("hud_open_app", "Open ShortcutSage")
        .build(app_handle)
        .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(app_handle).map_err(|e| e.to_string())?;
    let quit = MenuItemBuilder::with_id("hud_quit", "Quit")
        .build(app_handle)
        .map_err(|e| e.to_string())?;
    let menu = MenuBuilder::new(app_handle)
        .items(&[&open, &sep, &quit])
        .build()
        .map_err(|e| e.to_string())?;
    window.popup_menu(&menu).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_notification_enabled(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<bool, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let val: Option<String> = conn.query_row(
        "SELECT value FROM settings WHERE key = 'notification_enabled'",
        [],
        |row| row.get(0),
    ).ok();
    Ok(val.as_deref() == Some("true"))
}

#[tauri::command]
fn set_notification_enabled(
    state: tauri::State<Arc<Mutex<Connection>>>,
    enabled: bool,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('notification_enabled', ?1)
         ON CONFLICT(key) DO UPDATE SET value = ?1",
        rusqlite::params![if enabled { "true" } else { "false" }],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_hud_pinned(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<bool, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let val: Option<String> = conn.query_row(
        "SELECT value FROM settings WHERE key = 'hud_pinned'",
        [],
        |row| row.get(0),
    ).ok();
    Ok(val.as_deref() == Some("true"))
}

#[tauri::command]
fn set_hud_pinned(
    state: tauri::State<Arc<Mutex<Connection>>>,
    pinned: bool,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('hud_pinned', ?1)
         ON CONFLICT(key) DO UPDATE SET value = ?1",
        rusqlite::params![if pinned { "true" } else { "false" }],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // Open DB and wrap in Arc<Mutex<>> so it can be shared with threads.
            let conn = db::open().map_err(|e| e.to_string())?;
            let conn = Arc::new(Mutex::new(conn));

            // Register state — commands receive State<Arc<Mutex<Connection>>>.
            app.manage(conn.clone());

            // Load shortcuts from ALL bundled JSON libraries for the hook
            // engine.  The DB has no shortcuts table; shortcut definitions
            // come from the JSON library files.  Loading every app means the
            // global keyboard hook can match any shortcut the user practices,
            // not just one app's.
            //
            // Use Tauri's resource_dir() so the path works at runtime in
            // installed/bundled builds (CARGO_MANIFEST_DIR is build-time only).
            let shortcut_data_dir = app
                .path()
                .resource_dir()
                .map(|dir| dir.join("shortcut-data"))
                .unwrap_or_else(|e| {
                    eprintln!("[setup] could not resolve resource_dir: {e}");
                    std::path::PathBuf::new()
                });

            let mut loaded_shortcuts: Vec<shortcuts::schema::Shortcut> = Vec::new();
            if shortcut_data_dir.exists() {
                if let Err(e) = for_each_library(&shortcut_data_dir, |_path, lib| {
                    loaded_shortcuts.extend(lib.shortcuts);
                }) {
                    eprintln!("[setup] for_each_library failed: {e}");
                }
            }

            // Channel: hook thread -> receiver thread.
            let (tx, rx) = std::sync::mpsc::channel::<String>();

            // Start the global keyboard hook in a background thread.
            hook::start(loaded_shortcuts, tx);

            // Receive matched shortcut IDs, record hits, emit Tauri event.
            let conn_for_receiver = conn.clone();
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                for shortcut_id in rx {
                    // Record hit in DB.
                    match conn_for_receiver.lock() {
                        Ok(c) => {
                            if let Err(e) = db::usage::record_hit(&c, &shortcut_id) {
                                eprintln!("[receiver] record_hit error: {e}");
                            }
                        }
                        Err(e) => eprintln!("[receiver] mutex poisoned, skipping record_hit: {e}"),
                    }
                    // Emit event to all windows.
                    if let Err(e) = app_handle.emit("shortcut-matched", &shortcut_id) {
                        eprintln!("[receiver] emit error: {e}");
                    }
                }
            });

            // System tray
            use tauri::tray::{TrayIconBuilder, TrayIconEvent};
            let _tray = TrayIconBuilder::new()
                .tooltip("ShortcutSage")
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { .. } = event {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                })
                .build(app)?;

            // Position HUD window
            if let Some(hud) = app.get_webview_window("hud") {
                if let Ok(Some(monitor)) = hud.current_monitor() {
                    let size = monitor.size();
                    let scale = monitor.scale_factor();
                    let hud_w = (320.0 * scale) as i32;
                    // Position: top-center-right, clear of taskbar and system tray
                    let x = (size.width as i32 / 2) + (size.width as i32 / 4) - (hud_w / 2);
                    let y = (8.0 * scale) as i32;
                    let _ = hud.set_position(tauri::PhysicalPosition::new(x, y));
                }
            }

            // Daily summary notification scheduler
            {
                let app_handle = app.handle().clone();
                let conn_for_notif = conn.clone();
                std::thread::spawn(move || {
                    loop {
                        std::thread::sleep(std::time::Duration::from_secs(60));
                        let now = chrono::Local::now();
                        let today = now.format("%Y-%m-%d").to_string();
                        // Send at 20:00 local time, once per day.
                        if now.time().hour() >= 20 {
                            if let Ok(c) = conn_for_notif.lock() {
                                // Check if notifications are enabled
                                let enabled: bool = c.query_row(
                                    "SELECT value FROM settings WHERE key = 'notification_enabled'",
                                    [],
                                    |row| row.get::<_, String>(0),
                                ).map(|v| v == "true").unwrap_or(false);
                                if !enabled { continue; }

                                let last_sent: Option<String> = c.query_row(
                                    "SELECT value FROM settings WHERE key = 'last_notification_date'",
                                    [],
                                    |row| row.get(0),
                                ).ok();
                                if last_sent.as_deref() != Some(today.as_str()) {
                                    if let Ok(summary) = crate::db::usage::get_today_summary(&c) {
                                        crate::notification::send_daily_summary(&app_handle, &summary);
                                        let _ = c.execute(
                                            "INSERT INTO settings (key, value) VALUES ('last_notification_date', ?1)
                                             ON CONFLICT(key) DO UPDATE SET value = ?1",
                                            rusqlite::params![today],
                                        );
                                    }
                                }
                            }
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_active_targets,
            add_target_cmd,
            archive_target_cmd,
            get_usage_cmd,
            list_shortcuts_cmd,
            list_all_shortcuts_cmd,
            list_apps_cmd,
            list_shortcuts_by_app_cmd,
            get_recommendations_cmd,
            get_today_status,
            ensure_today_schedule,
            record_checkin_cmd,
            replace_today_slot_cmd,
            get_schedule_strategy,
            set_schedule_strategy,
            get_checkin_calendar_cmd,
            show_main_window,
            quit_app,
            show_hud_menu,
            get_notification_enabled,
            set_notification_enabled,
            get_hud_pinned,
            set_hud_pinned,
        ])
        .on_menu_event(|app, event| {
            match event.id().0.as_str() {
                "hud_open_app" => {
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
                "hud_quit" => app.exit(0),
                _ => {}
            }
        })
        .on_window_event(|window, event| {
            // Hide main window on close instead of destroying it
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
