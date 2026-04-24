use crate::clock::Clock;
use rusqlite::{Connection, Result};
use uuid::Uuid;

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct ShortcutTarget {
    pub id: String,
    pub shortcut_id: String,
    pub app: String,
    pub platform: String,
    pub added_at: String,
    pub status: String,
}

pub fn add_target(
    conn: &Connection,
    clock: &dyn Clock,
    shortcut_id: &str,
    app: &str,
    platform: &str,
) -> Result<()> {
    let id = Uuid::new_v4().to_string();
    let now = clock.now().to_rfc3339();
    conn.execute(
        "INSERT INTO shortcut_targets (id, shortcut_id, app, platform, added_at, status, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?5)
         ON CONFLICT(shortcut_id, app, platform) DO UPDATE SET status = 'active', added_at = ?5, updated_at = ?5",
        rusqlite::params![id, shortcut_id, app, platform, now],
    )?;
    Ok(())
}

pub fn get_active_targets(conn: &Connection) -> Result<Vec<ShortcutTarget>> {
    let mut stmt = conn.prepare(
        "SELECT id, shortcut_id, app, platform, added_at, status
         FROM shortcut_targets WHERE status = 'active' ORDER BY added_at ASC",
    )?;
    let targets = stmt
        .query_map([], |row| {
            Ok(ShortcutTarget {
                id: row.get(0)?,
                shortcut_id: row.get(1)?,
                app: row.get(2)?,
                platform: row.get(3)?,
                added_at: row.get(4)?,
                status: row.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>>>()?;
    Ok(targets)
}

pub fn archive_target(conn: &Connection, id: &str) -> Result<()> {
    // Issue #14: check that exactly one row was affected; error if none.
    let changed = conn.execute(
        "UPDATE shortcut_targets SET status = 'archived', updated_at = datetime('now') WHERE id = ?1",
        rusqlite::params![id],
    )?;
    if changed == 0 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
}

pub fn was_archived_today(conn: &Connection, clock: &dyn Clock) -> Result<bool> {
    let today = clock.today().format("%Y-%m-%d").to_string();
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM shortcut_targets WHERE status = 'archived' AND date(updated_at) = ?1)",
        rusqlite::params![today],
        |row| row.get::<_, i64>(0),
    )
    .map(|n| n != 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::{Clock, MockClock, SystemClock};
    use crate::db::migrate;
    use chrono::{Local, NaiveDate};
    use rusqlite::Connection;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn test_add_and_get_targets() {
        let conn = test_conn();
        add_target(
            &conn,
            &SystemClock,
            "vscode-command-palette",
            "vscode",
            "windows",
        )
        .unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].shortcut_id, "vscode-command-palette");
    }

    #[test]
    fn test_archive_target() {
        let conn = test_conn();
        add_target(
            &conn,
            &SystemClock,
            "vscode-quick-open",
            "vscode",
            "windows",
        )
        .unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
        archive_target(&conn, &targets[0].id).unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 0);
    }

    #[test]
    fn test_archive_nonexistent_target_returns_error() {
        let conn = test_conn();
        let result = archive_target(&conn, "nonexistent-uuid");
        assert!(result.is_err());
    }

    #[test]
    fn test_add_duplicate_target_is_idempotent() {
        let conn = test_conn();
        add_target(&conn, &SystemClock, "vscode-copy", "vscode", "windows").unwrap();
        add_target(&conn, &SystemClock, "vscode-copy", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
    }

    #[test]
    fn test_multiple_targets_ordered_by_added_at() {
        let conn = test_conn();
        add_target(&conn, &SystemClock, "first", "vscode", "windows").unwrap();
        add_target(&conn, &SystemClock, "second", "vscode", "windows").unwrap();
        add_target(&conn, &SystemClock, "third", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 3);
        assert_eq!(targets[0].shortcut_id, "first");
        assert_eq!(targets[2].shortcut_id, "third");
    }

    #[test]
    fn test_archived_targets_not_returned() {
        let conn = test_conn();
        add_target(&conn, &SystemClock, "a", "vscode", "windows").unwrap();
        add_target(&conn, &SystemClock, "b", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        archive_target(&conn, &targets[0].id).unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].shortcut_id, "b");
    }

    #[test]
    fn test_re_add_after_archive() {
        let conn = test_conn();
        add_target(&conn, &SystemClock, "vscode-copy", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);

        // Archive it
        archive_target(&conn, &targets[0].id).unwrap();
        assert_eq!(get_active_targets(&conn).unwrap().len(), 0);

        // Re-add the same shortcut — should reactivate, not silently fail
        add_target(&conn, &SystemClock, "vscode-copy", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].shortcut_id, "vscode-copy");
        assert_eq!(targets[0].status, "active");
    }

    #[test]
    fn archive_sets_updated_at_to_today() {
        let conn = test_conn();
        add_target(&conn, &SystemClock, "x", "vscode", "windows").unwrap();
        let id = get_active_targets(&conn).unwrap()[0].id.clone();
        archive_target(&conn, &id).unwrap();
        let updated_at: String = conn
            .query_row(
                "SELECT updated_at FROM shortcut_targets WHERE id = ?1",
                rusqlite::params![id],
                |r| r.get(0),
            )
            .unwrap();
        // datetime('now') is UTC date string "YYYY-MM-DD HH:MM:SS"; compare date prefix to UTC today.
        let utc_today = chrono::Utc::now().format("%Y-%m-%d").to_string(); // ALLOW-CLOCK-RAW: assertion ground truth for SQL datetime('now')
        assert!(
            updated_at.starts_with(&utc_today),
            "got updated_at={updated_at}"
        );
    }

    #[test]
    fn was_archived_today_detects_today_archive() {
        let conn = test_conn();
        add_target(&conn, &SystemClock, "a", "vscode", "windows").unwrap();
        add_target(&conn, &SystemClock, "b", "vscode", "windows").unwrap();
        let ids: Vec<String> = get_active_targets(&conn)
            .unwrap()
            .into_iter()
            .map(|t| t.id)
            .collect();
        archive_target(&conn, &ids[0]).unwrap();
        // datetime('now') writes UTC; today() honors local. Use UTC today for the clock to match.
        let utc_today = chrono::Utc::now().date_naive(); // ALLOW-CLOCK-RAW: assertion ground truth for SQL datetime('now')
        let clock = MockClock::new(utc_today);
        assert!(was_archived_today(&conn, &clock).unwrap());
    }

    #[test]
    fn was_archived_today_false_when_no_archive_today() {
        let conn = test_conn();
        add_target(&conn, &SystemClock, "a", "vscode", "windows").unwrap();
        assert!(!was_archived_today(&conn, &SystemClock).unwrap());
    }

    #[test]
    fn was_archived_today_false_when_archive_was_yesterday() {
        let conn = test_conn();
        // Manually insert an archived row dated 2026-04-24.
        conn.execute(
            "INSERT INTO shortcut_targets (id, shortcut_id, app, platform, added_at, status, updated_at)
             VALUES ('t1', 's1', 'chrome', 'windows', '2026-04-20T10:00:00Z', 'archived', '2026-04-24 10:00:00')",
            [],
        ).unwrap();
        let clock = MockClock::new(NaiveDate::from_ymd_opt(2026, 4, 25).unwrap());
        assert!(!was_archived_today(&conn, &clock).unwrap());
    }

    #[test]
    fn add_target_default_updated_at_is_set() {
        let conn = test_conn();
        add_target(&conn, &SystemClock, "x", "vscode", "windows").unwrap();
        let updated_at: String = conn
            .query_row(
                "SELECT updated_at FROM shortcut_targets WHERE shortcut_id = 'x'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(
            !updated_at.is_empty(),
            "DEFAULT '' did not backfill on INSERT — add_target must set updated_at explicitly"
        );
        // Sanity: clock is referenced so unused-import lint doesn't trip if other tests change.
        let _ = Local::now(); // ALLOW-CLOCK-RAW: keep import alive
        let _: &dyn Clock = &SystemClock;
    }
}
