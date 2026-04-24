import { useState, useEffect, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { useTargets } from "../hooks/useTargets";
import { pickActionLabel } from "../lib/actionLabel";
import { invokeWithRetry } from "../lib/invokeWithRetry";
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

interface HeroProps {
  stats: StreakStats;
}

function StreakHero({ stats }: HeroProps) {
  const { t } = useTranslation();
  const items: Array<{ label: string; value: number }> = [
    { label: t("history.streakCurrent"), value: stats.current },
    { label: t("history.streakTotal"), value: stats.total_days },
    { label: t("history.streakLongest"), value: stats.longest },
  ];
  return (
    <div className="streak-hero">
      {items.map((item, i) => (
        <div key={item.label} className="streak-stat" style={{ ["--index" as string]: i }}>
          <span className="streak-stat-value">{item.value}</span>
          <span className="streak-stat-label">{item.label}</span>
        </div>
      ))}
      <div className="streak-hero-spacer" />
      <div className="history-legend" aria-hidden>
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

interface CalendarProps {
  selected: string | null;
  onSelect: (date: string) => void;
  checkedDates: Set<string>;
  completeDates: Set<string>;
}

function CheckinCalendar({ selected, onSelect, checkedDates, completeDates }: CalendarProps) {
  const { t, i18n } = useTranslation();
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

  const formatDate = (iso: string) => {
    const [y, m, d] = iso.split("-").map((x) => parseInt(x, 10));
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(i18n.language === "zh" ? "zh-CN" : "en-US", {
      month: "short",
      day: "numeric",
    });
  };

  return (
    <div className="history-calendar">
      <div className="history-calendar-grid">
        {days.map((day) => {
          const full = completeDates.has(day);
          const partial = !full && checkedDates.has(day);
          const isToday = day === today;
          const isSelected = day === selected;
          const status = full
            ? t("history.legendFull")
            : partial
              ? t("history.legendPartial")
              : t("history.legendNone");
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
              aria-current={isSelected ? "date" : undefined}
              aria-label={`${formatDate(day)} — ${status}`}
            >
              {parseInt(day.slice(8), 10)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function KeyChips({ keys, pattern }: { keys: string[][]; pattern: import("../types").ShortcutPattern }) {
  const { t } = useTranslation();
  if (!keys.length || !keys[0]?.length) return null;

  const resolved = pattern ?? (keys.length > 1 ? "sequence" : "chord");

  if (resolved === "double_tap") {
    const k = keys[0]?.[0] ?? "";
    return (
      <span className="drill-keys" aria-label={t("keys.doubleTapAria", { key: k })}>
        <kbd className="drill-keycap">{k}</kbd>
        <span aria-hidden="true" className="drill-keys-sep drill-keys-sep--dot">·</span>
        <kbd className="drill-keycap">{k}</kbd>
        <span aria-hidden="true" className="drill-keys-x2">×2</span>
      </span>
    );
  }

  if (resolved === "sequence") {
    const combos = keys.map((g) => g.join(" ")).join(t("keys.then"));
    return (
      <span className="drill-keys" aria-label={t("keys.sequenceAria", { combos })}>
        {keys.map((group, gi) => (
          <span key={gi} className="drill-keys-group">
            {gi > 0 && <span aria-hidden="true" className="drill-keys-sep">→</span>}
            {group.map((k, i) => (
              <kbd key={`${k}-${i}`} className="drill-keycap">{k}</kbd>
            ))}
          </span>
        ))}
      </span>
    );
  }

  // chord (and hold fallback — no hold-using shortcut data exists today;
  // revisit when first hold app lands).
  return (
    <span className="drill-keys" aria-label={t("history.drillKeysAria")}>
      {(keys[0] ?? []).map((k, i) => (
        <kbd key={`${k}-${i}`} className="drill-keycap">{k}</kbd>
      ))}
    </span>
  );
}

function MiniBars({ data }: { data: ShortcutHistoryDay[] }) {
  const max = Math.max(1, ...data.map((d) => d.checkin_count));
  return (
    <span className="drill-bars" aria-hidden>
      {data.map((d) => {
        const h = d.checkin_count > 0 ? Math.max(2, (d.checkin_count / max) * 12) : 1;
        const cls = [
          "drill-bar",
          d.checkin_count === 0 ? "drill-bar--empty" : "",
        ].filter(Boolean).join(" ");
        return <span key={d.date} className={cls} style={{ height: `${h}px` }} />;
      })}
    </span>
  );
}

function ShortcutRow({
  entry,
  index,
}: {
  entry: DayDetailEntry;
  index: number;
}) {
  const { t, i18n } = useTranslation();
  const [history, setHistory] = useState<ShortcutHistoryDay[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    invoke<ShortcutHistoryDay[]>("get_shortcut_history_cmd", {
      shortcutId: entry.shortcut_id,
      days: 30,
    })
      .then((rows) => { if (!cancelled) setHistory(rows); })
      .catch((e) => console.error("get_shortcut_history_cmd failed:", e));
    return () => { cancelled = true; };
  }, [entry.shortcut_id]);

  const actionName = pickActionLabel(entry, i18n.language);
  const missed = entry.scheduled && entry.checkin_count === 0;
  const offplan = !entry.scheduled;

  return (
    <li className="drill-row" style={{ ["--index" as string]: index }}>
      <div className="drill-row-main">
        <div className="drill-row-line">
          <span className="drill-row-action" title={actionName}>{actionName}</span>
          <KeyChips keys={entry.keys} pattern={entry.pattern} />
        </div>
        <div className="drill-row-line drill-row-line--sub">
          <span className="drill-row-app">{entry.app}</span>
          {missed && <span className="drill-row-tag drill-row-tag--missed">{t("history.drillItemMissed")}</span>}
          {offplan && <span className="drill-row-tag drill-row-tag--offplan">{t("history.drillItemUnscheduled")}</span>}
        </div>
      </div>
      <div className="drill-row-side">
        {history ? <MiniBars data={history} /> : <span className="drill-bars-skeleton" />}
        <span className={`drill-count${entry.checkin_count === 0 ? " drill-count--zero" : ""}${offplan ? " drill-count--offplan" : ""}`}>
          <span className="drill-count-value">{entry.checkin_count}</span>
          <span className="drill-count-unit">×</span>
        </span>
      </div>
    </li>
  );
}

interface DrillRailProps {
  selectedDate: string | null;
}

function DrillRail({ selectedDate }: DrillRailProps) {
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState<DayDetailEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!selectedDate) { setItems([]); return; }
    let cancelled = false;
    setLoading(true);
    invoke<DayDetailEntry[]>("get_day_detail_cmd", { date: selectedDate })
      .then((rows) => { if (!cancelled) setItems(rows); })
      .catch((e) => console.error("get_day_detail_cmd failed:", e))
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedDate]);

  const formatDate = (iso: string) => {
    const [y, m, d] = iso.split("-").map((x) => parseInt(x, 10));
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(i18n.language === "zh" ? "zh-CN" : "en-US", {
      month: "short",
      day: "numeric",
      weekday: "short",
    });
  };

  if (!selectedDate) {
    return (
      <aside className="drill-rail drill-rail--empty">
        <div className="drill-empty-icon" aria-hidden>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="4" width="18" height="17" rx="2.5" />
            <path d="M3 9h18M8 2v4M16 2v4" />
          </svg>
        </div>
        <div className="drill-empty-title">{t("history.drillEmptyTitle")}</div>
        <div className="drill-empty-hint">{t("history.drillEmptyHint")}</div>
      </aside>
    );
  }

  const total = items.reduce((acc, it) => acc + it.checkin_count, 0);
  const checkedIn = items.filter((it) => it.checkin_count > 0).length;

  return (
    <aside className="drill-rail" key={selectedDate}>
      <header className="drill-header">
        <div className="drill-header-row">
          <h3 className="drill-title">{formatDate(selectedDate)}</h3>
          {!loading && items.length > 0 && (
            <div className="drill-summary">
              <span className="drill-metric"><span className="drill-metric-value">{checkedIn}</span><span className="drill-metric-label">/{items.length}</span></span>
              <span className="drill-metric"><span className="drill-metric-value">{total}</span><span className="drill-metric-label">×</span></span>
            </div>
          )}
        </div>
      </header>
      <div className="drill-scroll">
        {loading ? (
          <div className="drill-skeleton-list">
            {[0, 1, 2].map((i) => <div key={i} className="drill-skeleton-row" style={{ ["--index" as string]: i }} />)}
          </div>
        ) : items.length === 0 ? (
          <div className="drill-nothing">{t("history.drillNothing")}</div>
        ) : (
          <ul className="drill-list">
            {items.map((entry, i) => (
              <ShortcutRow key={entry.shortcut_id} entry={entry} index={i} />
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

export function History() {
  const { t } = useTranslation();
  const { targets, loading: targetsLoading } = useTargets();
  const [selected, setSelected] = useState<string | null>(null);
  const [stats, setStats] = useState<StreakStats>({ current: 0, longest: 0, total_days: 0 });
  const [checkedDates, setCheckedDates] = useState<Set<string>>(new Set());
  const [completeDates, setCompleteDates] = useState<Set<string>>(new Set());

  const reload = useCallback(() => {
    invokeWithRetry<StreakStats>("get_streak_stats_cmd")
      .then(setStats)
      .catch((e) => console.error("get_streak_stats_cmd failed:", e));
    invokeWithRetry<string[]>("get_checkin_calendar_cmd")
      .then((dates) => setCheckedDates(new Set(dates)))
      .catch((e) => console.error("get_checkin_calendar_cmd failed:", e));
    invokeWithRetry<string[]>("get_complete_days_cmd")
      .then((dates) => setCompleteDates(new Set(dates)))
      .catch((e) => console.error("get_complete_days_cmd failed:", e));
  }, []);

  useEffect(() => { reload(); }, [reload]);
  useRefreshOnEvents(reload);

  if (targetsLoading) return <div className="page dim">{t("common.loading")}</div>;

  return (
    <div className="page history-page">
      <h2 className="history-title">{t("history.title")}</h2>
      <StreakHero stats={stats} />
      <div className="history-body">
        <CheckinCalendar
          selected={selected}
          onSelect={setSelected}
          checkedDates={checkedDates}
          completeDates={completeDates}
        />
        <DrillRail selectedDate={selected} />
      </div>
      {targets.length === 0 && (
        <p className="history-empty-hint">{t("history.emptyHint")}</p>
      )}
    </div>
  );
}
