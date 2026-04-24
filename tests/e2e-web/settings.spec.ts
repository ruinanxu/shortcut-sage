import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: /设置/ }).click();
  await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
});

test("shows library default app select (no platform)", async ({ page }) => {
  await expect(page.getByText("默认应用:")).toBeVisible();
  await expect(page.getByText("默认平台:")).toHaveCount(0);
});

test("shows notification toggle", async ({ page }) => {
  await expect(page.getByText("每日摘要通知")).toBeVisible();
});

test("shows strategy selector", async ({ page }) => {
  await expect(page.getByText("学习策略:")).toBeVisible();
});

test("shows version info", async ({ page }) => {
  await expect(page.getByText("Shortcut Sage v0.1")).toBeVisible();
});

test("default app select reflects available apps", async ({ page }) => {
  const select = page.locator("select").first();
  // Mock provides only vscode; the select should be populated from list_apps_cmd.
  await expect(select).toHaveValue("vscode");
  const options = await select.locator("option").allTextContents();
  expect(options.length).toBeGreaterThan(0);
});
