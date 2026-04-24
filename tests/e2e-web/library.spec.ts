import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.locator(".nav-item", { hasText: "快捷键库" }).click();
  // Wait for the shortcut list to load (loading spinner disappears)
  await expect(page.getByRole("heading", { name: "快捷键库" })).toBeVisible();
});

test("renders shortcut list from stub data", async ({ page }) => {
  await expect(page.getByText("快速打开文件")).toBeVisible();
  await expect(page.getByText("打开命令面板")).toBeVisible();
  await expect(page.getByText("切换终端")).toBeVisible();
});

test("search filters shortcuts by action name", async ({ page }) => {
  await page.getByPlaceholder("搜索…").fill("terminal");
  await expect(page.getByText("切换终端")).toBeVisible();
  await expect(page.getByText("快速打开文件")).not.toBeVisible();
});

test("search filters shortcuts by Chinese action name", async ({ page }) => {
  await page.getByPlaceholder("搜索…").fill("命令");
  await expect(page.getByText("打开命令面板")).toBeVisible();
  await expect(page.getByText("切换终端")).not.toBeVisible();
});

test("empty state shown when search has no matches", async ({ page }) => {
  await page.getByPlaceholder("搜索…").fill("zzznomatch");
  await expect(page.getByText("没有匹配的快捷键")).toBeVisible();
});

test("clearing search restores full list", async ({ page }) => {
  await page.getByPlaceholder("搜索…").fill("terminal");
  await expect(page.getByText("快速打开文件")).not.toBeVisible();
  await page.getByPlaceholder("搜索…").fill("");
  await expect(page.getByText("快速打开文件")).toBeVisible();
});

test("default sort is by difficulty", async ({ page }) => {
  // The "难度" sort button should be active by default
  const difficultyBtn = page.locator(".lib-sort-btn", { hasText: "难度" });
  await expect(difficultyBtn).toHaveCSS("color", "rgb(59, 130, 246)"); // accent color = active
});

test("sort by name reorders list alphabetically", async ({ page }) => {
  // Click "名称" sort button
  await page.locator(".lib-sort-btn", { hasText: "名称" }).click();
  // Get all shortcut rows in order
  const rows = page.locator(".lib-row");
  const first = rows.nth(0);
  const last = rows.nth(2);
  // Sort uses the English `action` field, so order is:
  // "Open Command Palette" < "Quick Open File" < "Toggle Terminal".
  // UI displays the Chinese label for each.
  await expect(first).toContainText("打开命令面板");
  await expect(last).toContainText("切换终端");
});

test("difficulty sort puts easier shortcuts first", async ({ page }) => {
  // difficulty sort is default; difficulty 1 items should come before difficulty 2
  const rows = page.locator(".lib-row");
  const lastRow = rows.last();
  // Toggle Terminal has difficulty 2, should be last
  await expect(lastRow).toContainText("切换终端");
});

test("clicking add target shows added state", async ({ page }) => {
  // Find a shortcut that is not yet added (Toggle Terminal)
  const terminalRow = page.locator(".lib-row").filter({ hasText: "切换终端" });
  const addBtn = terminalRow.getByRole("button", { name: "添加目标" });
  await expect(addBtn).toBeVisible();
  await addBtn.click();
  // After adding, should show "已添加" button instead of "添加目标"
  await expect(terminalRow.getByText("已添加")).toBeVisible();
});

test("clicking added button removes the target", async ({ page }) => {
  // vscode-quick-open is already added in stub data
  const quickOpenRow = page.locator(".lib-row").filter({ hasText: "快速打开文件" });
  const addedBtn = quickOpenRow.getByRole("button", { name: /已添加/ });
  await expect(addedBtn).toBeVisible();
  await addedBtn.click();
  // After removing, should show "添加目标" button again
  await expect(quickOpenRow.getByRole("button", { name: "添加目标" })).toBeVisible();
});

test("re-add after remove works", async ({ page }) => {
  // Remove vscode-quick-open first
  const row = page.locator(".lib-row").filter({ hasText: "快速打开文件" });
  await row.getByRole("button", { name: /已添加/ }).click();
  await expect(row.getByRole("button", { name: "添加目标" })).toBeVisible();
  // Re-add it
  await row.getByRole("button", { name: "添加目标" }).click();
  await expect(row.getByText("已添加")).toBeVisible();
});
