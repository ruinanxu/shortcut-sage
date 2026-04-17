pub mod db;
pub mod hook;
pub mod shortcuts;
pub mod recommendation;

use std::sync::{Arc, Mutex};
use rusqlite::Connection;
use tauri::{Emitter, Manager};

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

#[tauri::command]
fn list_shortcuts_cmd(app: tauri::AppHandle) -> Result<Vec<ShortcutInfo>, String> {
    let path = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("shortcut-data/vscode-windows.json");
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
    let path = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("shortcut-data/vscode-windows.json");
    let shortcuts_list = shortcuts::list_all(&path).map_err(|e| e.to_string())?;
    Ok(recommendation::recommend(&shortcuts_list, &active, &all_usage))
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_active_targets,
            add_target_cmd,
            archive_target_cmd,
            get_usage_cmd,
            list_shortcuts_cmd,
            get_recommendations_cmd,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
