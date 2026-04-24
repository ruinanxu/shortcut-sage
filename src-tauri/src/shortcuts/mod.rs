pub mod schema;

use self::schema::{MouseEquivalent, Pattern, RawShortcutLibrary, Shortcut, ShortcutLibrary};
use std::path::Path;

#[derive(Debug)]
pub enum LoadError {
    Io(std::io::Error),
    Parse(serde_json::Error),
}

impl std::fmt::Display for LoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LoadError::Io(e) => write!(f, "IO error: {}", e),
            LoadError::Parse(e) => write!(f, "Parse error: {}", e),
        }
    }
}

impl std::error::Error for LoadError {}

/// The platform name we should resolve per-platform shortcuts against on the
/// host that's currently running. Returns "windows" or "mac"; falls back to
/// "windows" on other OSes so existing legacy data still loads.
pub fn current_platform() -> &'static str {
    match std::env::consts::OS {
        "macos" => "mac",
        _ => "windows",
    }
}

/// Load a library file and flatten it for the current host platform.
pub fn load_library(path: &Path) -> Result<ShortcutLibrary, LoadError> {
    load_library_for(path, current_platform())
}

/// Load a library file and flatten its shortcuts to the requested platform.
/// Shortcuts that don't define keys for `target_platform` are dropped.
/// Key strings are lowercased to match the hook matcher's expectations.
pub fn load_library_for(path: &Path, target_platform: &str) -> Result<ShortcutLibrary, LoadError> {
    let content = std::fs::read_to_string(path).map_err(LoadError::Io)?;
    let raw: RawShortcutLibrary = serde_json::from_str(&content).map_err(LoadError::Parse)?;

    let shortcuts: Vec<Shortcut> = raw
        .shortcuts
        .into_iter()
        .filter_map(|rs| {
            let groups = rs.keys.resolve(target_platform)?;
            // Lowercase every key inside every chord group to match the
            // hook matcher's expectations and produce stable comparisons.
            let keys: Vec<Vec<String>> = groups
                .into_iter()
                .map(|g| g.into_iter().map(|k| k.to_lowercase()).collect())
                .collect();
            // Infer pattern when not explicitly set: multi-group => Sequence,
            // single-group => Chord. An explicit `pattern` always wins.
            let pattern = rs.pattern.unwrap_or_else(|| {
                if keys.len() > 1 {
                    Pattern::Sequence
                } else {
                    Pattern::Chord
                }
            });
            Some(Shortcut {
                id: rs.id,
                action: rs.action,
                action_zh: rs.action_zh,
                keys,
                category: rs.category,
                difficulty: rs.difficulty,
                pattern,
                mouse_equivalent: rs.mouse_equivalent.map(|m| MouseEquivalent {
                    description: m.description,
                    detectable: m.detectable,
                }),
            })
        })
        .collect();

    // Prefer the raw file's `platform` field when present (legacy single-platform
    // files); otherwise the file is cross-platform and we report the resolved
    // target platform for downstream consumers (e.g. `list_apps_cmd`).
    let platform = raw.platform.unwrap_or_else(|| target_platform.to_string());

    Ok(ShortcutLibrary {
        app: raw.app,
        platform,
        version: raw.version,
        shortcuts,
    })
}

