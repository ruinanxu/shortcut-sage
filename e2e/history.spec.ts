import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: "历史", exact: true }).click();
  await expect(page.getByRole("heading", { name: "历史图表" })).toBeVisible();
});

test("renders checkin calendar", async ({ page }) => {
  await expect(page.getByText("打卡日历")).toBeVisible();
});

test("calendar shows 30 day cells", async ({ page }) => {
  // Each day cell is a 28×28 div inside the calendar
  const calendarContainer = page.locator("text=打卡日历").locator("..");
  const dayCells = calendarContainer.locator("div[title]");
  await expect(dayCells).toHaveCount(30);
});
