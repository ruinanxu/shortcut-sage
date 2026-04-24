import { useState, useEffect } from "react";
import { invokeWithRetry } from "../lib/invokeWithRetry";
import type { ShortcutInfo } from "../types";
import { getLibraryDefaultApp } from "./useDefaultTarget";

export interface AppInfo {
  id: string;
  name: string;
  platform: string;
}

export function useLibrary() {
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [selectedAppId, setSelectedAppId] = useState<string>("");
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [appsLoading, setAppsLoading] = useState(true);
  const [shortcutsLoading, setShortcutsLoading] = useState(false);

  useEffect(() => {
    invokeWithRetry<AppInfo[]>("list_apps_cmd")
      .then((list) => {
        setApps(list);
        if (list.length === 0) return;
        const preferred = getLibraryDefaultApp();
        const initial =
          (preferred && list.find((a) => a.id === preferred)?.id) ?? list[0].id;
        setSelectedAppId(initial);
      })
      .catch((e) => console.error("list_apps_cmd failed:", e))
      .finally(() => setAppsLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedAppId) return;
    setShortcutsLoading(true);
    invokeWithRetry<ShortcutInfo[]>("list_shortcuts_by_app_cmd", { appId: selectedAppId })
      .then(setShortcuts)
      .catch((e) => console.error("list_shortcuts_by_app_cmd failed:", e))
      .finally(() => setShortcutsLoading(false));
  }, [selectedAppId]);

  return {
    apps,
    selectedAppId,
    setSelectedAppId,
    shortcuts,
    loading: appsLoading || shortcutsLoading,
  };
}
