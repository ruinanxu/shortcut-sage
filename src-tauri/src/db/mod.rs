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

pub fn migrate(conn: &Connection) -> Result<()> {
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

        CREATE TABLE IF NOT EXISTS daily_schedule (
            date        TEXT PRIMARY KEY,
            shortcut_id TEXT NOT NULL,
            strategy    TEXT NOT NULL DEFAULT 'sequential'
        );

        CREATE TABLE IF NOT EXISTS checkins (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            shortcut_id TEXT NOT NULL,
            checked_at  TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_checkins_date ON checkins (checked_at);

        COMMIT;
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
}
