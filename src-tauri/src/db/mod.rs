use rusqlite::{Connection, Result};
use dirs::data_dir;
use std::path::PathBuf;

pub mod targets;
pub mod usage;
pub mod schedule;

pub fn db_path() -> PathBuf {
    data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("shortcut-sage")
        .join("data.db")
}

pub fn open() -> Result<Connection> {
    let path = db_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CANTOPEN),
                Some(e.to_string()),
            ))?;
    }
    let conn = Connection::open(&path)?;
    migrate(&conn)?;
    Ok(conn)
}

const SCHEMA_VERSION: i64 = 2;

pub fn migrate(conn: &Connection) -> Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap_or(0);

    if version < 1 {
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
        ")?;
    }

    if version < 2 {
        conn.execute_batch("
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
        ")?;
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
    fn test_user_version_is_2_after_migrate() {
        let conn = test_conn();
        let v: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, 2);
    }

    #[test]
    fn migrate_v1_data_preserved_as_slot_zero() {
        let conn = Connection::open_in_memory().unwrap();
        // Simulate v1 schema state
        conn.execute_batch("
            CREATE TABLE daily_schedule (
                date        TEXT PRIMARY KEY,
                shortcut_id TEXT NOT NULL,
                strategy    TEXT NOT NULL DEFAULT 'sequential'
            );
            INSERT INTO daily_schedule VALUES ('2026-04-19', 'old-id-a', 'sequential');
            INSERT INTO daily_schedule VALUES ('2026-04-20', 'old-id-b', 'weakest');
        ").unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();

        // Now upgrade to v2
        migrate(&conn).unwrap();

        let rows: Vec<(String, i64, String, String)> = conn.prepare(
            "SELECT date, slot, shortcut_id, strategy FROM daily_schedule ORDER BY date"
        ).unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap()
            .collect::<rusqlite::Result<Vec<_>>>().unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0], ("2026-04-19".into(), 0, "old-id-a".into(), "sequential".into()));
        assert_eq!(rows[1], ("2026-04-20".into(), 0, "old-id-b".into(), "weakest".into()));
    }
}
