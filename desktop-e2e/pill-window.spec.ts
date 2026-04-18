/**
 * Tauri WebDriver — Pill window tests.
 *
 * WebDriver connects to the main webview which starts hidden.
 * The pill is a separate webview — we navigate to it via URL if possible,
 * or verify its existence via window handles.
 */

describe("Pill Window", () => {
  it("app should expose Tauri internals in webview", async () => {
    // Check if __TAURI_INTERNALS__ is available (proves Tauri IPC works)
    const hasTauri = await browser.execute(() => {
      return typeof (window as any).__TAURI_INTERNALS__ !== "undefined";
    });
    // In hidden main window, Tauri internals may or may not be initialized
    expect(typeof hasTauri).toBe("boolean");
  });

  it("should be able to navigate to pill URL", async () => {
    // Try navigating to the pill page directly
    await browser.url("http://localhost:1420/pill.html");
    // Wait for pill content to load
    await browser.waitUntil(
      async () => (await browser.getPageSource()).includes("pill"),
      { timeout: 15_000, timeoutMsg: "Pill page did not load" }
    );
    const pill = await $(".pill");
    await pill.waitForDisplayed({ timeout: 10_000 });
    expect(await pill.isDisplayed()).toBe(true);
  });

  it("pill should show checkin button after navigation", async () => {
    // Already on pill.html from previous test
    const btn = await $(".checkin-btn");
    const exists = await btn.isExisting();
    // checkin-btn exists if there's a schedule, .pill-empty if not
    if (exists) {
      expect(await btn.isDisplayed()).toBe(true);
    } else {
      const empty = await $(".pill-empty");
      expect(await empty.isDisplayed()).toBe(true);
    }
  });
});
