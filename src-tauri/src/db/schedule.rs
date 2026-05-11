use crate::clock::Clock;
use rusqlite::{Connection, Result};

fn schedule_err(msg: impl Into<String>) -> rusqlite::Error {
    rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_MISUSE),
        Some(msg.into()),
    )
}

pub const MAX_SLOTS: u8 = 3;

// CONTRACT: Swap updates a slot's `shortcut_id` IN PLACE — the (date, slot) row
// identity is preserved, so visible Today order doesn't shuffle on swap. The
// only INSERT path into `daily_schedule` is `add_today_slot_cmd`, which still
// uses MAX(slot)+1 (plus the initial fill by `ensure_today_slots`). Slot values
// for a given date therefore stay within `[0, MAX_SLOTS)` in normal use.
//
// `removed_at` is now written ONLY by `remove_today_slot_cmd` (explicit user
// removal). Pre-swap shortcut history (for anti-repick and undo) lives in the
// separate `swap_history` table; see `db/mod.rs` schema v4.
#[derive(Debug, serde::Serialize, serde::Deserialize, Clone)]
pub struct DailyScheduleSlot {
    pub date: String,
    pub slot: u8,
    pub shortcut_id: String,
    pub strategy: String,
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct CheckinRecord {
    pub id: i64,
    pub shortcut_id: String,
    pub checked_at: String,
}

/// Returns today's active schedule slots in slot order.
///
/// INVARIANT: `removed_at IS NULL` means the slot is active for today.
/// `removed_at IS NOT NULL` means the slot was explicitly user-removed today
/// via `remove_today_slot_cmd` (swap no longer writes `removed_at`; see the
/// contract comment at the top of this file). The row is retained so
/// `pick_swap_candidate` won't re-suggest a shortcut the user already saw
/// today.
pub fn get_today_slots(conn: &Connection, clock: &dyn Clock) -> Result<Vec<DailyScheduleSlot>> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare(
        "SELECT date, slot, shortcut_id, strategy FROM daily_schedule \
         WHERE date = ?1 AND removed_at IS NULL ORDER BY slot ASC",
    )?;
    let rows = stmt.query_map(rusqlite::params![today], |row| {
        Ok(DailyScheduleSlot {
            date: row.get(0)?,
            slot: row.get::<_, i64>(1)? as u8,
            shortcut_id: row.get(2)?,
            strategy: row.get(3)?,
        })
    })?;
    rows.collect()
}

/// Returns today's schedule rows including user-removed ones (`removed_at IS
/// NOT NULL`). `removed_at` is now written only by `remove_today_slot_cmd`
/// (explicit user removal); swap history lives in `swap_history`. Used by
/// `pick_swap_candidate` to compute "shortcuts that already appeared today".
pub fn get_today_slots_including_user_removed(
    conn: &Connection,
    clock: &dyn Clock,
) -> Result<Vec<DailyScheduleSlot>> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare(
        "SELECT date, slot, shortcut_id, strategy FROM daily_schedule \
         WHERE date = ?1 ORDER BY slot ASC",
    )?;
    let rows = stmt.query_map(rusqlite::params![today], |row| {
        Ok(DailyScheduleSlot {
            date: row.get(0)?,
            slot: row.get::<_, i64>(1)? as u8,
            shortcut_id: row.get(2)?,
            strategy: row.get(3)?,
        })
    })?;
    rows.collect()
}

/// Returns `from_shortcut_id` values from today's `swap_history` rows — the
/// set of shortcuts that have been displaced by a swap today. Used together
/// with `get_today_slots_including_user_removed` to build the anti-repick
/// exclusion set in `pick_swap_candidate`.
pub fn get_today_swap_history_from_ids(
    conn: &Connection,
    clock: &dyn Clock,
) -> Result<Vec<String>> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare("SELECT from_shortcut_id FROM swap_history WHERE date = ?1")?;
    let rows = stmt.query_map(rusqlite::params![today], |row| row.get::<_, String>(0))?;
    rows.collect()
}

/// Mark today's slot as user-removed by setting `removed_at` to now.
///
/// Only `remove_today_slot_cmd` calls this. Swap no longer writes `removed_at`
/// — see the contract comment at the top of this file.
pub fn soft_delete_slot(conn: &Connection, clock: &dyn Clock, slot: u8) -> Result<()> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    let now_ts = clock.now().timestamp();
    conn.execute(
        "UPDATE daily_schedule SET removed_at = ?1 \
         WHERE date = ?2 AND slot = ?3",
        rusqlite::params![now_ts, today, slot as i64],
    )?;
    Ok(())
}

/// Restore a previously soft-deleted slot by clearing `removed_at`.
pub fn restore_slot(conn: &Connection, clock: &dyn Clock, slot: u8) -> Result<()> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    conn.execute(
        "UPDATE daily_schedule SET removed_at = NULL \
         WHERE date = ?1 AND slot = ?2",
        rusqlite::params![today, slot as i64],
    )?;
    Ok(())
}

/// Pick a swap candidate from `active_ids`.
///
/// Strict path: exclude anything that has appeared in today's schedule —
/// the union of `get_today_slots_including_user_removed` (active OR
/// user-removed rows) and `get_today_swap_history_from_ids` (shortcuts
/// previously displaced today).
///
/// Fallback path: if the strict pool is exhausted (i.e. every active
/// target has already had a turn today), retry with a relaxed exclusion
/// set containing only the shortcuts currently visible in Today's active
/// slots. This recycles previously-swapped-out shortcuts after a full
/// rotation while guaranteeing the pick is never a currently-displayed
/// shortcut.
///
/// Returns None only when neither path can produce a candidate (e.g. the
/// active pool equals the currently-displayed set).
///
/// `anchor` is the slot-aware start hint for the sequential strategy and the
/// tiebreaker for the weakest strategy. Callers performing a swap on a
/// specific slot pass `Some(current_shortcut_id)` so iteration advances from
/// THAT slot's current shortcut, preventing the 2-cycle that occurs when the
/// global "last scheduled" anchor is fixed (e.g. always slot 2). When
/// `anchor` is `None`, the legacy `last_scheduled_shortcut` global anchor is
/// used — preserving existing `ensure_today_slots` behavior.
pub fn pick_swap_candidate(
    conn: &Connection,
    clock: &dyn Clock,
    active_ids: &[String],
    strategy: &str,
    anchor: Option<&str>,
) -> Result<Option<String>> {
    let strict = build_strict_history(conn, clock)?;
    let relaxed = build_active_today_ids(conn, clock)?;
    let effective_anchor: Option<String> = match anchor {
        Some(a) => Some(a.to_string()),
        None => last_scheduled_shortcut(conn)?,
    };

    let pick = |used: &[String]| -> Result<Option<String>> {
        match strategy {
            "weakest" => pick_weakest(conn, active_ids, used, effective_anchor.as_deref()),
            _ => Ok(pick_sequential(
                active_ids,
                used,
                effective_anchor.as_deref(),
            )),
        }
    };

    if let Some(id) = pick(&strict)? {
        return Ok(Some(id));
    }
    pick(&relaxed)
}

