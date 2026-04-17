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
    pub description: String,
    pub detectable: bool,
}
