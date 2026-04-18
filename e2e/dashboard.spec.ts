import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  // Today is the default tab — wait for content to settle
  await expect(page.getByRole("heading", { name: "今日练习" })).toBeVisible();
});

test("renders today's shortcut from stub data", async ({ page }) => {
  // stub schedule has vscode-quick-open; shortcuts include its info
  await expect(page.getByText("快速打开文件")).toBeVisible();
});

test("shows streak and checkin count", async ({ page }) => {
  await expect(page.getByText("连续天")).toBeVisible();
  await expect(page.getByText("今日打卡")).toBeVisible();
});

test("shows change target button", async ({ page }) => {
  await expect(page.getByRole("button", { name: "更换今日目标" })).toBeVisible();
});

test("shows view history button", async ({ page }) => {
  await expect(page.getByRole("button", { name: "查看历史" })).toBeVisible();
});
