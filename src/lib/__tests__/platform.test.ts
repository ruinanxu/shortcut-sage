import { describe, it, expect, afterEach } from "vitest";
import { currentPlatform } from "../platform";

describe("currentPlatform", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
  });

  function setNavigator(platform: string, userAgent = "") {
    Object.defineProperty(globalThis, "navigator", {
      value: { platform, userAgent },
      configurable: true,
      writable: true,
    });
  }

  it("returns 'mac' when navigator.platform contains Mac", () => {
    setNavigator("MacIntel");
    expect(currentPlatform()).toBe("mac");
  });

  it("returns 'mac' when navigator.platform contains iPhone", () => {
    setNavigator("iPhone");
    expect(currentPlatform()).toBe("mac");
  });

  it("returns 'mac' when navigator.platform contains iPad", () => {
    setNavigator("iPad");
    expect(currentPlatform()).toBe("mac");
  });

  it("falls back to userAgent when platform is empty (modern browsers)", () => {
    setNavigator("", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
    expect(currentPlatform()).toBe("mac");
  });

  it("returns 'windows' for Win32 platform", () => {
    setNavigator("Win32");
    expect(currentPlatform()).toBe("windows");
  });

  it("returns 'windows' for Linux platform", () => {
    setNavigator("Linux x86_64");
    expect(currentPlatform()).toBe("windows");
  });

  it("returns 'windows' when navigator is undefined (SSR / Node)", () => {
    // @ts-expect-error: testing SSR-like environment
    delete globalThis.navigator;
    expect(currentPlatform()).toBe("windows");
  });
});
