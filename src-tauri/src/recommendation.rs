use crate::db::targets::ShortcutTarget;
use crate::db::usage::UsageRecord;
use crate::shortcuts::schema::{Pattern, Shortcut};

#[derive(Debug, serde::Serialize)]
pub struct Recommendation {
    pub shortcut_id: String,
    pub action: String,
    pub action_zh: Option<String>,
    pub keys: Vec<Vec<String>>,
    pub category: String,
    pub difficulty: u8,
    pub reason: String, // "new_user" | "low_usage"
    #[serde(default)]
    pub app: String,
    pub pattern: Pattern,
}

/// Returns up to 3 recommended shortcuts.
/// Algorithm:
///   - Excludes shortcuts that are already in the user's active targets.
///   - If the user has no historical usage records (new user), sorts by
///     ascending difficulty.
///   - Otherwise, sorts by ascending 7-day hit count (less-used first).
///
/// `total_records`: total rows in usage_records across all time.
/// Issue #15: new-user detection is based on total historical records, not a 7-day window.
pub fn recommend(
    shortcuts: &[Shortcut],
    active_targets: &[ShortcutTarget],
    usage: &[UsageRecord],
    total_records: i64,
) -> Vec<Recommendation> {
    let active_ids: std::collections::HashSet<_> =
        active_targets.iter().map(|t| t.shortcut_id.as_str()).collect();

    // Issue #15: new-user = zero records across all time, not just the 7-day window.
    let is_new_user = total_records == 0;

    let mut candidates: Vec<&Shortcut> = shortcuts
        .iter()
        .filter(|s| !active_ids.contains(s.id.as_str()))
        .collect();

    if is_new_user {
        candidates.sort_by_key(|s| s.difficulty);
    } else {
        let hit_map: std::collections::HashMap<&str, i64> = usage
            .iter()
            .fold(std::collections::HashMap::new(), |mut m, r| {
                *m.entry(r.shortcut_id.as_str()).or_default() += r.hits;
                m
            });
        candidates.sort_by_key(|s| hit_map.get(s.id.as_str()).copied().unwrap_or(0));
    }

    candidates
        .into_iter()
        .take(3)
        .map(|s| Recommendation {
            shortcut_id: s.id.clone(),
            action: s.action.clone(),
            action_zh: s.action_zh.clone(),
            keys: s.keys.clone(),
            category: s.category.clone(),
            difficulty: s.difficulty,
            reason: if is_new_user {
                "new_user".to_string()
            } else {
                "low_usage".to_string()
            },
            app: String::new(),
            pattern: s.pattern.clone(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::targets::ShortcutTarget;
    use crate::db::usage::UsageRecord;
    use crate::shortcuts::schema::Shortcut;

    fn make_shortcut(id: &str, difficulty: u8) -> Shortcut {
        Shortcut {
            id: id.to_string(),
            action: id.to_string(),
            action_zh: None,
            keys: vec![vec!["ctrl".to_string(), "a".to_string()]],
            category: "test".to_string(),
            difficulty,
            pattern: Pattern::Chord,
            mouse_equivalent: None,
        }
    }

    fn make_target(shortcut_id: &str) -> ShortcutTarget {
        ShortcutTarget {
            id: "uuid".to_string(),
            shortcut_id: shortcut_id.to_string(),
            app: "vscode".to_string(),
            platform: "windows".to_string(),
            added_at: "2026-01-01".to_string(),
            status: "active".to_string(),
        }
    }

    fn make_usage(shortcut_id: &str, hits: i64) -> UsageRecord {
        UsageRecord {
            shortcut_id: shortcut_id.to_string(),
            date: "2026-04-17".to_string(),
            hits,
            misses: 0,
        }
    }

    #[test]
    fn new_user_sorts_by_difficulty() {
        let shortcuts = vec![
            make_shortcut("hard", 5),
            make_shortcut("easy", 1),
            make_shortcut("medium", 3),
        ];
        let recs = recommend(&shortcuts, &[], &[], 0);
        assert_eq!(recs[0].shortcut_id, "easy");
        assert_eq!(recs[1].shortcut_id, "medium");
        assert_eq!(recs[2].shortcut_id, "hard");
        assert!(recs.iter().all(|r| r.reason == "new_user"));
    }

    #[test]
    fn active_targets_excluded() {
        let shortcuts = vec![make_shortcut("a", 1), make_shortcut("b", 1)];
        let targets = vec![make_target("a")];
        let recs = recommend(&shortcuts, &targets, &[], 0);
        assert_eq!(recs.len(), 1);
        assert_eq!(recs[0].shortcut_id, "b");
    }

    #[test]
    fn active_user_sorts_by_hits_ascending() {
        let shortcuts = vec![
            make_shortcut("often", 1),
            make_shortcut("rarely", 1),
        ];
        let usage = vec![
            make_usage("often", 20),
            make_usage("rarely", 2),
        ];
        let recs = recommend(&shortcuts, &[], &usage, 2);
        assert_eq!(recs[0].shortcut_id, "rarely");
        assert_eq!(recs[0].reason, "low_usage");
    }

    #[test]
    fn max_three_recommendations() {
        let shortcuts: Vec<Shortcut> = (0..10)
            .map(|i| make_shortcut(&format!("s{i}"), i as u8))
            .collect();
        let recs = recommend(&shortcuts, &[], &[], 0);
        assert_eq!(recs.len(), 3);
    }

    #[test]
    fn all_active_returns_empty() {
        let shortcuts = vec![make_shortcut("a", 1), make_shortcut("b", 2)];
        let targets = vec![make_target("a"), make_target("b")];
        let recs = recommend(&shortcuts, &targets, &[], 0);
        assert!(recs.is_empty());
    }

    #[test]
    fn empty_shortcuts_returns_empty() {
        let recs = recommend(&[], &[], &[], 0);
        assert!(recs.is_empty());
    }

    #[test]
    fn no_usage_data_for_candidate_sorts_to_front() {
        let shortcuts = vec![
            make_shortcut("has_usage", 1),
            make_shortcut("no_usage", 1),
        ];
        let usage = vec![make_usage("has_usage", 50)];
        let recs = recommend(&shortcuts, &[], &usage, 1);
        assert_eq!(recs[0].shortcut_id, "no_usage");
    }
}
