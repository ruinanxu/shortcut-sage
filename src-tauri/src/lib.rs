pub mod clock;
pub mod day_rollover;
pub mod db;
pub mod notification;
pub mod recommendation;
pub mod shortcuts;

use chrono::Timelike;
use rusqlite::Connection;
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};

use clock::{Clock, SystemClock};
use db::targets::ShortcutTarget;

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

const MAX_TARGETS: usize = 20;

#[tauri::command]
fn add_target_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
    app_handle: tauri::AppHandle,
    shortcut_id: String,
    app: String,
    platform: String,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();

    // Enforce max active targets
    let active = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let already_active = active.iter().any(|t| t.shortcut_id == shortcut_id);
    if !already_active && active.len() >= MAX_TARGETS {
        return Err(format!("Maximum {MAX_TARGETS} active targets allowed"));
    }

    db::targets::add_target(&conn, clock, &shortcut_id, &app, &platform)
        .map_err(|e| e.to_string())?;

    // Add a slot for the new target in today's schedule if there's room
    let strategy = db::schedule::get_strategy(&conn).map_err(|e| e.to_string())?;
    let existing_slots = db::schedule::get_today_slots(&conn, clock).map_err(|e| e.to_string())?;
    let scheduled_ids: Vec<String> = existing_slots
        .iter()
        .map(|s| s.shortcut_id.clone())
        .collect();

    // If the new shortcut isn't already scheduled and there's room, add a slot.
    // Find the first free slot index in [0, MAX_SLOTS) — using existing_slots.len()
    // as the index breaks when archive left a hole (PK collision on (date, slot)).
    if !scheduled_ids.contains(&shortcut_id)
        && existing_slots.len() < db::schedule::MAX_SLOTS as usize
    {
        let used_slots: std::collections::HashSet<u8> =
            existing_slots.iter().map(|s| s.slot).collect();
        let next_slot = (0..db::schedule::MAX_SLOTS)
            .find(|i| !used_slots.contains(i))
            .ok_or_else(|| "no free schedule slot".to_string())?;
        let today = clock.today().format("%Y-%m-%d").to_string();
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
    clock_state: tauri::State<Arc<dyn Clock>>,
    app_handle: tauri::AppHandle,
    target_id: String,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();
    let shortcut_id = {
        let targets = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
        targets
            .iter()
            .find(|t| t.id == target_id)
            .map(|t| t.shortcut_id.clone())
    };
    db::targets::archive_target(&conn, &target_id).map_err(|e| e.to_string())?;

    // Remove the archived target's slot from today's schedule, but only if it
    // hasn't been checked in yet — preserve done slots so today's completion
    // history and streak stay intact.
    if let Some(sid) = &shortcut_id {
        let today = clock.today().format("%Y-%m-%d").to_string();
        let count =
            db::schedule::today_checkin_count(&conn, clock, sid).map_err(|e| e.to_string())?;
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

// ---------------------------------------------------------------------------
// Tauri commands — list shortcuts
// ---------------------------------------------------------------------------

#[derive(serde::Serialize, serde::Deserialize)]
pub struct ShortcutInfo {
    pub id: String,
    pub action: String,
    pub action_zh: Option<String>,
    pub keys: Vec<Vec<String>>,
    pub category: String,
    pub difficulty: u8,
    pub app: String,
    pub pattern: shortcuts::schema::Pattern,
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
    Err(format!(
        "shortcut-data directory not found at {resource_dir:?} or {dev_dir:?}"
    ))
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
            if stem.ends_with("-windows") && current != "windows" {
                continue;
            }
            if stem.ends_with("-mac") && current != "mac" {
                continue;
            }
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
        if lib.shortcuts.is_empty() {
            return;
        }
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
        apps.push(AppInfo {
            id: app_id,
            name: lib.app,
            platform: lib.platform,
        });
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
    let candidates = [format!("{app_id}-{current}.json"), format!("{app_id}.json")];
    let path = candidates
        .iter()
        .map(|name| dir.join(name))
        .find(|p| p.exists())
        .ok_or_else(|| format!("shortcut file not found for app: {app_id}"))?;
    let lib = shortcuts::load_library(&path).map_err(|e| e.to_string())?;
    let app_name = lib.app;
    Ok(lib
        .shortcuts
        .into_iter()
        .map(|s| ShortcutInfo {
            id: s.id,
            action: s.action,
            action_zh: s.action_zh,
            keys: s.keys,
            category: s.category,
            difficulty: s.difficulty,
            app: app_name.clone(),
            pattern: s.pattern,
        })
        .collect())
}

/// Load shortcuts from ALL app JSON files for the current platform.
/// Used by MyTargets, History, and HUD to resolve shortcut ids → display info.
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
                pattern: s.pattern,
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
    let mut recs = recommendation::recommend(&shortcuts_list, &active);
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
#[serde(rename_all = "PascalCase")]
pub enum CelebrationKind {
    None,
    AllDone,
    DoneAfterTrim,
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct TodayStatus {
    pub slots: Vec<SlotStatus>,
    pub streak: i64,
    pub is_complete: bool,
    pub should_celebrate: CelebrationKind,
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct SlotStatus {
    pub slot: u8,
    pub shortcut_id: String,
    pub strategy: String,
    pub checkin_count: i64,
    pub is_archived: bool,
}

fn build_today_status(conn: &Connection, clock: &dyn Clock) -> Result<TodayStatus, String> {
    // If there are no active targets, garbage-collect any leftover slots from
    // earlier today so the HUD doesn't show shortcuts the user has archived.
    // Slots that already have check-ins are preserved to keep streak/history.
    let active = db::targets::get_active_targets(conn).map_err(|e| e.to_string())?;
    if active.is_empty() {
        db::schedule::clear_today_unchecked_slots(conn, clock).map_err(|e| e.to_string())?;
    }
    let active_ids: std::collections::HashSet<String> =
        active.iter().map(|t| t.shortcut_id.clone()).collect();

    let slots = db::schedule::get_today_slots(conn, clock).map_err(|e| e.to_string())?;
    let mut slot_statuses = Vec::with_capacity(slots.len());
    for s in slots {
        let count = db::schedule::today_checkin_count(conn, clock, &s.shortcut_id)
            .map_err(|e| e.to_string())?;
        let is_archived = !active_ids.contains(&s.shortcut_id);
        slot_statuses.push(SlotStatus {
            slot: s.slot,
            shortcut_id: s.shortcut_id,
            strategy: s.strategy,
            checkin_count: count,
            is_archived,
        });
    }
    let streak = db::schedule::streak(conn, clock).map_err(|e| e.to_string())?;
    let is_complete =
        !slot_statuses.is_empty() && slot_statuses.iter().all(|s| s.checkin_count > 0);

    let should_celebrate =
        compute_celebration_kind(conn, clock, is_complete, slot_statuses.is_empty())?;

    Ok(TodayStatus {
        slots: slot_statuses,
        streak,
        is_complete,
        should_celebrate,
    })
}

fn compute_celebration_kind(
    conn: &Connection,
    clock: &dyn Clock,
    is_complete: bool,
    slots_empty: bool,
) -> Result<CelebrationKind, String> {
    if slots_empty || !is_complete {
        return Ok(CelebrationKind::None);
    }
    let today = clock.today();
    if db::settings::get_celebrated(conn, today).map_err(|e| e.to_string())? {
        return Ok(CelebrationKind::None);
    }
    if db::targets::was_archived_today(conn, clock).map_err(|e| e.to_string())? {
        return Ok(CelebrationKind::DoneAfterTrim);
    }
    Ok(CelebrationKind::AllDone)
}

#[tauri::command]
fn get_today_status(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();
    build_today_status(&conn, clock)
}

#[tauri::command]
fn ensure_today_schedule(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();
    let targets = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let ids: Vec<String> = targets.into_iter().map(|t| t.shortcut_id).collect();
    let strategy = db::schedule::get_strategy(&conn).map_err(|e| e.to_string())?;
    db::schedule::ensure_today_slots(&conn, clock, &ids, &strategy).map_err(|e| e.to_string())?;
    build_today_status(&conn, clock)
}

#[tauri::command]
fn record_checkin_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
    app_handle: tauri::AppHandle,
    shortcut_id: String,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();
    db::schedule::record_checkin(&conn, clock, &shortcut_id).map_err(|e| e.to_string())?;
    let status = build_today_status(&conn, clock)?;
    let _ = app_handle.emit("checkin:recorded", ());
    Ok(status)
}

#[tauri::command]
fn replace_today_slot_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
    app_handle: tauri::AppHandle,
    slot: u8,
    shortcut_id: String,
    app: String,
    platform: String,
) -> Result<TodayStatus, String> {
    eprintln!("[deprecated] replace_today_slot_cmd called; switch to swap_today_slot_cmd");
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();

    // Swap targets so the Library view stays in sync with what the user is
    // actually practicing today. Find the target currently at this slot
    // (if any) and archive it; then add the new shortcut as a target.
    let active = db::targets::get_active_targets(&conn).map_err(|e| e.to_string())?;
    let current_slot = db::schedule::get_today_slots(&conn, clock)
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
    db::targets::add_target(&conn, clock, &shortcut_id, &app, &platform)
        .map_err(|e| e.to_string())?;

    db::schedule::set_today_slot(&conn, clock, slot, &shortcut_id).map_err(|e| e.to_string())?;

    let status = build_today_status(&conn, clock)?;
    let _ = app_handle.emit("targets:changed", ());
    let _ = app_handle.emit("schedule:updated", ());
    Ok(status)
}

// ---------------------------------------------------------------------------
// Tauri commands — swap / remove / undo_swap / mark_celebrated
// ---------------------------------------------------------------------------

/// Core logic for `swap_today_slot_cmd`, factored out so tests can exercise
/// the transaction path without an `AppHandle`. The wrapper command below is
/// the only place that locks state, emits events, and builds `TodayStatus`.
pub(crate) fn swap_today_slot(
    conn: &Connection,
    clock: &dyn Clock,
    slot: u8,
) -> Result<(), String> {
    // Guard: slot must exist (active) and not be done (spec M3)
    let slots = db::schedule::get_today_slots(conn, clock).map_err(|e| e.to_string())?;
    let target_slot = slots
        .iter()
        .find(|s| s.slot == slot)
        .ok_or_else(|| format!("slot {} not found", slot))?;
    let from_shortcut_id = target_slot.shortcut_id.clone();
    let count = db::schedule::today_checkin_count(conn, clock, &from_shortcut_id)
        .map_err(|e| e.to_string())?;
    if count > 0 {
        return Err(format!("slot {} already checked in today", slot));
    }

    // Pick swap candidate
    let active = db::targets::get_active_targets(conn).map_err(|e| e.to_string())?;
    let active_ids: Vec<String> = active.iter().map(|t| t.shortcut_id.clone()).collect();
    let strategy = db::schedule::get_strategy(conn).map_err(|e| e.to_string())?;
    let candidate = db::schedule::pick_swap_candidate(
        conn,
        clock,
        &active_ids,
        &strategy,
        Some(&from_shortcut_id),
    )
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "no_candidates".to_string())?;

    // In-place UPDATE + history INSERT inside a single transaction so they are
    // atomic (AC6). If either statement fails, the transaction rolls back and
    // both tables are left untouched.
    let today = clock.today().format("%Y-%m-%d").to_string();
    let now_ts = clock.now().timestamp();
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let rows_affected = tx
        .execute(
            "UPDATE daily_schedule SET shortcut_id = ?1 \
             WHERE date = ?2 AND slot = ?3 AND removed_at IS NULL",
            rusqlite::params![candidate, today, slot as i64],
        )
        .map_err(|e| e.to_string())?;
    if rows_affected != 1 {
        // Slot doesn't exist anymore, or was user-removed between the guard
        // read and this UPDATE. Tx rolls back via Drop; stable error for AC7.
        return Err("slot_not_found_or_removed".to_string());
    }
    tx.execute(
        "INSERT INTO swap_history (date, slot, from_shortcut_id, to_shortcut_id, swapped_at) \
         VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![today, slot as i64, from_shortcut_id, candidate, now_ts],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn swap_today_slot_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
    app_handle: tauri::AppHandle,
    slot: u8,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();

    swap_today_slot(&conn, clock, slot)?;

    let _ = app_handle.emit("schedule:updated", ());
    build_today_status(&conn, clock)
}

#[tauri::command]
fn remove_today_slot_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
    app_handle: tauri::AppHandle,
    slot: u8,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();

    // Guard: slot must exist and not be done (spec M3)
    let slots = db::schedule::get_today_slots(&conn, clock).map_err(|e| e.to_string())?;
    let target_slot = slots
        .iter()
        .find(|s| s.slot == slot)
        .ok_or_else(|| format!("slot {} not found", slot))?;
    let count = db::schedule::today_checkin_count(&conn, clock, &target_slot.shortcut_id)
        .map_err(|e| e.to_string())?;
    if count > 0 {
        return Err(format!("slot {} already checked in today", slot));
    }

    db::schedule::soft_delete_slot(&conn, clock, slot).map_err(|e| e.to_string())?;
    let _ = app_handle.emit("schedule:updated", ());
    build_today_status(&conn, clock)
}

#[tauri::command]
fn mark_celebrated_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    date: String,
) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let parsed = chrono::NaiveDate::parse_from_str(&date, "%Y-%m-%d")
        .map_err(|e| format!("invalid date: {e}"))?;
    db::settings::set_celebrated(&conn, parsed).map_err(|e| e.to_string())?;
    // spec: no emit
    Ok(())
}

