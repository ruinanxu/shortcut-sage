import { test, expect } from "@playwright/test";
import { injectTauriMock } from "./setup/tauri-mock";

declare global {
  interface Window {
    __TAURI_INTERNALS__: {
      invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
    __invokeCounts?: Record<string, number>;
  }
}

// Wraps __TAURI_INTERNALS__.invoke so we can count `get_today_status` calls
// driven by HUD event listeners.
async function installInvokeSpy(page: import("@playwright/test").Page) {
  await page.evaluate(() => {
    const internals = window.__TAURI_INTERNALS__;
    const orig = internals.invoke;
    window.__invokeCounts = {};
    internals.invoke = (cmd: string, args?: Record<string, unknown>) => {
      window.__invokeCounts![cmd] = (window.__invokeCounts![cmd] ?? 0) + 1;
      return orig(cmd, args);
    };
  });
}

async function getCount(page: import("@playwright/test").Page, cmd: string): Promise<number> {
  return page.evaluate((c) => window.__invokeCounts?.[c] ?? 0, cmd);
}

async function emitEvent(page: import("@playwright/test").Page, event: string) {
  await page.evaluate((ev) =>
    window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: ev, payload: null }),
    event,
  );
}

test("HUD re-fetches get_today_status when targets:changed fires", async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/hud.html");
  await page.waitForSelector(".hud");
  await expect(page.getByText("Quick Open File")).toBeVisible();

  await installInvokeSpy(page);
  const before = await getCount(page, "get_today_status");

  await emitEvent(page, "targets:changed");

  await expect.poll(() => getCount(page, "get_today_status")).toBeGreaterThan(before);
});

test("HUD re-fetches get_today_status when schedule:updated fires", async ({ page }) => {
  await injectTauriMock(page);
  await page.goto("/hud.html");
  await page.waitForSelector(".hud");
  await expect(page.getByText("Quick Open File")).toBeVisible();

  await installInvokeSpy(page);
  const before = await getCount(page, "get_today_status");

  await emitEvent(page, "schedule:updated");

  await expect.poll(() => getCount(page, "get_today_status")).toBeGreaterThan(before);
});
