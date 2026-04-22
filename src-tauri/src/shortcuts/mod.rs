pub mod schema;

use std::path::Path;
use self::schema::{
    MouseEquivalent, RawShortcutLibrary, Shortcut, ShortcutLibrary,
};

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
pub fn load_library_for(
    path: &Path,
    target_platform: &str,
) -> Result<ShortcutLibrary, LoadError> {
    let content = std::fs::read_to_string(path).map_err(LoadError::Io)?;
    let raw: RawShortcutLibrary = serde_json::from_str(&content).map_err(LoadError::Parse)?;

    let shortcuts: Vec<Shortcut> = raw
        .shortcuts
        .into_iter()
        .filter_map(|rs| {
            let keys = rs.keys.resolve(target_platform)?;
            Some(Shortcut {
                id: rs.id,
                action: rs.action,
                action_zh: rs.action_zh,
                keys: keys.into_iter().map(|k| k.to_lowercase()).collect(),
                category: rs.category,
                difficulty: rs.difficulty,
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
            .parent().unwrap()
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
        assert_eq!(lib.shortcuts[0].keys, vec!["ctrl", "c"]);
        // Legacy data also resolves on mac (single key list applies to both).
        let path2 = write_temp(json);
        let lib_mac = load_library_for(&path2, "mac").unwrap();
        let _ = std::fs::remove_file(&path2);
        assert_eq!(lib_mac.shortcuts[0].keys, vec!["ctrl", "c"]);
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
        assert_eq!(lib_win.shortcuts[0].keys, vec!["ctrl", "c"]);
        assert_eq!(lib_win.platform, "windows");

        let lib_mac = load_library_for(&path, "mac").unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(lib_mac.shortcuts[0].keys, vec!["cmd", "c"]);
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
}