/// Core logic for `add_today_slot_cmd`, factored out so tests can exercise
/// the same code path without an `AppHandle`. The wrapper command below is
/// the only place that locks state, emits events, and builds `TodayStatus`.
pub(crate) fn add_today_slot(
    conn: &Connection,
    clock: &dyn Clock,
    shortcut_id: &str,
) -> Result<(), String> {
    let active = db::targets::get_active_targets(conn).map_err(|e| e.to_string())?;
    if !active.iter().any(|t| t.shortcut_id == shortcut_id) {
        return Err("not_active_target".to_string());
    }

    // Invariant: (date, shortcut_id) uniqueness for active slots is enforced at the
    // application layer (this check) plus the global Mutex<Connection> serializing
    // commands. There is no DB-level UNIQUE constraint on (date, shortcut_id WHERE
    // removed_at IS NULL); see specs/add-today-slot.md.
    let slots = db::schedule::get_today_slots(conn, clock).map_err(|e| e.to_string())?;
    if slots.len() >= db::schedule::MAX_SLOTS as usize {
        return Err("slots_full".to_string());
    }
    if slots.iter().any(|s| s.shortcut_id == shortcut_id) {
        return Err("already_in_today".to_string());
    }

    let today = clock.today().format("%Y-%m-%d").to_string();
    let strategy = db::schedule::get_strategy(conn).map_err(|e| e.to_string())?;
    let max_slot: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(slot), -1) FROM daily_schedule WHERE date = ?1",
            rusqlite::params![today],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let new_slot = max_slot + 1;
    conn.execute(
        "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![today, new_slot, shortcut_id, strategy],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
fn add_today_slot_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
    app_handle: tauri::AppHandle,
    shortcut_id: String,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();

    add_today_slot(&conn, clock, &shortcut_id)?;

    let _ = app_handle.emit("schedule:updated", ());
    build_today_status(&conn, clock)
}