/// Union of today's `daily_schedule` rows (active + user-removed) and
/// today's `swap_history.from_shortcut_id` — the strict exclusion set.
fn build_strict_history(conn: &Connection, clock: &dyn Clock) -> Result<Vec<String>> {
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    for s in get_today_slots_including_user_removed(conn, clock)? {
        seen.insert(s.shortcut_id);
    }
    for id in get_today_swap_history_from_ids(conn, clock)? {
        seen.insert(id);
    }
    Ok(seen.into_iter().collect())
}

/// Shortcut ids currently displayed in today's active slots — the relaxed
/// exclusion set used as a fallback.
fn build_active_today_ids(conn: &Connection, clock: &dyn Clock) -> Result<Vec<String>> {
    Ok(get_today_slots(conn, clock)?
        .into_iter()
        .map(|s| s.shortcut_id)
        .collect())
}

/// Most-recent `daily_schedule.shortcut_id` (across all dates), used as
/// the sequential-strategy anchor.
fn last_scheduled_shortcut(conn: &Connection) -> Result<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT shortcut_id FROM daily_schedule ORDER BY date DESC, slot DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .ok())
}

fn pick_sequential(
    active_ids: &[String],
    used: &[String],
    last_scheduled: Option<&str>,
) -> Option<String> {
    if active_ids.is_empty() {
        return None;
    }
    let start = match last_scheduled {
        None => 0,
        Some(id) => active_ids
            .iter()
            .position(|x| x == id)
            .map(|p| (p + 1) % active_ids.len())
            .unwrap_or(0),
    };
    for offset in 0..active_ids.len() {
        let idx = (start + offset) % active_ids.len();
        if !used.contains(&active_ids[idx]) {
            return Some(active_ids[idx].clone());
        }
    }
    None
}

fn pick_weakest(
    conn: &Connection,
    active_ids: &[String],
    used: &[String],
    anchor: Option<&str>,
) -> Result<Option<String>> {
    if active_ids.is_empty() {
        return Ok(None);
    }
    let mut counts: std::collections::HashMap<String, i64> =
        active_ids.iter().map(|id| (id.clone(), 0)).collect();
    let mut stmt =
        conn.prepare("SELECT shortcut_id, COUNT(*) FROM checkins GROUP BY shortcut_id")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    })?;
    for r in rows {
        let (id, cnt) = r?;
        if counts.contains_key(&id) {
            counts.insert(id, cnt);
        }
    }
    // Determine min count among eligible (non-used) candidates.
    let min_count = active_ids
        .iter()
        .filter(|id| !used.contains(id))
        .map(|id| counts.get(id).copied().unwrap_or(0))
        .min();
    let min_count = match min_count {
        Some(m) => m,
        None => return Ok(None),
    };
    // Anchor-aware iteration: start at pos(anchor)+1 and walk the active list,
    // returning the first eligible candidate matching min_count. This prevents
    // the deterministic 2-cycle that occurs when `used` is bounded and the
    // weakest tie always resolves to the same id. Falls back to start=0 when
    // anchor is None or not found.
    let start = match anchor {
        None => 0,
        Some(id) => active_ids
            .iter()
            .position(|x| x == id)
            .map(|p| (p + 1) % active_ids.len())
            .unwrap_or(0),
    };
    for offset in 0..active_ids.len() {
        let idx = (start + offset) % active_ids.len();
        let id = &active_ids[idx];
        if used.contains(id) {
            continue;
        }
        if counts.get(id).copied().unwrap_or(0) == min_count {
            return Ok(Some(id.clone()));
        }
    }
    Ok(None)
}

/// Ensure today has up to MAX_SLOTS rows. Returns current slots in slot order.
/// If today already has rows, returns them as-is.
pub fn ensure_today_slots(
    conn: &Connection,
    clock: &dyn Clock,
    active_ids: &[String],
    strategy: &str,
) -> Result<Vec<DailyScheduleSlot>> {
    let existing = get_today_slots(conn, clock)?;
    if !existing.is_empty() {
        return Ok(existing);
    }

    let today = clock.today().format("%Y-%m-%d").to_string();
    let last_scheduled: Option<String> = conn
        .query_row(
            "SELECT shortcut_id FROM daily_schedule ORDER BY date DESC, slot DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .ok();

    let mut used: Vec<String> = Vec::new();
    let target_count = std::cmp::min(MAX_SLOTS as usize, active_ids.len());

    let tx = conn.unchecked_transaction()?;
    for slot_idx in 0..target_count {
        let pick = match strategy {
            // Anchor=None preserves pre-existing weakest behavior in
            // ensure_today_slots (initial fill is not subject to the swap
            // 2-cycle bug). Sequential continues to use the global
            // last_scheduled anchor as before.
            "weakest" => pick_weakest(&tx, active_ids, &used, None)?,
            _ => pick_sequential(active_ids, &used, last_scheduled.as_deref()),
        };
        if let Some(id) = pick {
            tx.execute(
                "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![today, slot_idx as i64, id, strategy],
            )?;
            used.push(id);
        }
    }
    tx.commit()?;
    get_today_slots(conn, clock)
}

/// Delete all of today's slots that have no check-ins yet.
/// Returns the number of rows removed. Slots with check-ins are preserved
/// to keep streak/history accurate.
pub fn clear_today_unchecked_slots(conn: &Connection, clock: &dyn Clock) -> Result<usize> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    let removed = conn.execute(
        "DELETE FROM daily_schedule
         WHERE date = ?1
           AND shortcut_id NOT IN (
             SELECT shortcut_id FROM checkins WHERE date(checked_at) = ?1
           )",
        rusqlite::params![today],
    )?;
    Ok(removed)
}

// DEPRECATED: Remove once the UI has fully migrated to swap_today_slot_cmd.
/// Sets the shortcut at the given slot to a new shortcut id, marking the slot
/// as user-replaced. Errors if the slot doesn't exist or has already been
/// checked in today. Caller is responsible for picking the new shortcut id
/// (e.g. randomly from the user's preferred app library).
pub fn set_today_slot(
    conn: &Connection,
    clock: &dyn Clock,
    slot: u8,
    new_shortcut_id: &str,
) -> Result<DailyScheduleSlot> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    let slots = get_today_slots(conn, clock)?;
    let target_slot = slots
        .iter()
        .find(|s| s.slot == slot)
        .ok_or_else(|| schedule_err(format!("slot {} not found", slot)))?;

    let count = today_checkin_count(conn, clock, &target_slot.shortcut_id)?;
    if count > 0 {
        return Err(schedule_err(format!(
            "slot {} already checked in today",
            slot
        )));
    }

    conn.execute(
        "UPDATE daily_schedule SET shortcut_id = ?1, strategy = 'manual' WHERE date = ?2 AND slot = ?3", // ALLOW-LEGACY-MANUAL: deprecated set_today_slot path; removed in P3
        rusqlite::params![new_shortcut_id, today, slot as i64],
    )?;

    let updated = get_today_slots(conn, clock)?
        .into_iter()
        .find(|s| s.slot == slot)
        .ok_or_else(|| schedule_err(format!("slot {} disappeared after update", slot)))?;
    Ok(updated)
}

