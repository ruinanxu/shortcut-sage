import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ShortcutInfo, Recommendation } from "../types";

export function useShortcuts() {
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    Promise.all([
      invoke<ShortcutInfo[]>("list_shortcuts_cmd"),
      invoke<Recommendation[]>("get_recommendations_cmd"),
    ])
      .then(([s, r]) => {
        setShortcuts(s);
        setRecommendations(r);
      })
      .catch((e) => {
        console.error("shortcuts load failed:", e);
        setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => setLoading(false));
  }, []);

  return { shortcuts, recommendations, loading, error };
}
