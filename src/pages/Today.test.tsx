import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { Today } from "./Today";

const mockedInvoke = vi.mocked(invoke);

const sc = (id: string, action: string) => ({
  id,
  action,
  action_zh: action,
  keys: [["Ctrl", "K"]],
  category: "general",
  difficulty: 1,
  app: "vscode",
});

const tgt = (id: string) => ({
  id: `target-${id}`,
  shortcut_id: id,
  app: "vscode",
  platform: "windows" as const,
  added_at: "2026-05-09T00:00:00.000Z",
  status: "active" as const,
});

const slot = (n: number, id: string) => ({
  slot: n,
  shortcut_id: id,
  strategy: "sequential",
  checkin_count: 0,
  is_archived: false,
});

function setup(overrides: Record<string, unknown> = {}) {
  const defaults: Record<string, unknown> = {
    ensure_today_schedule: { slots: [], streak: 0, is_complete: false, should_celebrate: "None" },
    get_today_status: { slots: [], streak: 0, is_complete: false, should_celebrate: "None" },
    list_all_shortcuts_cmd: [],
    get_active_targets: [],
    mark_celebrated_cmd: null,
  };
  const merged = { ...defaults, ...overrides };
  mockedInvoke.mockImplementation(async (cmd: string) => {
    if (cmd in merged) return merged[cmd];
    throw new Error(`[test] unmocked command: ${cmd}`);
  });
}

describe("Today — add-slot row", () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
  });

  it("does not render add-slot row when there are 3 active slots", async () => {
    setup({
      get_today_status: {
        slots: [slot(0, "a"), slot(1, "b"), slot(2, "c")],
        streak: 0,
        is_complete: false,
        should_celebrate: "None",
      },
      list_all_shortcuts_cmd: [sc("a", "A"), sc("b", "B"), sc("c", "C")],
      get_active_targets: [tgt("a"), tgt("b"), tgt("c")],
    });
    render(<Today onNavigate={() => {}} />);
    await waitFor(() => expect(screen.getByText("A")).toBeInTheDocument());
    expect(screen.queryByText(/添加目标|Add a target/)).not.toBeInTheDocument();
  });

  it("renders add-slot row when active slot count is between 1 and MAX-1", async () => {
    setup({
      get_today_status: {
        slots: [slot(0, "a"), slot(1, "b")],
        streak: 0,
        is_complete: false,
        should_celebrate: "None",
      },
      list_all_shortcuts_cmd: [sc("a", "A"), sc("b", "B"), sc("c", "C")],
      get_active_targets: [tgt("a"), tgt("b"), tgt("c")],
    });
    render(<Today onNavigate={() => {}} />);
    await waitFor(() => expect(screen.getByText("A")).toBeInTheDocument());
    expect(screen.getByText(/添加目标|Add a target/)).toBeInTheDocument();
  });

  it("clicking add-slot row navigates to myTargets tab", async () => {
    const onNavigate = vi.fn();
    setup({
      get_today_status: {
        slots: [slot(0, "a"), slot(1, "b")],
        streak: 0,
        is_complete: false,
        should_celebrate: "None",
      },
      list_all_shortcuts_cmd: [sc("a", "A"), sc("b", "B")],
      get_active_targets: [tgt("a"), tgt("b")],
    });
    render(<Today onNavigate={onNavigate} />);
    await waitFor(() => expect(screen.getByText("A")).toBeInTheDocument());
    await userEvent.click(screen.getByText(/添加目标|Add a target/));
    expect(onNavigate).toHaveBeenCalledWith("myTargets");
  });
});
