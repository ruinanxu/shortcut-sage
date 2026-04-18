use rusqlite::{Connection, Result};
use chrono::Local;

#[derive(Debug, serde::Serialize, serde::Deserialize, Clone)]
pub struct DailySchedule {
    pub date: String,
    pub shortcut_id: String,
    pub strategy: String,
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct CheckinRecord {
    pub id: i64,
    pub shortcut_id: String,
    pub checked_at: String,
}

/// Returns today's schedule row, or None if not yet assigned.
pub fn get_today(conn: &Connection) -> Result<Option<DailySchedule>> {
    let today = Local::now().format("%Y-%m-%d").to_string();
    let mut stmt = conn.prepare(
        "SELECT date, shortcut_id, strategy FROM daily_schedule WHERE date = ?1",
    )?;
    let mut rows = stmt.query_map(rusqlite::params![today], |row| {
        Ok(DailySchedule {
            date: row.get(0)?,
            shortcut_id: row.get(1)?,
            strategy: row.get(2)?,
        })
    })?;
    Ok(rows.next().transpose()?)
}

/// Assigns today's shortcut using the sequential strategy.
/// Picks the active target that comes after the most-recently-scheduled one.
/// `active_shortcut_ids` must be ordered by `added_at ASC`.
pub fn assign_sequential(
    conn: &Connection,
    active_shortcut_ids: &[String],
) -> Result<Option<DailySchedule>> {
    if active_shortcut_ids.is_empty() {
        return Ok(None);
    }
    let today = Local::now().format("%Y-%m-%d").to_string();

    // Find the last scheduled shortcut_id (from any past date).
    let last: Option<String> = conn
        .query_row(
            "SELECT shortcut_id FROM daily_schedule ORDER BY date DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .ok();

    let next_id = match last {
        None => active_shortcut_ids[0].clone(),
        Some(last_id) => {
            let pos = active_shortcut_ids
                .iter()
                .position(|id| id == &last_id)
                .unwrap_or(active_shortcut_ids.len() - 1);
            let next_pos = (pos + 1) % active_shortcut_ids.len();
            active_shortcut_ids[next_pos].clone()
        }
    };

    conn.execute(
        "INSERT INTO daily_schedule (date, shortcut_id, strategy)
         VALUES (?1, ?2, 'sequential')
         ON CONFLICT(date) DO NOTHING",
        rusqlite::params![today, next_id],
    )?;

    get_today(conn)
}

pub fn assign_weakest_first(
    conn: &Connection,
    active_shortcut_ids: &[String],
) -> Result<Option<DailySchedule>> {
    if active_shortcut_ids.is_empty() {
        return Ok(None);
    }
    let today = Local::now().format("%Y-%m-%d").to_string();

    let mut counts: std::collections::HashMap<String, i64> = active_shortcut_ids
        .iter()
        .map(|id| (id.clone(), 0))
        .collect();

    let mut stmt = conn.prepare(
        "SELECT shortcut_id, COUNT(*) as cnt FROM checkins GROUP BY shortcut_id",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    })?;
    for row in rows {
        let (id, cnt) = row?;
        if counts.contains_key(&id) {
            counts.insert(id, cnt);
        }
    }

    let weakest = active_shortcut_ids
        .iter()
        .min_by_key(|id| counts.get(*id).copied().unwrap_or(0)) // ties broken by position in active_shortcut_ids (insertion order)
        .unwrap()
        .clone();

    conn.execute(
        "INSERT INTO daily_schedule (date, shortcut_id, strategy)
         VALUES (?1, ?2, 'weakest')
         ON CONFLICT(date) DO NOTHING",
        rusqlite::params![today, weakest],
    )?;

    get_today(conn)
}

/// Records a check-in for the given shortcut.
pub fn record_checkin(conn: &Connection, shortcut_id: &str) -> Result<i64> {
    // Store as local time without timezone offset so SQLite date() can parse it.
    let now = Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
    conn.execute(
        "INSERT INTO checkins (shortcut_id, checked_at) VALUES (?1, ?2)",
        rusqlite::params![shortcut_id, now],
    )?;
    Ok(conn.last_insert_rowid())
}

/// Count of checkins today for the given shortcut.
pub fn today_checkin_count(conn: &Connection, shortcut_id: &str) -> Result<i64> {
    let today = Local::now().format("%Y-%m-%d").to_string();
    conn.query_row(
        "SELECT COUNT(*) FROM checkins WHERE shortcut_id = ?1 AND date(checked_at) = ?2",
        rusqlite::params![shortcut_id, today],
        |row| row.get(0),
    )
}

/// Streak: consecutive calendar days (including today) that have at least one checkin.
pub fn streak(conn: &Connection) -> Result<i64> {
    // Pull all distinct dates with checkins, ordered DESC.
    let mut stmt =
        conn.prepare("SELECT DISTINCT date(checked_at) as d FROM checkins ORDER BY d DESC")?;
    let dates: Vec<String> = stmt
        .query_map([], |row| row.get(0))?
        .collect::<Result<Vec<_>>>()?;

    if dates.is_empty() {
        return Ok(0);
    }

    let today = Local::now().date_naive();
    let yesterday = today.pred_opt().unwrap_or(today);

    let first_date = chrono::NaiveDate::parse_from_str(&dates[0], "%Y-%m-%d")
        .map_err(|e| rusqlite::Error::InvalidParameterName(e.to_string()))?;

    let valid_start = if first_date == today || first_date == yesterday {
        first_date
    } else {
        return Ok(0);
    };

    let mut count = 0i64;
    let mut expected = valid_start;
    for date in &dates {
        let d = chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d")
            .map_err(|e| rusqlite::Error::InvalidParameterName(e.to_string()))?;
        if d == expected {
            count += 1;
            expected = expected - chrono::Duration::days(1);
        } else {
            break;
        }
    }
    Ok(count)
}

pub fn get_checkin_calendar(conn: &Connection) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT date(checked_at) as d FROM checkins ORDER BY d DESC",
    )?;
    let dates = stmt
        .query_map([], |row| row.get(0))?
        .collect::<Result<Vec<String>>>()?;
    Ok(dates)
}

