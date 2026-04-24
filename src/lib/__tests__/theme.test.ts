import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getThemePreference,
  setThemePreference,
  resolveTheme,
  applyTheme,
  initTheme,
} from "../theme";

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

function makeMatchMedia(matches: boolean) {
  const listeners: Array<(e: { matches: boolean }) => void> = [];
  return {
    list: {
      matches,
      media: "(prefers-color-scheme: dark)",
      addEventListener: (_: string, l: (e: { matches: boolean }) => void) => {
        listeners.push(l);
      },
      removeEventListener: (
        _: string,
        l: (e: { matches: boolean }) => void
      ) => {
        const i = listeners.indexOf(l);
        if (i !== -1) listeners.splice(i, 1);
      },
    },
    fire: (next: boolean) => {
      listeners.forEach((l) => l({ matches: next }));
    },
  };
}

describe("theme", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", makeLocalStorage());
    document.documentElement.removeAttribute("data-theme");
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
  });

  describe("getThemePreference", () => {
    it("returns 'system' when nothing stored", () => {
      expect(getThemePreference()).toBe("system");
    });

    it("returns the stored value when valid", () => {
      localStorage.setItem("theme", "dark");
      expect(getThemePreference()).toBe("dark");
    });

    it("falls back to 'system' for invalid stored values", () => {
      localStorage.setItem("theme", "purple");
      expect(getThemePreference()).toBe("system");
    });
  });

  describe("resolveTheme", () => {
    it("returns explicit light/dark unchanged", () => {
      expect(resolveTheme("light")).toBe("light");
      expect(resolveTheme("dark")).toBe("dark");
    });

    it("falls back to OS preference when 'system' and matchMedia available", () => {
      const mq = makeMatchMedia(true);
      vi.stubGlobal("matchMedia", () => mq.list);
      expect(resolveTheme("system")).toBe("dark");
      vi.stubGlobal("matchMedia", () => makeMatchMedia(false).list);
      expect(resolveTheme("system")).toBe("light");
    });

    it("defaults to 'dark' when matchMedia is unavailable", () => {
      vi.stubGlobal("matchMedia", undefined);
      expect(resolveTheme("system")).toBe("dark");
    });
  });

  describe("applyTheme", () => {
    it("sets data-theme=light on <html> for light", () => {
      applyTheme("light");
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });

    it("sets data-theme=dark on <html> for dark", () => {
      applyTheme("dark");
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    });

    it("resolves 'system' against matchMedia", () => {
      vi.stubGlobal("matchMedia", () => makeMatchMedia(false).list);
      applyTheme("system");
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });
  });

  describe("setThemePreference", () => {
    it("persists and applies", () => {
      setThemePreference("dark");
      expect(localStorage.getItem("theme")).toBe("dark");
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    });
  });

  describe("initTheme", () => {
    it("applies the persisted preference on boot", () => {
      localStorage.setItem("theme", "light");
      initTheme();
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });

    it("re-applies when OS theme changes and preference is 'system'", () => {
      const mq = makeMatchMedia(false);
      vi.stubGlobal("matchMedia", () => mq.list);
      localStorage.setItem("theme", "system");
      initTheme();
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
      // OS flips to dark
      mq.list.matches = true;
      mq.fire(true);
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    });

    it("does NOT re-apply when OS changes if preference is explicit", () => {
      const mq = makeMatchMedia(false);
      vi.stubGlobal("matchMedia", () => mq.list);
      localStorage.setItem("theme", "light");
      initTheme();
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
      mq.list.matches = true;
      mq.fire(true);
      // Still light because preference is pinned
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });
  });
});
