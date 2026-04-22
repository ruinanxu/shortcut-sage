import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { useTargets } from "../hooks/useTargets";
import { useShortcuts } from "../hooks/useShortcuts";
import { UsageChart } from "../components/UsageChart";

function CheckinCalendar() {
  const { t } = useTranslation();
  const [checkedDates, setCheckedDates] = useState<Set<string>>(new Set());

  useEffect(() => {
    invoke<string[]>("get_checkin_calendar_cmd")
      .then(dates => setCheckedDates(new Set(dates)))
      .catch(e => console.error("get_checkin_calendar_cmd failed:", e));
  }, []);

  // Build last 30 days newest first
  const days: string[] = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(d.toISOString().slice(0, 10));
  }
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="card">
      <h3>{t("history.calendar")}</h3>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 12 }}>
        {days.map(day => {
          const checked = checkedDates.has(day);
          const isToday = day === today;
          return (
            <div
              key={day}
              title={day}
              style={{
                width: 28,
                height: 28,
                borderRadius: 4,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 11,
                background: checked ? "#4f46e5" : "var(--surface2)",
                color: checked ? "#fff" : "var(--text-dim, #6b7280)",
                outline: isToday ? "2px solid #818cf8" : "none",
                outlineOffset: 1,
              }}
            >
              {parseInt(day.slice(8), 10)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function History() {
  const { t } = useTranslation();
  const { targets, loading: targetsLoading } = useTargets();
  const { shortcuts, loading: shortcutsLoading } = useShortcuts();

  if (targetsLoading || shortcutsLoading) return <div className="page dim">{t("common.loading")}</div>;

  const shortcutMap = new Map(shortcuts.map((s) => [s.id, s]));

  if (targets.length === 0) {
    return (
      <div className="page">
        <h2>{t("history.title")}</h2>
        <CheckinCalendar />
        <p className="dim">{t("history.noTracking")}</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h2>{t("history.title")}</h2>
      <CheckinCalendar />
      {targets.map((t) => {
        const shortcut = shortcutMap.get(t.shortcut_id);
        const label = shortcut?.action_zh ?? shortcut?.action ?? t.shortcut_id;
        return (
          <div key={t.id} className="card">
            <h3>{label}</h3>
            <UsageChart shortcutId={t.shortcut_id} />
          </div>
        );
      })}
    </div>
  );
}
