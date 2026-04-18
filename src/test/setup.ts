import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// Initialize i18n for tests (uses zh.json as default)
import "../i18n";

// Default mock responses — tests can override via vi.mocked()
const defaultResponses: Record<string, unknown> = {
  get_active_targets: [],
  list_shortcuts_cmd: [],
  get_recommendations_cmd: [],
  get_usage_cmd: [],
  add_target_cmd: null,
  archive_target_cmd: null,
  list_apps_cmd: [],
  list_shortcuts_by_app_cmd: [],
  ensure_today_schedule: null,
  get_today_status: { schedule: null, checkin_count: 0, streak: 0 },
  record_checkin_cmd: { schedule: null, checkin_count: 1, streak: 1 },
  change_today_schedule: { date: "2026-04-18", shortcut_id: "test", strategy: "sequential" },
  get_schedule_strategy: "sequential",
  set_schedule_strategy: null,
  get_checkin_calendar_cmd: [],
  set_today_manual: { date: "2026-04-18", shortcut_id: "test", strategy: "manual" },
  show_main_window: null,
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
