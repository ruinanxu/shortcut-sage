/**
 * Tauri WebDriver desktop tests — Application launch.
 *
 * Note: WebDriver connects to the first webview (main), which starts hidden.
 * WebView2 may not fully render content for hidden windows.
 * These tests verify basic app launch, WebDriver connectivity, and JS execution.
 */

describe("Application Launch", () => {
  it("should create a WebDriver session", async () => {
    // If we get here, tauri-driver + msedgedriver + app all started successfully
    const source = await browser.getPageSource();
    expect(typeof source).toBe("string");
  });

  it("should be able to execute JavaScript", async () => {
    const result = await browser.execute(() => 1 + 1);
    expect(result).toBe(2);
  });

  it("should have window handles", async () => {
    const handles = await browser.getWindowHandles();
    expect(handles.length).toBeGreaterThanOrEqual(1);
  });

  it("should report webview2 as browser", async () => {
    const caps = await browser.capabilities;
    expect(caps.browserName).toBe("webview2");
  });
});
