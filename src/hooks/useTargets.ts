import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ShortcutTarget, ShortcutInfo } from "../types";
import { currentPlatform } from "../lib/platform";

export function useTargets() {
  const [targets, setTargets] = useState<ShortcutTarget[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const result = await invoke<ShortcutTarget[]>("get_active_targets");
      setTargets(result);
    } catch (e) {
      console.error("get_active_targets failed:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unlistenMatch: (() => void) | undefined;
    let unlistenChanged: (() => void) | undefined;

    (async () => {
      await refresh();
      if (cancelled) return;
      unlistenMatch = await listen<string>("shortcut-matched", () => {
        refresh();
      });
      if (cancelled) { unlistenMatch(); }
    })();

    // Also refresh when targets are added/removed from any window
    listen("targets:changed", () => {
      if (!cancelled) refresh();
    }).then((fn) => {
      unlistenChanged = fn;
      if (cancelled) fn();
    });

    return () => {
      cancelled = true;
      unlistenMatch?.();
      unlistenChanged?.();
    };
  }, [refresh]);

  const addTarget = useCallback(
    async (shortcut: ShortcutInfo) => {
      try {
        await invoke("add_target_cmd", {
          shortcutId: shortcut.id,
          app: shortcut.app,
          platform: currentPlatform(),
        });
        await refresh();
      } catch (e) {
        console.error("add_target_cmd failed:", e);
        throw new Error(`Failed to add target: ${e}`);
      }
    },
    [refresh]
  );

  const archiveTarget = useCallback(
    async (target_id: string) => {
      try {
        await invoke("archive_target_cmd", { targetId: target_id });
        await refresh();
      } catch (e) {
        console.error("archive_target_cmd failed:", e);
        throw new Error(`Failed to archive target: ${e}`);
      }
    },
    [refresh]
  );

  return { targets, loading, addTarget, archiveTarget, refresh };
}
