pub mod matcher;

pub fn start(shortcuts: Vec<crate::shortcuts::schema::Shortcut>, tx: std::sync::mpsc::Sender<String>) {
    std::thread::spawn(move || {
        let mut pressed = std::collections::HashSet::new();
        rdev::listen(move |event| {
            match event.event_type {
                rdev::EventType::KeyPress(key) => {
                    if let Some(s) = matcher::key_to_str(&key) {
                        pressed.insert(s);
                        if let Some(id) = matcher::match_shortcut(&pressed, &shortcuts) {
                            let _ = tx.send(id);
                        }
                    }
                }
                rdev::EventType::KeyRelease(key) => {
                    if let Some(s) = matcher::key_to_str(&key) {
                        pressed.remove(&s);
                    }
                }
                _ => {}
            }
        })
        .ok();
    });
}
