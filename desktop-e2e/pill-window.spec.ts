/**
 * Pill window — multi-slot UI smoke.
 *
 * Note: when the Tauri webview navigates via browser.url() the framework's
 * __TAURI_INTERNALS__ is not re-injected into the destination page, so any
 * invoke() call hangs forever. We detect that case and skip IPC-dependent
 * assertions so this spec stays useful even in pure WebDriver navigation mode.
 */

async function tauriIpcAvailable(): Promise<boolean> {
  return browser.execute(() => typeof (window as any).__TAURI_INTERNALS__ !== "undefined");
}

describe("Pill Window", () => {
  before(async () => {
    await browser.url("http://localhost:1420/pill.html");
    await browser.waitUntil(
      async () => (await browser.getPageSource()).includes("pill"),
      { timeout: 15_000, timeoutMsg: "Pill page did not load" }
    );
  });

  it("renders the pill container", async () => {
    const pill = await $(".pill");
    await pill.waitForDisplayed({ timeout: 10_000 });
    expect(await pill.isDisplayed()).toBe(true);
  });

  it("shows either slot rows or the empty CTA when IPC is available", async function () {
    if (!(await tauriIpcAvailable())) return this.skip();
    await browser.waitUntil(
      async () => {
        const rows = await $$(".pill-row");
        const empty = await $(".pill-empty");
        return (await rows.length) > 0 || (await empty.isExisting());
      },
      { timeout: 10_000, timeoutMsg: "Neither slot rows nor empty CTA appeared" }
    );
  });

  it("if rows exist, each row has a key badge and a check-in or done state", async function () {
    if (!(await tauriIpcAvailable())) return this.skip();
    const rows = await $$(".pill-row");
    if ((await rows.length) === 0) return;
    for (const row of rows) {
      const badge = await row.$(".key-badge");
      expect(await badge.isExisting()).toBe(true);
      const checkin = await row.$(".checkin-mini");
      const done = await row.$(".checked-mini");
      expect((await checkin.isExisting()) || (await done.isExisting())).toBe(true);
    }
  });
});
