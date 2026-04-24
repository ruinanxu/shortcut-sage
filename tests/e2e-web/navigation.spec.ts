import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
});

test("loads on today tab by default", async ({ page }) => {
  // Today page no longer has a heading — verify slot list or onboarding renders
  await expect(page.locator(".slot-row, .onboarding")).toBeVisible();
});

test("switches to library tab", async ({ page }) => {
  await page.locator(".nav-item", { hasText: "Library" }).click();
  await expect(page.getByRole("heading", { name: "Shortcut Library" })).toBeVisible();
});

test("switches to history tab", async ({ page }) => {
  await page.locator(".nav-item", { hasText: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
});

test("switches to settings tab", async ({ page }) => {
  await page.locator(".nav-item", { hasText: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("navigates back to today from another tab", async ({ page }) => {
  await page.locator(".nav-item", { hasText: "Library" }).click();
  await page.locator(".nav-item", { hasText: "Today" }).click();
  await expect(page.locator(".slot-row, .onboarding")).toBeVisible();
});
