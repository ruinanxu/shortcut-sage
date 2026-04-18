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

export interface DailySchedule {
  date: string;
  shortcut_id: string;
  strategy: string;
}

export interface CheckinRecord {
  id: number;
  shortcut_id: string;
  checked_at: string;
}

export interface TodayStatus {
  schedule: DailySchedule | null;
  checkin_count: number;
  streak: number;
}

export type ScheduleStrategy = "sequential" | "weakest" | "manual";
