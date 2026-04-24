export interface ShortcutTarget {
  id: string;
  shortcut_id: string;
  app: string;
  platform: "windows" | "mac";
  added_at: string;
  status: "active" | "archived";
}

export interface UsageRecord {
  shortcut_id: string;
  date: string;
  hits: number;
  misses: number;
}

export type ShortcutPattern = "chord" | "sequence" | "double_tap" | "hold";

export interface ShortcutInfo {
  id: string;
  action: string;
  action_zh: string | null;
  keys: string[][];
  category: string;
  difficulty: number;
  app: string;
  pattern: ShortcutPattern;
}

export interface Recommendation {
  shortcut_id: string;
  action: string;
  action_zh: string | null;
  keys: string[][];
  category: string;
  difficulty: number;
  reason: "new_user" | "low_usage";
  app: string;
  pattern: ShortcutPattern;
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
  is_archived: boolean;
}

export type CelebrationKind = 'None' | 'AllDone' | 'DoneAfterTrim';

export interface TodayStatus {
  slots: SlotStatus[];
  streak: number;
  is_complete: boolean;
  should_celebrate: CelebrationKind;
}

export type ScheduleStrategy = "sequential" | "weakest";

export interface StreakStats {
  current: number;
  longest: number;
  total_days: number;
}

export interface DayDetailEntry {
  shortcut_id: string;
  action: string;
  action_zh: string | null;
  keys: string[][];
  app: string;
  scheduled: boolean;
  checkin_count: number;
  pattern: ShortcutPattern;
}

export interface ShortcutHistoryDay {
  date: string;
  scheduled: boolean;
  checkin_count: number;
}
