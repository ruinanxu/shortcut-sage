import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

// Default mock has 1 active target ("Quick Open File") and 2 other shortcuts
// in the pool, so swap will succeed.

test("swap replaces shortcut and shows undo; undo restores original", async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await expect(page.locator(".slot-row")).toBeVisible();

  // Original shortcut visible
  await expect(page.locator(".slot-action-name")).toContainText("Quick Open File");

  await page.getByRole("button", { name: "Swap" }).first().click();

  // After swap, the original slot is soft-archived (rendered with archived tag)
  // and a new active row appears with the swap-in. Mock picks the next pool
  // shortcut that isn't already active — "Open Command Palette" is first.
  await expect(page.locator(".slot-action-name").filter({ hasText: "Open Command Palette" })).toBeVisible();
  // Original now carries the Archived tag.
  await expect(page.locator(".archived-tag")).toBeVisible();

  // Undo toast appears
  const undoToast = page.locator(".undo-toast");
  await expect(undoToast).toBeVisible();
  await expect(undoToast).toContainText("Quick Open File");

  await undoToast.getByRole("button", { name: "Undo" }).click();

  // Undo restores original (no archived tag on the Quick Open File row) and
  // soft-archives the swap-in. The active row visible to the user is the
  // original; the swap-in row exists but is marked archived.
  const originalRow = page.locator(".slot-row").filter({ hasText: "Quick Open File" });
  const swapInRow = page.locator(".slot-row").filter({ hasText: "Open Command Palette" });
  await expect(originalRow.locator(".archived-tag")).toHaveCount(0);
  await expect(swapInRow.locator(".archived-tag")).toBeVisible();
  await expect(page.locator(".undo-toast")).toHaveCount(0);
});

// Note: the no-candidates path requires populating every other shortcut as an
// active target first (so the swap pool is exhausted). The default mock can't
// model that without spec-side setup that adds 2 more targets, then attempts
// swap. Skipped here; covered indirectly by mock unit semantics. TODO: add
// a dedicated test once the mock exposes a "fill all targets" helper.
