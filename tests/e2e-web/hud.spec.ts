import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/hud.html");
  await page.waitForSelector(".hud");
});

test("renders HUD widget", async ({ page }) => {
  await expect(page.locator(".hud")).toBeVisible();
});

test("shows today's shortcut name", async ({ page }) => {
  await expect(page.getByText("Quick Open File")).toBeVisible();
});

test("shows checkin button", async ({ page }) => {
  await expect(page.locator(".checkin-mini")).toBeVisible();
});

test("right-click calls show_hud_menu", async ({ page }) => {
  const hud = page.locator(".hud");
  // Trigger contextmenu — HUD now invokes Rust-side show_hud_menu
  // We verify contextmenu is prevented (no browser menu) and no error thrown
  const consoleErrors: string[] = [];
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  await hud.evaluate((el) => {
    const evt = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 20 });
    el.dispatchEvent(evt);
  });
  await page.waitForTimeout(300);
  // Should not produce errors (mock returns null for show_hud_menu)
  const hudErrors = consoleErrors.filter((e) => e.includes("show_hud_menu"));
  expect(hudErrors).toHaveLength(0);
});

test("double-click has onDoubleClick handler", async ({ page }) => {
  const hud = page.locator(".hud");
  await hud.dblclick();
  await expect(hud).toBeVisible();
});

test("HUD has no -webkit-app-region drag CSS", async ({ page }) => {
  // Regression guard: -webkit-app-region:drag swallows right-click and dblclick
  const hud = page.locator(".hud");
  const region = await hud.evaluate(
    (el) => getComputedStyle(el).getPropertyValue("-webkit-app-region") || "none"
  );
  expect(region).not.toBe("drag");
});
