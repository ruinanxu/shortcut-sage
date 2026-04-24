use std::collections::HashSet;

pub fn key_to_str(key: &rdev::Key) -> Option<String> {
    use rdev::Key::*;
    let s = match key {
        ControlLeft | ControlRight => "ctrl",
        ShiftLeft | ShiftRight => "shift",
        Alt | AltGr => "alt",
        MetaLeft | MetaRight => "meta",
        Tab => "tab",
        Return => "enter",
        Escape => "escape",
        Space => "space",
        Backspace => "backspace",
        Delete => "delete",
        UpArrow => "up",
        DownArrow => "down",
        LeftArrow => "left",
        RightArrow => "right",
        Home => "home",
        End => "end",
        PageUp => "pageup",
        PageDown => "pagedown",
        Insert => "insert",
        CapsLock => "capslock",
        F1 => "f1",
        F2 => "f2",
        F3 => "f3",
        F4 => "f4",
        F5 => "f5",
        F6 => "f6",
        F7 => "f7",
        F8 => "f8",
        F9 => "f9",
        F10 => "f10",
        F11 => "f11",
        F12 => "f12",
        KeyA => "a",
        KeyB => "b",
        KeyC => "c",
        KeyD => "d",
        KeyE => "e",
        KeyF => "f",
        KeyG => "g",
        KeyH => "h",
        KeyI => "i",
        KeyJ => "j",
        KeyK => "k",
        KeyL => "l",
        KeyM => "m",
        KeyN => "n",
        KeyO => "o",
        KeyP => "p",
        KeyQ => "q",
        KeyR => "r",
        KeyS => "s",
        KeyT => "t",
        KeyU => "u",
        KeyV => "v",
        KeyW => "w",
        KeyX => "x",
        KeyY => "y",
        KeyZ => "z",
        Num0 => "0",
        Num1 => "1",
        Num2 => "2",
        Num3 => "3",
        Num4 => "4",
        Num5 => "5",
        Num6 => "6",
        Num7 => "7",
        Num8 => "8",
        Num9 => "9",
        _ => return None,
    };
    Some(s.to_string())
}