/// Records a check-in for the given shortcut.
pub fn record_checkin(conn: &Connection, clock: &dyn Clock, shortcut_id: &str) -> Result<i64> {
    let now = clock.now().format("%Y-%m-%dT%H:%M:%S").to_string();
    conn.execute(
        "INSERT INTO checkins (shortcut_id, checked_at) VALUES (?1, ?2)",
        rusqlite::params![shortcut_id, now],
    )?;
    Ok(conn.last_insert_rowid())
}

/// Count of checkins today for the given shortcut.
pub fn today_checkin_count(conn: &Connection, clock: &dyn Clock, shortcut_id: &str) -> Result<i64> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    conn.query_row(
        "SELECT COUNT(*) FROM checkins WHERE shortcut_id = ?1 AND date(checked_at) = ?2",
        rusqlite::params![shortcut_id, today],
        |row| row.get(0),
    )
}

/// True if today has at least 1 slot AND every slot has ≥1 checkin.
pub fn is_today_complete(conn: &Connection, clock: &dyn Clock) -> Result<bool> {
    let slots = get_today_slots(conn, clock)?;
    if slots.is_empty() {
        return Ok(false);
    }
    for s in &slots {
        if today_checkin_count(conn, clock, &s.shortcut_id)? == 0 {
            return Ok(false);
        }
    }
    Ok(true)
}

// INVARIANT: Must not JOIN or read shortcut_targets. Streak calculation must
// be based solely on the daily_schedule snapshot.
/// Returns true iff a given date has at least 1 schedule slot AND every slot had ≥1 checkin on that date.
fn date_was_complete(conn: &Connection, date: &str) -> Result<bool> {
    let mut stmt = conn.prepare("SELECT shortcut_id FROM daily_schedule WHERE date = ?1")?;
    let slots: Vec<String> = stmt
        .query_map(rusqlite::params![date], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>>>()?;
    if slots.is_empty() {
        return Ok(false);
    }
    for s in &slots {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM checkins WHERE shortcut_id = ?1 AND date(checked_at) = ?2",
            rusqlite::params![s, date],
            |row| row.get(0),
        )?;
        if count == 0 {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Streak: consecutive calendar days (counting today if complete, else starting at yesterday)
/// where all of that day's scheduled slots had check-ins.
///
/// INVARIANT: Reads only `daily_schedule` and `checkins`. Must NOT JOIN or
/// read `shortcut_targets` — archive must not retroactively break a streak
/// (P5 / spec AC-20). The grep guard in `scripts/check-regressions.sh`
/// (search for `shortcut_targets` in this file) backstops this rule.
pub fn streak(conn: &Connection, clock: &dyn Clock) -> Result<i64> {
    let today = clock.today();
    let mut day = today;
    if !date_was_complete(conn, &day.format("%Y-%m-%d").to_string())? {
        // If today incomplete, fall back to counting from yesterday onward.
        day = today.pred_opt().unwrap_or(today);
        if day == today {
            return Ok(0);
        }
    }
    let mut count = 0i64;
    loop {
        let date_str = day.format("%Y-%m-%d").to_string();
        if date_was_complete(conn, &date_str)? {
            count += 1;
            match day.pred_opt() {
                Some(prev) => day = prev,
                None => break,
            }
        } else {
            break;
        }
    }
    Ok(count)
}

pub fn get_checkin_calendar(conn: &Connection) -> Result<Vec<String>> {
    let mut stmt =
        conn.prepare("SELECT DISTINCT date(checked_at) as d FROM checkins ORDER BY d DESC")?;
    let dates = stmt
        .query_map([], |row| row.get(0))?
        .collect::<Result<Vec<String>>>()?;
    Ok(dates)
}

// INVARIANT: Reads only `daily_schedule` and `checkins` (same rule as `streak`).
// Must NOT read `shortcut_targets` — archive must not retroactively change history.
/// Returns the longest run of consecutive complete days anywhere in history,
/// where "complete" matches `date_was_complete` (≥1 schedule slot AND every
/// slot had ≥1 checkin that day).
pub fn longest_streak(conn: &Connection) -> Result<i64> {
    let mut stmt = conn.prepare("SELECT DISTINCT date FROM daily_schedule ORDER BY date ASC")?;
    let dates: Vec<String> = stmt
        .query_map([], |row| row.get(0))?
        .collect::<Result<Vec<_>>>()?;

    let mut longest = 0i64;
    let mut current = 0i64;
    let mut prev_date: Option<chrono::NaiveDate> = None;

    for date_str in dates {
        let parsed = match chrono::NaiveDate::parse_from_str(&date_str, "%Y-%m-%d") {
            Ok(d) => d,
            Err(_) => continue,
        };
        if !date_was_complete(conn, &date_str)? {
            current = 0;
            prev_date = Some(parsed);
            continue;
        }
        match prev_date {
            Some(p) if parsed.signed_duration_since(p).num_days() == 1 => current += 1,
            _ => current = 1,
        }
        if current > longest {
            longest = current;
        }
        prev_date = Some(parsed);
    }
    Ok(longest)
}

/// Returns the total number of distinct local calendar days the user has
/// checked in at least one shortcut. Independent of schedule completeness.
///
/// `record_checkin` writes `clock.now()` (local) as a naive ISO string with no
/// `Z` suffix, so SQLite's `date()` returns the local date directly. Do NOT
/// add the `localtime` modifier here — it would re-interpret naive strings as
/// UTC and shift early-morning checkins to the previous day.
pub fn total_checkin_days(conn: &Connection) -> Result<i64> {
    conn.query_row(
        "SELECT COUNT(DISTINCT date(checked_at)) FROM checkins",
        [],
        |row| row.get(0),
    )
}

// INVARIANT: Reads only `daily_schedule` and `checkins` (same rule as `streak`).
// Must NOT read `shortcut_targets` — archive must not retroactively change history.
/// Returns dates (YYYY-MM-DD) within the last 90 days where every scheduled
/// slot got at least one check-in — i.e. the same "complete day" rule used by
/// `streak`. Bounded to 90 days because the History calendar only renders
/// the last 30; 90 gives slack for future window changes.
pub fn get_complete_days(conn: &Connection) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT date FROM daily_schedule \
         WHERE date >= date('now', '-90 days') ORDER BY date DESC",
    )?;
    let dates: Vec<String> = stmt
        .query_map([], |row| row.get(0))?
        .collect::<Result<Vec<_>>>()?;
    let mut out = Vec::new();
    for d in dates {
        if date_was_complete(conn, &d)? {
            out.push(d);
        }
    }
    Ok(out)
}

/// One row in a single day's drill-down view: each shortcut that either was
/// scheduled or got a check-in on that date, with its checkin count. Used by
/// the History page side rail.
#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct DayDetailItem {
    pub shortcut_id: String,
    pub scheduled: bool,
    pub checkin_count: i64,
}

