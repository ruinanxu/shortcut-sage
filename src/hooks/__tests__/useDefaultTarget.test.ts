import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getLibraryDefaultApp,
  setLibraryDefaultApp,
} from "../useDefaultTarget";

describe("useDefaultTarget (library default app)", () => {
  let store: Record<string, string>;

  beforeEach(() => {
    store = {};
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, value: string) => { store[key] = value; },
      removeItem: (key: string) => { delete store[key]; },
    });
  });

  it("returns null when localStorage is empty", () => {
    expect(getLibraryDefaultApp()).toBeNull();
  });

  it("reads previously stored value", () => {
    store["default_app"] = "chrome";
    expect(getLibraryDefaultApp()).toBe("chrome");
  });

  it("writes through setLibraryDefaultApp", () => {
    setLibraryDefaultApp("vim");
    expect(store["default_app"]).toBe("vim");
    expect(getLibraryDefaultApp()).toBe("vim");
  });
});
