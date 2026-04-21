use rusqlite::{Connection, Result};
use chrono::Utc;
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

pub fn add_target(conn: &Connection, shortcut_id: &str, app: &str, platform: &str) -> Result<()> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    conn.execute(
        "INSERT INTO shortcut_targets (id, shortcut_id, app, platform, added_at, status)
         VALUES (?1, ?2, ?3, ?4, ?5, 'active')
         ON CONFLICT(shortcut_id, app, platform) DO UPDATE SET status = 'active', added_at = ?5",
        rusqlite::params![id, shortcut_id, app, platform, now.to_rfc3339()],
    )?;
    Ok(())
}

pub fn get_active_targets(conn: &Connection) -> Result<Vec<ShortcutTarget>> {
    let mut stmt = conn.prepare(
        "SELECT id, shortcut_id, app, platform, added_at, status
         FROM shortcut_targets WHERE status = 'active' ORDER BY added_at ASC"
    )?;
    let targets = stmt.query_map([], |row| {
        Ok(ShortcutTarget {
            id: row.get(0)?,
            shortcut_id: row.get(1)?,
            app: row.get(2)?,
            platform: row.get(3)?,
            added_at: row.get(4)?,
            status: row.get(5)?,
        })
    })?.collect::<Result<Vec<_>>>()?;
    Ok(targets)
}

pub fn archive_target(conn: &Connection, id: &str) -> Result<()> {
    // Issue #14: check that exactly one row was affected; error if none.
    let changed = conn.execute(
        "UPDATE shortcut_targets SET status = 'archived' WHERE id = ?1",
        rusqlite::params![id],
    )?;
    if changed == 0 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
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
    fn test_add_and_get_targets() {
        let conn = test_conn();
        add_target(&conn, "vscode-command-palette", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].shortcut_id, "vscode-command-palette");
    }

    #[test]
    fn test_archive_target() {
        let conn = test_conn();
        add_target(&conn, "vscode-quick-open", "vscode", "windows").unwrap();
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
        add_target(&conn, "vscode-copy", "vscode", "windows").unwrap();
        add_target(&conn, "vscode-copy", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
    }

    #[test]
    fn test_multiple_targets_ordered_by_added_at() {
        let conn = test_conn();
        add_target(&conn, "first", "vscode", "windows").unwrap();
        add_target(&conn, "second", "vscode", "windows").unwrap();
        add_target(&conn, "third", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 3);
        assert_eq!(targets[0].shortcut_id, "first");
        assert_eq!(targets[2].shortcut_id, "third");
    }

    #[test]
    fn test_archived_targets_not_returned() {
        let conn = test_conn();
        add_target(&conn, "a", "vscode", "windows").unwrap();
        add_target(&conn, "b", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        archive_target(&conn, &targets[0].id).unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].shortcut_id, "b");
    }

    #[test]
    fn test_re_add_after_archive() {
        let conn = test_conn();
        add_target(&conn, "vscode-copy", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);

        // Archive it
        archive_target(&conn, &targets[0].id).unwrap();
        assert_eq!(get_active_targets(&conn).unwrap().len(), 0);

        // Re-add the same shortcut — should reactivate, not silently fail
        add_target(&conn, "vscode-copy", "vscode", "windows").unwrap();
        let targets = get_active_targets(&conn).unwrap();
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].shortcut_id, "vscode-copy");
        assert_eq!(targets[0].status, "active");
    }
}
