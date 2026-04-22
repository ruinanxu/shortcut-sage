import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import PillApp from "./PillApp";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ startDragging: vi.fn().mockResolvedValue(undefined) }),
}));

function mockInvoke(impl: (cmd: string) => Promise<unknown>) {
  vi.mocked(invoke).mockImplementation((cmd: string) => impl(cmd) as Promise<never>);
}

describe("PillApp — silent IPC failure regression", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("shows a load-failed UI with retry when get_today_status rejects", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "get_today_status") throw new Error("boom");
      if (cmd === "list_all_shortcuts_cmd") return [];
      return null;
    });

    render(<PillApp />);

    await waitFor(() => expect(screen.getByText(/加载失败|Failed to load/)).toBeInTheDocument());
    expect(screen.getByText(/重试|Retry/)).toBeInTheDocument();
  });

  it("recovers after retry succeeds", async () => {
    let callCount = 0;
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "get_today_status") {
        callCount++;
        if (callCount === 1) throw new Error("boom");
        return { slots: [], streak: 0, is_complete: false };
      }
      if (cmd === "list_all_shortcuts_cmd") return [];
      return null;
    });

    render(<PillApp />);

    const retry = await screen.findByText(/重试|Retry/);
    await userEvent.click(retry);

    await waitFor(() => {
      expect(screen.queryByText(/加载失败|Failed to load/)).not.toBeInTheDocument();
    });
  });

  it("times out and surfaces an error when invoke hangs forever", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "get_today_status") return new Promise(() => {});
      if (cmd === "list_all_shortcuts_cmd") return [];
      return null;
    });

    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<PillApp />);

    vi.advanceTimersByTime(8500);

    await waitFor(
      () => expect(screen.getByText(/加载失败|Failed to load/)).toBeInTheDocument(),
      { timeout: 3000 },
    );

    vi.useRealTimers();
  });
});

describe("PillApp — BUG-007 regression: every render branch must be double-clickable", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  async function expectDoubleClickOpensApp(label: string) {
    render(<PillApp />);
    const pill = await waitFor(() => {
      const el = document.querySelector(".pill") as HTMLElement | null;
      if (!el) throw new Error(`pill not rendered for ${label}`);
      return el;
    });
    await userEvent.dblClick(pill);
    await waitFor(() =>
      expect(vi.mocked(invoke)).toHaveBeenCalledWith("show_main_window"),
    );
  }

  it("empty state: double-click opens main window", async () => {
    mockInvoke(async (cmd) => {
      if (cmd === "get_today_status") return { slots: [], streak: 0, is_complete: false };
      if (cmd === "list_all_shortcuts_cmd") return [];
      if (cmd === "show_main_window") return null;
      return null;
    });
    await expectDoubleClickOpensApp("empty");
  });

  it("complete state: double-click opens main window", async () => {
    mockInvoke(async (cmd) => {
      if (cmd === "get_today_status") return {
        slots: [{ slot: 0, shortcut_id: "x", strategy: "sequential", checkin_count: 1 }],
        streak: 1, is_complete: true,
      };
      if (cmd === "list_all_shortcuts_cmd") return [];
      if (cmd === "show_main_window") return null;
      return null;
    });
    await expectDoubleClickOpensApp("complete");
  });

  it("error state: double-click opens main window", async () => {
    mockInvoke(async (cmd) => {
      if (cmd === "get_today_status") throw new Error("boom");
      if (cmd === "list_all_shortcuts_cmd") return [];
      if (cmd === "show_main_window") return null;
      return null;
    });
    await expectDoubleClickOpensApp("error");
  });

  it("multi-row state: double-click opens main window", async () => {
    mockInvoke(async (cmd) => {
      if (cmd === "get_today_status") return {
        slots: [{ slot: 0, shortcut_id: "x", strategy: "sequential", checkin_count: 0 }],
        streak: 0, is_complete: false,
      };
      if (cmd === "list_all_shortcuts_cmd") return [
        { id: "x", action: "Test", action_zh: null, keys: ["Ctrl", "X"], category: "general", difficulty: 1, app: "vscode" },
      ];
      if (cmd === "show_main_window") return null;
      return null;
    });
    await expectDoubleClickOpensApp("multi-row");
  });
});