pub fn match_shortcut(
    pressed: &HashSet<String>,
    shortcuts: &[crate::shortcuts::schema::Shortcut],
) -> Option<String> {
    for shortcut in shortcuts {
        // Hook code is deprecated; flatten chord groups for the legacy
        // single-chord matcher so multi-group sequences degrade to a set
        // match rather than failing to compile.
        let keys_set: HashSet<String> = shortcut.keys.iter().flatten().cloned().collect();
        if &keys_set == pressed {
            return Some(shortcut.id.clone());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_key_to_str_ctrl() {
        assert_eq!(key_to_str(&rdev::Key::ControlLeft), Some("ctrl".to_string()));
    }

    #[test]
    fn test_key_to_str_unknown() {
        assert_eq!(key_to_str(&rdev::Key::Unknown(999)), None);
    }

    #[test]
    fn test_match_shortcut_exact() {
        use crate::shortcuts::schema::{Pattern, Shortcut};
        let shortcuts = vec![Shortcut {
            id: "copy".to_string(),
            action: "Copy".to_string(),
            action_zh: None,
            keys: vec![vec!["ctrl".to_string(), "shift".to_string(), "p".to_string()]],
            category: "test".to_string(),
            difficulty: 1,
            pattern: Pattern::Chord,
            mouse_equivalent: None,
        }];
        let pressed: HashSet<String> = ["ctrl", "shift", "p"].iter().map(|s| s.to_string()).collect();
        assert_eq!(match_shortcut(&pressed, &shortcuts), Some("copy".to_string()));
    }

    #[test]
    fn test_match_shortcut_no_match() {
        use crate::shortcuts::schema::{Pattern, Shortcut};
        let shortcuts = vec![Shortcut {
            id: "copy".to_string(),
            action: "Copy".to_string(),
            action_zh: None,
            keys: vec![vec!["ctrl".to_string(), "shift".to_string(), "p".to_string()]],
            category: "test".to_string(),
            difficulty: 1,
            pattern: Pattern::Chord,
            mouse_equivalent: None,
        }];
        let pressed: HashSet<String> = ["ctrl", "a"].iter().map(|s| s.to_string()).collect();
        assert_eq!(match_shortcut(&pressed, &shortcuts), None);
    }

    #[test]
    fn test_match_shortcut_subset_no_match() {
        use crate::shortcuts::schema::{Pattern, Shortcut};
        let shortcuts = vec![Shortcut {
            id: "cmd-palette".to_string(),
            action: "Command Palette".to_string(),
            action_zh: None,
            keys: vec![vec!["ctrl".to_string(), "shift".to_string(), "p".to_string()]],
            category: "test".to_string(),
            difficulty: 1,
            pattern: Pattern::Chord,
            mouse_equivalent: None,
        }];
        // Only two of three keys pressed → no match
        let pressed: HashSet<String> = ["ctrl", "shift"].iter().map(|s| s.to_string()).collect();
        assert_eq!(match_shortcut(&pressed, &shortcuts), None);
    }

    #[test]
    fn test_match_shortcut_superset_no_match() {
        use crate::shortcuts::schema::{Pattern, Shortcut};
        let shortcuts = vec![Shortcut {
            id: "copy".to_string(),
            action: "Copy".to_string(),
            action_zh: None,
            keys: vec![vec!["ctrl".to_string(), "c".to_string()]],
            category: "test".to_string(),
            difficulty: 1,
            pattern: Pattern::Chord,
            mouse_equivalent: None,
        }];
        // Extra key pressed → no match (exact set equality)
        let pressed: HashSet<String> = ["ctrl", "c", "shift"].iter().map(|s| s.to_string()).collect();
        assert_eq!(match_shortcut(&pressed, &shortcuts), None);
    }

    #[test]
    fn test_match_shortcut_empty_shortcuts() {
        let pressed: HashSet<String> = ["ctrl", "c"].iter().map(|s| s.to_string()).collect();
        assert_eq!(match_shortcut(&pressed, &[]), None);
    }

    #[test]
    fn test_match_shortcut_empty_pressed() {
        use crate::shortcuts::schema::{Pattern, Shortcut};
        let shortcuts = vec![Shortcut {
            id: "copy".to_string(),
            action: "Copy".to_string(),
            action_zh: None,
            keys: vec![vec!["ctrl".to_string(), "c".to_string()]],
            category: "test".to_string(),
            difficulty: 1,
            pattern: Pattern::Chord,
            mouse_equivalent: None,
        }];
        assert_eq!(match_shortcut(&HashSet::new(), &shortcuts), None);
    }

    #[test]
    fn test_match_first_matching_shortcut() {
        use crate::shortcuts::schema::{Pattern, Shortcut};
        let shortcuts = vec![
            Shortcut {
                id: "first".to_string(),
                action: "First".to_string(),
                action_zh: None,
                keys: vec![vec!["ctrl".to_string(), "a".to_string()]],
                category: "test".to_string(),
                difficulty: 1,
                pattern: Pattern::Chord,
                mouse_equivalent: None,
            },
            Shortcut {
                id: "second".to_string(),
                action: "Second".to_string(),
                action_zh: None,
                keys: vec![vec!["ctrl".to_string(), "a".to_string()]],
                category: "test".to_string(),
                difficulty: 1,
                pattern: Pattern::Chord,
                mouse_equivalent: None,
            },
        ];
        let pressed: HashSet<String> = ["ctrl", "a"].iter().map(|s| s.to_string()).collect();
        assert_eq!(match_shortcut(&pressed, &shortcuts), Some("first".to_string()));
    }

    #[test]
    fn test_key_to_str_letters_and_numbers() {
        assert_eq!(key_to_str(&rdev::Key::KeyA), Some("a".to_string()));
        assert_eq!(key_to_str(&rdev::Key::KeyZ), Some("z".to_string()));
        assert_eq!(key_to_str(&rdev::Key::Num0), Some("0".to_string()));
        assert_eq!(key_to_str(&rdev::Key::Num9), Some("9".to_string()));
    }

    #[test]
    fn test_key_to_str_modifiers() {
        assert_eq!(key_to_str(&rdev::Key::ShiftLeft), Some("shift".to_string()));
        assert_eq!(key_to_str(&rdev::Key::ShiftRight), Some("shift".to_string()));
        assert_eq!(key_to_str(&rdev::Key::Alt), Some("alt".to_string()));
        assert_eq!(key_to_str(&rdev::Key::MetaLeft), Some("meta".to_string()));
    }

    #[test]
    fn test_key_to_str_special_keys() {
        assert_eq!(key_to_str(&rdev::Key::Tab), Some("tab".to_string()));
        assert_eq!(key_to_str(&rdev::Key::Return), Some("enter".to_string()));
        assert_eq!(key_to_str(&rdev::Key::Escape), Some("escape".to_string()));
        assert_eq!(key_to_str(&rdev::Key::Space), Some("space".to_string()));
        assert_eq!(key_to_str(&rdev::Key::F1), Some("f1".to_string()));
        assert_eq!(key_to_str(&rdev::Key::F12), Some("f12".to_string()));
    }
}
