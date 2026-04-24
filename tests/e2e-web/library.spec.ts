import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.locator(".nav-item", { hasText: "Library" }).click();
  // Wait for the shortcut list to load
  await expect(page.getByRole("heading", { name: "Shortcut Library" })).toBeVisible();
});

test("renders shortcut list from stub data", async ({ page }) => {
  await expect(page.getByText("Quick Open File")).toBeVisible();
  await expect(page.getByText("Open Command Palette")).toBeVisible();
  await expect(page.getByText("Toggle Terminal")).toBeVisible();
});

test("search filters shortcuts by action name", async ({ page }) => {
  await page.getByPlaceholder("Search…").fill("terminal");
  await expect(page.getByText("Toggle Terminal")).toBeVisible();
  await expect(page.getByText("Quick Open File")).not.toBeVisible();
});

test("search also matches Chinese action name (action_zh field)", async ({ page }) => {
  // action_zh is searched even when UI lang is en — keeps zh users discoverable
  await page.getByPlaceholder("Search…").fill("命令");
  await expect(page.getByText("Open Command Palette")).toBeVisible();
  await expect(page.getByText("Toggle Terminal")).not.toBeVisible();
});

test("empty state shown when search has no matches", async ({ page }) => {
  await page.getByPlaceholder("Search…").fill("zzznomatch");
  await expect(page.getByText("No matching shortcuts.")).toBeVisible();
});

test("clearing search restores full list", async ({ page }) => {
  await page.getByPlaceholder("Search…").fill("terminal");
  await expect(page.getByText("Quick Open File")).not.toBeVisible();
  await page.getByPlaceholder("Search…").fill("");
  await expect(page.getByText("Quick Open File")).toBeVisible();
});

test("default sort is by difficulty", async ({ page }) => {
  // The "Difficulty" sort button should be active by default
  const difficultyBtn = page.locator(".lib-sort-btn", { hasText: "Difficulty" });
  await expect(difficultyBtn).toHaveCSS("color", "rgb(59, 130, 246)"); // accent color = active
});

test("sort by name reorders list alphabetically", async ({ page }) => {
  await page.locator(".lib-sort-btn", { hasText: "Name" }).click();
  const rows = page.locator(".lib-row");
  const first = rows.nth(0);
  const last = rows.nth(2);
  // Sort uses the English `action` field:
  // "Open Command Palette" < "Quick Open File" < "Toggle Terminal".
  await expect(first).toContainText("Open Command Palette");
  await expect(last).toContainText("Toggle Terminal");
});

test("difficulty sort puts easier shortcuts first", async ({ page }) => {
  // difficulty sort is default; difficulty 1 items come before difficulty 2
  const rows = page.locator(".lib-row");
  const lastRow = rows.last();
  // Toggle Terminal has difficulty 2, should be last
  await expect(lastRow).toContainText("Toggle Terminal");
});

test("clicking add target shows added state", async ({ page }) => {
  // Find a shortcut that is not yet added (Toggle Terminal)
  const terminalRow = page.locator(".lib-row").filter({ hasText: "Toggle Terminal" });
  const addBtn = terminalRow.getByRole("button", { name: "Add target" });
  await expect(addBtn).toBeVisible();
  await addBtn.click();
  // After adding, should show "Added" instead of "Add target"
  await expect(terminalRow.getByText("Added")).toBeVisible();
});

test("clicking added button removes the target", async ({ page }) => {
  // vscode-quick-open is already added in stub data
  const quickOpenRow = page.locator(".lib-row").filter({ hasText: "Quick Open File" });
  const addedBtn = quickOpenRow.getByRole("button", { name: /Added/ });
  await expect(addedBtn).toBeVisible();
  await addedBtn.click();
  await expect(quickOpenRow.getByRole("button", { name: "Add target" })).toBeVisible();
});

test("re-add after remove works", async ({ page }) => {
  const row = page.locator(".lib-row").filter({ hasText: "Quick Open File" });
  await row.getByRole("button", { name: /Added/ }).click();
  await expect(row.getByRole("button", { name: "Add target" })).toBeVisible();
  await row.getByRole("button", { name: "Add target" }).click();
  await expect(row.getByText("Added")).toBeVisible();
});
