import type { Page } from "@playwright/test";

// ---------------------------------------------------------------------------
// Stub data — shapes match src/types.ts
// ---------------------------------------------------------------------------

export type CelebrationKind = "None" | "AllDone" | "DoneAfterTrim";

export interface DayDetailEntryFixture {
  shortcut_id: string;
  action: string;
  action_zh: string | null;
  keys: string[][];
  app: string;
  scheduled: boolean;
  checkin_count: number;
  pattern: "chord" | "sequence" | "double_tap" | "hold";
}

export interface MockOverrides {
  celebrationKind?: CelebrationKind;
  hudPinned?: boolean;
  dayDetail?: DayDetailEntryFixture[];
}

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
    app: "vscode",
    pattern: "chord" as const,
  },
  {
    id: "vscode-command-palette",
    action: "Open Command Palette",
    action_zh: "打开命令面板",
    keys: [["Ctrl", "Shift", "P"]],
    category: "navigation",
    difficulty: 1,
    app: "vscode",
    pattern: "chord" as const,
  },
  {
    id: "vscode-toggle-terminal",
    action: "Toggle Terminal",
    action_zh: "切换终端",
    keys: [["Ctrl", "`"]],
    category: "navigation",
    difficulty: 2,
    app: "vscode",
    pattern: "chord" as const,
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
    pattern: "chord" as const,
  },
];

const todayDate = new Date().toISOString().slice(0, 10);
const initialSchedule = {
  date: todayDate,
  shortcut_id: "vscode-quick-open",
  strategy: "sequential",
};

const checkinCalendar = [todayDate];

const apps = [{ id: "vscode", name: "VS Code", platform: "windows" }];

// ---------------------------------------------------------------------------

/**
 * Inject `window.__TAURI_INTERNALS__` and `window.__TAURI_EVENT_PLUGIN_INTERNALS__`
 * before page load so `invoke()` and `listen()` work without a real Tauri backend.
 *
 * Optional `overrides` lets specs tweak mock behavior (celebration variant,
 * HUD pin default, day-detail payload) without forking the whole mock.
 */