/// Returns every shortcut that appeared on `date` — either as a scheduled slot
/// (active or soft-deleted) or as a check-in — with its check-in count. Items
/// stay in the order they were first scheduled (slot ASC); pure-checkin items
/// (no schedule row) get appended last by shortcut_id.
pub fn get_day_detail(conn: &Connection, date: &str) -> Result<Vec<DayDetailItem>> {
    let mut scheduled_ids: Vec<String> = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT shortcut_id FROM daily_schedule WHERE date = ?1 ORDER BY slot ASC")?;
        let rows = stmt.query_map(rusqlite::params![date], |r| r.get::<_, String>(0))?;
        for r in rows {
            let id = r?;
            if !scheduled_ids.contains(&id) {
                scheduled_ids.push(id);
            }
        }
    }

    let mut counts: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT shortcut_id, COUNT(*) FROM checkins \
             WHERE date(checked_at) = ?1 GROUP BY shortcut_id",
        )?;
        let rows = stmt.query_map(rusqlite::params![date], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for r in rows {
            let (id, c) = r?;
            counts.insert(id, c);
        }
    }

    let mut out: Vec<DayDetailItem> = Vec::new();
    for id in &scheduled_ids {
        out.push(DayDetailItem {
            shortcut_id: id.clone(),
            scheduled: true,
            checkin_count: counts.get(id).copied().unwrap_or(0),
        });
    }
    let mut leftover: Vec<String> = counts
        .keys()
        .filter(|k| !scheduled_ids.contains(*k))
        .cloned()
        .collect();
    leftover.sort();
    for id in leftover {
        let c = counts.get(&id).copied().unwrap_or(0);
        out.push(DayDetailItem {
            shortcut_id: id,
            scheduled: false,
            checkin_count: c,
        });
    }
    Ok(out)
}

/// One day in a per-shortcut trend view.
#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct ShortcutHistoryDay {
    pub date: String,
    pub scheduled: bool,
    pub checkin_count: i64,
}

/// Returns the last `days` days for the given shortcut, oldest → newest, with
/// per-day scheduled flag and check-in count. Days with neither schedule nor
/// check-in are still emitted (count=0, scheduled=false) so the caller can
/// render a continuous sparkline. Hard-capped at 90 days.
pub fn get_shortcut_history(
    conn: &Connection,
    clock: &dyn Clock,
    shortcut_id: &str,
    days: i64,
) -> Result<Vec<ShortcutHistoryDay>> {
    let n = days.clamp(1, 90);
    let today = clock.today();
    // Compute the window from the Clock so the SQL filter and the rendered
    // day list agree on local time. Using SQLite's `date('now', ...)` here
    // would mix UTC into a Clock-driven window and drift ±1 day in non-UTC
    // timezones.
    let min_date = (today - chrono::Duration::days(n - 1))
        .format("%Y-%m-%d")
        .to_string();

    let mut sched: std::collections::HashSet<String> = std::collections::HashSet::new();
    {
        let mut stmt = conn.prepare(
            "SELECT DISTINCT date FROM daily_schedule \
             WHERE shortcut_id = ?1 AND date >= ?2",
        )?;
        let rows = stmt.query_map(rusqlite::params![shortcut_id, min_date], |r| {
            r.get::<_, String>(0)
        })?;
        for r in rows {
            sched.insert(r?);
        }
    }

    let mut counts: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT date(checked_at) as d, COUNT(*) FROM checkins \
             WHERE shortcut_id = ?1 AND date(checked_at) >= ?2 GROUP BY d",
        )?;
        let rows = stmt.query_map(rusqlite::params![shortcut_id, min_date], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for r in rows {
            let (d, c) = r?;
            counts.insert(d, c);
        }
    }

    let mut out: Vec<ShortcutHistoryDay> = Vec::with_capacity(n as usize);
    for offset in (0..n).rev() {
        let d = today - chrono::Duration::days(offset);
        let key = d.format("%Y-%m-%d").to_string();
        out.push(ShortcutHistoryDay {
            date: key.clone(),
            scheduled: sched.contains(&key),
            checkin_count: counts.get(&key).copied().unwrap_or(0),
        });
    }
    Ok(out)
}

pub fn get_strategy(conn: &Connection) -> Result<String> {
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'schedule_strategy'",
            [],
            |row| row.get(0),
        )
        .ok();
    let s = val.unwrap_or_else(|| "sequential".to_string());
    // ALLOW-LEGACY-MANUAL: legacy 'manual' setting value mapped to sequential; removed in P3.
    if s == "manual" {
        Ok("sequential".to_string())
    } else {
        Ok(s)
    }
}

