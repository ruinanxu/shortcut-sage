pub mod schema;

use std::path::Path;
use self::schema::ShortcutLibrary;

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

pub fn load_library(path: &Path) -> Result<ShortcutLibrary, LoadError> {
    let content = std::fs::read_to_string(path).map_err(LoadError::Io)?;
    let mut lib: ShortcutLibrary = serde_json::from_str(&content).map_err(LoadError::Parse)?;
    for shortcut in &mut lib.shortcuts {
        shortcut.keys = shortcut.keys.iter().map(|k| k.to_lowercase()).collect();
    }
    Ok(lib)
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
            .join("shortcut-data/vscode-windows.json");
        let lib = load_library(&path).expect("Should load vscode library");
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
}
