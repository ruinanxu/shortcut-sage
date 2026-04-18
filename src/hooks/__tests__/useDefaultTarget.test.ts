import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useDefaultTarget } from "../useDefaultTarget";

describe("useDefaultTarget", () => {
  let store: Record<string, string>;

  beforeEach(() => {
    store = {};
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, value: string) => { store[key] = value; },
      removeItem: (key: string) => { delete store[key]; },
    });
  });

  it("returns defaults when localStorage is empty", () => {
    const { result } = renderHook(() => useDefaultTarget());
    expect(result.current.defaultApp).toBe("vscode");
    expect(result.current.defaultPlatform).toBe("windows");
  });

  it("reads values from localStorage", () => {
    store["default_app"] = "chrome";
    store["default_platform"] = "macos";
    const { result } = renderHook(() => useDefaultTarget());
    expect(result.current.defaultApp).toBe("chrome");
    expect(result.current.defaultPlatform).toBe("macos");
  });
});
