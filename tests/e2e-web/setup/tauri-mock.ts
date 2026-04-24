import type { Page } from "@playwright/test";

// ---------------------------------------------------------------------------
// Stub data — shapes match src/types.ts
// ---------------------------------------------------------------------------

// Mutable active targets list so add_target_cmd / archive_target_cmd are stateful
const activeTargets = [
  {
    id: "target-1",
    shortcut_id: "vscode-quick-open",
    app: "vscode",
    platform: "windows",
    added_at: "2026-04-10T12:00:00Z",
    status: "active",
  },
];

const allShortcuts = [
  {
    id: "vscode-quick-open",
    action: "Quick Open File",
    action_zh: "快速打开文件",
    keys: [["Ctrl", "P"]],
    category: "navigation",
    difficulty: 1,
  },
  {
    id: "vscode-command-palette",
    action: "Open Command Palette",
    action_zh: "打开命令面板",
    keys: [["Ctrl", "Shift", "P"]],
    category: "navigation",
    difficulty: 1,
  },
  {
    id: "vscode-toggle-terminal",
    action: "Toggle Terminal",
    action_zh: "切换终端",
    keys: [["Ctrl", "`"]],
    category: "navigation",
    difficulty: 2,
  },
];

const recommendations = [
  {
    shortcut_id: "vscode-command-palette",
    action: "Open Command Palette",
    action_zh: "打开命令面板",
    keys: [["Ctrl", "Shift", "P"]],
    category: "navigation",
    difficulty: 1,
    reason: "new_user",
    app: "vscode",
  },
];

// Daily schedule + checkin stub data
const todayDate = new Date().toISOString().slice(0, 10);
const initialSchedule = {
  date: todayDate,
  shortcut_id: "vscode-quick-open",
  strategy: "sequential",
};

const checkinCalendar = [todayDate];

const apps = [
  { id: "vscode", name: "VS Code", platform: "windows" },
];

// ---------------------------------------------------------------------------
// Inject mock before page load
// ---------------------------------------------------------------------------

/**
 * Call before `page.goto()`.
 *
 * Injects `window.__TAURI_INTERNALS__` and `window.__TAURI_EVENT_PLUGIN_INTERNALS__`
 * so that `invoke()` and `listen()` from `@tauri-apps/api` work without a
 * real Tauri backend.
 */
