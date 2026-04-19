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

#[tauri::command]
fn add_target_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    shortcut_id: String,
    app: String,
    platform: String,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::targets::add_target(&conn, &shortcut_id, &app, &platform)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn archive_target_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    target_id: String,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::targets::archive_target(&conn, &target_id).map_err(|e| e.to_string())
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
}

fn resolve_shortcut_data(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let resource_path = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("shortcut-data/vscode-windows.json");
    if resource_path.exists() {
        return Ok(resource_path);
    }
    // Dev mode fallback: CARGO_MANIFEST_DIR is src-tauri/, go up one level
    let manifest = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let workspace_root = match manifest.parent() {
        Some(p) => p.to_path_buf(),
        None => {
            eprintln!("[resolve_shortcut_data] CARGO_MANIFEST_DIR has no parent; falling back to '.'");
            std::path::PathBuf::from(".")
        }
    };
    let dev_path = workspace_root.join("shortcut-data/vscode-windows.json");
    if dev_path.exists() {
        return Ok(dev_path);
    }
    Err(format!("shortcut data not found at {resource_path:?} or {dev_path:?}"))
}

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

#[tauri::command]
fn list_shortcuts_cmd(app: tauri::AppHandle) -> Result<Vec<ShortcutInfo>, String> {
    let path = resolve_shortcut_data(&app)?;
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
    let path = resolve_shortcut_data(&app)?;
    let shortcuts_list = shortcuts::list_all(&path).map_err(|e| e.to_string())?;
    Ok(recommendation::recommend(&shortcuts_list, &active, &all_usage, total_records))
}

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
    let targets = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let ids: Vec<String> = targets.into_iter().map(|t| t.shortcut_id).collect();
    let strategy = db::schedule::get_strategy(&conn).map_err(|e| e.to_string())?;
    match strategy.as_str() {
        "weakest" => db::schedule::assign_weakest_first(&conn, &ids).map_err(|e| e.to_string()),
        _ => db::schedule::assign_sequential(&conn, &ids).map_err(|e| e.to_string()),
    }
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
    let _ = app_handle.emit("checkin:recorded", ());
    Ok(TodayStatus { schedule, checkin_count, streak })
}

#[tauri::command]
fn change_today_schedule(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
) -> Result<db::schedule::DailySchedule, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    // Ensure today has a schedule row; create one if absent.
    if db::schedule::get_today(&conn).map_err(|e| e.to_string())?.is_none() {
        let targets = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
        let ids: Vec<String> = targets.into_iter().map(|t| t.shortcut_id).collect();
        let strategy = db::schedule::get_strategy(&conn).map_err(|e| e.to_string())?;
        match strategy.as_str() {
            "weakest" => db::schedule::assign_weakest_first(&conn, &ids).map_err(|e| e.to_string())?,
            _ => db::schedule::assign_sequential(&conn, &ids).map_err(|e| e.to_string())?,
        };
    }
    let current = db::schedule::get_today(&conn)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "no active targets to schedule".to_string())?;

    let targets = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let ids: Vec<String> = targets.into_iter().map(|t| t.shortcut_id).collect();
    if ids.is_empty() {
        return Err("no active targets".into());
    }
    let pos = ids.iter().position(|id| id == &current.shortcut_id).unwrap_or_else(|| {
        eprintln!("[change_today_schedule] shortcut_id {} not in active list, resetting to start", current.shortcut_id);
        0
    });
    let next_pos = (pos + 1) % ids.len();
    let new_id = &ids[next_pos];

    let schedule = db::schedule::update_today_schedule(&conn, new_id, "sequential").map_err(|e| e.to_string())?;
    let _ = app_handle.emit("schedule:updated", ());
    Ok(schedule)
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
    strategy: String,
) -> Result<(), String> {
    if !["sequential", "weakest", "manual"].contains(&strategy.as_str()) {
        return Err(format!("invalid strategy: {strategy}"));
    }
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::schedule::set_strategy(&conn, &strategy).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_checkin_calendar_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<Vec<String>, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::schedule::get_checkin_calendar(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_today_manual(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app_handle: tauri::AppHandle,
    shortcut_id: String,
) -> Result<db::schedule::DailySchedule, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let schedule = db::schedule::update_today_schedule(&conn, &shortcut_id, "manual")
        .map_err(|e| e.to_string())?;
    let _ = app_handle.emit("schedule:updated", ());
    Ok(schedule)
}

// ---------------------------------------------------------------------------
// Tauri commands — window management
// ---------------------------------------------------------------------------

#[tauri::command]
fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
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

            // Load shortcuts from the bundled JSON data for the hook engine.
            // The DB has no shortcuts table; shortcut definitions come from
            // the JSON library files.  We attempt to load vscode-windows as a
            // default; fall back to empty vec so the hook starts regardless.
            //
            // Use Tauri's resource_dir() so the path works at runtime in
            // installed/bundled builds (CARGO_MANIFEST_DIR is build-time only).
            let shortcut_data_path = app
                .path()
                .resource_dir()
                .map(|dir| dir.join("shortcut-data/vscode-windows.json"))
                .unwrap_or_else(|e| {
                    eprintln!("[setup] could not resolve resource_dir: {e}");
                    std::path::PathBuf::new()
                });

            let loaded_shortcuts = if shortcut_data_path.exists() {
                match shortcuts::load_library(&shortcut_data_path) {
                    Ok(lib) => lib.shortcuts,
                    Err(e) => {
                        eprintln!("[setup] failed to load shortcut library: {e}");
                        vec![]
                    }
                }
            } else {
                vec![]
            };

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

            // Position pill window and set WebView2 background to transparent
            if let Some(pill) = app.get_webview_window("pill") {
                // Fix WebView2 opaque background on Windows
                let _ = pill.set_background_color(Some(tauri::webview::Color(0, 0, 0, 0)));

                if let Ok(Some(monitor)) = pill.current_monitor() {
                    let size = monitor.size();
                    let scale = monitor.scale_factor();
                    let pill_w = (320.0 * scale) as i32;
                    // Position: top-center-right, clear of taskbar and system tray
                    let x = (size.width as i32 / 2) + (size.width as i32 / 4) - (pill_w / 2);
                    let y = (8.0 * scale) as i32;
                    let _ = pill.set_position(tauri::PhysicalPosition::new(x, y));
                }
            }

            // Daily summary notification scheduler
            {
                let app_handle = app.handle().clone();
                let conn_for_notif = conn.clone();
                std::thread::spawn(move || {
                    loop {
                        std::thread::sleep(std::time::Duration::from_secs(60));
                        let now = chrono::Utc::now();
                        let today = now.format("%Y-%m-%d").to_string();
                        // Send at UTC 12:00 (Beijing 20:00), once per day.
                        // Issue #12: compare against DB-persisted date so restarts don't re-fire.
                        if now.time().hour() >= 12 {
                            if let Ok(c) = conn_for_notif.lock() {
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
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
