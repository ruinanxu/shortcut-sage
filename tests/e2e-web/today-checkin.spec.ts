import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

// Default mock: 1 active target (vscode-quick-open), 0 checkins.

test("checkin updates progress and streak", async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await expect(page.locator(".slot-row")).toBeVisible();

  await expect(page.locator(".progress-text")).toHaveText("0/1");
  // Streak count lives in a sibling of the label
  await expect(page.locator(".streak-num")).toHaveText("0");

  await page.getByRole("button", { name: "Check in" }).first().click();

  await expect(page.locator(".progress-text")).toHaveText("1/1");
  await expect(page.locator(".streak-num")).toHaveText("1");
});

test("final checkin shows AllDone celebration banner; close dismisses and survives reload", async ({ page }) => {
  await injectTauriMock(page, { celebrationKind: "AllDone" });
  await page.goto("/");
  await expect(page.locator(".slot-row")).toBeVisible();

  // Trigger the only checkin -> completes the day -> banner.
  await page.getByRole("button", { name: "Check in" }).first().click();

  const banner = page.locator(".celebrate-banner");
  await expect(banner).toBeVisible();
  // Title text comes from today.completedToday (allow either translation variant)
  await expect(banner).toContainText(/All done today|Done for today/);

  // Close the banner. mark_celebrated_cmd fires on banner mount already, so
  // after reload the mock returns should_celebrate='None' and the banner
  // never reappears.
  await page.getByRole("button", { name: "Close" }).click();
  await expect(banner).toHaveCount(0);

  await page.reload();
  await expect(page.locator(".slot-row")).toBeVisible();
  await expect(page.locator(".celebrate-banner")).toHaveCount(0);
});
