import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

test("HUD pin button toggles pin state", async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/hud.html");
  await page.waitForSelector(".hud");

  const pinBtn = page.locator(".hud-pin-btn");
  await expect(pinBtn).toBeVisible();

  // Default: not pinned. Title/aria-label = "Pin window"
  await expect(pinBtn).toHaveAttribute("aria-pressed", "false");
  await expect(pinBtn).toHaveAttribute("aria-label", "Pin window");

  await pinBtn.click();
  await expect(pinBtn).toHaveAttribute("aria-pressed", "true");
  await expect(pinBtn).toHaveAttribute("aria-label", "Unpin window");

  await pinBtn.click();
  await expect(pinBtn).toHaveAttribute("aria-pressed", "false");
  await expect(pinBtn).toHaveAttribute("aria-label", "Pin window");
});

test("HUD pin button reflects mock-injected pinned default", async ({ page }) => {
  await injectTauriMock(page, { hudPinned: true });
  await page.goto("/hud.html");
  await page.waitForSelector(".hud");

  const pinBtn = page.locator(".hud-pin-btn");
  await expect(pinBtn).toHaveAttribute("aria-pressed", "true");
  await expect(pinBtn).toHaveAttribute("aria-label", "Unpin window");
});
