import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

// Default mock has 1 active target ("Quick Open File") and 2 other shortcuts
// in the pool, so swap will succeed.

test("swap replaces shortcut in place and shows undo; undo restores original", async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await expect(page.locator(".slot-row")).toBeVisible();

  // Original shortcut visible
  await expect(page.locator(".slot-action-name")).toContainText("Quick Open File");

  await page.getByRole("button", { name: "Swap" }).first().click();

  // After swap, the slot is mutated in place: "Quick Open File" is gone from
  // the list entirely (no row, no archived tag) and "Open Command Palette"
  // takes its slot. Swap does NOT produce an archived-tag — that only comes
  // from "Skip for today".
  await expect(
    page.locator(".slot-row").filter({ hasText: "Quick Open File" })
  ).toHaveCount(0);
  await expect(
    page.locator(".slot-row").filter({ hasText: "Open Command Palette" })
  ).toBeVisible();
  await expect(page.locator(".archived-tag")).toHaveCount(0);

  // Undo toast appears, referencing the original.
  const undoToast = page.locator(".undo-toast");
  await expect(undoToast).toBeVisible();
  await expect(undoToast).toContainText("Quick Open File");

  await undoToast.getByRole("button", { name: "Undo" }).click();

  // Undo mutates the slot back: "Quick Open File" reappears, the swap-in
  // disappears entirely, no archived tags introduced by this flow, toast
  // dismissed.
  await expect(
    page.locator(".slot-row").filter({ hasText: "Quick Open File" })
  ).toBeVisible();
  await expect(
    page.locator(".slot-row").filter({ hasText: "Open Command Palette" })
  ).toHaveCount(0);
  await expect(page.locator(".archived-tag")).toHaveCount(0);
  await expect(page.locator(".undo-toast")).toHaveCount(0);
});

// Note: the no-candidates path requires populating every other shortcut as an
// active target first (so the swap pool is exhausted). The default mock can't
// model that without spec-side setup that adds 2 more targets, then attempts
// swap. Skipped here; covered indirectly by mock unit semantics. TODO: add
// a dedicated test once the mock exposes a "fill all targets" helper.