export async function injectTauriMock(
  page: Page,
  overrides: MockOverrides = {}
): Promise<void> {
  await page.addInitScript(
    ({
      shortcuts,
      recs,
      initialTargets,
      schedule,
      checkinDates,
      appList,
      celebrationKind,
      hudPinnedInitial,
      dayDetailInitial,
    }: {
      shortcuts: typeof allShortcuts;
      recs: typeof recommendations;
      initialTargets: typeof activeTargets;
      schedule: typeof initialSchedule;
      checkinDates: typeof checkinCalendar;
      appList: typeof apps;
      celebrationKind: CelebrationKind;
      hudPinnedInitial: boolean;
      dayDetailInitial: DayDetailEntryFixture[];
    }) => {
      // Pin UI language so locator text stays deterministic in CI.
      try {
        window.localStorage.setItem("language", "en");
      } catch {
        // ignore
      }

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

      const eventListeners = new Map<
        string,
        Array<{ id: number; once: boolean }>
      >();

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

      // Mutable state
      type Slot = {
        slot: number;
        shortcut_id: string;
        is_archived: boolean;
      };
      let slots: Slot[] = initialTargets.map((t, i) => ({
        slot: i,
        shortcut_id: t.shortcut_id,
        is_archived: false,
      }));
      let nextSlotIndex = slots.length;
      const mutableTargets = initialTargets.map((t) => ({ ...t }));
      let nextTargetId = 2;
      let checkinCount = 0;
      let currentStrategy = "sequential";
      let celebrationPending = false;
      let hudPinned = hudPinnedInitial;
      let notificationEnabled = false;

      function buildTodayStatus() {
        const activeSlots = slots.filter((s) => !s.is_archived);
        const allCheckedIn = activeSlots.length > 0 && checkinCount >= activeSlots.length;
        return {
          slots: slots.map((s) => ({
            slot: s.slot,
            shortcut_id: s.shortcut_id,
            strategy: currentStrategy,
            checkin_count: !s.is_archived && allCheckedIn ? 1 : 0,
            is_archived: s.is_archived,
          })),
          streak: checkinCount > 0 ? 1 : 0,
          is_complete: allCheckedIn,
          should_celebrate: celebrationPending ? celebrationKind : "None",
        };
      }

      // Mirrors the real `swap_history` table. Each swap appends one entry;
      // undo pops the latest entry for that (date, slot). Used by
      // `pickSwapCandidate` to exclude already-displaced shortcuts (matches
      // backend `get_today_swap_history_from_ids`).
      const mockToday = new Date().toISOString().slice(0, 10);
      type SwapHistoryEntry = {
        date: string;
        slot: number;
        from_shortcut_id: string;
        to_shortcut_id: string;
        swapped_at: number;
      };
      const swapHistory: SwapHistoryEntry[] = [];

      function pickSwapCandidate(): string | null {
        // Exclude: any shortcut currently in active rows, plus any shortcut
        // previously displaced by a swap today (from_shortcut_id). Matches
        // the real `pick_swap_candidate` exclusion set.
        const excluded = new Set<string>(
          slots.filter((s) => !s.is_archived).map((s) => s.shortcut_id)
        );
        for (const h of swapHistory) {
          if (h.date === mockToday) excluded.add(h.from_shortcut_id);
        }
        const candidate = shortcuts.find((s) => !excluded.has(s.id));
        return candidate ? candidate.id : null;
      }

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
              slots.push({
                slot: nextSlotIndex++,
                shortcut_id: shortcutId,
                is_archived: false,
              });
            }
            handleEventPlugin("plugin:event|emit", {
              event: "targets:changed",
              payload: null,
            });
            handleEventPlugin("plugin:event|emit", {
              event: "schedule:updated",
              payload: null,
            });
            return null;
          }

          case "archive_target_cmd": {
            const targetId = args?.["targetId"] as string | undefined;
            const idx = mutableTargets.findIndex((t) => t.id === targetId);
            if (idx !== -1) {
              const removed = mutableTargets.splice(idx, 1)[0];
              const sIdx = slots.findIndex(
                (s) => s.shortcut_id === removed.shortcut_id && !s.is_archived
              );
              if (sIdx !== -1) slots[sIdx].is_archived = true;
            }
            handleEventPlugin("plugin:event|emit", {
              event: "targets:changed",
              payload: null,
            });
            handleEventPlugin("plugin:event|emit", {
              event: "schedule:updated",
              payload: null,
            });
            return null;
          }

          case "ensure_today_schedule":
          case "get_today_status":
            return buildTodayStatus();

          case "record_checkin_cmd": {
            const activeSlots = slots.filter((s) => !s.is_archived);
            checkinCount = Math.min(checkinCount + 1, activeSlots.length);
            if (activeSlots.length > 0 && checkinCount >= activeSlots.length) {
              celebrationPending = celebrationKind !== "None";
            }
            return buildTodayStatus();
          }

          case "swap_today_slot_cmd": {
            const slotIdx = args?.["slot"] as number;
            const target = slots.find(
              (s) => s.slot === slotIdx && !s.is_archived
            );
            if (!target) throw "slot_not_found_or_removed";
            const candidate = pickSwapCandidate();
            if (!candidate) throw "no_candidates";
            // In-place mutate: row keeps its slot index, only shortcut_id
            // changes. No archive, no new row. Matches backend UPDATE.
            const fromShortcutId = target.shortcut_id;
            target.shortcut_id = candidate;
            swapHistory.push({
              date: mockToday,
              slot: slotIdx,
              from_shortcut_id: fromShortcutId,
              to_shortcut_id: candidate,
              swapped_at: Math.floor(Date.now() / 1000),
            });
            handleEventPlugin("plugin:event|emit", {
              event: "schedule:updated",
              payload: null,
            });
            return buildTodayStatus();
          }

          case "add_today_slot_cmd": {
            const shortcutId = args?.["shortcutId"] as string;
            if (!mutableTargets.some((t) => t.shortcut_id === shortcutId))
              throw "not_active_target";
            const activeSlots = slots.filter((s) => !s.is_archived);
            if (activeSlots.length >= 3) throw "slots_full";
            if (activeSlots.some((s) => s.shortcut_id === shortcutId))
              throw "already_in_today";
            const newSlotIdx = nextSlotIndex++;
            slots.push({
              slot: newSlotIdx,
              shortcut_id: shortcutId,
              is_archived: false,
            });
            handleEventPlugin("plugin:event|emit", {
              event: "schedule:updated",
              payload: null,
            });
            return buildTodayStatus();
          }

          case "undo_swap_cmd": {
            const slotIdx = args?.["slot"] as number;
            const originalShortcutId = args?.[
              "originalShortcutId"
            ] as string;
            // Find most recent swap_history entry for (today, slot).
            let histIdx = -1;
            for (let i = swapHistory.length - 1; i >= 0; i--) {
              if (
                swapHistory[i].date === mockToday &&
                swapHistory[i].slot === slotIdx
              ) {
                histIdx = i;
                break;
              }
            }
            if (histIdx === -1) {
              throw `no removed slot found for ${originalShortcutId}`;
            }
            if (swapHistory[histIdx].from_shortcut_id !== originalShortcutId) {
              throw "undo_mismatch";
            }
            // In-place mutate the slot back to original; pop the history row.
            const target = slots.find(
              (s) => s.slot === slotIdx && !s.is_archived
            );
            if (!target) throw "slot_not_found_or_removed";
            target.shortcut_id = swapHistory[histIdx].from_shortcut_id;
            swapHistory.splice(histIdx, 1);
            handleEventPlugin("plugin:event|emit", {
              event: "schedule:updated",
              payload: null,
            });
            return buildTodayStatus();
          }

          case "remove_today_slot_cmd": {
            const slotIdx = args?.["slot"] as number;
            const target = slots.find(
              (s) => s.slot === slotIdx && !s.is_archived
            );
            if (!target) throw `slot ${slotIdx} not found`;
            target.is_archived = true;
            // Removing the last active slot triggers DoneAfterTrim if no checkins yet
            const activeSlots = slots.filter((s) => !s.is_archived);
            if (
              activeSlots.length === 0 &&
              checkinCount === 0 &&
              celebrationKind !== "None"
            ) {
              celebrationPending = true;
            }
            handleEventPlugin("plugin:event|emit", {
              event: "schedule:updated",
              payload: null,
            });
            return buildTodayStatus();
          }

          case "mark_celebrated_cmd": {
            celebrationPending = false;
            return null;
          }

          case "replace_today_slot_cmd":
            return buildTodayStatus();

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
            return dayDetailInitial;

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
            return notificationEnabled;

          case "set_notification_enabled": {
            notificationEnabled = args?.["enabled"] as boolean;
            return null;
          }

          case "get_hud_pinned":
            return hudPinned;

          case "set_hud_pinned": {
            hudPinned = args?.["pinned"] as boolean;
            return null;
          }

          case "quit_app":
            return null;

          default:
            console.warn(`[tauri-mock] Unhandled command: ${cmd}`);
            return null;
        }
      }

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
      celebrationKind: overrides.celebrationKind ?? "None",
      hudPinnedInitial: overrides.hudPinned ?? false,
      dayDetailInitial: overrides.dayDetail ?? [],
    }
  );
}
