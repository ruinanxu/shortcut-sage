import { renderHook, waitFor } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useLibrary } from "../useLibrary";
import type { ShortcutInfo } from "../../types";

const mockInvoke = vi.mocked(invoke);

const stubApps = [
  { id: "vscode", name: "VS Code", platform: "windows" },
  { id: "chrome", name: "Chrome", platform: "windows" },
];

const stubShortcuts: ShortcutInfo[] = [
  {
    id: "vscode-copy",
    action: "Copy",
    action_zh: "复制",
    keys: ["ctrl", "c"],
    category: "editing",
    difficulty: 1,
    app: "vscode",
  },
];

describe("useLibrary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_apps_cmd") return stubApps;
      if (cmd === "list_shortcuts_by_app_cmd") return stubShortcuts;
      return null;
    });
  });

  it("loads apps and selects the first one", async () => {
    const { result } = renderHook(() => useLibrary());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.apps).toEqual(stubApps);
    expect(result.current.selectedAppId).toBe("vscode");
  });

  it("loads shortcuts for selected app", async () => {
    const { result } = renderHook(() => useLibrary());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await waitFor(() => expect(result.current.shortcuts.length).toBeGreaterThan(0));
    expect(mockInvoke).toHaveBeenCalledWith("list_shortcuts_by_app_cmd", {
      appId: "vscode",
    });
  });

  it("handles list_apps_cmd error gracefully", async () => {
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_apps_cmd") throw new Error("fail");
      return [];
    });
    const { result } = renderHook(() => useLibrary());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.apps).toEqual([]);
  });
});
