use serde::{Deserialize, Serialize};

/// Public, post-flatten representation. Downstream consumers (hook matcher,
/// Tauri commands, frontend) see a single `keys: Vec<String>` per shortcut.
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

// ---------------------------------------------------------------------------
// Raw on-disk representation. Supports both the legacy single-platform format
// (`keys: ["Ctrl", "T"]`) and the new per-platform format
// (`keys: { "windows": [...], "mac": [...] }`). Use `load_library` to flatten
// to the public `ShortcutLibrary`/`Shortcut` types above.
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, Clone)]
#[serde(untagged)]
pub enum RawKeys {
    Single(Vec<String>),
    PerPlatform(PlatformKeys),
}

#[derive(Debug, Deserialize, Clone, Default)]
pub struct PlatformKeys {
    #[serde(default)]
    pub windows: Option<Vec<String>>,
    #[serde(default)]
    pub mac: Option<Vec<String>>,
}

impl RawKeys {
    /// Resolve to a key list for the given platform (`"windows"` or `"mac"`).
    /// Returns `None` if this shortcut isn't defined for that platform.
    pub fn resolve(&self, platform: &str) -> Option<Vec<String>> {
        match self {
            RawKeys::Single(keys) => Some(keys.clone()),
            RawKeys::PerPlatform(pk) => match platform {
                "windows" => pk.windows.clone(),
                "mac" => pk.mac.clone(),
                _ => None,
            },
        }
    }
}

#[derive(Debug, Deserialize, Clone)]
pub struct RawShortcut {
    pub id: String,
    pub action: String,
    #[serde(default)]
    pub action_zh: Option<String>,
    pub keys: RawKeys,
    pub category: String,
    pub difficulty: u8,
    #[serde(default)]
    pub mouse_equivalent: Option<MouseEquivalent>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct RawShortcutLibrary {
    pub app: String,
    #[serde(default)]
    pub platform: Option<String>,
    pub version: String,
    pub shortcuts: Vec<RawShortcut>,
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
