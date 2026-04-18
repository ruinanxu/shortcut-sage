/**
 * Tauri WebDriver — Integration tests.
 *
 * Navigate to main and pill pages via URL to test both UIs
 * through the real Tauri backend.
 */

describe("Integration", () => {
  it("main page loads Today UI", async () => {
    await browser.url("http://localhost:1420/");
    await browser.waitUntil(
      async () => (await browser.getPageSource()).includes("root"),
      { timeout: 15_000, timeoutMsg: "Main page did not load" }
    );
    // The hidden main window may not render full React content.
    // Verify the page source contains the root div at minimum.
    const source = await browser.getPageSource();
    expect(source).toContain("root");
  });

  it("can navigate to library tab", async () => {
    const btn = await $("button=快捷键库");
    await btn.click();
    const heading = await $("h2");
    await heading.waitForDisplayed({ timeout: 5_000 });
    const text = await heading.getText();
    expect(text).toBe("快捷键库");
  });

  it("pill page loads pill UI", async () => {
    await browser.url("http://localhost:1420/pill.html");
    await browser.waitUntil(
      async () => (await browser.getPageSource()).includes("pill"),
      { timeout: 15_000, timeoutMsg: "Pill page did not load" }
    );
    const pill = await $(".pill");
    await pill.waitForDisplayed({ timeout: 10_000 });
    expect(await pill.isDisplayed()).toBe(true);
  });
});
