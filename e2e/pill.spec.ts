import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/pill.html");
  // Wait for pill to render
  await page.waitForSelector(".pill");
});

test("renders pill widget", async ({ page }) => {
  await expect(page.locator(".pill")).toBeVisible();
});

test("shows today's shortcut name", async ({ page }) => {
  // The stub schedule has vscode-quick-open → "快速打开文件"
  await expect(page.getByText("快速打开文件")).toBeVisible();
});

test("shows checkin button", async ({ page }) => {
  await expect(page.locator(".checkin-btn")).toBeVisible();
});

test("clicking checkin button changes to checked state", async ({ page }) => {
  const btn = page.locator(".checkin-btn");
  await btn.click();
  // After clicking, the button should get a 'checked' class
  await expect(btn).toHaveClass(/checked/);
});
