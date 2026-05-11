import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// Initialize i18n for tests (uses zh.json as default)
import "../i18n";

// Default mock responses — tests can override via vi.mocked()
const defaultResponses: Record<string, unknown> = {
  get_active_targets: [],
  list_shortcuts_cmd: [],
  list_all_shortcuts_cmd: [],
  get_recommendations_cmd: [],
  add_target_cmd: null,
  archive_target_cmd: null,
  list_apps_cmd: [],
  list_shortcuts_by_app_cmd: [],
  ensure_today_schedule: { slots: [], streak: 0, is_complete: false, should_celebrate: 'None' },
  get_today_status: { slots: [], streak: 0, is_complete: false, should_celebrate: 'None' },
  record_checkin_cmd: { slots: [], streak: 1, is_complete: false, should_celebrate: 'None' },
  replace_today_slot_cmd: { slots: [], streak: 0, is_complete: false, should_celebrate: 'None' },
  swap_today_slot_cmd: { slots: [], streak: 0, is_complete: false, should_celebrate: 'None' },
  add_today_slot_cmd: { slots: [], streak: 0, is_complete: false, should_celebrate: 'None' },
  remove_today_slot_cmd: { slots: [], streak: 0, is_complete: false, should_celebrate: 'None' },
  mark_celebrated_cmd: null,
  undo_swap_cmd: { slots: [], streak: 0, is_complete: false, should_celebrate: 'None' },
  get_schedule_strategy: "sequential",
  set_schedule_strategy: null,
  get_checkin_calendar_cmd: [],
  get_streak_stats_cmd: { current: 0, longest: 0, total_days: 0 },
  get_complete_days_cmd: [],
  get_day_detail_cmd: [],
  get_shortcut_history_cmd: [],
  show_main_window: null,
  get_hud_pinned: false,
  set_hud_pinned: null,
};

// Mock @tauri-apps/api/core
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd in defaultResponses) return defaultResponses[cmd];
    throw new Error(`[test] unmocked command: ${cmd}`);
  }),
}));

// Mock @tauri-apps/api/event
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
  emit: vi.fn(async () => {}),
}));
