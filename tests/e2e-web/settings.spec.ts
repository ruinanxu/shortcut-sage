import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: /设置/ }).click();
  await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
});

test("shows default app and platform selects", async ({ page }) => {
  await expect(page.getByText("默认应用:")).toBeVisible();
  await expect(page.getByText("默认平台:")).toBeVisible();
});

test("shows notification toggle", async ({ page }) => {
  await expect(page.getByText("每日摘要通知")).toBeVisible();
});

test("shows strategy selector", async ({ page }) => {
  await expect(page.getByText("学习策略:")).toBeVisible();
});

test("shows version info", async ({ page }) => {
  await expect(page.getByText("ShortcutSage v0.1")).toBeVisible();
});

test("can change default app", async ({ page }) => {
  const select = page.locator("select").first();
  await select.selectOption("chrome");
  await expect(select).toHaveValue("chrome");
});
