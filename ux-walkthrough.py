"""
ShortcutSage UX Walkthrough — Playwright automated screenshot capture.
Simulates a real user journey through every page, capturing screenshots for UX analysis.
"""
import os
import sys
from playwright.sync_api import sync_playwright

PYTHON = sys.executable
BASE = "http://localhost:1420"
OUT = os.path.join(os.path.dirname(__file__), "ux-screenshots")
os.makedirs(OUT, exist_ok=True)

# Tauri mock injection script (mirrors e2e/setup/tauri-mock.ts)
TAURI_MOCK = """
(() => {
  const todayDate = new Date().toISOString().slice(0, 10);

  const activeTargets = [
    { id: "target-1", shortcut_id: "vscode-quick-open", app: "vscode", platform: "windows", added_at: "2026-04-10T12:00:00Z", status: "active" },
    { id: "target-2", shortcut_id: "vscode-command-palette", app: "vscode", platform: "windows", added_at: "2026-04-12T12:00:00Z", status: "active" },
  ];

  const allShortcuts = [
    { id: "vscode-quick-open", action: "Quick Open File", action_zh: "快速打开文件", keys: ["Ctrl", "P"], category: "navigation", difficulty: 1 },
    { id: "vscode-command-palette", action: "Open Command Palette", action_zh: "打开命令面板", keys: ["Ctrl", "Shift", "P"], category: "navigation", difficulty: 1 },
    { id: "vscode-toggle-terminal", action: "Toggle Terminal", action_zh: "切换终端", keys: ["Ctrl", "`"], category: "navigation", difficulty: 1 },
    { id: "vscode-copy-line-down", action: "Copy Line Down", action_zh: "向下复制行", keys: ["Shift", "Alt", "Down"], category: "editing", difficulty: 2 },
    { id: "vscode-delete-line", action: "Delete Line", action_zh: "删除行", keys: ["Ctrl", "Shift", "K"], category: "editing", difficulty: 2 },
    { id: "vscode-go-to-definition", action: "Go to Definition", action_zh: "转到定义", keys: ["F12"], category: "navigation", difficulty: 3 },
  ];

  const recommendations = [
    { shortcut_id: "vscode-toggle-terminal", action: "Toggle Terminal", action_zh: "切换终端", keys: ["Ctrl", "`"], category: "navigation", difficulty: 1, reason: "new_user" },
    { shortcut_id: "vscode-delete-line", action: "Delete Line", action_zh: "删除行", keys: ["Ctrl", "Shift", "K"], category: "editing", difficulty: 2, reason: "low_usage" },
  ];

  const usageData = [
    { shortcut_id: "vscode-quick-open", date: "2026-04-15", hits: 5, misses: 2 },
    { shortcut_id: "vscode-quick-open", date: "2026-04-16", hits: 8, misses: 1 },
    { shortcut_id: "vscode-quick-open", date: "2026-04-17", hits: 12, misses: 0 },
  ];

  const schedule = { date: todayDate, shortcut_id: "vscode-quick-open", strategy: "sequential" };
  const apps = [{ id: "vscode", name: "VS Code", platform: "windows" }];
  const checkinDates = [todayDate, "2026-04-17", "2026-04-16"];

  const mutableTargets = activeTargets.map(t => ({ ...t }));
  let nextTargetId = 3;
  let mutableSchedule = { ...schedule };
  let checkinCount = 0;
  let currentStrategy = "sequential";

  const callbacks = new Map();
  const eventListeners = new Map();

  function registerCallback(callback, once = false) {
    const id = Math.floor(Math.random() * 2147483647);
    callbacks.set(id, (data) => { if (once) callbacks.delete(id); callback?.(data); });
    return id;
  }
  function unregisterCallback(id) { callbacks.delete(id); }
  function runCallback(id, data) { callbacks.get(id)?.(data); }

  function handleEventPlugin(cmd, args) {
    switch (cmd) {
      case "plugin:event|listen": {
        const event = args["event"]; const handler = args["handler"]; const once = args["once"] ?? false;
        if (!eventListeners.has(event)) eventListeners.set(event, []);
        eventListeners.get(event).push({ id: handler, once });
        return handler;
      }
      case "plugin:event|unlisten": {
        const event = args["event"]; const id = args["eventId"];
        const listeners = eventListeners.get(event);
        if (listeners) { const idx = listeners.findIndex(l => l.id === id); if (idx !== -1) listeners.splice(idx, 1); }
        return null;
      }
      case "plugin:event|emit": {
        const event = args["event"]; const payload = args["payload"];
        const listeners = eventListeners.get(event);
        if (listeners) { for (const l of [...listeners]) { runCallback(l.id, payload); if (l.once) { const idx = listeners.findIndex(x => x.id === l.id); if (idx !== -1) listeners.splice(idx, 1); } } }
        return null;
      }
      default: return null;
    }
  }

  async function invoke(cmd, args) {
    if (cmd.startsWith("plugin:event|")) return handleEventPlugin(cmd, args ?? {});
    switch (cmd) {
      case "get_active_targets": return mutableTargets.map(t => ({ ...t }));
      case "list_shortcuts_cmd": return allShortcuts;
      case "get_recommendations_cmd": return recommendations;
      case "get_usage_cmd": return usageData;
      case "add_target_cmd": {
        const sid = args?.["shortcut_id"];
        if (sid) { mutableTargets.push({ id: "target-" + nextTargetId++, shortcut_id: sid, app: "vscode", platform: "windows", added_at: new Date().toISOString(), status: "active" }); }
        return null;
      }
      case "archive_target_cmd": {
        const tid = args?.["target_id"]; const idx = mutableTargets.findIndex(t => t.id === tid); if (idx !== -1) mutableTargets.splice(idx, 1);
        return null;
      }
      case "ensure_today_schedule": return mutableSchedule;
      case "get_today_status": return { schedule: mutableSchedule, checkin_count: checkinCount, streak: checkinCount > 0 ? 3 : 0 };
      case "record_checkin_cmd": { checkinCount++; return { schedule: mutableSchedule, checkin_count: checkinCount, streak: 3 }; }
      case "change_today_schedule": return mutableSchedule;
      case "set_today_manual": return mutableSchedule;
      case "get_schedule_strategy": return currentStrategy;
      case "set_schedule_strategy": { currentStrategy = args?.["strategy"]; return null; }
      case "get_checkin_calendar_cmd": return checkinDates;
      case "list_apps_cmd": return apps;
      case "list_shortcuts_by_app_cmd": return allShortcuts;
      case "show_main_window": return null;
      default: console.warn("[tauri-mock] Unhandled command:", cmd); return null;
    }
  }

  window.__TAURI_INTERNALS__ = { invoke, transformCallback: registerCallback, unregisterCallback, runCallback, callbacks, metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } } };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (_, id) => unregisterCallback(id) };
})();
"""

