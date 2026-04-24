import { describe, it, expect } from "vitest";
import { appDisplayName, APP_DISPLAY_NAMES } from "../appNames";

describe("appDisplayName", () => {
  it("returns mapped display name for known app id", () => {
    expect(appDisplayName("vscode")).toBe("VS Code");
    expect(appDisplayName("jetbrains")).toBe("JetBrains IDE");
    expect(appDisplayName("windows-terminal")).toBe("Windows Terminal");
  });

  it("returns the raw id for unknown apps", () => {
    expect(appDisplayName("zed")).toBe("zed");
    expect(appDisplayName("custom-app-42")).toBe("custom-app-42");
  });

  it("returns the raw id (not undefined) for empty string", () => {
    expect(appDisplayName("")).toBe("");
  });

  it("covers every entry in APP_DISPLAY_NAMES", () => {
    for (const [id, name] of Object.entries(APP_DISPLAY_NAMES)) {
      expect(appDisplayName(id)).toBe(name);
    }
  });
});
