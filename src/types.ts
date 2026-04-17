export interface ShortcutTarget {
  id: string;
  shortcut_id: string;
  app: string;
  platform: string;
  added_at: string;
  status: string;
}

export interface UsageRecord {
  shortcut_id: string;
  date: string;
  hits: number;
  misses: number;
}

export interface ShortcutInfo {
  id: string;
  action: string;
  action_zh: string | null;
  keys: string[];
  category: string;
  difficulty: number;
}

export interface Recommendation {
  shortcut_id: string;
  action: string;
  action_zh: string | null;
  keys: string[];
  category: string;
  difficulty: number;
  reason: "new_user" | "low_usage";
}
