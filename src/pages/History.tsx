import { useState, useEffect, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { useTargets } from "../hooks/useTargets";
import type { StreakStats, DayDetailEntry, ShortcutHistoryDay } from "../types";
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

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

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

interface CalendarProps {
  selected: string | null;
  onSelect: (date: string) => void;
}

function CheckinCalendar({ selected, onSelect }: CalendarProps) {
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

  const days = useMemo(() => {
    const out: string[] = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      out.push(localDate(d));
    }
    return out;
  }, []);
  const today = localDate(new Date());

  return (
    <div className="history-calendar">
      <div className="history-calendar-label">{t("history.calendar")}</div>
      <div className="history-calendar-grid">
        {days.map((day) => {
          const full = completeDates.has(day);
          const partial = !full && checkedDates.has(day);
          const isToday = day === today;
          const isSelected = day === selected;
          const cls = [
            "history-cell",
            full ? "history-cell--full" : "",
            partial ? "history-cell--partial" : "",
            isToday ? "history-cell--today" : "",
            isSelected ? "history-cell--selected" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              type="button"
              key={day}
              title={day}
              className={cls}
              onClick={() => onSelect(day)}
              aria-pressed={isSelected}
            >
              {parseInt(day.slice(8), 10)}
            </button>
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

function KeyChips({ keys }: { keys: string[][] }) {
  const { t } = useTranslation();
  const flat = keys.flat();
  if (!flat.length) return null;
  return (
    <span className="drill-keys" aria-label={t("history.drillKeysAria")}>
      {flat.map((k, i) => (
        <kbd key={`${k}-${i}`} className="drill-keycap">{k}</kbd>
      ))}
    </span>
  );
}

function Sparkline({ data }: { data: ShortcutHistoryDay[] }) {
  const { t } = useTranslation();
  const W = 240;
  const H = 56;
  const max = Math.max(1, ...data.map((d) => d.checkin_count));
  const stepX = data.length > 1 ? W / (data.length - 1) : 0;
  const points = data
    .map((d, i) => `${(i * stepX).toFixed(2)},${(H - (d.checkin_count / max) * (H - 4) - 2).toFixed(2)}`)
    .join(" ");
  const areaPath = points
    ? `M0,${H} L${points.split(" ").join(" L")} L${W},${H} Z`
    : "";

  return (
    <svg
      className="drill-sparkline"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={t("history.drillSparklineAria")}
    >
      {areaPath && <path d={areaPath} className="drill-sparkline-area" />}
      {points && <polyline points={points} className="drill-sparkline-line" />}
      {data.map((d, i) =>
        d.checkin_count > 0 ? (
          <circle
            key={d.date}
            cx={(i * stepX).toFixed(2)}
            cy={(H - (d.checkin_count / max) * (H - 4) - 2).toFixed(2)}
            r={1.6}
            className="drill-sparkline-dot"
          />
        ) : null,
      )}
    </svg>
  );
}

interface DrillDayState { mode: "day"; date: string }
interface DrillShortcutState { mode: "shortcut"; date: string; entry: DayDetailEntry }
type DrillState = { mode: "empty" } | DrillDayState | DrillShortcutState;

interface DrillRailProps {
  state: DrillState;
  onSelectShortcut: (entry: DayDetailEntry) => void;
  onBack: () => void;
}

function DrillRail({ state, onSelectShortcut, onBack }: DrillRailProps) {
  const { t, i18n } = useTranslation();
  const [dayItems, setDayItems] = useState<DayDetailEntry[]>([]);
  const [dayLoading, setDayLoading] = useState(false);
  const [history, setHistory] = useState<ShortcutHistoryDay[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Fetch day detail when in "day" mode (and reuse for "shortcut" mode header).
  const dateForDay = state.mode === "empty" ? null : state.date;
  useEffect(() => {
    if (!dateForDay) return;
    let cancelled = false;
    setDayLoading(true);
    invoke<DayDetailEntry[]>("get_day_detail_cmd", { date: dateForDay })
      .then((items) => { if (!cancelled) setDayItems(items); })
      .catch((e) => console.error("get_day_detail_cmd failed:", e))
      .finally(() => { if (!cancelled) setDayLoading(false); });
    return () => { cancelled = true; };
  }, [dateForDay]);

  // Fetch shortcut history when in "shortcut" mode.
  useEffect(() => {
    if (state.mode !== "shortcut") return;
    let cancelled = false;
    setHistoryLoading(true);
    invoke<ShortcutHistoryDay[]>("get_shortcut_history_cmd", {
      shortcutId: state.entry.shortcut_id,
      days: 30,
    })
      .then((rows) => { if (!cancelled) setHistory(rows); })
      .catch((e) => console.error("get_shortcut_history_cmd failed:", e))
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [state]);

  const formatDate = (iso: string) => {
    const [y, m, d] = iso.split("-").map((x) => parseInt(x, 10));
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(i18n.language === "zh" ? "zh-CN" : "en-US", {
      month: "short",
      day: "numeric",
      weekday: "short",
    });
  };

  if (state.mode === "empty") {
    return (
      <aside className="drill-rail drill-rail--empty">
        <div className="drill-empty-icon" aria-hidden>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="4" width="18" height="17" rx="2.5" />
            <path d="M3 9h18M8 2v4M16 2v4" />
          </svg>
        </div>
        <div className="drill-empty-title">{t("history.drillEmptyTitle")}</div>
        <div className="drill-empty-hint">{t("history.drillEmptyHint")}</div>
      </aside>
    );
  }

  if (state.mode === "day") {
    const total = dayItems.reduce((acc, it) => acc + it.checkin_count, 0);
    const checkedIn = dayItems.filter((it) => it.checkin_count > 0).length;
    return (
      <aside className="drill-rail" key={state.date}>
        <header className="drill-header">
          <div className="drill-eyebrow">{t("history.calendar")}</div>
          <h3 className="drill-title">{formatDate(state.date)}</h3>
          {!dayLoading && dayItems.length > 0 && (
            <div className="drill-summary">
              <span className="drill-metric"><span className="drill-metric-value">{checkedIn}</span><span className="drill-metric-label">/{dayItems.length}</span></span>
              <span className="drill-divider" />
              <span className="drill-metric"><span className="drill-metric-value">{total}</span><span className="drill-metric-label">×</span></span>
            </div>
          )}
        </header>
        {dayLoading ? (
          <div className="drill-skeleton-list">
            {[0, 1, 2].map((i) => <div key={i} className="drill-skeleton-row" style={{ ["--index" as string]: i }} />)}
          </div>
        ) : dayItems.length === 0 ? (
          <div className="drill-nothing">{t("history.drillNothing")}</div>
        ) : (
          <ul className="drill-list">
            {dayItems.map((entry, i) => {
              const lang = i18n.language === "zh" && entry.action_zh ? entry.action_zh : entry.action;
              const missed = entry.scheduled && entry.checkin_count === 0;
              const offplan = !entry.scheduled;
              return (
                <li key={entry.shortcut_id} style={{ ["--index" as string]: i }}>
                  <button
                    type="button"
                    className="drill-row"
                    onClick={() => onSelectShortcut(entry)}
                  >
                    <div className="drill-row-main">
                      <div className="drill-row-action">{lang}</div>
                      <div className="drill-row-meta">
                        <span className="drill-row-app">{entry.app}</span>
                        <KeyChips keys={entry.keys} />
                      </div>
                    </div>
                    <div className="drill-row-side">
                      {entry.checkin_count > 0 ? (
                        <span className={`drill-count${offplan ? " drill-count--offplan" : ""}`}>
                          <span className="drill-count-value">{entry.checkin_count}</span>
                          <span className="drill-count-unit">×</span>
                        </span>
                      ) : (
                        <span className="drill-count drill-count--zero">0</span>
                      )}
                      <span className="drill-row-status">
                        {missed
                          ? t("history.drillItemMissed")
                          : offplan
                            ? t("history.drillItemUnscheduled")
                            : entry.checkin_count === 1
                              ? t("history.drillItemCheckinSingular")
                              : t("history.drillItemCheckins", { count: entry.checkin_count })}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
    );
  }

  // shortcut mode
  const lang = i18n.language === "zh" && state.entry.action_zh ? state.entry.action_zh : state.entry.action;
  const totalCheckins = history.reduce((a, b) => a + b.checkin_count, 0);
  const activeDays = history.filter((d) => d.checkin_count > 0).length;
  return (
    <aside className="drill-rail" key={state.entry.shortcut_id}>
      <header className="drill-header">
        <button type="button" className="drill-back" onClick={onBack}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          {t("history.drillBack")}
        </button>
        <div className="drill-eyebrow">{state.entry.app}</div>
        <h3 className="drill-title">{lang}</h3>
        <KeyChips keys={state.entry.keys} />
      </header>
      <div className="drill-trend">
        <div className="drill-trend-label">{t("history.drillTrendTitle")}</div>
        {historyLoading ? (
          <div className="drill-sparkline-skeleton" />
        ) : totalCheckins === 0 ? (
          <div className="drill-trend-empty">{t("history.drillTrendEmpty")}</div>
        ) : (
          <>
            <Sparkline data={history} />
            <div className="drill-trend-total">
              {t("history.drillTrendTotal", { count: totalCheckins, days: activeDays })}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

export function History() {
  const { t } = useTranslation();
  const { targets, loading: targetsLoading } = useTargets();
  const [drill, setDrill] = useState<DrillState>({ mode: "empty" });

  if (targetsLoading) return <div className="page dim">{t("common.loading")}</div>;

  const handleSelectDay = (date: string) => setDrill({ mode: "day", date });
  const handleSelectShortcut = (entry: DayDetailEntry) => {
    if (drill.mode === "empty") return;
    setDrill({ mode: "shortcut", date: drill.date, entry });
  };
  const handleBack = () => {
    if (drill.mode === "shortcut") setDrill({ mode: "day", date: drill.date });
  };

  const selectedDate = drill.mode === "empty" ? null : drill.date;

  return (
    <div className="page history-page">
      <h2>{t("history.title")}</h2>
      <div className="history-layout">
        <div className="history-main">
          <StreakHero />
          <CheckinCalendar selected={selectedDate} onSelect={handleSelectDay} />
          {targets.length === 0 && (
            <p className="history-empty-hint">{t("history.emptyHint")}</p>
          )}
        </div>
        <DrillRail state={drill} onSelectShortcut={handleSelectShortcut} onBack={handleBack} />
      </div>
    </div>
  );
}
