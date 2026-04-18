import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ShortcutTarget } from "../types";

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
    let unlisten: (() => void) | undefined;

    (async () => {
      await refresh();
      if (cancelled) return;
      unlisten = await listen<string>("shortcut-matched", () => {
        refresh();
      });
      if (cancelled) {
        unlisten();
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [refresh]);

  const addTarget = useCallback(
    async (shortcut_id: string, app: string, platform: string) => {
      try {
        await invoke("add_target_cmd", { shortcut_id, app, platform });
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
        await invoke("archive_target_cmd", { target_id });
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