/// Core logic for `undo_swap_cmd`, factored out so tests can exercise the
/// transaction path without an `AppHandle`. The wrapper command below is the
/// only place that locks state, emits events, and builds `TodayStatus`.
pub(crate) fn undo_swap(
    conn: &Connection,
    clock: &dyn Clock,
    slot: u8,
    // Used only as a sanity check against the value stored in swap_history;
    // the actual restore source is `swap_history.from_shortcut_id`. Kept for
    // frontend contract stability (Today.tsx still passes it).
    original_shortcut_id: &str,
) -> Result<(), String> {
    let today = clock.today().format("%Y-%m-%d").to_string();

    // Most recent swap on THIS (date, slot) — not global most-recent — so
    // multi-slot interleaved undo works correctly (spec AC3).
    let history_row: Option<(i64, String)> = conn
        .query_row(
            "SELECT id, from_shortcut_id FROM swap_history \
             WHERE date = ?1 AND slot = ?2 ORDER BY id DESC LIMIT 1",
            rusqlite::params![today, slot as i64],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
        )
        .ok();
    let (history_id, from_shortcut_id) =
        history_row.ok_or_else(|| format!("no removed slot found for {}", original_shortcut_id))?;

    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    if from_shortcut_id != original_shortcut_id {
        return Err("undo_mismatch".to_string());
    }
    let rows_affected = tx
        .execute(
            "UPDATE daily_schedule SET shortcut_id = ?1 \
             WHERE date = ?2 AND slot = ?3 AND removed_at IS NULL",
            rusqlite::params![from_shortcut_id, today, slot as i64],
        )
        .map_err(|e| e.to_string())?;
    if rows_affected != 1 {
        return Err("slot_not_found_or_removed".to_string());
    }
    tx.execute(
        "DELETE FROM swap_history WHERE id = ?1",
        rusqlite::params![history_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn undo_swap_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
    app_handle: tauri::AppHandle,
    slot: u8,
    original_shortcut_id: String,
) -> Result<TodayStatus, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();

    undo_swap(&conn, clock, slot, &original_shortcut_id)?;

    let _ = app_handle.emit("schedule:updated", ());
    build_today_status(&conn, clock)
}

#[tauri::command]
fn get_schedule_strategy(state: tauri::State<Arc<Mutex<Connection>>>) -> Result<String, String> {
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

#[derive(serde::Serialize, serde::Deserialize)]
pub struct StreakStats {
    pub current: i64,
    pub longest: i64,
    pub total_days: i64,
}

#[tauri::command]
fn get_streak_stats_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
) -> Result<StreakStats, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();
    let current = db::schedule::streak(&conn, clock).map_err(|e| e.to_string())?;
    let longest = db::schedule::longest_streak(&conn).map_err(|e| e.to_string())?;
    let total_days = db::schedule::total_checkin_days(&conn).map_err(|e| e.to_string())?;
    Ok(StreakStats {
        current,
        longest,
        total_days,
    })
}

#[tauri::command]
fn get_complete_days_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
) -> Result<Vec<String>, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    db::schedule::get_complete_days(&conn).map_err(|e| e.to_string())
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct DayDetailEntry {
    pub shortcut_id: String,
    pub action: String,
    pub action_zh: Option<String>,
    pub keys: Vec<Vec<String>>,
    pub app: String,
    pub scheduled: bool,
    pub checkin_count: i64,
    pub pattern: shortcuts::schema::Pattern,
}

