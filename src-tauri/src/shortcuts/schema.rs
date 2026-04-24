use serde::{Deserialize, Serialize};

/// Public, post-flatten representation. Downstream consumers (Tauri commands,
/// frontend) see `keys: Vec<Vec<String>>` per shortcut — an outer list of
/// chord groups (length 1 for a plain chord, >1 for a sequence / leader).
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
    /// Outer list = chord groups (sequence / leader steps). Inner list = the
    /// keys pressed simultaneously in that group. Length 1 = single chord.
    pub keys: Vec<Vec<String>>,
    pub category: String,
    pub difficulty: u8,
    /// Input pattern. Defaults to `Chord` for single-group, `Sequence` for
    /// multi-group when not explicitly specified on disk.
    #[serde(default = "default_pattern")]
    pub pattern: Pattern,
    pub mouse_equivalent: Option<MouseEquivalent>,
}

fn default_pattern() -> Pattern { Pattern::Chord }

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Pattern {
    Chord,
    Sequence,
    DoubleTap,
    Hold,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MouseEquivalent {
    pub description: Option<String>,
    pub detectable: bool,
}

// ---------------------------------------------------------------------------
// Raw on-disk representation. Supports three historical shapes for each
// platform's keys:
//   1. Flat single chord:  ["Ctrl", "C"]
//   2. Grouped sequence:   [["Ctrl", "K"], ["Ctrl", "S"]]
//   3. Per-platform map:   { "windows": <flat|grouped>, "mac": <flat|grouped> }
// `RawKeys::resolve` always returns the grouped form; flat shapes are
// auto-wrapped into a one-group list.
// ---------------------------------------------------------------------------

/// Either a flat key list (legacy) or an already-grouped key list (new).
/// `serde(untagged)` disambiguates by JSON shape:
///   - `[["a","b"]]` -> Grouped (inner items are arrays)
///   - `["a","b"]`   -> Flat   (inner items are strings)
/// Grouped is listed first so that an empty array `[]` deserializes as an
/// empty grouped list (semantically equivalent to no chord).
#[derive(Debug, Deserialize, Clone)]
#[serde(untagged)]
pub enum KeyList {
    Grouped(Vec<Vec<String>>),
    Flat(Vec<String>),
}

impl KeyList {
    fn into_groups(self) -> Vec<Vec<String>> {
        match self {
            KeyList::Grouped(g) => g,
            KeyList::Flat(f) => vec![f],
        }
    }
}

#[derive(Debug, Deserialize, Clone)]
#[serde(untagged)]
pub enum RawKeys {
    /// Legacy single-platform shortcut whose key list applies to both OSes.
    Single(KeyList),
    /// Per-platform shortcut.
    PerPlatform(PlatformKeys),
}

#[derive(Debug, Deserialize, Clone, Default)]
pub struct PlatformKeys {
    #[serde(default)]
    pub windows: Option<KeyList>,
    #[serde(default)]
    pub mac: Option<KeyList>,
}

impl RawKeys {
    /// Resolve to a grouped key list for the given platform (`"windows"` or
    /// `"mac"`). Returns `None` if this shortcut isn't defined for that
    /// platform. Flat legacy shapes auto-wrap to a single-group list.
    pub fn resolve(&self, platform: &str) -> Option<Vec<Vec<String>>> {
        match self {
            RawKeys::Single(kl) => Some(kl.clone().into_groups()),
            RawKeys::PerPlatform(pk) => match platform {
                "windows" => pk.windows.clone().map(KeyList::into_groups),
                "mac" => pk.mac.clone().map(KeyList::into_groups),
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
    /// Optional explicit pattern. When omitted, the loader infers `Sequence`
    /// for multi-group key lists and `Chord` otherwise.
    #[serde(default)]
    pub pattern: Option<Pattern>,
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
    pub keys: Vec<Vec<String>>,
    pub category: String,
    pub difficulty: u8,
    /// `"new_user"` or `"low_usage"`
    pub reason: String,
}