pub fn set_strategy(conn: &Connection, strategy: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('schedule_strategy', ?1)
         ON CONFLICT(key) DO UPDATE SET value = ?1",
        rusqlite::params![strategy],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::SystemClock;
    use crate::db::migrate;
    use chrono::Local;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        migrate(&c).unwrap();
        c
    }

    fn clk() -> &'static SystemClock {
        &SystemClock
    }

    #[test]
    fn ensure_today_slots_creates_three_when_three_active() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        let slots = ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        assert_eq!(slots.len(), 3);
        assert_eq!(slots[0].slot, 0);
        assert_eq!(slots[1].slot, 1);
        assert_eq!(slots[2].slot, 2);
        assert_eq!(slots[0].shortcut_id, "a");
        assert_eq!(slots[1].shortcut_id, "b");
        assert_eq!(slots[2].shortcut_id, "c");
    }

    #[test]
    fn ensure_today_slots_caps_at_max_slots() {
        let c = conn();
        // 5 active IDs but MAX_SLOTS=3 → only 3 slots created
        let ids: Vec<String> = (0..5).map(|i| format!("s{i}")).collect();
        let slots = ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        assert_eq!(slots.len(), MAX_SLOTS as usize);
    }

    #[test]
    fn ensure_today_slots_creates_n_when_fewer_active() {
        let c = conn();
        let ids = vec!["a".into(), "b".into()];
        let slots = ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        assert_eq!(slots.len(), 2);
    }

    #[test]
    fn ensure_today_slots_empty_active_yields_empty() {
        let c = conn();
        let slots = ensure_today_slots(&c, clk(), &[], "sequential").unwrap();
        assert!(slots.is_empty());
    }

    #[test]
    fn ensure_today_slots_idempotent() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        let first = ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        let again = ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        assert_eq!(first.len(), again.len());
        assert_eq!(first[0].shortcut_id, again[0].shortcut_id);
    }

    #[test]
    fn ensure_today_slots_weakest_picks_least_used() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        record_checkin(&c, clk(), "a").unwrap();
        record_checkin(&c, clk(), "a").unwrap();
        record_checkin(&c, clk(), "b").unwrap();
        // c, d have 0 checkins — should be picked first; a is most-used → last
        let slots = ensure_today_slots(&c, clk(), &ids, "weakest").unwrap();
        let picked: Vec<&str> = slots.iter().map(|s| s.shortcut_id.as_str()).collect();
        assert!(
            !picked.contains(&"a"),
            "weakest should not pick most-used 'a' first; got {:?}",
            picked
        );
    }

    #[test]
    fn set_today_slot_replaces_with_given_id() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        // slot 0 = "a"; replace with arbitrary external id "z"
        let updated = set_today_slot(&c, clk(), 0, "z").unwrap();
        assert_eq!(updated.shortcut_id, "z");
        assert_eq!(updated.strategy, "manual"); // ALLOW-LEGACY-MANUAL: legacy set_today_slot test
    }

    #[test]
    fn set_today_slot_errors_if_already_checked_in() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        record_checkin(&c, clk(), "a").unwrap();
        let result = set_today_slot(&c, clk(), 0, "z");
        assert!(result.is_err());
    }

    #[test]
    fn set_today_slot_errors_if_slot_not_found() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        let result = set_today_slot(&c, clk(), 99, "z");
        assert!(result.is_err());
    }

    #[test]
    fn is_today_complete_false_when_no_slots() {
        let c = conn();
        assert_eq!(is_today_complete(&c, clk()).unwrap(), false);
    }

    #[test]
    fn is_today_complete_false_when_partial() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        record_checkin(&c, clk(), "a").unwrap();
        assert_eq!(is_today_complete(&c, clk()).unwrap(), false);
    }

    #[test]
    fn is_today_complete_true_when_all_checked_in() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        record_checkin(&c, clk(), "a").unwrap();
        record_checkin(&c, clk(), "b").unwrap();
        record_checkin(&c, clk(), "c").unwrap();
        assert_eq!(is_today_complete(&c, clk()).unwrap(), true);
    }

    #[test]
    fn streak_zero_when_no_checkins() {
        let c = conn();
        assert_eq!(streak(&c, clk()).unwrap(), 0);
    }

    #[test]
    fn streak_one_when_today_complete() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        record_checkin(&c, clk(), "a").unwrap();
        record_checkin(&c, clk(), "b").unwrap();
        record_checkin(&c, clk(), "c").unwrap();
        assert_eq!(streak(&c, clk()).unwrap(), 1);
    }

    #[test]
    fn streak_skips_today_if_incomplete_but_yesterday_complete() {
        let c = conn();
        let today = chrono::Local::now().date_naive();
        let yesterday = today.pred_opt().unwrap();
        let ystr = yesterday.format("%Y-%m-%d").to_string();
        // Insert yesterday's full schedule + checkins.
        c.execute("INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')", rusqlite::params![ystr]).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{}T10:00:00", ystr)],
        )
        .unwrap();
        // Today: schedule but no checkins.
        let ids = vec!["a".into(), "b".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        assert_eq!(streak(&c, clk()).unwrap(), 1);
    }

    #[test]
    fn streak_zero_if_neither_today_nor_yesterday_complete() {
        let c = conn();
        let today = chrono::Local::now().date_naive();
        let two_ago = today - chrono::Duration::days(2);
        let dstr = two_ago.format("%Y-%m-%d").to_string();
        c.execute("INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')", rusqlite::params![dstr]).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{}T10:00:00", dstr)],
        )
        .unwrap();
        assert_eq!(streak(&c, clk()).unwrap(), 0);
    }

    #[test]
    fn record_checkin_returns_row_id() {
        let c = conn();
        let id1 = record_checkin(&c, clk(), "x").unwrap();
        let id2 = record_checkin(&c, clk(), "x").unwrap();
        assert!(id2 > id1);
    }

    #[test]
    fn today_checkin_count_filters_by_shortcut() {
        let c = conn();
        record_checkin(&c, clk(), "a").unwrap();
        record_checkin(&c, clk(), "a").unwrap();
        record_checkin(&c, clk(), "b").unwrap();
        assert_eq!(today_checkin_count(&c, clk(), "a").unwrap(), 2);
        assert_eq!(today_checkin_count(&c, clk(), "b").unwrap(), 1);
        assert_eq!(today_checkin_count(&c, clk(), "c").unwrap(), 0);
    }

    #[test]
    fn strategy_default_sequential() {
        let c = conn();
        assert_eq!(get_strategy(&c).unwrap(), "sequential");
    }

    #[test]
    fn set_and_get_strategy() {
        let c = conn();
        set_strategy(&c, "weakest").unwrap();
        assert_eq!(get_strategy(&c).unwrap(), "weakest");
    }

    #[test]
    fn get_strategy_maps_legacy_manual_to_sequential() {
        let c = conn();
        c.execute(
            "INSERT INTO settings (key, value) VALUES ('schedule_strategy', 'manual')", // ALLOW-LEGACY-MANUAL: test fixture for legacy migration path
            [],
        )
        .unwrap();
        assert_eq!(get_strategy(&c).unwrap(), "sequential");
    }

    #[test]
    fn get_checkin_calendar_returns_distinct_dates_desc() {
        let c = conn();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', '2026-01-01T10:00:00')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', '2026-01-01T18:00:00')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', '2026-01-03T09:00:00')",
            [],
        )
        .unwrap();
        let dates = get_checkin_calendar(&c).unwrap();
        assert_eq!(
            dates,
            vec!["2026-01-03".to_string(), "2026-01-01".to_string()]
        );
    }

    #[test]
    fn longest_streak_zero_when_no_data() {
        let c = conn();
        assert_eq!(longest_streak(&c).unwrap(), 0);
    }

    #[test]
    fn longest_streak_finds_longest_consecutive_run() {
        let c = conn();
        // Two complete runs: Jan 1-3 (len 3), Jan 5-9 (len 5). Gap on Jan 4.
        for date in &[
            "2026-01-01",
            "2026-01-02",
            "2026-01-03",
            "2026-01-05",
            "2026-01-06",
            "2026-01-07",
            "2026-01-08",
            "2026-01-09",
        ] {
            c.execute(
                "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')",
                rusqlite::params![date],
            ).unwrap();
            c.execute(
                "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
                rusqlite::params![format!("{date}T10:00:00")],
            )
            .unwrap();
        }
        assert_eq!(longest_streak(&c).unwrap(), 5);
    }

    #[test]
    fn longest_streak_ignores_incomplete_days() {
        let c = conn();
        // Day 1: scheduled but no checkin → incomplete, breaks streak.
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES ('2026-01-01', 0, 'a', 'sequential')",
            [],
        ).unwrap();
        // Day 2-3: complete.
        for date in &["2026-01-02", "2026-01-03"] {
            c.execute(
                "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')",
                rusqlite::params![date],
            ).unwrap();
            c.execute(
                "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
                rusqlite::params![format!("{date}T10:00:00")],
            )
            .unwrap();
        }
        assert_eq!(longest_streak(&c).unwrap(), 2);
    }

    #[test]
    fn total_checkin_days_counts_distinct_dates() {
        let c = conn();
        // 3 checkins on day 1, 1 on day 3, 2 on day 5 → 3 distinct days.
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', '2026-01-01T08:00:00')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('b', '2026-01-01T12:00:00')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', '2026-01-01T20:00:00')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', '2026-01-03T10:00:00')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', '2026-01-05T09:00:00')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('b', '2026-01-05T15:00:00')",
            [],
        )
        .unwrap();
        assert_eq!(total_checkin_days(&c).unwrap(), 3);
    }

    #[test]
    fn total_checkin_days_zero_when_empty() {
        let c = conn();
        assert_eq!(total_checkin_days(&c).unwrap(), 0);
    }

    #[test]
    fn get_complete_days_empty_when_no_data() {
        let c = conn();
        assert!(get_complete_days(&c).unwrap().is_empty());
    }

    #[test]
    fn get_complete_days_returns_only_fully_checked_days() {
        let c = conn();
        let today = chrono::Local::now().date_naive();
        let d1 = today.pred_opt().unwrap().format("%Y-%m-%d").to_string();
        let d2 = today.format("%Y-%m-%d").to_string();
        // Day 1: 2 slots, only 1 checked → incomplete.
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')",
            rusqlite::params![d1],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 1, 'b', 'sequential')",
            rusqlite::params![d1],
        ).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{d1}T10:00:00")],
        )
        .unwrap();
        // Day 2: 1 slot, 1 checkin → complete.
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')",
            rusqlite::params![d2],
        ).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{d2}T10:00:00")],
        )
        .unwrap();

        let days = get_complete_days(&c).unwrap();
        assert_eq!(days, vec![d2]);
    }

    #[test]
    fn get_day_detail_empty_when_no_data() {
        let c = conn();
        let items = get_day_detail(&c, "2026-01-01").unwrap();
        assert!(items.is_empty());
    }

    #[test]
    fn get_day_detail_orders_scheduled_by_slot_then_checkin_only() {
        let c = conn();
        let d = "2026-01-15";
        // Slots (slot ASC): b, a (slot 0, 1)
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'b', 'sequential')",
            rusqlite::params![d],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 1, 'a', 'sequential')",
            rusqlite::params![d],
        ).unwrap();
        // Check-ins: b ×2, a ×1, c ×1 (c not scheduled)
        for _ in 0..2 {
            c.execute(
                "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('b', ?1)",
                rusqlite::params![format!("{d}T10:00:00")],
            )
            .unwrap();
        }
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{d}T11:00:00")],
        )
        .unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('c', ?1)",
            rusqlite::params![format!("{d}T12:00:00")],
        )
        .unwrap();

        let items = get_day_detail(&c, d).unwrap();
        assert_eq!(items.len(), 3);
        assert_eq!(items[0].shortcut_id, "b");
        assert!(items[0].scheduled);
        assert_eq!(items[0].checkin_count, 2);
        assert_eq!(items[1].shortcut_id, "a");
        assert!(items[1].scheduled);
        assert_eq!(items[1].checkin_count, 1);
        assert_eq!(items[2].shortcut_id, "c");
        assert!(!items[2].scheduled);
        assert_eq!(items[2].checkin_count, 1);
    }

    #[test]
    fn get_shortcut_history_returns_continuous_window() {
        let c = conn();
        let today = chrono::Local::now().date_naive();
        let d_today = today.format("%Y-%m-%d").to_string();
        let d_yest = today.pred_opt().unwrap().format("%Y-%m-%d").to_string();
        // Yesterday: scheduled + 2 checkins
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')",
            rusqlite::params![d_yest],
        ).unwrap();
        for _ in 0..2 {
            c.execute(
                "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
                rusqlite::params![format!("{d_yest}T10:00:00")],
            )
            .unwrap();
        }
        // Today: only checkin, no schedule
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{d_today}T10:00:00")],
        )
        .unwrap();

        let hist = get_shortcut_history(&c, clk(), "a", 7).unwrap();
        assert_eq!(hist.len(), 7);
        // Last entry = today
        assert_eq!(hist[6].date, d_today);
        assert_eq!(hist[6].checkin_count, 1);
        assert!(!hist[6].scheduled);
        // Second-to-last = yesterday
        assert_eq!(hist[5].date, d_yest);
        assert_eq!(hist[5].checkin_count, 2);
        assert!(hist[5].scheduled);
        // Older days exist with zeros
        assert_eq!(hist[0].checkin_count, 0);
        assert!(!hist[0].scheduled);
    }

    #[test]
    fn get_shortcut_history_clamps_days_to_90() {
        let c = conn();
        let hist = get_shortcut_history(&c, clk(), "x", 9999).unwrap();
        assert_eq!(hist.len(), 90);
    }

    #[test]
    fn clear_today_unchecked_slots_removes_unchecked_only() {
        let c = conn();
        let ids = vec!["a".to_string(), "b".to_string()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        record_checkin(&c, clk(), "a").unwrap();

        let removed = clear_today_unchecked_slots(&c, clk()).unwrap();
        assert_eq!(removed, 1);

        let remaining = get_today_slots(&c, clk()).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].shortcut_id, "a");
    }

    #[test]
    fn clear_today_unchecked_slots_noop_when_nothing_scheduled() {
        let c = conn();
        let removed = clear_today_unchecked_slots(&c, clk()).unwrap();
        assert_eq!(removed, 0);
    }

    fn today_str() -> String {
        Local::now().format("%Y-%m-%d").to_string()
    }

    #[test]
    fn get_today_slots_filters_removed() {
        let c = conn();
        let today = today_str();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, 0, 'a', 'sequential', NULL)",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, 1, 'b', 'sequential', unixepoch('now'))",
            rusqlite::params![today],
        ).unwrap();
        let slots = get_today_slots(&c, clk()).unwrap();
        assert_eq!(slots.len(), 1);
        assert_eq!(slots[0].shortcut_id, "a");
    }

    #[test]
    fn get_today_slots_including_user_removed_returns_all() {
        let c = conn();
        let today = today_str();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, 0, 'a', 'sequential', NULL)",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, 1, 'b', 'sequential', unixepoch('now'))",
            rusqlite::params![today],
        ).unwrap();
        let all = get_today_slots_including_user_removed(&c, clk()).unwrap();
        assert_eq!(all.len(), 2);
    }

    #[test]
    fn soft_delete_slot_marks_removed_at() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        soft_delete_slot(&c, clk(), 0).unwrap();
        let today = today_str();
        let removed_at: Option<i64> = c
            .query_row(
                "SELECT removed_at FROM daily_schedule WHERE date = ?1 AND slot = 0",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert!(removed_at.is_some());
    }

    #[test]
    fn soft_delete_then_restore_round_trip() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        soft_delete_slot(&c, clk(), 0).unwrap();
        restore_slot(&c, clk(), 0).unwrap();
        let today = today_str();
        let removed_at: Option<i64> = c
            .query_row(
                "SELECT removed_at FROM daily_schedule WHERE date = ?1 AND slot = 0",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert!(removed_at.is_none());
    }

    #[test]
    fn pick_swap_candidate_excludes_today_history() {
        let c = conn();
        let today = today_str();
        // History: a active, b soft-deleted — both should be excluded.
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, 0, 'a', 'sequential', NULL)",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, 1, 'b', 'sequential', unixepoch('now'))",
            rusqlite::params![today],
        ).unwrap();
        let active = vec!["a".into(), "b".into(), "c".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "sequential", None).unwrap();
        assert_eq!(pick, Some("c".into()));
    }

    #[test]
    fn pick_swap_candidate_returns_none_when_pool_empty() {
        let c = conn();
        let today = today_str();
        for (i, id) in ["a", "b", "c"].iter().enumerate() {
            c.execute(
                "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, ?2, ?3, 'sequential', NULL)",
                rusqlite::params![today, i as i64, id],
            ).unwrap();
        }
        let active = vec!["a".into(), "b".into(), "c".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "sequential", None).unwrap();
        assert_eq!(pick, None);
    }

    #[test]
    fn pick_swap_candidate_respects_weakest_strategy() {
        let c = conn();
        // a has many checkins; b and c have none. Pool = [a,b,c] (no today history).
        for _ in 0..5 {
            record_checkin(&c, clk(), "a").unwrap();
        }
        let active = vec!["a".into(), "b".into(), "c".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "weakest", None).unwrap();
        assert!(pick.is_some());
        let id = pick.unwrap();
        assert!(
            id == "b" || id == "c",
            "weakest should not pick most-used 'a', got {}",
            id
        );
    }

    #[test]
    fn archive_does_not_break_yesterday_streak() {
        let c = conn();
        let today = chrono::Local::now().date_naive();
        let yesterday = today.pred_opt().unwrap();
        let ystr = yesterday.format("%Y-%m-%d").to_string();
        // Yesterday: one slot, checked in → complete day
        c.execute("INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')", rusqlite::params![ystr]).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{}T10:00:00", ystr)],
        )
        .unwrap();
        // Today: ensure slots then archive all targets (simulate user archiving)
        let ids = vec!["a".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        // Archive today's slot by soft-deleting
        soft_delete_slot(&c, clk(), 0).unwrap();
        // Yesterday streak should still be intact
        assert!(date_was_complete(&c, &ystr).unwrap());
        assert_eq!(streak(&c, clk()).unwrap(), 1);
    }

    #[test]
    fn serial_ensure_today_slots_is_idempotent() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        let first = ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        let second = ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        let third = ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        assert_eq!(first.len(), second.len());
        assert_eq!(second.len(), third.len());
        // Exactly 3 rows in daily_schedule for today
        let today = today_str();
        let count: i64 = c
            .query_row(
                "SELECT COUNT(*) FROM daily_schedule WHERE date = ?1",
                rusqlite::params![today],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 3, "idempotent: should not duplicate rows");
    }

    #[test]
    fn swap_then_archive_then_streak() {
        let c = conn();
        let today = chrono::Local::now().date_naive();
        let yesterday = today.pred_opt().unwrap();
        let ystr = yesterday.format("%Y-%m-%d").to_string();
        // Yesterday complete: 1 slot, 1 checkin
        c.execute("INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')", rusqlite::params![ystr]).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{}T10:00:00", ystr)],
        )
        .unwrap();
        // Today: 3 slots
        let ids = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        ensure_today_slots(&c, clk(), &ids, "sequential").unwrap();
        // Swap slot 0 (a → d via soft-delete + insert)
        soft_delete_slot(&c, clk(), 0).unwrap();
        let today_s = today_str();
        let max_slot: i64 = c
            .query_row(
                "SELECT COALESCE(MAX(slot), -1) FROM daily_schedule WHERE date = ?1",
                rusqlite::params![today_s],
                |r| r.get(0),
            )
            .unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, 'd', 'sequential')",
            rusqlite::params![today_s, max_slot + 1],
        ).unwrap();
        // Yesterday streak still intact
        assert!(date_was_complete(&c, &ystr).unwrap());
        assert_eq!(streak(&c, clk()).unwrap(), 1);
    }

    #[test]
    fn streak_skip_when_today_schedule_empty() {
        // AC-21: if today has 0 active slots, streak should not break — just skip.
        let c = conn();
        let today = chrono::Local::now().date_naive();
        let yesterday = today.pred_opt().unwrap();
        let ystr = yesterday.format("%Y-%m-%d").to_string();
        // Yesterday was complete
        c.execute("INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')", rusqlite::params![ystr]).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('a', ?1)",
            rusqlite::params![format!("{}T10:00:00", ystr)],
        )
        .unwrap();
        // Today: no schedule at all (user archived everything)
        // Streak should count yesterday (= 1), not break to 0
        assert_eq!(streak(&c, clk()).unwrap(), 1);
    }

    #[test]
    fn pick_swap_candidate_excludes_current_slot() {
        let c = conn();
        let today = today_str();
        // Only 'a' in today's schedule
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')",
            rusqlite::params![today],
        ).unwrap();
        // active_ids = [a] — a is already in schedule, pool empty
        let active = vec!["a".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "sequential", None).unwrap();
        assert_eq!(pick, None);
    }

    #[test]
    fn pick_swap_candidate_falls_back_after_full_rotation() {
        // Setup: active pool [a,b,c,d]. Today's active slots = [b,c,d]
        // (a was swapped out for d). swap_history.from = [a].
        // Strict-excluded = {a,b,c,d} → strict pick = None.
        // Relaxed-excluded = {b,c,d} → fallback picks "a".
        let c = conn();
        let today = today_str();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'd', 'sequential')",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 1, 'b', 'sequential')",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 2, 'c', 'sequential')",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO swap_history (date, slot, from_shortcut_id, to_shortcut_id, swapped_at) \
             VALUES (?1, 0, 'a', 'd', 0)",
            rusqlite::params![today],
        )
        .unwrap();
        let active = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "sequential", None).unwrap();
        assert_eq!(pick, Some("a".into()), "fallback should recycle 'a'");
    }

    #[test]
    fn pick_swap_candidate_strict_path_wins_when_possible() {
        // Setup: active pool [a,b,c,d,e]. Today active = [a,b,c].
        // swap_history.from = [d]. Strict-excluded = {a,b,c,d} → "e".
        // Must NOT fall back and pick "d".
        let c = conn();
        let today = today_str();
        for (i, id) in ["a", "b", "c"].iter().enumerate() {
            c.execute(
                "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, 'sequential')",
                rusqlite::params![today, i as i64, id],
            ).unwrap();
        }
        c.execute(
            "INSERT INTO swap_history (date, slot, from_shortcut_id, to_shortcut_id, swapped_at) \
             VALUES (?1, 0, 'd', 'x', 0)",
            rusqlite::params![today],
        )
        .unwrap();
        let active = vec!["a".into(), "b".into(), "c".into(), "d".into(), "e".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "sequential", None).unwrap();
        assert_eq!(pick, Some("e".into()), "strict path should win, not 'd'");
    }

    #[test]
    fn pick_swap_candidate_fallback_excludes_current_today_active() {
        // Setup: active pool == today active = [a,b]. No swap history.
        // Strict-excluded = {a,b} → None. Relaxed-excluded = {a,b} → None.
        // Fallback must not pick a currently-displayed shortcut.
        let c = conn();
        let today = today_str();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'a', 'sequential')",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 1, 'b', 'sequential')",
            rusqlite::params![today],
        ).unwrap();
        let active = vec!["a".into(), "b".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "sequential", None).unwrap();
        assert_eq!(pick, None);
    }

    #[test]
    fn pick_swap_candidate_weakest_falls_back() {
        // Same shape as the sequential fallback test, but using weakest.
        // 'a' has 1 checkin; others have many — weakest must pick 'a'.
        let c = conn();
        let today = today_str();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 0, 'd', 'weakest')",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 1, 'b', 'weakest')",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, 2, 'c', 'weakest')",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO swap_history (date, slot, from_shortcut_id, to_shortcut_id, swapped_at) \
             VALUES (?1, 0, 'a', 'd', 0)",
            rusqlite::params![today],
        )
        .unwrap();
        record_checkin(&c, clk(), "a").unwrap();
        for _ in 0..5 {
            record_checkin(&c, clk(), "b").unwrap();
            record_checkin(&c, clk(), "c").unwrap();
            record_checkin(&c, clk(), "d").unwrap();
        }
        let active = vec!["a".into(), "b".into(), "c".into(), "d".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "weakest", None).unwrap();
        assert_eq!(pick, Some("a".into()), "weakest fallback should pick 'a'");
    }

    // -----------------------------------------------------------------------
    // Anchor-aware pick_swap_candidate tests (regression coverage for the
    // slot-0/slot-1 swap 2-cycle bug).
    // -----------------------------------------------------------------------

    #[test]
    fn pick_swap_candidate_anchor_advances_iteration() {
        let c = conn();
        let today = today_str();
        // active=[s0..s5], today active=[s0,s1,s2]
        for (i, id) in ["s0", "s1", "s2"].iter().enumerate() {
            c.execute(
                "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, 'sequential')",
                rusqlite::params![today, i as i64, id],
            ).unwrap();
        }
        let active: Vec<String> = (0..6).map(|i| format!("s{i}")).collect();
        // Anchor s0: strict excluded={s0,s1,s2}; sequential starts at pos(s0)+1=1,
        // skips s1, s2 (excluded), returns s3.
        let pick = pick_swap_candidate(&c, clk(), &active, "sequential", Some("s0")).unwrap();
        assert_eq!(pick, Some("s3".into()));
    }

    #[test]
    fn pick_swap_candidate_anchor_changes_result_per_slot() {
        let c = conn();
        let today = today_str();
        for (i, id) in ["s0", "s1", "s2"].iter().enumerate() {
            c.execute(
                "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, 'sequential')",
                rusqlite::params![today, i as i64, id],
            ).unwrap();
        }
        let active: Vec<String> = (0..6).map(|i| format!("s{i}")).collect();
        // Both anchors land on s3 because s1 and s2 are excluded (strict path).
        let pick_a = pick_swap_candidate(&c, clk(), &active, "sequential", Some("s0")).unwrap();
        let pick_b = pick_swap_candidate(&c, clk(), &active, "sequential", Some("s1")).unwrap();
        assert_eq!(pick_a, Some("s3".into()));
        assert_eq!(pick_b, Some("s3".into()));

        // Now simulate a swap of slot 1: today active = [s0, s3, s2]
        // (s1 was displaced to s3). swap_history records s1 as displaced.
        c.execute(
            "UPDATE daily_schedule SET shortcut_id = 's3' WHERE date = ?1 AND slot = 1",
            rusqlite::params![today],
        )
        .unwrap();
        c.execute(
            "INSERT INTO swap_history (date, slot, from_shortcut_id, to_shortcut_id, swapped_at) \
             VALUES (?1, 1, 's1', 's3', 0)",
            rusqlite::params![today],
        )
        .unwrap();
        // Strict excluded = {s0, s1, s2, s3}. Anchor s0 starts at pos 1,
        // skips s1, s2, s3 → returns s4.
        let pick_c = pick_swap_candidate(&c, clk(), &active, "sequential", Some("s0")).unwrap();
        assert_eq!(pick_c, Some("s4".into()));
    }

    #[test]
    fn pick_swap_candidate_anchor_none_uses_last_scheduled() {
        // Mirror of pick_swap_candidate_excludes_today_history with explicit
        // None anchor — confirms None preserves the legacy behavior.
        let c = conn();
        let today = today_str();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, 0, 'a', 'sequential', NULL)",
            rusqlite::params![today],
        ).unwrap();
        c.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy, removed_at) VALUES (?1, 1, 'b', 'sequential', unixepoch('now'))",
            rusqlite::params![today],
        ).unwrap();
        let active = vec!["a".into(), "b".into(), "c".into()];
        let pick = pick_swap_candidate(&c, clk(), &active, "sequential", None).unwrap();
        assert_eq!(pick, Some("c".into()));
    }

    #[test]
    fn pick_swap_candidate_weakest_uses_anchor_for_tiebreak() {
        let c = conn();
        let today = today_str();
        for (i, id) in ["s0", "s1", "s2"].iter().enumerate() {
            c.execute(
                "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?1, ?2, ?3, 'weakest')",
                rusqlite::params![today, i as i64, id],
            ).unwrap();
        }
        let active: Vec<String> = (0..6).map(|i| format!("s{i}")).collect();
        // All checkin counts are 0. Strict excluded = {s0,s1,s2}. Eligible
        // pool with min_count=0 = {s3,s4,s5}.
        // Anchor s0 → start at pos 1, first eligible matching min is s3.
        let pick_a = pick_swap_candidate(&c, clk(), &active, "weakest", Some("s0")).unwrap();
        assert_eq!(pick_a, Some("s3".into()));
        // Anchor s2 → start at pos 3, first eligible is s3.
        let pick_b = pick_swap_candidate(&c, clk(), &active, "weakest", Some("s2")).unwrap();
        assert_eq!(pick_b, Some("s3".into()));
    }
}
