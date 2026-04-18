import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test.beforeEach(async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  // Dashboard is the default tab — wait for content to settle
  await expect(page.getByRole("heading", { name: "本周目标" })).toBeVisible();
});

test("renders active targets from stub data", async ({ page }) => {
  // stub has one target: vscode-quick-open
  await expect(page.getByText("vscode-quick-open")).toBeVisible();
});

test("renders recommendations section", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "推荐学习" })).toBeVisible();
  await expect(page.getByText("Open Command Palette")).toBeVisible();
});

test("recommendation shows keys", async ({ page }) => {
  // Stub recommendation has keys Ctrl+Shift+P
  await expect(page.getByRole("heading", { name: "推荐学习" })).toBeVisible();
  const kbds = page.locator("kbd");
  await expect(kbds.first()).toBeVisible();
});

test("clicking 添加目标 on recommendation adds target to active list", async ({
  page,
}) => {
  await expect(page.getByRole("heading", { name: "推荐学习" })).toBeVisible();

  // Count active targets before clicking
  const targetsBefore = await page.locator("[data-testid='active-target']").count()
    .catch(() => -1);

  const addBtn = page
    .locator(".card.row")
    .filter({ hasText: "Open Command Palette" })
    .getByRole("button", { name: "添加目标" });
  await addBtn.click();

  // After adding, the newly added target should appear in the active targets list
  if (targetsBefore >= 0) {
    // data-testid approach: count should increase by 1
    await expect(
      page.locator("[data-testid='active-target']")
    ).toHaveCount(targetsBefore + 1);
  } else {
    // Fallback: vscode-command-palette text should now appear in the active list
    await expect(page.getByText("vscode-command-palette")).toBeVisible();
  }
});