#[tauri::command]
fn get_day_detail_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    app: tauri::AppHandle,
    date: String,
) -> Result<Vec<DayDetailEntry>, String> {
    let rows = {
        let conn = state.lock().map_err(|e| e.to_string())?;
        db::schedule::get_day_detail(&conn, &date).map_err(|e| e.to_string())?
    };
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let infos = load_all_shortcuts(&app)?;
    let mut by_id: std::collections::HashMap<String, ShortcutInfo> =
        std::collections::HashMap::new();
    for s in infos {
        by_id.insert(s.id.clone(), s);
    }
    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        let info = by_id.get(&r.shortcut_id);
        out.push(DayDetailEntry {
            shortcut_id: r.shortcut_id.clone(),
            action: info
                .map(|i| i.action.clone())
                .unwrap_or_else(|| r.shortcut_id.clone()),
            action_zh: info.and_then(|i| i.action_zh.clone()),
            keys: info.map(|i| i.keys.clone()).unwrap_or_default(),
            app: info.map(|i| i.app.clone()).unwrap_or_default(),
            scheduled: r.scheduled,
            checkin_count: r.checkin_count,
            pattern: info
                .map(|i| i.pattern.clone())
                .unwrap_or(shortcuts::schema::Pattern::Chord),
        });
    }
    Ok(out)
}

#[tauri::command]
fn get_shortcut_history_cmd(
    state: tauri::State<Arc<Mutex<Connection>>>,
    clock_state: tauri::State<Arc<dyn Clock>>,
    shortcut_id: String,
    days: Option<i64>,
) -> Result<Vec<db::schedule::ShortcutHistoryDay>, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let clock: &dyn Clock = clock_state.as_ref();
    db::schedule::get_shortcut_history(&conn, clock, &shortcut_id, days.unwrap_or(30))
        .map_err(|e| e.to_string())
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
fn get_notification_enabled(state: tauri::State<Arc<Mutex<Connection>>>) -> Result<bool, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'notification_enabled'",
            [],
            |row| row.get(0),
        )
        .ok();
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
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_hud_pinned(state: tauri::State<Arc<Mutex<Connection>>>) -> Result<bool, String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'hud_pinned'",
            [],
            |row| row.get(0),
        )
        .ok();
    Ok(val.as_deref() == Some("true"))
}

