import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test("Skip for today archives the slot (Archived tag appears)", async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/");
  await expect(page.locator(".slot-row")).toBeVisible();

  await expect(page.locator(".slot-action-name").filter({ hasText: "Quick Open File" })).toBeVisible();
  await expect(page.locator(".archived-tag")).toHaveCount(0);

  await page.getByRole("button", { name: "Skip for today" }).first().click();

  // Mock soft-archives (keeps the slot in the list with is_archived=true).
  // Frontend surfaces this with an "Archived" tag on the row.
  await expect(page.locator(".archived-tag")).toBeVisible();
});

test("removing only slot with DoneAfterTrim shows celebration banner", async ({ page }) => {
  await injectTauriMock(page, { celebrationKind: "DoneAfterTrim" });
  await page.goto("/");
  await expect(page.locator(".slot-row")).toBeVisible();

  await page.getByRole("button", { name: "Skip for today" }).first().click();

  // DoneAfterTrim banner: title comes from today.celebrateDoneAfterTrim.
  const banner = page.locator(".celebrate-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/clean|streak/i);
});

// Note: empty-today copy ("Nothing left for today") is gated on
// status.slots.length === 0. The current mock soft-archives slots rather than
// removing them from the list, so the empty-today branch is unreachable from
// e2e via remove_today_slot_cmd alone. Covered by vitest. TODO: revisit if
// the mock is changed to drop archived rows from slots.
