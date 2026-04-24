import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { pickReplacementShortcutId } from "../pickReplacement";
import { setLibraryDefaultApp } from "../../hooks/useDefaultTarget";

const mockedInvoke = vi.mocked(tauriInvoke);

function makeLocalStorage() {
  let store: Record<string, string> = {};
  return {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      store = {};
    },
    key: (i: number) => Object.keys(store)[i] ?? null,
    get length() {
      return Object.keys(store).length;
    },
  };
}

const mkShortcut = (id: string, app = "vscode") => ({
  id,
  app,
  action: id,
  action_zh: null,
  keys: [["Ctrl", "P"]],
  category: "navigation",
  difficulty: 1,
  pattern: "chord" as const,
});

describe("pickReplacementShortcutId", () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
    vi.stubGlobal("localStorage", makeLocalStorage());
  });

  it("returns null when no apps are available and no default is set", async () => {
    mockedInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_apps_cmd") return [];
      throw new Error(`unexpected: ${cmd}`);
    });
    expect(await pickReplacementShortcutId([])).toBeNull();
  });

  it("falls back to first app from list_apps_cmd when no default app set", async () => {
    mockedInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_apps_cmd") return [{ id: "vscode" }, { id: "vim" }];
      if (cmd === "list_shortcuts_by_app_cmd") return [mkShortcut("a")];
      throw new Error(`unexpected: ${cmd}`);
    });
    const pick = await pickReplacementShortcutId([]);
    expect(pick).toEqual({ id: "a", app: "vscode" });
  });

  it("uses Library default app when set, skipping list_apps_cmd", async () => {
    setLibraryDefaultApp("vim");
    mockedInvoke.mockImplementation(async (cmd: string, args?: any) => {
      if (cmd === "list_apps_cmd") {
        throw new Error("should not be called when default is set");
      }
      if (cmd === "list_shortcuts_by_app_cmd") {
        expect(args.appId).toBe("vim");
        return [mkShortcut("vim-1", "vim")];
      }
      throw new Error(`unexpected: ${cmd}`);
    });
    const pick = await pickReplacementShortcutId([]);
    expect(pick).toEqual({ id: "vim-1", app: "vim" });
  });

  it("excludes shortcuts whose ids are in the exclude set", async () => {
    setLibraryDefaultApp("vscode");
    mockedInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_shortcuts_by_app_cmd") {
        return [mkShortcut("a"), mkShortcut("b"), mkShortcut("c")];
      }
      throw new Error(`unexpected: ${cmd}`);
    });
    const pick = await pickReplacementShortcutId(["a", "b"]);
    expect(pick).not.toBeNull();
    expect(pick!.id).toBe("c");
  });

  it("returns null when every shortcut in the app is excluded", async () => {
    setLibraryDefaultApp("vscode");
    mockedInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_shortcuts_by_app_cmd") {
        return [mkShortcut("a"), mkShortcut("b")];
      }
      throw new Error(`unexpected: ${cmd}`);
    });
    expect(await pickReplacementShortcutId(["a", "b"])).toBeNull();
  });

  it("returns null when chosen app has no shortcuts at all", async () => {
    setLibraryDefaultApp("vscode");
    mockedInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_shortcuts_by_app_cmd") return [];
      throw new Error(`unexpected: ${cmd}`);
    });
    expect(await pickReplacementShortcutId([])).toBeNull();
  });

  it("returns the only candidate deterministically when pool size is 1", async () => {
    setLibraryDefaultApp("vscode");
    mockedInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_shortcuts_by_app_cmd") {
        return [mkShortcut("only-one")];
      }
      throw new Error(`unexpected: ${cmd}`);
    });
    const pick = await pickReplacementShortcutId([]);
    expect(pick).toEqual({ id: "only-one", app: "vscode" });
  });

  it("accepts any iterable for excludeIds (Set, array, generator)", async () => {
    setLibraryDefaultApp("vscode");
    mockedInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "list_shortcuts_by_app_cmd") {
        return [mkShortcut("a"), mkShortcut("b")];
      }
      throw new Error(`unexpected: ${cmd}`);
    });
    expect((await pickReplacementShortcutId(new Set(["a"])))?.id).toBe("b");
    function* gen() {
      yield "a";
    }
    expect((await pickReplacementShortcutId(gen()))?.id).toBe("b");
  });
});
