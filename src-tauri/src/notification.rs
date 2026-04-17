use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

/// Send daily shortcut usage summary notification.
/// `summary` format: [("vscode-command-palette", 5), ...]
pub fn send_daily_summary(app: &AppHandle, summary: &[(String, i64)]) {
    if summary.is_empty() {
        return;
    }
    let body = summary
        .iter()
        .map(|(id, hits)| format!("{}: {} hits", id, hits))
        .collect::<Vec<_>>()
        .join(", ");
    let title = format!("ShortcutSage — {} shortcuts used today", summary.len());
    if let Err(e) = app.notification().builder()
        .title(&title)
        .body(&body)
        .show()
    {
        eprintln!("[notification] failed to send: {e}");
    }
}
