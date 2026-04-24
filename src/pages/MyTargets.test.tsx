import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { MyTargets } from "./MyTargets";

const mockedInvoke = vi.mocked(invoke);

const sampleShortcut = {
  id: "vscode-command-palette",
  action: "Open Command Palette",
  action_zh: "打开命令面板",
  keys: [["Ctrl", "Shift", "P"]],
  category: "general",
  difficulty: 1,
  app: "vscode",
};

const sampleTarget = {
  id: "target-uuid-1",
  shortcut_id: "vscode-command-palette",
  app: "vscode",
  platform: "windows" as const,
  added_at: "2026-04-21T10:00:00.000Z",
  status: "active" as const,
};

function mockResponses(overrides: Partial<Record<string, unknown>> = {}) {
  const defaults: Record<string, unknown> = {
    get_active_targets: [],
    list_all_shortcuts_cmd: [],
    get_today_status: { slots: [], streak: 0, is_complete: false, should_celebrate: "None" },
    archive_target_cmd: null,
  };
  const merged = { ...defaults, ...overrides };
  mockedInvoke.mockImplementation(async (cmd: string) => {
    if (cmd in merged) return merged[cmd];
    throw new Error(`[test] unmocked command: ${cmd}`);
  });
}

describe("MyTargets", () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
  });

  it("renders empty state when no targets", async () => {
    mockResponses();
    render(<MyTargets onNavigate={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText(/还没有活跃的目标|No active targets yet/)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /浏览库|Browse Library/ })).toBeInTheDocument();
  });

  it("renders list when targets present", async () => {
    mockResponses({
      get_active_targets: [sampleTarget],
      list_all_shortcuts_cmd: [sampleShortcut],
    });
    render(<MyTargets onNavigate={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText("打开命令面板")).toBeInTheDocument();
    });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    // Locale-formatted absolute date — 2026-04-21 in zh ("2026年4月21日") or en ("Apr 21").
    expect(screen.getByText(/2026/)).toBeInTheDocument();
  });

  it("clicking archive calls invoke with correct args", async () => {
    mockResponses({
      get_active_targets: [sampleTarget],
      list_all_shortcuts_cmd: [sampleShortcut],
    });
    render(<MyTargets onNavigate={() => {}} />);
    await waitFor(() => screen.getByText("打开命令面板"));
    const archiveBtn = screen.getByRole("button", { name: /归档|Archive/ });
    await userEvent.click(archiveBtn);
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith("archive_target_cmd", { targetId: "target-uuid-1" });
    });
  });

  it("'in today' indicator appears even when slot is archived or has check-ins", async () => {
    mockResponses({
      get_active_targets: [sampleTarget],
      list_all_shortcuts_cmd: [sampleShortcut],
      get_today_status: {
        slots: [
          {
            slot: 0,
            shortcut_id: "vscode-command-palette",
            strategy: "sequential",
            checkin_count: 5,
            is_archived: true,
          },
        ],
        streak: 0,
        is_complete: false,
        should_celebrate: "None",
      },
    });
    render(<MyTargets onNavigate={() => {}} />);
    await waitFor(() => {
      expect(screen.getByLabelText(/今日计划中|In today's schedule/)).toBeInTheDocument();
    });
  });

  it("renders error state with retry when get_active_targets fails", async () => {
    mockedInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "get_active_targets") throw new Error("backend boom");
      if (cmd === "list_all_shortcuts_cmd") return [];
      if (cmd === "get_today_status") {
        return { slots: [], streak: 0, is_complete: false, should_celebrate: "None" };
      }
      throw new Error(`[test] unmocked command: ${cmd}`);
    });
    render(<MyTargets onNavigate={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText(/无法加载目标|Couldn't load targets/)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /重试|Retry/ })).toBeInTheDocument();
  });
});
