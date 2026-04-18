import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
});

test("loads on today tab by default", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "今日练习" })).toBeVisible();
});

test("switches to library tab", async ({ page }) => {
  await page.getByRole("button", { name: "快捷键库" }).click();
  await expect(page.getByRole("heading", { name: "快捷键库" })).toBeVisible();
});

test("switches to history tab", async ({ page }) => {
  await page.getByRole("button", { name: "历史", exact: true }).click();
  await expect(page.getByRole("heading", { name: "历史图表" })).toBeVisible();
});

test("switches to settings tab", async ({ page }) => {
  await page.getByRole("button", { name: "设置" }).click();
  await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
});

test("navigates back to today from another tab", async ({ page }) => {
  await page.getByRole("button", { name: "快捷键库" }).click();
  await page.getByRole("button", { name: "本周目标" }).click();
  await expect(page.getByRole("heading", { name: "今日练习" })).toBeVisible();
});
