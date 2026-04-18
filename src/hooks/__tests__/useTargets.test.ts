import { renderHook, waitFor, act } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useTargets } from "../useTargets";
import type { ShortcutTarget } from "../../types";

const mockInvoke = vi.mocked(invoke);

const stubTargets: ShortcutTarget[] = [
  {
    id: "t1",
    shortcut_id: "vscode-copy",
    app: "vscode",
    platform: "windows",
    added_at: "2026-04-10T00:00:00Z",
    status: "active",
  },
];

describe("useTargets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "get_active_targets") return stubTargets;
      return null;
    });
  });

  it("loads targets on mount", async () => {
    const { result } = renderHook(() => useTargets());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.targets).toEqual(stubTargets);
    expect(mockInvoke).toHaveBeenCalledWith("get_active_targets");
  });

  it("addTarget calls invoke and refreshes", async () => {
    const { result } = renderHook(() => useTargets());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.addTarget("vscode-paste", "vscode", "windows");
    });

    expect(mockInvoke).toHaveBeenCalledWith("add_target_cmd", {
      shortcut_id: "vscode-paste",
      app: "vscode",
      platform: "windows",
    });
  });

  it("archiveTarget calls invoke and refreshes", async () => {
    const { result } = renderHook(() => useTargets());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.archiveTarget("t1");
    });

    expect(mockInvoke).toHaveBeenCalledWith("archive_target_cmd", {
      target_id: "t1",
    });
  });

  it("handles get_active_targets error gracefully", async () => {
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "get_active_targets") throw new Error("db error");
      return null;
    });

    const { result } = renderHook(() => useTargets());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.targets).toEqual([]);
  });
});
