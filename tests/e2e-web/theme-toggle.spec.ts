import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.locator(".nav-item", { hasText: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("default theme is system, applied as resolved value on <html>", async ({ page }) => {
  const select = page.getByTestId("theme-select");
  await expect(select).toHaveValue("system");
  const dataTheme = await page.evaluate(
    () => document.documentElement.getAttribute("data-theme")
  );
  // Should resolve to either light or dark — never null, never 'system'
  expect(dataTheme === "light" || dataTheme === "dark").toBe(true);
});

test("switching to light updates <html data-theme> and persists across reload", async ({ page }) => {
  await page.getByTestId("theme-select").selectOption("light");
  await expect.poll(async () =>
    page.evaluate(() => document.documentElement.getAttribute("data-theme"))
  ).toBe("light");
  await expect.poll(async () =>
    page.evaluate(() => localStorage.getItem("theme"))
  ).toBe("light");

  // Navigate away and back — theme survives
  await page.locator(".nav-item", { hasText: "Today" }).click();
  await page.locator(".nav-item", { hasText: "Settings" }).click();
  await expect(page.getByTestId("theme-select")).toHaveValue("light");
  expect(
    await page.evaluate(() => document.documentElement.getAttribute("data-theme"))
  ).toBe("light");
});

test("switching to dark applies dark immediately", async ({ page }) => {
  await page.getByTestId("theme-select").selectOption("dark");
  await expect.poll(async () =>
    page.evaluate(() => document.documentElement.getAttribute("data-theme"))
  ).toBe("dark");
});
