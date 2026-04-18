import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: "快捷键库" }).click();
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
