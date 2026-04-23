import { invoke } from "@tauri-apps/api/core";
import { getLibraryDefaultApp } from "../hooks/useDefaultTarget";
import type { ShortcutInfo } from "../types";

interface AppEntry {
  id: string;
}

export interface ReplacementPick {
  id: string;
  app: string;
}

/**
 * Pick a random shortcut from the user's preferred app library that is not
 * currently used by today's slots. Returns null if the candidate pool is empty
 * (e.g. the chosen app has fewer shortcuts than today's slot count).
 *
 * Source of "preferred app": Settings page localStorage (`default_app`), with
 * fallback to the first app reported by `list_apps_cmd`.
 */
export async function pickReplacementShortcutId(
  excludeIds: Iterable<string>
): Promise<ReplacementPick | null> {
  let appId = getLibraryDefaultApp();
  if (!appId) {
    const apps = await invoke<AppEntry[]>("list_apps_cmd");
    appId = apps[0]?.id ?? null;
  }
  if (!appId) return null;

  const shortcuts = await invoke<ShortcutInfo[]>("list_shortcuts_by_app_cmd", { appId });
  const exclude = new Set(excludeIds);
  const pool = shortcuts.filter((s) => !exclude.has(s.id));
  if (pool.length === 0) return null;
  const idx = Math.floor(Math.random() * pool.length);
  const picked = pool[idx];
  return { id: picked.id, app: picked.app };
}
