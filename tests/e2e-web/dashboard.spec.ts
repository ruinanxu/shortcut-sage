import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  // Today is the default tab — wait for slot list to settle
  await expect(page.locator(".slot-row, .onboarding")).toBeVisible();
});

test("renders today's shortcut from stub data", async ({ page }) => {
  // stub schedule has vscode-quick-open; shortcuts include its info
  await expect(page.getByText("Quick Open File")).toBeVisible();
});

test("shows streak and progress", async ({ page }) => {
  await expect(page.locator(".streak-label")).toContainText("Day streak");
  await expect(page.locator(".progress-text")).toBeVisible();
});

test("shows checkin button", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Check in" })).toBeVisible();
});

test("shows view history button", async ({ page }) => {
  await expect(page.getByRole("button", { name: "View history" })).toBeVisible();
});