pub fn list_all(path: &Path) -> Result<Vec<self::schema::Shortcut>, LoadError> {
    let lib = load_library(path)?;
    Ok(lib.shortcuts)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn test_load_vscode_library() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("shortcut-data/vscode.json");
        let lib = load_library_for(&path, "windows").expect("Should load vscode library");
        assert_eq!(lib.app, "vscode");
        assert_eq!(lib.platform, "windows");
        assert!(!lib.shortcuts.is_empty());
    }

    #[test]
    fn test_load_missing_file_returns_err() {
        let path = PathBuf::from("/nonexistent/path/that/cannot/exist.json");
        let result = load_library(&path);
        assert!(result.is_err());
        assert!(matches!(result.unwrap_err(), LoadError::Io(_)));
    }

    #[test]
    fn test_load_invalid_json_returns_err() {
        // Write to a temp directory so cleanup is automatic and we don't
        // pollute the source tree (avoids CARGO_MANIFEST_DIR writes).
        let tmp_dir = std::env::temp_dir();
        let tmp_path = tmp_dir.join(format!(
            "shortcut_sage_test_{}.json",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .subsec_nanos()
        ));
        std::fs::write(&tmp_path, "not valid json {{{{").unwrap();
        let result = load_library(&tmp_path);
        // Cleanup — ignore errors (OS temp cleanup will handle it regardless)
        let _ = std::fs::remove_file(&tmp_path);
        assert!(result.is_err());
        assert!(matches!(result.unwrap_err(), LoadError::Parse(_)));
    }

    fn write_temp(content: &str) -> PathBuf {
        let tmp_path = std::env::temp_dir().join(format!(
            "shortcut_sage_schema_test_{}.json",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .subsec_nanos()
        ));
        std::fs::write(&tmp_path, content).unwrap();
        tmp_path
    }

    #[test]
    fn test_load_legacy_single_platform_format() {
        let json = r#"{
            "app": "test",
            "platform": "windows",
            "version": "1.0.0",
            "shortcuts": [{
                "id": "t-copy",
                "action": "Copy",
                "action_zh": "复制",
                "keys": ["Ctrl", "C"],
                "category": "editing",
                "difficulty": 1
            }]
        }"#;
        let path = write_temp(json);
        let lib = load_library_for(&path, "windows").unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(lib.shortcuts.len(), 1);
        assert_eq!(lib.shortcuts[0].keys, vec![vec!["ctrl", "c"]]);
        // Legacy data also resolves on mac (single key list applies to both).
        let path2 = write_temp(json);
        let lib_mac = load_library_for(&path2, "mac").unwrap();
        let _ = std::fs::remove_file(&path2);
        assert_eq!(lib_mac.shortcuts[0].keys, vec![vec!["ctrl", "c"]]);
    }

    #[test]
    fn test_load_per_platform_format() {
        let json = r#"{
            "app": "test",
            "version": "1.0.0",
            "shortcuts": [{
                "id": "t-copy",
                "action": "Copy",
                "keys": { "windows": ["Ctrl", "C"], "mac": ["Cmd", "C"] },
                "category": "editing",
                "difficulty": 1
            }]
        }"#;
        let path = write_temp(json);
        let lib_win = load_library_for(&path, "windows").unwrap();
        assert_eq!(lib_win.shortcuts[0].keys, vec![vec!["ctrl", "c"]]);
        assert_eq!(lib_win.platform, "windows");

        let lib_mac = load_library_for(&path, "mac").unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(lib_mac.shortcuts[0].keys, vec![vec!["cmd", "c"]]);
        assert_eq!(lib_mac.platform, "mac");
    }

    #[test]
    fn test_per_platform_drops_undefined_platforms() {
        let json = r#"{
            "app": "test",
            "version": "1.0.0",
            "shortcuts": [
                {
                    "id": "win-only",
                    "action": "Win Only",
                    "keys": { "windows": ["Win", "L"] },
                    "category": "system",
                    "difficulty": 1
                },
                {
                    "id": "mac-only",
                    "action": "Mac Only",
                    "keys": { "mac": ["Cmd", "Space"] },
                    "category": "system",
                    "difficulty": 1
                }
            ]
        }"#;
        let path = write_temp(json);
        let lib_win = load_library_for(&path, "windows").unwrap();
        assert_eq!(lib_win.shortcuts.len(), 1);
        assert_eq!(lib_win.shortcuts[0].id, "win-only");

        let lib_mac = load_library_for(&path, "mac").unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(lib_mac.shortcuts.len(), 1);
        assert_eq!(lib_mac.shortcuts[0].id, "mac-only");
    }

    #[test]
    fn test_load_grouped_keys_format() {
        // New schema: keys.windows is a list of chord groups.
        let json = r#"{
            "app": "test",
            "version": "2.0.0",
            "shortcuts": [{
                "id": "t-save-all",
                "action": "Save All",
                "keys": { "windows": [["Ctrl", "K"], ["Ctrl", "S"]], "mac": [["Cmd", "K"], ["Cmd", "S"]] },
                "category": "files",
                "difficulty": 2
            }]
        }"#;
        let path = write_temp(json);
        let lib = load_library_for(&path, "windows").unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(
            lib.shortcuts[0].keys,
            vec![vec!["ctrl", "k"], vec!["ctrl", "s"]]
        );
        // Multi-group with no explicit pattern infers Sequence.
        assert_eq!(lib.shortcuts[0].pattern, schema::Pattern::Sequence);
    }

    #[test]
    fn test_explicit_pattern_overrides_inference() {
        let json = r#"{
            "app": "test",
            "version": "2.0.0",
            "shortcuts": [{
                "id": "t-double-shift",
                "action": "Search Everywhere",
                "keys": { "windows": [["Shift"], ["Shift"]] },
                "pattern": "double_tap",
                "category": "navigation",
                "difficulty": 2
            }]
        }"#;
        let path = write_temp(json);
        let lib = load_library_for(&path, "windows").unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(lib.shortcuts[0].pattern, schema::Pattern::DoubleTap);
    }

    #[test]
    fn test_single_group_defaults_to_chord() {
        let json = r#"{
            "app": "test",
            "version": "2.0.0",
            "shortcuts": [{
                "id": "t-copy",
                "action": "Copy",
                "keys": { "windows": [["Ctrl", "C"]] },
                "category": "editing",
                "difficulty": 1
            }]
        }"#;
        let path = write_temp(json);
        let lib = load_library_for(&path, "windows").unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(lib.shortcuts[0].pattern, schema::Pattern::Chord);
    }

    /// Round-trip: every shipped shortcut-data file must parse, and parsing
    /// the same file twice must yield structurally equal libraries. This
    /// catches loader regressions that would silently drop or mangle entries.
    #[test]
    fn test_all_shortcut_data_files_round_trip() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("shortcut-data");
        let entries = std::fs::read_dir(&dir).expect("shortcut-data directory must exist");
        let mut count = 0;
        for entry in entries {
            let entry = entry.unwrap();
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            for platform in ["windows", "mac"] {
                let lib_a = load_library_for(&path, platform).unwrap_or_else(|e| {
                    panic!("first load failed for {:?} ({platform}): {e}", path)
                });
                let lib_b = load_library_for(&path, platform).unwrap_or_else(|e| {
                    panic!("second load failed for {:?} ({platform}): {e}", path)
                });
                assert_eq!(lib_a.app, lib_b.app, "app mismatch for {:?}", path);
                assert_eq!(
                    lib_a.shortcuts.len(),
                    lib_b.shortcuts.len(),
                    "shortcut count mismatch for {:?} ({platform})",
                    path
                );
                for (a, b) in lib_a.shortcuts.iter().zip(lib_b.shortcuts.iter()) {
                    assert_eq!(a.id, b.id);
                    assert_eq!(a.keys, b.keys, "keys drift in {:?} for {}", path, a.id);
                    assert_eq!(
                        a.pattern, b.pattern,
                        "pattern drift in {:?} for {}",
                        path, a.id
                    );
                    // Every key list must be non-empty and every group non-empty.
                    assert!(!a.keys.is_empty(), "{} has empty keys in {:?}", a.id, path);
                    for group in &a.keys {
                        assert!(
                            !group.is_empty(),
                            "{} has empty chord group in {:?}",
                            a.id,
                            path
                        );
                    }
                }
            }
            count += 1;
        }
        assert!(count > 0, "no shortcut-data/*.json files found");
    }
}
