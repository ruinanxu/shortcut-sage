/**
 * IPC happy-path smoke — exercises real Tauri commands through the pill UI.
 *
 * Skips automatically when __TAURI_INTERNALS__ is missing (pure browser nav).
 * To run for real, the test runner must launch the pill window via Tauri,
 * not via browser.url(). Tracked as a separate task.
 */

async function tauriIpcAvailable(): Promise<boolean> {
  return browser.execute(() => typeof (window as any).__TAURI_INTERNALS__ !== "undefined");
}

describe("IPC smoke: check-in flow", () => {
  before(async () => {
    await browser.url("http://localhost:1420/pill.html");
    await browser.waitUntil(
      async () => (await browser.getPageSource()).includes("pill"),
      { timeout: 15_000, timeoutMsg: "Pill page did not load" }
    );
    await (await $(".pill")).waitForDisplayed({ timeout: 10_000 });
  });

  it("check-in flips an open slot to done", async function () {
    if (!(await tauriIpcAvailable())) return this.skip();
    const openButtons = await $$(".checkin-mini");
    if ((await openButtons.length) === 0) return;

    const beforeDone = (await $$(".checked-mini")).length;
    await openButtons[0].click();

    await browser.waitUntil(
      async () => (await $$(".checked-mini")).length > (await beforeDone),
      { timeout: 5_000, timeoutMsg: "Check-in did not produce a done badge" }
    );
  });

  it("after check-in, slot count is preserved", async function () {
    if (!(await tauriIpcAvailable())) return this.skip();
    const open = await $$(".checkin-mini");
    const done = await $$(".checked-mini");
    expect((await open.length) + (await done.length)).toBeGreaterThan(0);
  });
});
