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
  await expect(page.getByText("Quick Open File")).toBeVisible();
  await expect(page.getByText("Open Command Palette")).toBeVisible();
  await expect(page.getByText("Toggle Terminal")).toBeVisible();
});

test("search filters shortcuts by action name", async ({ page }) => {
  await page.getByPlaceholder("搜索…").fill("terminal");
  await expect(page.getByText("Toggle Terminal")).toBeVisible();
  await expect(page.getByText("Quick Open File")).not.toBeVisible();
});

test("search filters shortcuts by Chinese action name", async ({ page }) => {
  await page.getByPlaceholder("搜索…").fill("命令");
  await expect(page.getByText("Open Command Palette")).toBeVisible();
  await expect(page.getByText("Toggle Terminal")).not.toBeVisible();
});

test("empty state shown when search has no matches", async ({ page }) => {
  await page.getByPlaceholder("搜索…").fill("zzznomatch");
  await expect(page.getByText("没有匹配的快捷键")).toBeVisible();
});

test("clearing search restores full list", async ({ page }) => {
  await page.getByPlaceholder("搜索…").fill("terminal");
  await expect(page.getByText("Quick Open File")).not.toBeVisible();
  await page.getByPlaceholder("搜索…").fill("");
  await expect(page.getByText("Quick Open File")).toBeVisible();
});

test("default sort is by difficulty", async ({ page }) => {
  // The "难度" sort button should be active by default
  const difficultyBtn = page.locator("button", { hasText: "难度" }).last();
  await expect(difficultyBtn).toHaveCSS("color", "rgb(59, 130, 246)"); // accent color = active
});

test("sort by name reorders list alphabetically", async ({ page }) => {
  // Click "名称" sort button
  await page.locator("button", { hasText: "名称" }).last().click();
  // Get all shortcut action names in order
  const cards = page.locator(".card.row");
  const first = cards.nth(0);
  const last = cards.nth(2);
  // "Open Command Palette" < "Quick Open File" < "Toggle Terminal" alphabetically
  await expect(first).toContainText("Open Command Palette");
  await expect(last).toContainText("Toggle Terminal");
});

test("difficulty sort puts easier shortcuts first", async ({ page }) => {
  // difficulty sort is default; difficulty 1 items should come before difficulty 2
  const cards = page.locator(".card.row");
  const lastCard = cards.last();
  // Toggle Terminal has difficulty 2, should be last
  await expect(lastCard).toContainText("Toggle Terminal");
});

test("clicking add target shows added state", async ({ page }) => {
  // Find a shortcut that is not yet added (Toggle Terminal)
  const terminalRow = page.locator(".card.row").filter({ hasText: "Toggle Terminal" });
  const addBtn = terminalRow.getByRole("button", { name: "添加目标" });
  await expect(addBtn).toBeVisible();
  await addBtn.click();
  // After adding, should show "✓ 已添加" button instead of "添加目标"
  await expect(terminalRow.getByText("✓ 已添加")).toBeVisible();
});

test("clicking added button removes the target", async ({ page }) => {
  // vscode-quick-open is already added in stub data
  const quickOpenRow = page.locator(".card.row").filter({ hasText: "Quick Open File" });
  const addedBtn = quickOpenRow.getByRole("button", { name: /已添加/ });
  await expect(addedBtn).toBeVisible();
  await addedBtn.click();
  // After removing, should show "添加目标" button again
  await expect(quickOpenRow.getByRole("button", { name: "添加目标" })).toBeVisible();
});

test("re-add after remove works", async ({ page }) => {
  // Remove vscode-quick-open first
  const row = page.locator(".card.row").filter({ hasText: "Quick Open File" });
  await row.getByRole("button", { name: /已添加/ }).click();
  await expect(row.getByRole("button", { name: "添加目标" })).toBeVisible();
  // Re-add it
  await row.getByRole("button", { name: "添加目标" }).click();
  await expect(row.getByText("✓ 已添加")).toBeVisible();
});