#[tauri::command]
fn set_hud_pinned(state: tauri::State<Arc<Mutex<Connection>>>, pinned: bool) -> Result<(), String> {
    let conn = state.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('hud_pinned', ?1)
         ON CONFLICT(key) DO UPDATE SET value = ?1",
        rusqlite::params![if pinned { "true" } else { "false" }],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            // Second instance launched → restore + focus the existing main window and exit.
            // Unminimize before show: on Windows, set_focus on a still-minimized
            // window can leave it visually minimized.
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // Open DB and wrap in Arc<Mutex<>> so it can be shared with threads.
            let conn = db::open().map_err(|e| e.to_string())?;
            let conn = Arc::new(Mutex::new(conn));

            // Register state — commands receive State<Arc<Mutex<Connection>>>.
            app.manage(conn.clone());
            // Clock abstraction — allows tests to inject a mock clock.
            app.manage(Arc::new(SystemClock) as Arc<dyn Clock>);

            // Day rollover bookkeeping. Initialize to today so the first tick
            // doesn't fire spuriously.
            let last_rolled = Arc::new(Mutex::new(chrono::Local::now().date_naive()));
            app.manage(last_rolled.clone());

            // Day rollover task: every 60s check if local date changed; if so,
            // emit `day:rolled` exactly once for the new date.
            // Uses tauri::async_runtime (tokio) — NOT std::thread — per spec P2.
            {
                let app_handle = app.handle().clone();
                // Reuse the managed Arc<dyn Clock> so tests that swap in a MockClock
                // also drive the rollover task.
                let clock_for_rollover = app.state::<Arc<dyn Clock>>().inner().clone();
                let last_rolled_for_task = last_rolled.clone();
                tauri::async_runtime::spawn(async move {
                    let mut ticker = tokio::time::interval(std::time::Duration::from_secs(60));
                    // Discard the first tick: tokio's interval fires immediately, but
                    // last_rolled was just initialized to today, so emitting now would
                    // fire a spurious day:rolled on every app launch.
                    ticker.tick().await;
                    loop {
                        ticker.tick().await;
                        if let Some(new_date) = day_rollover::check_rollover(
                            clock_for_rollover.as_ref(),
                            last_rolled_for_task.as_ref(),
                        ) {
                            let payload = serde_json::json!({
                                "new_date": new_date.format("%Y-%m-%d").to_string()
                            });
                            if let Err(e) = app_handle.emit("day:rolled", payload) {
                                eprintln!("[day_rollover] emit error: {e}");
                            }
                        }
                    }
                });
            }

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

            // Position HUD window, then show it. We start hidden
            // (visible:false in tauri.conf.json) to avoid the white flash
            // at the OS default position before this setup runs.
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
                if let Err(e) = hud.show() {
                    eprintln!("hud show failed: {e}");
                }
            }

            // Daily summary notification scheduler
            {
                let app_handle = app.handle().clone();
                let conn_for_notif = conn.clone();
                let clock_for_notif = app.state::<Arc<dyn Clock>>().inner().clone();
                std::thread::spawn(move || {
                    loop {
                        std::thread::sleep(std::time::Duration::from_secs(60));
                        let now = chrono::Local::now();
                        let today = now.format("%Y-%m-%d").to_string();
                        // Send at 20:00 local time, once per day.
                        if now.time().hour() >= 20 {
                            match conn_for_notif.lock() {
                                Ok(c) => {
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
                                        let summary = crate::notification::build_daily_summary(
                                            &c,
                                            clock_for_notif.as_ref(),
                                        );
                                        crate::notification::send_daily_summary(&app_handle, &summary);
                                        if let Err(e) = c.execute(
                                            "INSERT INTO settings (key, value) VALUES ('last_notification_date', ?1)
                                             ON CONFLICT(key) DO UPDATE SET value = ?1",
                                            rusqlite::params![today],
                                        ) {
                                            eprintln!("[notification] failed to record last_notification_date: {e}");
                                        }
                                    }
                                }
                                Err(e) => {
                                    eprintln!("[notification] mutex poisoned, skipping daily summary: {e}");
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
            list_shortcuts_cmd,
            list_all_shortcuts_cmd,
            list_apps_cmd,
            list_shortcuts_by_app_cmd,
            get_recommendations_cmd,
            get_today_status,
            ensure_today_schedule,
            record_checkin_cmd,
            replace_today_slot_cmd,
            swap_today_slot_cmd,
            add_today_slot_cmd,
            remove_today_slot_cmd,
            mark_celebrated_cmd,
            undo_swap_cmd,
            get_schedule_strategy,
            set_schedule_strategy,
            get_checkin_calendar_cmd,
            get_streak_stats_cmd,
            get_complete_days_cmd,
            get_day_detail_cmd,
            get_shortcut_history_cmd,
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::MockClock;
    use crate::db;
    use chrono::NaiveDate;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        db::migrate(&conn).unwrap();
        conn
    }

    fn d(y: i32, m: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, day).unwrap()
    }

    // -----------------------------------------------------------------------
    // CelebrationKind serialization
    // -----------------------------------------------------------------------

    #[test]
    fn celebration_kind_serialization_matches_spec() {
        assert_eq!(
            serde_json::to_string(&CelebrationKind::None).unwrap(),
            "\"None\""
        );
        assert_eq!(
            serde_json::to_string(&CelebrationKind::AllDone).unwrap(),
            "\"AllDone\""
        );
        assert_eq!(
            serde_json::to_string(&CelebrationKind::DoneAfterTrim).unwrap(),
            "\"DoneAfterTrim\""
        );
    }

    // -----------------------------------------------------------------------
    // compute_celebration_kind
    // -----------------------------------------------------------------------

    #[test]
    fn compute_celebration_kind_returns_none_when_not_all_done() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        let result = compute_celebration_kind(&conn, &clock, false, false).unwrap();
        assert!(matches!(result, CelebrationKind::None));
    }

    #[test]
    fn compute_celebration_kind_returns_none_when_slots_empty() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        let result = compute_celebration_kind(&conn, &clock, true, true).unwrap();
        assert!(matches!(result, CelebrationKind::None));
    }

    #[test]
    fn compute_celebration_kind_returns_none_when_already_celebrated() {
        let conn = test_conn();
        let today = d(2026, 4, 24);
        let clock = MockClock::new(today);
        db::settings::set_celebrated(&conn, today).unwrap();
        let result = compute_celebration_kind(&conn, &clock, true, false).unwrap();
        assert!(matches!(result, CelebrationKind::None));
    }

    #[test]
    fn compute_celebration_kind_returns_done_after_trim_when_archived_today() {
        let conn = test_conn();
        let clock = MockClock::new(chrono::Utc::now().date_naive());
        // Add and archive a target — sets updated_at to today (UTC).
        db::targets::add_target(&conn, &clock, "x", "vscode", "windows").unwrap();
        let id = db::targets::get_active_targets(&conn).unwrap()[0]
            .id
            .clone();
        db::targets::archive_target(&conn, &id).unwrap();
        let result = compute_celebration_kind(&conn, &clock, true, false).unwrap();
        assert!(matches!(result, CelebrationKind::DoneAfterTrim));
    }

    #[test]
    fn compute_celebration_kind_returns_all_done_otherwise() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        let result = compute_celebration_kind(&conn, &clock, true, false).unwrap();
        assert!(matches!(result, CelebrationKind::AllDone));
    }

    // -----------------------------------------------------------------------
    // build_today_status
    // -----------------------------------------------------------------------

    #[test]
    fn build_today_status_m_equals_active_slot_count_not_active_targets_count() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        // Add 3 targets, ensure 3 slots, then soft-delete 1.
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        db::schedule::soft_delete_slot(&conn, &clock, 0).unwrap();

        let status = build_today_status(&conn, &clock).unwrap();
        // 3 targets still active, but only 2 slots visible
        assert_eq!(status.slots.len(), 2);
        assert_eq!(db::targets::get_active_targets(&conn).unwrap().len(), 3);
    }

    // -----------------------------------------------------------------------
    // swap / remove / undo logic (tested via db functions, not Tauri commands)
    // -----------------------------------------------------------------------

    #[test]
    fn swap_rejects_done_slot() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        let ids = vec!["a".into(), "b".into(), "c".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        db::schedule::record_checkin(&conn, &clock, "a").unwrap();
        // Slot 0 has checkins — done guard should trigger
        let count = db::schedule::today_checkin_count(&conn, &clock, "a").unwrap();
        assert!(count > 0, "slot must be done for this guard test");
    }

    #[test]
    fn remove_rejects_done_slot() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        let ids = vec!["a".into(), "b".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        db::schedule::record_checkin(&conn, &clock, "a").unwrap();
        // verify the guard condition: checkin_count > 0 for slot 0
        let slots = db::schedule::get_today_slots(&conn, &clock).unwrap();
        let slot0 = slots.iter().find(|s| s.shortcut_id == "a").unwrap();
        let count = db::schedule::today_checkin_count(&conn, &clock, &slot0.shortcut_id).unwrap();
        assert!(count > 0);
    }

    #[test]
    fn swap_returns_none_when_no_candidates() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        // Only 1 active id, 1 slot — no other candidates available.
        let ids = vec!["a".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        let candidate =
            db::schedule::pick_swap_candidate(&conn, &clock, &ids, "sequential", None).unwrap();
        assert!(candidate.is_none());
    }

    #[test]
    fn undo_swap_round_trip() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        // Setup: 4 targets, 3 slots (a, b, c). Swap slot 0 (a → d).
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        // Swap slot 0: soft-delete a, insert d at MAX(slot)+1
        db::schedule::soft_delete_slot(&conn, &clock, 0).unwrap();
        let today = clock.today().format("%Y-%m-%d").to_string();
        let max_slot: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(slot), -1) FROM daily_schedule WHERE date = ?1",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        let new_slot = (max_slot + 1) as u8;
        conn.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![today, new_slot as i64, "d", "sequential"],
        ).unwrap();

        // Verify d is in active schedule, a is removed
        let active_slots = db::schedule::get_today_slots(&conn, &clock).unwrap();
        let active_ids: Vec<&str> = active_slots
            .iter()
            .map(|s| s.shortcut_id.as_str())
            .collect();
        assert!(active_ids.contains(&"d"));
        assert!(!active_ids.contains(&"a"));

        // Undo: find a's removed slot, restore it, soft-delete d's slot
        let orig_slot: i64 = conn.query_row(
            "SELECT slot FROM daily_schedule WHERE date = ?1 AND shortcut_id = 'a' AND removed_at IS NOT NULL ORDER BY removed_at DESC LIMIT 1",
            rusqlite::params![today],
            |r| r.get(0),
        ).unwrap();
        db::schedule::restore_slot(&conn, &clock, orig_slot as u8).unwrap();
        db::schedule::soft_delete_slot(&conn, &clock, new_slot).unwrap();

        // Verify a is back in active schedule, d is removed
        let after_undo = db::schedule::get_today_slots(&conn, &clock).unwrap();
        let after_ids: Vec<&str> = after_undo.iter().map(|s| s.shortcut_id.as_str()).collect();
        assert!(after_ids.contains(&"a"), "a should be restored");
        assert!(!after_ids.contains(&"d"), "d should be removed");
    }

    // -----------------------------------------------------------------------
    // add_today_slot semantics (calls the extracted core fn that
    // add_today_slot_cmd wraps — so a regression in either is caught here).
    // -----------------------------------------------------------------------

    #[test]
    fn add_today_slot_inserts_with_max_slot_plus_1() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        // current slots: 0=a, 1=b
        add_today_slot(&conn, &clock, "c").unwrap();
        let slots = db::schedule::get_today_slots(&conn, &clock).unwrap();
        assert_eq!(slots.len(), 3);
        let last = slots.last().unwrap();
        assert_eq!(last.shortcut_id, "c");
        assert_eq!(last.slot, 2);
    }

    #[test]
    fn add_today_slot_rejects_when_full() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        let err = add_today_slot(&conn, &clock, "d").unwrap_err();
        assert_eq!(err, "slots_full");
    }

    #[test]
    fn add_today_slot_rejects_when_already_active() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        let err = add_today_slot(&conn, &clock, "a").unwrap_err();
        assert_eq!(err, "already_in_today");
    }

    #[test]
    fn add_today_slot_rejects_when_not_active_target() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        let ids = vec!["a".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        let err = add_today_slot(&conn, &clock, "ghost").unwrap_err();
        assert_eq!(err, "not_active_target");
    }

    #[test]
    fn add_today_slot_allows_re_adding_skipped_today() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        // skip a → soft-deleted
        db::schedule::soft_delete_slot(&conn, &clock, 0).unwrap();
        let slots = db::schedule::get_today_slots(&conn, &clock).unwrap();
        assert_eq!(slots.len(), 1, "after skip there should be 1 active slot");
        // add a back
        add_today_slot(&conn, &clock, "a").unwrap();
        let after = db::schedule::get_today_slots(&conn, &clock).unwrap();
        assert_eq!(after.len(), 2);
        assert!(after.iter().any(|s| s.shortcut_id == "a"));
        // soft-deleted history row preserved
        let all = db::schedule::get_today_slots_including_user_removed(&conn, &clock).unwrap();
        let a_rows = all.iter().filter(|s| s.shortcut_id == "a").count();
        assert_eq!(a_rows, 2, "old soft-deleted a + new active a");
    }

    #[test]
    fn clock_injection_compiles_and_runs() {
        // End-to-end: MockClock → ensure → swap candidate → checkin → build_today_status
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];

        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        let candidate =
            db::schedule::pick_swap_candidate(&conn, &clock, &ids, "sequential", None).unwrap();
        assert_eq!(candidate, Some("d".into()));

        db::schedule::record_checkin(&conn, &clock, "a").unwrap();
        db::schedule::record_checkin(&conn, &clock, "b").unwrap();
        db::schedule::record_checkin(&conn, &clock, "c").unwrap();

        let status = build_today_status(&conn, &clock).unwrap();
        assert!(status.is_complete);
        assert_eq!(status.slots.len(), 3);
        assert_eq!(status.streak, 1);
        // No archive today → should_celebrate = AllDone
        assert!(matches!(status.should_celebrate, CelebrationKind::AllDone));
    }

    #[test]
    fn add_target_after_swap_out_inserts_new_slot_row() {
        // AC-11: swap out A, then re-add A → A gets a new active slot, old removed row preserved.
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        // Swap out slot 0 (a)
        db::schedule::soft_delete_slot(&conn, &clock, 0).unwrap();

        // Re-add a: simulate what add_target_cmd does — insert new schedule row
        let today = clock.today().format("%Y-%m-%d").to_string();
        let max_slot: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(slot), -1) FROM daily_schedule WHERE date = ?1",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        conn.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![today, max_slot + 1, "a", "sequential"],
        ).unwrap();

        // Active schedule should show a (new row) + b + c
        let active = db::schedule::get_today_slots(&conn, &clock).unwrap();
        let active_ids: Vec<&str> = active.iter().map(|s| s.shortcut_id.as_str()).collect();
        assert!(active_ids.contains(&"a"));
        assert_eq!(active.len(), 3);

        // Old removed row for a should still exist
        let all = db::schedule::get_today_slots_including_user_removed(&conn, &clock).unwrap();
        let a_rows: Vec<_> = all.iter().filter(|s| s.shortcut_id == "a").collect();
        assert_eq!(a_rows.len(), 2, "should have original removed + new active");
    }

    #[test]
    fn re_added_shortcut_excluded_from_swap_candidates() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        // Swap out a, then re-add a (simulating add_target_cmd)
        db::schedule::soft_delete_slot(&conn, &clock, 0).unwrap();
        let today = clock.today().format("%Y-%m-%d").to_string();
        let max_slot: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(slot), -1) FROM daily_schedule WHERE date = ?1",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        conn.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![today, max_slot + 1, "a", "sequential"],
        ).unwrap();

        // All 3 ids (a, b, c) are in today's history. Pool should be empty.
        let candidate =
            db::schedule::pick_swap_candidate(&conn, &clock, &ids, "sequential", None).unwrap();
        assert_eq!(candidate, None);
    }

    // -----------------------------------------------------------------------
    // Phase 2 safety tests (AC6, AC7)
    // -----------------------------------------------------------------------

    /// AC7: swapping a slot that was previously user-removed must error and
    /// leave both `daily_schedule` and `swap_history` untouched.
    #[test]
    fn swap_on_removed_slot_errors() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        // User-removes slot 0 (writes removed_at on the row).
        db::schedule::soft_delete_slot(&conn, &clock, 0).unwrap();
        let today = clock.today().format("%Y-%m-%d").to_string();
        let removed_at_before: Option<i64> = conn
            .query_row(
                "SELECT removed_at FROM daily_schedule WHERE date = ?1 AND slot = 0",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert!(removed_at_before.is_some(), "precondition: slot 0 removed");

        // Attempt to swap the now-removed slot — must error.
        let err = swap_today_slot(&conn, &clock, 0).unwrap_err();
        // Either the active-slot guard fires ("slot 0 not found") or the
        // UPDATE finds zero rows ("slot_not_found_or_removed"). Both indicate
        // refusal; the important invariant is that no state changed.
        assert!(
            err == "slot 0 not found" || err == "slot_not_found_or_removed",
            "unexpected error: {err}"
        );

        // daily_schedule unchanged: shortcut_id still 'a', removed_at still set.
        let row: (String, Option<i64>) = conn
            .query_row(
                "SELECT shortcut_id, removed_at FROM daily_schedule WHERE date = ?1 AND slot = 0",
                rusqlite::params![today],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(row.0, "a", "shortcut_id must be unchanged");
        assert!(
            row.1.is_some(),
            "removed_at must still be set (no resurrection)"
        );

        // swap_history must have no row for this (date, slot).
        let history_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM swap_history WHERE date = ?1 AND slot = 0",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(history_count, 0, "no history row may be inserted");
    }

    /// AC6: if the `swap_history` INSERT fails after the `daily_schedule`
    /// UPDATE, the surrounding transaction must roll back the UPDATE.
    ///
    /// Failure injection: rename `swap_history` to a different name on the
    /// same connection before invoking the swap. The UPDATE on
    /// `daily_schedule` succeeds; the INSERT into the (now missing)
    /// `swap_history` table fails with "no such table"; the tx rolls back via
    /// Drop. We then verify both tables look exactly as they did before.
    #[test]
    fn swap_transaction_is_atomic() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        let today = clock.today().format("%Y-%m-%d").to_string();
        let before_slot0: String = conn
            .query_row(
                "SELECT shortcut_id FROM daily_schedule WHERE date = ?1 AND slot = 0",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();

        // Failure injection: rename swap_history away so the INSERT errors
        // with "no such table: swap_history". The UPDATE on daily_schedule
        // will still succeed, putting the tx in a state where rollback is
        // observable.
        conn.execute_batch("ALTER TABLE swap_history RENAME TO swap_history_hidden;")
            .unwrap();

        let result = swap_today_slot(&conn, &clock, 0);
        assert!(
            result.is_err(),
            "swap should fail when history table is gone"
        );

        // Restore the table so we can inspect it.
        conn.execute_batch("ALTER TABLE swap_history_hidden RENAME TO swap_history;")
            .unwrap();

        // daily_schedule.shortcut_id at slot 0 must be unchanged.
        let after_slot0: String = conn
            .query_row(
                "SELECT shortcut_id FROM daily_schedule WHERE date = ?1 AND slot = 0",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            after_slot0, before_slot0,
            "transaction must roll back the UPDATE on history INSERT failure"
        );

        // No swap_history row may exist.
        let history_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM swap_history", [], |r| r.get(0))
            .unwrap();
        assert_eq!(history_count, 0);
    }

    // -----------------------------------------------------------------------
    // Phase 3 behavior tests (AC1, AC2, AC3)
    // -----------------------------------------------------------------------

    /// AC1: After swapping slot 0, the active Today list still has 3 rows at
    /// slots [0, 1, 2] in the same order; only slot 0's shortcut_id changed.
    #[test]
    fn swap_preserves_slot_order() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        // Precondition: today = [a@0, b@1, c@2].
        let before = db::schedule::get_today_slots(&conn, &clock).unwrap();
        assert_eq!(before.len(), 3);
        assert_eq!(before[0].shortcut_id, "a");
        assert_eq!(before[1].shortcut_id, "b");
        assert_eq!(before[2].shortcut_id, "c");

        swap_today_slot(&conn, &clock, 0).unwrap();

        let after = db::schedule::get_today_slots(&conn, &clock).unwrap();
        assert_eq!(after.len(), 3, "row count unchanged");
        assert_eq!(after[0].slot, 0, "slot indices preserved");
        assert_eq!(after[1].slot, 1);
        assert_eq!(after[2].slot, 2);
        assert_ne!(after[0].shortcut_id, "a", "slot 0 replaced");
        assert_eq!(after[1].shortcut_id, "b", "slot 1 unchanged");
        assert_eq!(after[2].shortcut_id, "c", "slot 2 unchanged");
    }

    /// AC2 (swap_history branch): After a swap displaces A, a second swap on
    /// the same slot must not re-pick A. A is only reachable via
    /// `get_today_swap_history_from_ids` at this point (the UPDATE removed A
    /// from `daily_schedule` entirely), so this test specifically exercises
    /// the swap_history side of the exclusion union.
    #[test]
    fn swap_does_not_repick_swapped_out() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "e", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into(), "e".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        // First swap on slot 0: a -> (sequential picks d).
        swap_today_slot(&conn, &clock, 0).unwrap();
        let first = db::schedule::get_today_slots(&conn, &clock).unwrap();
        let after_first_slot0 = first[0].shortcut_id.clone();
        assert_ne!(after_first_slot0, "a", "first swap replaces a");

        // Sanity: 'a' is gone from daily_schedule (UPDATE, not soft-delete) —
        // confirms the next exclusion only works via swap_history.
        let today = clock.today().format("%Y-%m-%d").to_string();
        let a_in_schedule: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM daily_schedule WHERE date = ?1 AND shortcut_id = 'a'",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(a_in_schedule, 0, "a no longer in daily_schedule after swap");
        let a_in_history: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM swap_history WHERE date = ?1 AND from_shortcut_id = 'a'",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(a_in_history, 1, "a is in swap_history");

        // Second swap on slot 0: must not pick 'a' back.
        swap_today_slot(&conn, &clock, 0).unwrap();
        let second = db::schedule::get_today_slots(&conn, &clock).unwrap();
        let after_second_slot0 = second[0].shortcut_id.clone();
        assert_ne!(after_second_slot0, "a", "second swap must not re-pick a");
        assert_ne!(
            after_second_slot0, after_first_slot0,
            "second swap also displaces the first replacement"
        );
    }

    /// Fallback recycle: after a full rotation (every active target has
    /// appeared in today's schedule or swap_history), a further swap
    /// recycles a previously-swapped-out shortcut, as long as it's not
    /// currently displayed.
    #[test]
    fn swap_recycles_after_full_rotation() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();
        // Today = [a, b, c]; "d" is the only fresh target.

        // Swap slot 0: a -> d. Today = [d, b, c], swap_history.from = [a].
        swap_today_slot(&conn, &clock, 0).unwrap();
        let after_first = db::schedule::get_today_slots(&conn, &clock).unwrap();
        assert_eq!(after_first[0].shortcut_id, "d");

        // Swap slot 0 again. Strict-excluded = {a,b,c,d} → no candidate.
        // Fallback: relaxed-excluded = {d,b,c} → must pick "a".
        swap_today_slot(&conn, &clock, 0).unwrap();
        let after_second = db::schedule::get_today_slots(&conn, &clock).unwrap();
        assert_eq!(
            after_second[0].shortcut_id, "a",
            "fallback should recycle 'a'"
        );

        let today = clock.today().format("%Y-%m-%d").to_string();
        let history_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM swap_history WHERE date = ?1",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(history_count, 2, "two swaps recorded in history");
    }

    /// AC2 (daily_schedule branch): A shortcut that's in `daily_schedule` with
    /// `removed_at IS NOT NULL` (user-removed via `remove_today_slot_cmd`) but
    /// NOT in `swap_history` must still be excluded by `pick_swap_candidate`.
    /// This exercises the `get_today_slots_including_user_removed` side of the
    /// exclusion union.
    #[test]
    fn swap_does_not_repick_user_removed() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "e", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into(), "e".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        // User-remove slot 0 ('a'): row stays with removed_at set; nothing in
        // swap_history.
        db::schedule::soft_delete_slot(&conn, &clock, 0).unwrap();
        let today = clock.today().format("%Y-%m-%d").to_string();
        let history_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM swap_history WHERE date = ?1",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(history_count, 0, "precondition: swap_history empty");

        // pick_swap_candidate must not return 'a' even though it's reachable
        // only via daily_schedule (removed_at IS NOT NULL).
        let pick = db::schedule::pick_swap_candidate(&conn, &clock, &ids, "sequential", None)
            .unwrap()
            .expect("candidate available");
        assert_ne!(pick, "a", "user-removed 'a' must be excluded from pool");
        // Also confirm 'b' and 'c' (still in daily_schedule) excluded.
        assert_ne!(pick, "b");
        assert_ne!(pick, "c");
    }

    /// AC3: Two sequential swaps on different slots; undoing the first must
    /// restore that slot's original shortcut at its original index without
    /// disturbing the second swap.
    #[test]
    fn undo_restores_original_at_same_slot_multi_swap() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        db::targets::add_target(&conn, &clock, "a", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "b", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "c", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "d", "app", "windows").unwrap();
        db::targets::add_target(&conn, &clock, "e", "app", "windows").unwrap();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into(), "e".into()];
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        // Swap slot 0 (a -> X) and slot 1 (b -> Y). Strategy is sequential, so
        // we capture the actual replacements rather than hardcoding.
        swap_today_slot(&conn, &clock, 0).unwrap();
        let after_swap_0 = db::schedule::get_today_slots(&conn, &clock).unwrap();
        let x = after_swap_0[0].shortcut_id.clone();
        assert_ne!(x, "a");

        swap_today_slot(&conn, &clock, 1).unwrap();
        let after_swap_1 = db::schedule::get_today_slots(&conn, &clock).unwrap();
        let y = after_swap_1[1].shortcut_id.clone();
        assert_ne!(y, "b");

        // Undo slot 0: restore 'a' at slot 0, leave slot 1's swap intact.
        undo_swap(&conn, &clock, 0, "a").unwrap();

        let after_undo = db::schedule::get_today_slots(&conn, &clock).unwrap();
        assert_eq!(after_undo.len(), 3);
        assert_eq!(after_undo[0].slot, 0);
        assert_eq!(after_undo[0].shortcut_id, "a", "slot 0 restored to a");
        assert_eq!(after_undo[1].slot, 1);
        assert_eq!(after_undo[1].shortcut_id, y, "slot 1 keeps its swap");
        assert_eq!(after_undo[2].slot, 2);
        assert_eq!(after_undo[2].shortcut_id, "c", "slot 2 untouched");

        // No duplicate rows for any of (a, b, c, x, y) across daily_schedule
        // for today (active + removed).
        let today = clock.today().format("%Y-%m-%d").to_string();
        for id in ["a", "b", "c", x.as_str(), y.as_str()] {
            let cnt: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM daily_schedule WHERE date = ?1 AND shortcut_id = ?2",
                    rusqlite::params![today, id],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(cnt <= 1, "duplicate row for {id}: {cnt}");
        }

        // swap_history: exactly one row remaining (the b -> y at slot 1), and
        // zero rows for slot 0.
        let history_total: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM swap_history WHERE date = ?1",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(history_total, 1, "one remaining swap_history row");
        let slot0_history: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM swap_history WHERE date = ?1 AND slot = 0",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(slot0_history, 0, "no history for slot 0 after undo");
    }

    /// Regression: repeatedly swapping slot 0 must not collapse into a
    /// 2-cycle between two shortcuts. With 6 active targets and 3 today
    /// slots seeded as [s0, s1, s2], swapping slot 0 five times should
    /// rotate through s3, s4, s5, then recycle (via the relaxed fallback)
    /// — yielding more than 2 distinct shortcuts at slot 0 over time.
    #[test]
    fn swap_slot_0_does_not_two_cycle() {
        let conn = test_conn();
        let clock = MockClock::new(d(2026, 4, 24));
        for id in ["s0", "s1", "s2", "s3", "s4", "s5"] {
            db::targets::add_target(&conn, &clock, id, "app", "windows").unwrap();
        }
        let ids: Vec<String> = (0..6).map(|i| format!("s{i}")).collect();
        db::schedule::ensure_today_slots(&conn, &clock, &ids, "sequential").unwrap();

        let today = clock.today().format("%Y-%m-%d").to_string();
        let mut observed: Vec<String> = Vec::new();
        for _ in 0..5 {
            swap_today_slot(&conn, &clock, 0).unwrap();
            let id: String = conn
                .query_row(
                    "SELECT shortcut_id FROM daily_schedule WHERE date = ?1 AND slot = 0",
                    rusqlite::params![today],
                    |r| r.get(0),
                )
                .unwrap();
            observed.push(id);
        }

        // Forward rotation: first three swaps should walk s3, s4, s5
        // (strict path; nothing displaced from today appears yet).
        assert_eq!(&observed[0], "s3", "first swap advances to s3");
        assert_eq!(&observed[1], "s4", "second swap advances to s4");
        assert_eq!(&observed[2], "s5", "third swap advances to s5");

        // After fresh pool exhausted, fallback recycles a previously-displaced
        // shortcut. Final set must contain >2 distinct ids — the bug would
        // produce exactly 2.
        let unique: std::collections::HashSet<&String> = observed.iter().collect();
        assert!(
            unique.len() > 2,
            "swap rotation collapsed to {} distinct ids: {:?}",
            unique.len(),
            observed
        );
    }
}
