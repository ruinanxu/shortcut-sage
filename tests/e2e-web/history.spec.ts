import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: /历史/ }).first().click();
  await expect(page.getByRole("heading", { name: "历史" })).toBeVisible();
});

test("renders checkin calendar", async ({ page }) => {
  await expect(page.locator(".history-calendar-grid")).toBeVisible();
});

test("calendar shows 30 day cells", async ({ page }) => {
  const dayCells = page.locator(".history-calendar-grid button");
  await expect(dayCells).toHaveCount(30);
});
