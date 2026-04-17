use rusqlite::{Connection, Result};
use chrono::Utc;

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct UsageRecord {
    pub shortcut_id: String,
    pub date: String,
    pub hits: i64,
    pub misses: i64,
}

pub fn record_hit(conn: &Connection, shortcut_id: &str) -> Result<()> {
    let date = Utc::now().format("%Y-%m-%d").to_string();
    conn.execute(
        "INSERT INTO usage_records (shortcut_id, date, hits, misses)
         VALUES (?1, ?2, 1, 0)
         ON CONFLICT(shortcut_id, date) DO UPDATE SET hits = hits + 1",
        rusqlite::params![shortcut_id, date],
    )?;
    Ok(())
}

pub fn record_miss(conn: &Connection, shortcut_id: &str) -> Result<()> {
    let date = Utc::now().format("%Y-%m-%d").to_string();
    conn.execute(
        "INSERT INTO usage_records (shortcut_id, date, hits, misses) VALUES (?1, ?2, 0, 1) ON CONFLICT(shortcut_id, date) DO UPDATE SET misses = misses + 1",
        rusqlite::params![shortcut_id, date],
    )?;
    Ok(())
}

pub fn get_usage(conn: &Connection, shortcut_id: &str, days: u32) -> Result<Vec<UsageRecord>> {
    let since = (Utc::now() - chrono::Duration::days(days.saturating_sub(1) as i64))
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

pub fn usage_rate(conn: &Connection, shortcut_id: &str, days: u32) -> Result<f64> {
    let records = get_usage(conn, shortcut_id, days)?;
    let total_hits: i64 = records.iter().map(|r| r.hits).sum();
    let total_misses: i64 = records.iter().map(|r| r.misses).sum();
    let total = total_hits + total_misses;
    if total == 0 { return Ok(0.0); }
    Ok(total_hits as f64 / total as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use crate::db::migrate;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn test_record_hit_accumulates() {
        let conn = test_conn();
        record_hit(&conn, "vscode-command-palette").unwrap();
        record_hit(&conn, "vscode-command-palette").unwrap();
        let records = get_usage(&conn, "vscode-command-palette", 7).unwrap();
        assert_eq!(records[0].hits, 2);
    }

    #[test]
    fn test_usage_rate_zero_when_no_data() {
        let conn = test_conn();
        let rate = usage_rate(&conn, "nonexistent", 7).unwrap();
        assert_eq!(rate, 0.0);
    }

    #[test]
    fn test_record_miss_accumulates() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn).unwrap();
        record_miss(&conn, "ctrl+shift+p").unwrap();
        record_miss(&conn, "ctrl+shift+p").unwrap();
        let records = get_usage(&conn, "ctrl+shift+p", 7).unwrap();
        assert_eq!(records[0].misses, 2);
        assert_eq!(records[0].hits, 0);
    }

    #[test]
    fn test_usage_rate_calculation() {
        let conn = test_conn();
        record_hit(&conn, "vscode-quick-open").unwrap();
        record_hit(&conn, "vscode-quick-open").unwrap();
        let date = Utc::now().format("%Y-%m-%d").to_string();
        conn.execute(
            "UPDATE usage_records SET misses = 2 WHERE shortcut_id = 'vscode-quick-open' AND date = ?1",
            rusqlite::params![date],
        ).unwrap();
        let rate = usage_rate(&conn, "vscode-quick-open", 7).unwrap();
        assert!((rate - 0.5).abs() < 0.001);
    }
}
