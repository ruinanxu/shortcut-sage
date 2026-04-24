use rusqlite::{Connection, Result};
use crate::clock::Clock;

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct UsageRecord {
    pub shortcut_id: String,
    pub date: String,
    pub hits: i64,
    pub misses: i64,
}

pub fn record_hit(conn: &Connection, clock: &dyn Clock, shortcut_id: &str) -> Result<()> {
    let date = clock.today().format("%Y-%m-%d").to_string();
    conn.execute(
        "INSERT INTO usage_records (shortcut_id, date, hits, misses)
         VALUES (?1, ?2, 1, 0)
         ON CONFLICT(shortcut_id, date) DO UPDATE SET hits = hits + 1",
        rusqlite::params![shortcut_id, date],
    )?;
    Ok(())
}

pub fn get_usage(conn: &Connection, clock: &dyn Clock, shortcut_id: &str, days: u32) -> Result<Vec<UsageRecord>> {
    // Issue #23: days=N means the last N calendar days (today inclusive).
    // No saturating_sub(1): days=1 returns only today, days=7 returns 7 days, etc.
    let since = (clock.now() - chrono::Duration::days(days as i64))
        .format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare(
        "SELECT shortcut_id, date, hits, misses FROM usage_records
         WHERE shortcut_id = ?1 AND date >= ?2 ORDER BY date DESC"
    )?;
    let records = stmt.query_map(rusqlite::params![shortcut_id, since], |row| {
        Ok(UsageRecord {
            shortcut_id: row.get(0)?,
            date: row.get(1)?,
            hits: row.get(2)?,
            misses: row.get(3)?,
        })
    })?.collect::<Result<Vec<_>>>()?;
    Ok(records)
}

pub fn get_all_usage(conn: &Connection, clock: &dyn Clock, days: u32) -> Result<Vec<UsageRecord>> {
    // Issue #23: same fix as get_usage — days=N means last N calendar days.
    let since = (clock.now() - chrono::Duration::days(days as i64))
        .format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare(
        "SELECT shortcut_id, date, hits, misses FROM usage_records
         WHERE date >= ?1 ORDER BY date DESC"
    )?;
    let records = stmt.query_map(rusqlite::params![since], |row| {
        Ok(UsageRecord {
            shortcut_id: row.get(0)?,
            date: row.get(1)?,
            hits: row.get(2)?,
            misses: row.get(3)?,
        })
    })?.collect::<Result<Vec<_>>>()?;
    Ok(records)
}

/// Returns the total number of usage records across all time.
/// Used to determine whether a user is brand-new (count == 0).
pub fn total_usage_count(conn: &Connection) -> Result<i64> {
    conn.query_row("SELECT COUNT(*) FROM usage_records", [], |row| row.get(0))
}

pub fn get_today_summary(conn: &Connection, clock: &dyn Clock) -> Result<Vec<(String, i64)>> {
    let date = clock.today().format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare(
        "SELECT shortcut_id, hits FROM usage_records WHERE date = ?1"
    )?;
    let rows = stmt.query_map(rusqlite::params![date], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    })?.collect::<Result<Vec<_>>>()?;
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use crate::db::migrate;
    use crate::clock::SystemClock;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn test_record_hit_accumulates() {
        let conn = test_conn();
        record_hit(&conn, &SystemClock, "vscode-command-palette").unwrap();
        record_hit(&conn, &SystemClock, "vscode-command-palette").unwrap();
        let records = get_usage(&conn, &SystemClock, "vscode-command-palette", 7).unwrap();
        assert_eq!(records[0].hits, 2);
    }

    #[test]
    fn test_get_today_summary() {
        let conn = test_conn();
        record_hit(&conn, &SystemClock, "vscode-command-palette").unwrap();
        record_hit(&conn, &SystemClock, "vscode-command-palette").unwrap();
        let summary = get_today_summary(&conn, &SystemClock).unwrap();
        assert_eq!(summary.len(), 1);
        assert_eq!(summary[0].0, "vscode-command-palette");
        assert_eq!(summary[0].1, 2);
    }

    #[test]
    fn test_total_usage_count_starts_at_zero() {
        let conn = test_conn();
        assert_eq!(total_usage_count(&conn).unwrap(), 0);
    }

    #[test]
    fn test_total_usage_count_increments() {
        let conn = test_conn();
        record_hit(&conn, &SystemClock, "a").unwrap();
        record_hit(&conn, &SystemClock, "b").unwrap();
        // Each shortcut gets one row per date → 2 rows
        assert_eq!(total_usage_count(&conn).unwrap(), 2);
    }

    #[test]
    fn test_get_usage_empty() {
        let conn = test_conn();
        let records = get_usage(&conn, &SystemClock, "nonexistent", 7).unwrap();
        assert!(records.is_empty());
    }

    #[test]
    fn test_get_all_usage() {
        let conn = test_conn();
        record_hit(&conn, &SystemClock, "a").unwrap();
        record_hit(&conn, &SystemClock, "b").unwrap();
        let all = get_all_usage(&conn, &SystemClock, 7).unwrap();
        assert_eq!(all.len(), 2);
    }

    #[test]
    fn test_get_today_summary_empty() {
        let conn = test_conn();
        let summary = get_today_summary(&conn, &SystemClock).unwrap();
        assert!(summary.is_empty());
    }
}
