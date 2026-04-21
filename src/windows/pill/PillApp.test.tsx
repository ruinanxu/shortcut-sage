import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import PillApp from "./PillApp";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ startDragging: vi.fn().mockResolvedValue(undefined) }),
}));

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
