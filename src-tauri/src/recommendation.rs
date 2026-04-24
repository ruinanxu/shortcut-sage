use crate::db::targets::ShortcutTarget;
use crate::shortcuts::schema::{Pattern, Shortcut};

#[derive(Debug, serde::Serialize)]
pub struct Recommendation {
    pub shortcut_id: String,
    pub action: String,
    pub action_zh: Option<String>,
    pub keys: Vec<Vec<String>>,
    pub category: String,
    pub difficulty: u8,
    pub reason: String, // "new_user" — kept for FE compat (was "low_usage" too before rdev removal)
    #[serde(default)]
    pub app: String,
    pub pattern: Pattern,
}

/// Returns up to 3 recommended shortcuts.
///
/// Algorithm: exclude shortcuts already in active targets, then sort by
/// ascending difficulty.
///
/// Historical note: this used to consult `usage_records` (populated by a
/// global rdev keyboard hook) to surface "practiced but used little"
/// shortcuts. The hook was removed because it required input-monitoring
/// permissions on macOS for no end-user value — check-in is the only
/// data source the rest of the app actually reads.
pub fn recommend(shortcuts: &[Shortcut], active_targets: &[ShortcutTarget]) -> Vec<Recommendation> {
    let active_ids: std::collections::HashSet<_> = active_targets
        .iter()
        .map(|t| t.shortcut_id.as_str())
        .collect();

    let mut candidates: Vec<&Shortcut> = shortcuts
        .iter()
        .filter(|s| !active_ids.contains(s.id.as_str()))
        .collect();

    candidates.sort_by_key(|s| s.difficulty);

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
            reason: "new_user".to_string(),
            app: String::new(),
            pattern: s.pattern.clone(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::targets::ShortcutTarget;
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

    #[test]
    fn sorts_by_difficulty_ascending() {
        let shortcuts = vec![
            make_shortcut("hard", 5),
            make_shortcut("easy", 1),
            make_shortcut("medium", 3),
        ];
        let recs = recommend(&shortcuts, &[]);
        assert_eq!(recs[0].shortcut_id, "easy");
        assert_eq!(recs[1].shortcut_id, "medium");
        assert_eq!(recs[2].shortcut_id, "hard");
        assert!(recs.iter().all(|r| r.reason == "new_user"));
    }

    #[test]
    fn active_targets_excluded() {
        let shortcuts = vec![make_shortcut("a", 1), make_shortcut("b", 1)];
        let targets = vec![make_target("a")];
        let recs = recommend(&shortcuts, &targets);
        assert_eq!(recs.len(), 1);
        assert_eq!(recs[0].shortcut_id, "b");
    }

    #[test]
    fn max_three_recommendations() {
        let shortcuts: Vec<Shortcut> = (0..10)
            .map(|i| make_shortcut(&format!("s{i}"), i as u8))
            .collect();
        let recs = recommend(&shortcuts, &[]);
        assert_eq!(recs.len(), 3);
    }

    #[test]
    fn all_active_returns_empty() {
        let shortcuts = vec![make_shortcut("a", 1), make_shortcut("b", 2)];
        let targets = vec![make_target("a"), make_target("b")];
        let recs = recommend(&shortcuts, &targets);
        assert!(recs.is_empty());
    }

    #[test]
    fn empty_shortcuts_returns_empty() {
        let recs = recommend(&[], &[]);
        assert!(recs.is_empty());
    }
}
