import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { useTargets } from "../hooks/useTargets";
import type { StreakStats } from "../types";
import "./History.css";

const REFRESH_EVENTS = ["checkin:recorded", "schedule:updated", "day:rolled"] as const;

function useRefreshOnEvents(reload: () => void) {
  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];
    for (const ev of REFRESH_EVENTS) {
      listen(ev, () => { if (!cancelled) reload(); })
        .then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });
    }
    return () => { cancelled = true; for (const u of unlisteners) u(); };
  }, [reload]);
}

function StreakHero() {
  const { t } = useTranslation();
  const [stats, setStats] = useState<StreakStats>({ current: 0, longest: 0, total_days: 0 });

  const reload = useCallback(() => {
    invoke<StreakStats>("get_streak_stats_cmd")
      .then(setStats)
      .catch((e) => console.error("get_streak_stats_cmd failed:", e));
  }, []);

  useEffect(() => { reload(); }, [reload]);
  useRefreshOnEvents(reload);

  const items: Array<{ label: string; value: number }> = [
    { label: t("history.streakCurrent"), value: stats.current },
    { label: t("history.streakTotal"), value: stats.total_days },
    { label: t("history.streakLongest"), value: stats.longest },
  ];

  return (
    <div className="streak-hero">
      {items.map((item, i) => (
        <div key={item.label} className="streak-stat" style={{ ["--index" as string]: i }}>
          <div className="streak-stat-label">{item.label}</div>
          <div className="streak-stat-row">
            <span className="streak-stat-value">{item.value}</span>
            <span className="streak-stat-unit">{t("history.streakUnit")}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function CheckinCalendar() {
  const { t } = useTranslation();
  const [checkedDates, setCheckedDates] = useState<Set<string>>(new Set());
  const [completeDates, setCompleteDates] = useState<Set<string>>(new Set());

  const reload = useCallback(() => {
    invoke<string[]>("get_checkin_calendar_cmd")
      .then((dates) => setCheckedDates(new Set(dates)))
      .catch((e) => console.error("get_checkin_calendar_cmd failed:", e));
    invoke<string[]>("get_complete_days_cmd")
      .then((dates) => setCompleteDates(new Set(dates)))
      .catch((e) => console.error("get_complete_days_cmd failed:", e));
  }, []);

  useEffect(() => { reload(); }, [reload]);
  useRefreshOnEvents(reload);

  const localDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const days: string[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(localDate(d));
  }
  const today = localDate(new Date());

  return (
    <div className="history-calendar">
      <div className="history-calendar-label">{t("history.calendar")}</div>
      <div className="history-calendar-grid">
        {days.map((day) => {
          const full = completeDates.has(day);
          const partial = !full && checkedDates.has(day);
          const isToday = day === today;
          const cls = [
            "history-cell",
            full ? "history-cell--full" : "",
            partial ? "history-cell--partial" : "",
            isToday ? "history-cell--today" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <div key={day} title={day} className={cls}>
              {parseInt(day.slice(8), 10)}
            </div>
          );
        })}
      </div>
      <div className="history-legend">
        <span className="history-legend-item">
          <span className="history-legend-swatch history-legend-swatch--none" />
          {t("history.legendNone")}
        </span>
        <span className="history-legend-item">
          <span className="history-legend-swatch history-legend-swatch--partial" />
          {t("history.legendPartial")}
        </span>
        <span className="history-legend-item">
          <span className="history-legend-swatch history-legend-swatch--full" />
          {t("history.legendFull")}
        </span>
      </div>
    </div>
  );
}

export function History() {
  const { t } = useTranslation();
  const { targets, loading: targetsLoading } = useTargets();

  if (targetsLoading) return <div className="page dim">{t("common.loading")}</div>;

  return (
    <div className="page">
      <h2>{t("history.title")}</h2>
      <StreakHero />
      <CheckinCalendar />
      {targets.length === 0 && (
        <p className="history-empty-hint">{t("history.emptyHint")}</p>
      )}
    </div>
  );
}
