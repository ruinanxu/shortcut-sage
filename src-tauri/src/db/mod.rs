use dirs::data_dir;
use rusqlite::{Connection, Result};
use std::path::PathBuf;

pub mod schedule;
pub mod settings;
pub mod targets;

pub fn db_path() -> PathBuf {
    data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("shortcut-sage")
        .join("data.db")
}

pub fn open() -> Result<Connection> {
    let path = db_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CANTOPEN),
                Some(e.to_string()),
            )
        })?;
    }
    let conn = Connection::open(&path)?;
    migrate(&conn)?;
    Ok(conn)
}

const SCHEMA_VERSION: i64 = 4;

pub fn migrate(conn: &Connection) -> Result<()> {
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap_or(0);

    if version < 1 {
        conn.execute_batch(
            "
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
                -- Kept for back-compat with v0.1.0 alpha installs. No longer
                -- read or written; the rdev keyboard hook that populated it
                -- was removed because it required input-monitoring permission
                -- on macOS for no end-user value.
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

            CREATE TABLE IF NOT EXISTS checkins (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                shortcut_id TEXT NOT NULL,
                checked_at  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS daily_schedule (
                date        TEXT PRIMARY KEY,
                shortcut_id TEXT NOT NULL,
                strategy    TEXT NOT NULL DEFAULT 'sequential'
            );

            CREATE INDEX IF NOT EXISTS idx_checkins_date ON checkins (checked_at);

            COMMIT;
        ",
        )?;
    }

    if version < 2 {
        conn.execute_batch(
            "
            BEGIN;

            ALTER TABLE daily_schedule RENAME TO daily_schedule_v1;

            CREATE TABLE daily_schedule (
                date        TEXT NOT NULL,
                slot        INTEGER NOT NULL,
                shortcut_id TEXT NOT NULL,
                strategy    TEXT NOT NULL DEFAULT 'sequential',
                PRIMARY KEY (date, slot)
            );

            INSERT INTO daily_schedule (date, slot, shortcut_id, strategy)
            SELECT date, 0, shortcut_id, strategy FROM daily_schedule_v1;

            DROP TABLE daily_schedule_v1;

            COMMIT;
        ",
        )?;
    }

    if version < 3 {
        conn.execute_batch(
            "
            BEGIN;

            ALTER TABLE daily_schedule ADD COLUMN removed_at INTEGER NULL;
            -- removed_at is written ONLY by remove_today_slot_cmd (explicit
            -- user removal). Swap history lives in swap_history (added in v4).

            ALTER TABLE shortcut_targets ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
            UPDATE shortcut_targets SET updated_at = datetime('now') WHERE updated_at = '';

            COMMIT;
        ",
        )?;
    }

    if version < 4 {
        conn.execute_batch(
            "
            BEGIN;

            CREATE TABLE IF NOT EXISTS swap_history (
                id               INTEGER PRIMARY KEY AUTOINCREMENT,
                date             TEXT    NOT NULL,
                slot             INTEGER NOT NULL,
                from_shortcut_id TEXT    NOT NULL,
                to_shortcut_id   TEXT    NOT NULL,
                swapped_at       INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_swap_history_date ON swap_history(date);
            CREATE INDEX IF NOT EXISTS idx_swap_history_date_from
                ON swap_history(date, from_shortcut_id);

            COMMIT;
        ",
        )?;
    }

    conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    Ok(())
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

    #[test]
    fn test_daily_schedule_has_slot_column() {
        let conn = test_conn();
        let info: Vec<String> = conn
            .prepare("PRAGMA table_info(daily_schedule)")
            .unwrap()
            .query_map([], |row| row.get::<_, String>(1))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert!(info.contains(&"slot".to_string()));
        assert!(info.contains(&"date".to_string()));
        assert!(info.contains(&"shortcut_id".to_string()));
    }

    #[test]
    fn test_user_version_is_4_after_migrate() {
        let conn = test_conn();
        let v: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v, 4);
    }

    #[test]
    fn migrate_v1_data_preserved_as_slot_zero() {
        let conn = Connection::open_in_memory().unwrap();
        // Simulate v1 schema state
        conn.execute_batch(
            "
            CREATE TABLE shortcut_targets (
                id TEXT PRIMARY KEY,
                shortcut_id TEXT NOT NULL,
                app TEXT NOT NULL,
                platform TEXT NOT NULL,
                added_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                UNIQUE(shortcut_id, app, platform)
            );
            CREATE TABLE daily_schedule (
                date        TEXT PRIMARY KEY,
                shortcut_id TEXT NOT NULL,
                strategy    TEXT NOT NULL DEFAULT 'sequential'
            );
            INSERT INTO daily_schedule VALUES ('2026-04-19', 'old-id-a', 'sequential');
            INSERT INTO daily_schedule VALUES ('2026-04-20', 'old-id-b', 'weakest');
        ",
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();

        // Now upgrade to v2
        migrate(&conn).unwrap();

        let rows: Vec<(String, i64, String, String)> = conn
            .prepare("SELECT date, slot, shortcut_id, strategy FROM daily_schedule ORDER BY date")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(
            rows[0],
            (
                "2026-04-19".into(),
                0,
                "old-id-a".into(),
                "sequential".into()
            )
        );
        assert_eq!(
            rows[1],
            ("2026-04-20".into(), 0, "old-id-b".into(), "weakest".into())
        );
    }

    fn column_names(conn: &Connection, table: &str) -> Vec<String> {
        conn.prepare(&format!("PRAGMA table_info({})", table))
            .unwrap()
            .query_map([], |row| row.get::<_, String>(1))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    }

    #[test]
    fn migrate_v3_adds_removed_at_column() {
        let conn = test_conn();
        let cols = column_names(&conn, "daily_schedule");
        assert!(cols.contains(&"removed_at".to_string()), "got: {:?}", cols);
    }

    #[test]
    fn migrate_v3_adds_updated_at_column_with_backfill() {
        let conn = Connection::open_in_memory().unwrap();
        // Build v2 state manually.
        conn.execute_batch(
            "
            CREATE TABLE shortcut_targets (
                id TEXT PRIMARY KEY,
                shortcut_id TEXT NOT NULL,
                app TEXT NOT NULL,
                platform TEXT NOT NULL,
                added_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                UNIQUE(shortcut_id, app, platform)
            );
            CREATE TABLE daily_schedule (
                date        TEXT NOT NULL,
                slot        INTEGER NOT NULL,
                shortcut_id TEXT NOT NULL,
                strategy    TEXT NOT NULL DEFAULT 'sequential',
                PRIMARY KEY (date, slot)
            );
            INSERT INTO shortcut_targets (id, shortcut_id, app, platform, added_at)
            VALUES ('t1', 'chrome-new-tab', 'chrome', 'windows', '2026-04-20T10:00:00Z');
        ",
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 2).unwrap();

        migrate(&conn).unwrap();

        let updated_at: Option<String> = conn
            .query_row(
                "SELECT updated_at FROM shortcut_targets WHERE id = 't1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(updated_at.is_some(), "updated_at should be backfilled");
        let s = updated_at.unwrap();
        assert!(!s.is_empty());
    }

    #[test]
    fn migrate_v3_existing_rows_have_null_removed_at() {
        let conn = test_conn();
        conn.execute(
            "INSERT INTO daily_schedule (date, slot, shortcut_id, strategy) VALUES (?,?,?,?)",
            rusqlite::params!["2026-04-24", 0, "chrome-new-tab", "sequential"],
        )
        .unwrap();
        let removed_at: Option<i64> = conn
            .query_row(
                "SELECT removed_at FROM daily_schedule WHERE date = '2026-04-24' AND slot = 0",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(removed_at.is_none());
    }

    #[test]
    fn migrate_v3_idempotent() {
        let conn = test_conn();
        migrate(&conn).unwrap();
        migrate(&conn).unwrap();
        let v: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v, 4);
    }

    #[test]
    fn migrate_v3_preserves_existing_checkin_history() {
        let conn = Connection::open_in_memory().unwrap();
        // Build v2 state with daily_schedule + checkins data.
        conn.execute_batch("
            CREATE TABLE shortcut_targets (
                id TEXT PRIMARY KEY,
                shortcut_id TEXT NOT NULL,
                app TEXT NOT NULL,
                platform TEXT NOT NULL,
                added_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                UNIQUE(shortcut_id, app, platform)
            );
            CREATE TABLE checkins (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                shortcut_id TEXT NOT NULL,
                checked_at  TEXT NOT NULL
            );
            CREATE TABLE daily_schedule (
                date        TEXT NOT NULL,
                slot        INTEGER NOT NULL,
                shortcut_id TEXT NOT NULL,
                strategy    TEXT NOT NULL DEFAULT 'sequential',
                PRIMARY KEY (date, slot)
            );
            INSERT INTO daily_schedule VALUES ('2026-04-22', 0, 'chrome-new-tab', 'sequential');
            INSERT INTO daily_schedule VALUES ('2026-04-22', 1, 'chrome-close-tab', 'sequential');
            INSERT INTO daily_schedule VALUES ('2026-04-23', 0, 'vscode-cmd-p', 'weakest');
            INSERT INTO checkins (shortcut_id, checked_at) VALUES ('chrome-new-tab', '2026-04-22T09:00:00Z');
            INSERT INTO checkins (shortcut_id, checked_at) VALUES ('chrome-close-tab', '2026-04-22T09:05:00Z');
            INSERT INTO checkins (shortcut_id, checked_at) VALUES ('vscode-cmd-p', '2026-04-23T10:00:00Z');
        ").unwrap();
        conn.pragma_update(None, "user_version", 2).unwrap();

        migrate(&conn).unwrap();

        let schedule_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM daily_schedule", [], |r| r.get(0))
            .unwrap();
        assert_eq!(schedule_count, 3);
        let checkin_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM checkins", [], |r| r.get(0))
            .unwrap();
        assert_eq!(checkin_count, 3);

        let row: (String, i64, String, String) = conn.query_row(
            "SELECT date, slot, shortcut_id, strategy FROM daily_schedule WHERE date='2026-04-23' AND slot=0",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        ).unwrap();
        assert_eq!(
            row,
            (
                "2026-04-23".into(),
                0,
                "vscode-cmd-p".into(),
                "weakest".into()
            )
        );
    }

    #[test]
    fn migration_is_additive() {
        // Seed a v3 DB by hand (mirrors the v2->v3 schema after migration).
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            CREATE TABLE shortcut_targets (
                id TEXT PRIMARY KEY,
                shortcut_id TEXT NOT NULL,
                app TEXT NOT NULL,
                platform TEXT NOT NULL,
                added_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                updated_at TEXT NOT NULL DEFAULT '',
                UNIQUE(shortcut_id, app, platform)
            );
            CREATE TABLE daily_schedule (
                date        TEXT NOT NULL,
                slot        INTEGER NOT NULL,
                shortcut_id TEXT NOT NULL,
                strategy    TEXT NOT NULL DEFAULT 'sequential',
                removed_at  INTEGER NULL,
                PRIMARY KEY (date, slot)
            );
            INSERT INTO daily_schedule (date, slot, shortcut_id, strategy)
                VALUES ('2026-05-10', 0, 'chrome-new-tab', 'sequential');
            INSERT INTO daily_schedule (date, slot, shortcut_id, strategy)
                VALUES ('2026-05-10', 1, 'chrome-close-tab', 'sequential');
            INSERT INTO daily_schedule (date, slot, shortcut_id, strategy)
                VALUES ('2026-05-11', 0, 'vscode-cmd-p', 'weakest');
        ",
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 3).unwrap();

        let cols_before = column_names(&conn, "daily_schedule");
        let count_before: i64 = conn
            .query_row("SELECT COUNT(*) FROM daily_schedule", [], |r| r.get(0))
            .unwrap();

        migrate(&conn).unwrap();

        // daily_schedule untouched: same columns, same row count.
        let cols_after = column_names(&conn, "daily_schedule");
        assert_eq!(cols_before, cols_after);
        let count_after: i64 = conn
            .query_row("SELECT COUNT(*) FROM daily_schedule", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count_before, count_after);

        // swap_history exists and is empty.
        let swap_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM swap_history", [], |r| r.get(0))
            .unwrap();
        assert_eq!(swap_count, 0);

        let swap_cols = column_names(&conn, "swap_history");
        for c in [
            "id",
            "date",
            "slot",
            "from_shortcut_id",
            "to_shortcut_id",
            "swapped_at",
        ] {
            assert!(
                swap_cols.contains(&c.to_string()),
                "missing column {} in swap_history; got {:?}",
                c,
                swap_cols
            );
        }

        // user_version bumped to 4.
        let v: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v, 4);
    }
}
