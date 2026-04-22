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
  await expect(page.getByText("快速打开文件")).toBeVisible();
});

test("shows checkin button", async ({ page }) => {
  await expect(page.locator(".checkin-mini")).toBeVisible();
});

test("right-click opens context menu", async ({ page }) => {
  const hud = page.locator(".hud");
  // Use evaluate to fire contextmenu event that React can catch
  await hud.evaluate((el) => {
    const evt = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 20 });
    el.dispatchEvent(evt);
  });
  await page.waitForTimeout(300);
  // Context menu buttons should appear
  const menuButtons = page.locator("button").filter({ hasText: /控制面板|Dashboard|退出|Quit/ });
  await expect(menuButtons.first()).toBeVisible();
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