def screenshot(page, name, full_page=True):
    path = os.path.join(OUT, f"{name}.png")
    page.screenshot(path=path, full_page=full_page)
    print(f"  -> {path}")
    return path


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 800, "height": 700},
            device_scale_factor=2,  # Retina-quality screenshots
        )

        # ============================================================
        # Page 1: Today (default landing page, with data)
        # ============================================================
        print("\n[1/6] Today page (with data)")
        page = context.new_page()
        page.add_init_script(TAURI_MOCK)
        page.goto(BASE + "/")
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1000)
        screenshot(page, "01-today-with-data")

        # ============================================================
        # Page 2: Library
        # ============================================================
        print("\n[2/6] Library page")
        page.click("button:has-text('快捷键库')")
        page.wait_for_timeout(800)
        screenshot(page, "02-library-full")

        # Search interaction
        page.fill('input[placeholder="搜索…"]', "terminal")
        page.wait_for_timeout(500)
        screenshot(page, "03-library-search")

        page.fill('input[placeholder="搜索…"]', "")
        page.wait_for_timeout(300)

        # ============================================================
        # Page 3: History
        # ============================================================
        print("\n[3/6] History page")
        page.click("button.nav-item:has-text('历史')")
        page.wait_for_timeout(800)
        screenshot(page, "04-history")

        # ============================================================
        # Page 4: Settings
        # ============================================================
        print("\n[4/6] Settings page")
        page.click("button:has-text('设置')")
        page.wait_for_timeout(800)
        screenshot(page, "05-settings")

        # ============================================================
        # Page 5: Today empty state (no targets)
        # ============================================================
        print("\n[5/6] Today page (empty state)")
        page2 = context.new_page()
        # Mock with empty targets
        EMPTY_MOCK = TAURI_MOCK.replace(
            'const activeTargets = [',
            'const activeTargets = []; const _unused = ['
        ).replace(
            'const schedule = { date: todayDate',
            'const schedule = null; const _unused2 = { date: todayDate'
        )
        page2.add_init_script(EMPTY_MOCK)
        page2.goto(BASE + "/")
        page2.wait_for_load_state("networkidle")
        page2.wait_for_timeout(1000)
        screenshot(page2, "06-today-empty")
        page2.close()

        # ============================================================
        # Page 6: Pill
        # ============================================================
        print("\n[6/6] Pill window")
        page3 = context.new_page()
        page3.set_viewport_size({"width": 400, "height": 100})
        page3.add_init_script(TAURI_MOCK)
        page3.goto(BASE + "/pill.html")
        page3.wait_for_load_state("networkidle")
        page3.wait_for_timeout(1000)
        screenshot(page3, "07-pill", full_page=False)
        page3.close()

        page.close()
        browser.close()
        print(f"\nAll screenshots saved to {OUT}")


if __name__ == "__main__":
    main()