pub fn get_strategy(conn: &Connection) -> Result<String> {
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'schedule_strategy'",
            [],
            |row| row.get(0),
        )
        .ok();
    Ok(val.unwrap_or_else(|| "sequential".to_string()))
}

pub fn set_strategy(conn: &Connection, strategy: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('schedule_strategy', ?1)
         ON CONFLICT(key) DO UPDATE SET value = ?1",
        rusqlite::params![strategy],
    )?;
    Ok(())
}

/// Updates (or inserts) today's schedule with the given shortcut_id and strategy.
pub fn update_today_schedule(conn: &Connection, shortcut_id: &str, strategy: &str) -> Result<DailySchedule> {
    let today = Local::now().format("%Y-%m-%d").to_string();
    conn.execute(
        "INSERT INTO daily_schedule (date, shortcut_id, strategy) VALUES (?1, ?2, ?3)
         ON CONFLICT(date) DO UPDATE SET shortcut_id = ?2, strategy = ?3",
        rusqlite::params![today, shortcut_id, strategy],
    )?;
    Ok(DailySchedule { date: today, shortcut_id: shortcut_id.to_string(), strategy: strategy.into() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrate;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        migrate(&c).unwrap();
        c
    }

    #[test]
    fn test_assign_sequential_empty() {
        let c = conn();
        let result = assign_sequential(&c, &[]).unwrap();
        assert!(result.is_none());
    }

    #[test]
    fn test_assign_sequential_picks_first_when_no_history() {
        let c = conn();
        let ids = vec!["a".to_string(), "b".to_string(), "c".to_string()];
        let sched = assign_sequential(&c, &ids).unwrap().unwrap();
        assert_eq!(sched.shortcut_id, "a");
    }

    #[test]
    fn test_checkin_and_count() {
        let c = conn();
        record_checkin(&c, "vscode-delete-line").unwrap();
        record_checkin(&c, "vscode-delete-line").unwrap();
        let count = today_checkin_count(&c, "vscode-delete-line").unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn test_streak_zero_with_no_checkins() {
        let c = conn();
        assert_eq!(streak(&c).unwrap(), 0);
    }

    #[test]
    fn test_streak_one_today() {
        let c = conn();
        let today = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', ?1)",
            rusqlite::params![today],
        ).unwrap();
        assert_eq!(streak(&c).unwrap(), 1);
    }

    #[test]
    fn test_assign_weakest_first_picks_least_used() {
        let c = conn();
        let ids = vec!["a".to_string(), "b".to_string(), "c".to_string()];
        record_checkin(&c, "b").unwrap();
        record_checkin(&c, "b").unwrap();
        record_checkin(&c, "c").unwrap();

        let sched = assign_weakest_first(&c, &ids).unwrap().unwrap();
        assert_eq!(sched.shortcut_id, "a");
        assert_eq!(sched.strategy, "weakest");
    }

    #[test]
    fn test_assign_weakest_first_empty() {
        let c = conn();
        let result = assign_weakest_first(&c, &[]).unwrap();
        assert!(result.is_none());
    }

    #[test]
    fn test_get_checkin_calendar_returns_distinct_dates() {
        let c = conn();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', '2026-01-01T10:00:00')",
            [],
        ).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', '2026-01-01T18:00:00')",
            [],
        ).unwrap();
        c.execute(
            "INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', '2026-01-03T09:00:00')",
            [],
        ).unwrap();
        let dates = get_checkin_calendar(&c).unwrap();
        assert_eq!(dates, vec!["2026-01-03".to_string(), "2026-01-01".to_string()]);
    }

    #[test]
    fn test_strategy_default_is_sequential() {
        let c = conn();
        assert_eq!(get_strategy(&c).unwrap(), "sequential");
    }

    #[test]
    fn test_set_and_get_strategy() {
        let c = conn();
        set_strategy(&c, "weakest").unwrap();
        assert_eq!(get_strategy(&c).unwrap(), "weakest");
        set_strategy(&c, "sequential").unwrap();
        assert_eq!(get_strategy(&c).unwrap(), "sequential");
    }

    #[test]
    fn test_update_today_schedule() {
        let c = conn();
        let sched = update_today_schedule(&c, "shortcut-a", "manual").unwrap();
        assert_eq!(sched.shortcut_id, "shortcut-a");
        assert_eq!(sched.strategy, "manual");
        // Update same day → different shortcut
        let sched2 = update_today_schedule(&c, "shortcut-b", "sequential").unwrap();
        assert_eq!(sched2.shortcut_id, "shortcut-b");
        assert_eq!(sched2.strategy, "sequential");
    }

    #[test]
    fn test_streak_broken_by_gap() {
        let c = conn();
        let today = chrono::Local::now().date_naive();
        // today, yesterday → 2-day streak
        let d0 = today.format("%Y-%m-%dT10:00:00").to_string();
        let d1 = (today - chrono::Duration::days(1)).format("%Y-%m-%dT10:00:00").to_string();
        // skip day 2, add day 3 → should not extend streak
        let d3 = (today - chrono::Duration::days(3)).format("%Y-%m-%dT10:00:00").to_string();
        c.execute("INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', ?1)", rusqlite::params![d0]).unwrap();
        c.execute("INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', ?1)", rusqlite::params![d1]).unwrap();
        c.execute("INSERT INTO checkins (shortcut_id, checked_at) VALUES ('x', ?1)", rusqlite::params![d3]).unwrap();
        assert_eq!(streak(&c).unwrap(), 2);
    }

    #[test]
    fn test_record_checkin_returns_row_id() {
        let c = conn();
        let id1 = record_checkin(&c, "x").unwrap();
        let id2 = record_checkin(&c, "x").unwrap();
        assert!(id2 > id1);
    }

    #[test]
    fn test_today_checkin_count_different_shortcuts() {
        let c = conn();
        record_checkin(&c, "a").unwrap();
        record_checkin(&c, "a").unwrap();
        record_checkin(&c, "b").unwrap();
        assert_eq!(today_checkin_count(&c, "a").unwrap(), 2);
        assert_eq!(today_checkin_count(&c, "b").unwrap(), 1);
        assert_eq!(today_checkin_count(&c, "c").unwrap(), 0);
    }
}