export async function injectTauriMock(page: Page): Promise<void> {
  await page.addInitScript(
    ({
      shortcuts,
      recs,
      initialTargets,
      schedule,
      checkinDates,
      appList,
    }: {
      shortcuts: typeof allShortcuts;
      recs: typeof recommendations;
      initialTargets: typeof activeTargets;
      schedule: typeof initialSchedule;
      checkinDates: typeof checkinCalendar;
      appList: typeof apps;
    }) => {
      // Pin UI language so locator text stays deterministic in CI.
      // App's i18n reads localStorage("language") at boot; default fallback is zh.
      try {
        window.localStorage.setItem("language", "en");
      } catch {
        // Ignore — some contexts deny localStorage; tests fall back to zh default.
      }

      // ---- callbacks registry (needed by transformCallback / runCallback) ----
      const callbacks = new Map<number, (data: unknown) => void>();

      function registerCallback(
        callback: (data: unknown) => void,
        once = false
      ): number {
        const id = window.crypto.getRandomValues(new Uint32Array(1))[0];
        callbacks.set(id, (data: unknown) => {
          if (once) callbacks.delete(id);
          callback?.(data);
        });
        return id;
      }

      function unregisterCallback(id: number) {
        callbacks.delete(id);
      }

      function runCallback(id: number, data: unknown) {
        callbacks.get(id)?.(data);
      }

      // ---- event listeners (used by plugin:event|listen / unlisten) ----------
      const eventListeners = new Map<string, Array<{ id: number; once: boolean }>>();

      function handleEventPlugin(
        cmd: string,
        args: Record<string, unknown>
      ): unknown {
        switch (cmd) {
          case "plugin:event|listen": {
            const event = args["event"] as string;
            const handler = args["handler"] as number;
            const once = (args["once"] as boolean) ?? false;
            if (!eventListeners.has(event)) eventListeners.set(event, []);
            eventListeners.get(event)!.push({ id: handler, once });
            return handler;
          }
          case "plugin:event|unlisten": {
            const event = args["event"] as string;
            const id = args["eventId"] as number;
            const listeners = eventListeners.get(event);
            if (listeners) {
              const idx = listeners.findIndex((l) => l.id === id);
              if (idx !== -1) listeners.splice(idx, 1);
            }
            return null;
          }
          case "plugin:event|emit": {
            const event = args["event"] as string;
            const payload = args["payload"];
            const listeners = eventListeners.get(event);
            if (listeners) {
              const toFire = [...listeners];
              for (const l of toFire) {
                runCallback(l.id, payload);
                if (l.once) {
                  const idx = listeners.findIndex((x) => x.id === l.id);
                  if (idx !== -1) listeners.splice(idx, 1);
                }
              }
            }
            return null;
          }
          default:
            return null;
        }
      }

      // Mutable active targets list (stateful mock)
      const mutableTargets = initialTargets.map((t) => ({ ...t }));
      let nextTargetId = 2;
      let mutableSchedule = { ...schedule };
      let checkinCount = 0;
      let currentStrategy = "sequential";

      // ---- core invoke mock --------------------------------------------------
      async function invoke(
        cmd: string,
        args?: Record<string, unknown>
      ): Promise<unknown> {
        if (cmd.startsWith("plugin:event|")) {
          return handleEventPlugin(cmd, args ?? {});
        }

        switch (cmd) {
          case "get_active_targets":
            return mutableTargets.map((t) => ({ ...t }));

          case "list_shortcuts_cmd":
          case "list_all_shortcuts_cmd": {
            const category = args?.["category"] as string | undefined;
            if (category) {
              return shortcuts.filter((s) => s.category === category);
            }
            return shortcuts;
          }

          case "get_recommendations_cmd":
            return recs;

          case "add_target_cmd": {
            const shortcutId = args?.["shortcutId"] as string | undefined;
            if (shortcutId) {
              mutableTargets.push({
                id: `target-${nextTargetId++}`,
                shortcut_id: shortcutId,
                app: "vscode",
                platform: "windows",
                added_at: new Date().toISOString(),
                status: "active",
              });
            }
            handleEventPlugin("plugin:event|emit", { event: "targets:changed", payload: null });
            handleEventPlugin("plugin:event|emit", { event: "schedule:updated", payload: null });
            return null;
          }

          case "archive_target_cmd": {
            const targetId = args?.["targetId"] as string | undefined;
            const idx = mutableTargets.findIndex((t) => t.id === targetId);
            if (idx !== -1) mutableTargets.splice(idx, 1);
            handleEventPlugin("plugin:event|emit", { event: "targets:changed", payload: null });
            handleEventPlugin("plugin:event|emit", { event: "schedule:updated", payload: null });
            return null;
          }

          case "ensure_today_schedule":
          case "get_today_status":
            return {
              slots: mutableTargets.map((t, i) => ({
                slot: i,
                shortcut_id: t.shortcut_id,
                strategy: currentStrategy,
                checkin_count: checkinCount > 0 ? 1 : 0,
              })),
              streak: checkinCount > 0 ? 1 : 0,
              is_complete: checkinCount > 0 && mutableTargets.length > 0,
            };

          case "record_checkin_cmd": {
            checkinCount++;
            return {
              slots: mutableTargets.map((t, i) => ({
                slot: i,
                shortcut_id: t.shortcut_id,
                strategy: currentStrategy,
                checkin_count: 1,
              })),
              streak: 1,
              is_complete: true,
            };
          }

          case "replace_today_slot_cmd":
            return {
              slots: mutableTargets.map((t, i) => ({
                slot: i,
                shortcut_id: t.shortcut_id,
                strategy: currentStrategy,
                checkin_count: 0,
              })),
              streak: 0,
              is_complete: false,
            };

          case "get_schedule_strategy":
            return currentStrategy;

          case "set_schedule_strategy": {
            currentStrategy = args?.["strategy"] as string;
            return null;
          }

          case "get_checkin_calendar_cmd":
            return checkinDates;

          case "get_complete_days_cmd":
            return checkinDates;

          case "get_streak_stats_cmd":
            return { current: 0, longest: 0, total_days: 0 };

          case "get_day_detail_cmd":
            return [];

          case "get_shortcut_history_cmd":
            return [];

          case "list_apps_cmd":
            return appList;

          case "list_shortcuts_by_app_cmd":
            return shortcuts;

          case "show_main_window":
            return null;

          case "show_hud_menu":
            return null;

          case "get_notification_enabled":
            return false;

          case "set_notification_enabled":
            return null;

          case "quit_app":
            return null;

          default:
            console.warn(`[tauri-mock] Unhandled command: ${cmd}`);
            return null;
        }
      }

      // ---- wire up internals -------------------------------------------------
      (window as unknown as Record<string, unknown>)["__TAURI_INTERNALS__"] = {
        invoke,
        transformCallback: registerCallback,
        unregisterCallback,
        runCallback,
        callbacks,
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { windowLabel: "main", label: "main" },
        },
      };

      (
        window as unknown as Record<string, unknown>
      )["__TAURI_EVENT_PLUGIN_INTERNALS__"] = {
        unregisterListener: (_event: string, id: number) =>
          unregisterCallback(id),
      };
    },
    {
      shortcuts: allShortcuts,
      recs: recommendations,
      initialTargets: activeTargets,
      schedule: initialSchedule,
      checkinDates: checkinCalendar,
      appList: apps,
    }
  );
}
