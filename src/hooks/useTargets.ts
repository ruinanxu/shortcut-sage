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
    refresh();
    let unlisten: (() => void) | undefined;
    listen<string>("shortcut-matched", () => {
      refresh();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [refresh]);

  const addTarget = useCallback(
    async (shortcut_id: string, app: string, platform: string) => {
      await invoke("add_target_cmd", { shortcut_id, app, platform });
      await refresh();
    },
    [refresh]
  );

  const archiveTarget = useCallback(
    async (target_id: string) => {
      await invoke("archive_target_cmd", { target_id });
      await refresh();
    },
    [refresh]
  );

  return { targets, loading, addTarget, archiveTarget, refresh };
}
