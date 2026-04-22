use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ShortcutLibrary {
    pub app: String,
    pub platform: String,
    pub version: String,
    pub shortcuts: Vec<Shortcut>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Shortcut {
    pub id: String,
    pub action: String,
    pub action_zh: Option<String>,
    pub keys: Vec<String>,
    pub category: String,
    pub difficulty: u8,
    pub mouse_equivalent: Option<MouseEquivalent>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MouseEquivalent {
    pub description: Option<String>,
    pub detectable: bool,
}

// Issue #5: Core domain types mirroring src/types.ts.

/// A shortcut the user is actively practicing (maps to `shortcut_targets` table).
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ShortcutTarget {
    pub id: String,
    pub shortcut_id: String,
    pub app: String,
    pub platform: String,
    pub added_at: String,
    pub status: String,
}

/// Per-day usage row (maps to `usage_records` table).
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UsageRecord {
    pub shortcut_id: String,
    pub date: String,
    pub hits: i64,
    pub misses: i64,
}

/// A shortcut recommendation returned to the frontend.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Recommendation {
    pub shortcut_id: String,
    pub action: String,
    pub action_zh: Option<String>,
    pub keys: Vec<String>,
    pub category: String,
    pub difficulty: u8,
    /// `"new_user"` or `"low_usage"`
    pub reason: String,
}
