import { renderHook, waitFor } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useShortcuts } from "../useShortcuts";
import type { ShortcutInfo, Recommendation } from "../../types";

const mockInvoke = vi.mocked(invoke);

const stubShortcuts: ShortcutInfo[] = [
  {
    id: "vscode-copy",
    action: "Copy",
    action_zh: "复制",
    keys: [["ctrl", "c"]],
    category: "editing",
    difficulty: 1,
    app: "vscode",
    pattern: "chord",
  },
];

const stubRecs: Recommendation[] = [
  {
    shortcut_id: "vscode-paste",
    action: "Paste",
    action_zh: "粘贴",
    keys: [["ctrl", "v"]],
    category: "editing",
    difficulty: 1,
    reason: "new_user",
    app: "vscode",
    pattern: "chord",
  },
];

describe("useShortcuts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_shortcuts_cmd") return stubShortcuts;
      if (cmd === "get_recommendations_cmd") return stubRecs;
      return null;
    });
  });

  it("loads shortcuts and recommendations", async () => {
    const { result } = renderHook(() => useShortcuts());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.shortcuts).toEqual(stubShortcuts);
    expect(result.current.recommendations).toEqual(stubRecs);
    expect(result.current.error).toBeNull();
  });

  it("sets error on failure", async () => {
    mockInvoke.mockRejectedValue(new Error("network error"));
    const { result } = renderHook(() => useShortcuts());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.shortcuts).toEqual([]);
  });
});
