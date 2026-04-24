import { invoke as tauriInvoke } from "@tauri-apps/api/core";

const TRANSIENT_PATTERNS = [
  "state not managed",
  "you must call `.manage()`",
];

function isTransientStartupError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return TRANSIENT_PATTERNS.some((p) => msg.includes(p));
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Invoke a Tauri command, retrying transient startup errors.
 *
 * The webview can fire its first `invoke` before `setup()` finishes
 * `app.manage(conn)` (DB open + migrations on cold start can take a few
 * hundred ms; under Windows Defender real-time scan post-install, even
 * longer). When that happens Tauri returns "state not managed for field …".
 * Once setup completes the state is permanent, so exponential backoff
 * masks the race without papering over real failures.
 *
 * Use this for **mount-time** invokes only. User-triggered calls (button
 * clicks etc.) should stay on plain `invoke` — silent retry there would
 * hide real bugs.
 */
export async function invokeWithRetry<T>(
  cmd: string,
  args?: Record<string, unknown>,
  attempts = 4,
  baseDelayMs = 200,
): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    try {
      return await tauriInvoke<T>(cmd, args);
    } catch (e) {
      if (!isTransientStartupError(e) || i === attempts - 1) throw e;
      await sleep(baseDelayMs * 2 ** i);
    }
  }
  // Unreachable: the loop either returns or throws on every iteration.
  throw new Error("invokeWithRetry: exhausted attempts");
}
