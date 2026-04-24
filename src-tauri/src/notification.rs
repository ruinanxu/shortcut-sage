use rusqlite::Connection;
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

use crate::clock::Clock;
use crate::db;

/// Daily summary payload pushed by the 20:00 scheduler.
#[derive(Debug, PartialEq, Eq)]
pub struct DailySummary {
    pub checked_in: usize,
    pub total_slots: usize,
    pub streak: i64,
}

/// Build today's summary by counting checked-in slots vs scheduled slots.
/// Reads only `daily_schedule` + `checkins` (same data sources as `streak`).
pub fn build_daily_summary(conn: &Connection, clock: &dyn Clock) -> DailySummary {
    let slots = db::schedule::get_today_slots(conn, clock).unwrap_or_default();
    let mut checked_in = 0usize;
    for s in &slots {
        if db::schedule::today_checkin_count(conn, clock, &s.shortcut_id).unwrap_or(0) > 0 {
            checked_in += 1;
        }
    }
    let streak = db::schedule::streak(conn, clock).unwrap_or(0);
    DailySummary {
        checked_in,
        total_slots: slots.len(),
        streak,
    }
}

/// Send the daily check-in summary notification.
/// Skips quietly when the user had no scheduled slots today.
pub fn send_daily_summary(app: &AppHandle, summary: &DailySummary) {
    if summary.total_slots == 0 {
        return;
    }
    let title = if summary.checked_in >= summary.total_slots {
        "ShortcutSage — today's practice complete".to_string()
    } else {
        format!(
            "ShortcutSage — {}/{} checked in",
            summary.checked_in, summary.total_slots
        )
    };
    let body = if summary.streak > 0 {
        format!("Current streak: {} days", summary.streak)
    } else {
        "Open the app to check in your remaining shortcuts.".to_string()
    };
    if let Err(e) = app
        .notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
    {
        eprintln!("[notification] failed to send: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::SystemClock;
    use crate::db::migrate;
    use crate::db::schedule::{ensure_today_slots, record_checkin};

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        migrate(&c).unwrap();
        c
    }

    #[test]
    fn empty_when_no_slots() {
        let c = conn();
        let s = build_daily_summary(&c, &SystemClock);
        assert_eq!(
            s,
            DailySummary {
                checked_in: 0,
                total_slots: 0,
                streak: 0
            }
        );
    }

    #[test]
    fn partial_progress() {
        let c = conn();
        let ids = vec!["a".into(), "b".into(), "c".into()];
        ensure_today_slots(&c, &SystemClock, &ids, "sequential").unwrap();
        record_checkin(&c, &SystemClock, "a").unwrap();
        let s = build_daily_summary(&c, &SystemClock);
        assert_eq!(s.checked_in, 1);
        assert_eq!(s.total_slots, 3);
        assert_eq!(s.streak, 0);
    }

    #[test]
    fn complete_day_drives_streak() {
        let c = conn();
        let ids = vec!["a".into(), "b".into()];
        ensure_today_slots(&c, &SystemClock, &ids, "sequential").unwrap();
        record_checkin(&c, &SystemClock, "a").unwrap();
        record_checkin(&c, &SystemClock, "b").unwrap();
        let s = build_daily_summary(&c, &SystemClock);
        assert_eq!(s.checked_in, 2);
        assert_eq!(s.total_slots, 2);
        assert_eq!(s.streak, 1);
    }
}
