export interface ShortcutTarget {
  id: string;
  shortcut_id: string;
  app: string;
  platform: "windows" | "macos" | "linux";
  added_at: string;
  status: "active" | "archived";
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
  app: string;
}

export interface Recommendation {
  shortcut_id: string;
  action: string;
  action_zh: string | null;
  keys: string[];
  category: string;
  difficulty: number;
  reason: "new_user" | "low_usage";
  app: string;
}

export interface CheckinRecord {
  id: number;
  shortcut_id: string;
  checked_at: string;
}

export interface SlotStatus {
  slot: number;
  shortcut_id: string;
  strategy: string;
  checkin_count: number;
}

export interface TodayStatus {
  slots: SlotStatus[];
  streak: number;
  is_complete: boolean;
}

export type ScheduleStrategy = "sequential" | "weakest";
