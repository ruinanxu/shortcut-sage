pub mod matcher;

pub fn start(shortcuts: Vec<crate::shortcuts::schema::Shortcut>, tx: std::sync::mpsc::Sender<String>) {
    std::thread::spawn(move || {
        let mut pressed = std::collections::HashSet::new();
        let mut last_fired: Option<String> = None;
        // Issue #2: track whether the channel is still alive; stop processing on failure.
        let mut stopped = false;
        if let Err(e) = rdev::listen(move |event| {
            if stopped {
                return;
            }
            match event.event_type {
                rdev::EventType::KeyPress(key) => {
                    if let Some(s) = matcher::key_to_str(&key) {
                        pressed.insert(s);
                        if let Some(id) = matcher::match_shortcut(&pressed, &shortcuts) {
                            if last_fired.as_deref() != Some(&id) {
                                // Issue #2: stop processing if receiver is gone.
                                if tx.send(id.clone()).is_err() {
                                    stopped = true;
                                    return;
                                }
                                last_fired = Some(id);
                            }
                        }
                    } else {
                        // Issue #16: log unrecognized keys for diagnostics.
                        eprintln!("[hook] unrecognized key (press): {:?}", key);
                    }
                }
                rdev::EventType::KeyRelease(key) => {
                    if let Some(s) = matcher::key_to_str(&key) {
                        pressed.remove(&s);
                        // Issue #1: only clear last_fired when a key from that shortcut
                        // is released, not on every KeyRelease.
                        if let Some(ref id) = last_fired {
                            if shortcuts.iter().any(|sc| sc.id == *id && sc.keys.iter().any(|g| g.contains(&s))) {
                                last_fired = None;
                            }
                        }
                    }
                }
                _ => {}
            }
        }) {
            eprintln!("[hook] rdev::listen error: {:?}", e);
        }
    });
}
