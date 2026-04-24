use chrono::NaiveDate;
use rusqlite::{Connection, Result};

fn celebrated_key(date: NaiveDate) -> String {
    format!("celebrated:{}", date.format("%Y-%m-%d"))
}

pub fn get_celebrated(conn: &Connection, date: NaiveDate) -> Result<bool> {
    let key = celebrated_key(date);
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            rusqlite::params![key],
            |row| row.get(0),
        )
        .ok();
    Ok(val.as_deref() == Some("1"))
}

pub fn set_celebrated(conn: &Connection, date: NaiveDate) -> Result<()> {
    let key = celebrated_key(date);
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, '1')
         ON CONFLICT(key) DO UPDATE SET value = '1'",
        rusqlite::params![key],
    )?;
    Ok(())
}

// TODO(future): cleanup_old_celebrated_keys(conn, before_date)

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrate;
    use rusqlite::Connection;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn
    }

    fn d(y: i32, m: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, day).unwrap()
    }

    #[test]
    fn get_celebrated_default_false() {
        let conn = test_conn();
        assert!(!get_celebrated(&conn, d(2026, 4, 23)).unwrap());
    }

    #[test]
    fn set_celebrated_then_get_returns_true() {
        let conn = test_conn();
        set_celebrated(&conn, d(2026, 4, 23)).unwrap();
        assert!(get_celebrated(&conn, d(2026, 4, 23)).unwrap());
    }

    #[test]
    fn set_celebrated_idempotent() {
        let conn = test_conn();
        set_celebrated(&conn, d(2026, 4, 23)).unwrap();
        set_celebrated(&conn, d(2026, 4, 23)).unwrap();
        assert!(get_celebrated(&conn, d(2026, 4, 23)).unwrap());
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM settings WHERE key = 'celebrated:2026-04-23'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn celebrated_keys_are_per_date() {
        let conn = test_conn();
        set_celebrated(&conn, d(2026, 4, 23)).unwrap();
        assert!(!get_celebrated(&conn, d(2026, 4, 24)).unwrap());
    }
}
