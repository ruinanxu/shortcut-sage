import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.locator(".nav-item", { hasText: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("notification toggle flips and round-trips through mock", async ({ page }) => {
  const toggle = page.locator(".settings-toggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  // Navigate away and back: Settings re-mounts and re-reads
  // get_notification_enabled. If invoke('set_notification_enabled', …) wired
  // up correctly, the mock returns the new value on remount.
  await page.locator(".nav-item", { hasText: "Today" }).click();
  await page.locator(".nav-item", { hasText: "Settings" }).click();
  await expect(page.locator(".settings-toggle")).toHaveAttribute("aria-pressed", "true");
});

test("strategy select flips and round-trips through mock", async ({ page }) => {
  // Strategy select is the second select on the page (first is default app).
  const strategySelect = page.locator("select").nth(1);
  await expect(strategySelect).toHaveValue("sequential");

  await strategySelect.selectOption("weakest");
  await expect(strategySelect).toHaveValue("weakest");

  await page.locator(".nav-item", { hasText: "Today" }).click();
  await page.locator(".nav-item", { hasText: "Settings" }).click();
  await expect(page.locator("select").nth(1)).toHaveValue("weakest");
});
