import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test("clicking a day with detail renders the drill panel with shortcut info", async ({ page }) => {
  await injectTauriMock(page, {
    dayDetail: [
      {
        shortcut_id: "vscode-quick-open",
        action: "Quick Open File",
        action_zh: "快速打开文件",
        keys: [["Ctrl", "P"]],
        app: "vscode",
        scheduled: true,
        checkin_count: 3,
        pattern: "chord",
      },
    ],
  });
  await page.goto("/");
  await page.locator(".nav-item", { hasText: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();

  // Default empty drill ("Pick a day") visible until we click.
  await expect(page.getByText("Pick a day")).toBeVisible();

  // Click any day cell — the dayDetail mock returns the same payload for all dates.
  await page.locator(".history-calendar-grid button").first().click();

  // Drill panel renders the shortcut row.
  await expect(page.locator(".drill-row")).toBeVisible();
  await expect(page.locator(".drill-row-action")).toContainText("Quick Open File");

  // Key chips render the chord.
  const keycaps = page.locator(".drill-row .drill-keycap");
  await expect(keycaps).toHaveCount(2);
  await expect(keycaps.nth(0)).toHaveText("Ctrl");
  await expect(keycaps.nth(1)).toHaveText("P");

  // Checkin count = 3 surfaces in the side metric.
  await expect(page.locator(".drill-count-value")).toHaveText("3");
});

test("clicking a day with no detail shows empty-day message", async ({ page }) => {
  // Default mock: dayDetail is empty array.
  await injectTauriMock(page);
  await page.goto("/");
  await page.locator(".nav-item", { hasText: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();

  await page.locator(".history-calendar-grid button").first().click();

  await expect(page.getByText("No activity on this day.")).toBeVisible();
});

test("clicking a different day re-renders panel for that selection", async ({ page }) => {
  await injectTauriMock(page, {
    dayDetail: [
      {
        shortcut_id: "vscode-quick-open",
        action: "Quick Open File",
        action_zh: "快速打开文件",
        keys: [["Ctrl", "P"]],
        app: "vscode",
        scheduled: true,
        checkin_count: 1,
        pattern: "chord",
      },
    ],
  });
  await page.goto("/");
  await page.locator(".nav-item", { hasText: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();

  const cells = page.locator(".history-calendar-grid button");
  await cells.nth(0).click();
  await expect(page.locator(".drill-row")).toBeVisible();

  // Mock returns the same payload for any date — selecting another cell still
  // re-renders the drill panel (selected state moves; drill row stays).
  await cells.nth(5).click();
  await expect(page.locator(".history-cell--selected")).toHaveCount(1);
  await expect(page.locator(".drill-row")).toBeVisible();
});
