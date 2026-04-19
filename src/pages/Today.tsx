import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import type { TodayStatus, ShortcutInfo, ShortcutTarget, ScheduleStrategy } from "../types";
import "./Today.css";

interface TodayProps {
  onNavigate: (tab: string) => void;
}

function KeyCombo({ keys }: { keys: string[] }) {
  return (
    <div className="key-display">
      {keys.map((k, i) => (
        <span key={i}>
          {i > 0 && <span className="key-sep">+</span>}
          <span className="key-token">{k}</span>
        </span>
      ))}
    </div>
  );
}

export function Today({ onNavigate }: TodayProps) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [targets, setTargets] = useState<ShortcutTarget[]>([]);
  const [strategy, setStrategy] = useState<ScheduleStrategy>("sequential");
  const [loading, setLoading] = useState(true);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justCheckedIn, setJustCheckedIn] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);

  const loadStatus = async () => {
    setError(null);
    try {
      const s = await invoke<TodayStatus>("get_today_status");
      setStatus(s);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || "Failed to load");
      console.error(e);
    }
  };

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      await invoke("ensure_today_schedule");
      const [s, list, activeTargets, strat] = await Promise.all([
        invoke<TodayStatus>("get_today_status"),
        invoke<ShortcutInfo[]>("list_shortcuts_cmd"),
        invoke<ShortcutTarget[]>("get_active_targets"),
        invoke<string>("get_schedule_strategy"),
      ]);
      setStatus(s);
      setShortcuts(list);
      setTargets(activeTargets);
      setStrategy(strat as ScheduleStrategy);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || "Failed to load");
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    let unlistenFn: (() => void) | null = null;

    loadAll();

    listen("checkin:recorded", () => {
      if (!cancelled) {
        loadStatus();
        setJustCheckedIn(true);
        setTimeout(() => setJustCheckedIn(false), 1200);
      }
    }).then((fn) => {
      unlistenFn = fn;
      if (cancelled) fn();
    });

    return () => {
      cancelled = true;
      unlistenFn?.();
    };
  }, []);

  const handleCheckin = async () => {
    if (!status?.schedule || checkingIn) return;
    setCheckingIn(true);
    try {
      await invoke("record_checkin_cmd", { shortcutId: status.schedule.shortcut_id });
      setJustCheckedIn(true);
      setTimeout(() => setJustCheckedIn(false), 2000);
      await loadStatus();
    } catch (e) {
      console.error(e);
    } finally {
      setCheckingIn(false);
    }
  };

  const handleChangeTarget = async () => {
    if (!window.confirm(t("today.confirmChange"))) return;
    setChanging(true);
    try {
      await invoke("change_today_schedule");
      await loadAll();
    } catch (e) {
      setError(t("today.changeFailed"));
      console.error(e);
    } finally {
      setChanging(false);
    }
  };

  const handleManualSelect = async (shortcutId: string) => {
    if (!shortcutId) return;
    setChanging(true);
    try {
      await invoke("set_today_manual", { shortcutId });
      await loadAll();
    } catch (e) {
      setError(t("today.setFailed"));
      console.error(e);
    } finally {
      setChanging(false);
    }
  };

  if (loading) {
    return <div className="page dim">{t("common.loading")}</div>;
  }

  if (error) {
    return (
      <div className="today-error">
        <p>{t("today.loadFailed")}</p>
        <p className="today-error-detail">{error}</p>
        <button className="btn" onClick={loadAll}>{t("common.retry")}</button>
      </div>
    );
  }

  if (shortcuts.length === 0) {
    return (
      <div className="today-page">
        <h2>{t("today.title")}</h2>
        <div className="empty-state">
          <span>{t("today.noShortcuts")}</span>
          <button className="btn" onClick={() => onNavigate("library")}>
            {t("today.goAdd")}
          </button>
        </div>
      </div>
    );
  }

  const todayShortcut = status?.schedule
    ? shortcuts.find((s) => s.id === status.schedule!.shortcut_id)
    : null;

  // Fix #2: When no target is scheduled, show a proper empty state with CTA
  if (!todayShortcut && targets.length === 0) {
    return (
      <div className="today-page">
        <h2>{t("today.title")}</h2>
        <div className="shortcut-card" style={{ textAlign: "center", padding: "40px 24px" }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>🎯</div>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>{t("today.emptyTitle")}</div>
          <div className="dim" style={{ marginBottom: 20 }}>{t("today.emptyDesc")}</div>
          <button className="btn" onClick={() => onNavigate("library")}>
            {t("today.emptyAction")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="today-page">
      <h2>{t("today.title")}</h2>

      <div className={`shortcut-card${justCheckedIn ? ' shortcut-card--pulse' : ''}`}>
        {todayShortcut ? (
          <>
            <KeyCombo keys={todayShortcut.keys} />
            <div className="shortcut-name">
              {todayShortcut.action_zh ?? todayShortcut.action}
            </div>
            <div className="shortcut-app">{t(`category.${todayShortcut.category}`, { defaultValue: todayShortcut.category })}</div>
          </>
        ) : (
          <div className="dim">{t("today.noTarget")}</div>
        )}
      </div>

      {/* Fix #3: Add checkin button directly on Today page */}
      {todayShortcut && (
        <button
          className={`btn${justCheckedIn ? " secondary" : ""}`}
          onClick={handleCheckin}
          disabled={checkingIn || justCheckedIn}
          style={{ width: "100%", padding: "10px 0", fontSize: 15, marginBottom: 8 }}
        >
          {justCheckedIn ? t("today.checkedIn") : t("today.checkin")}
        </button>
      )}

      <p className="today-hint">{t("today.hint")}</p>

      <div className="streak-row">
        <div className="stat-item">
          <span className="stat-value">🔥 {status?.streak ?? 0}</span>
          <span className="stat-label">{t("today.streak")}</span>
        </div>
        <div className="streak-sep" />
        <div className="stat-item">
          <span className="stat-value">{status?.checkin_count ?? 0}</span>
          <span className="stat-label">{t("today.todayCheckins")}</span>
        </div>
      </div>

      <div className="action-buttons">
        {strategy === "manual" ? (
          <select
            className="btn secondary"
            value={status?.schedule?.shortcut_id ?? ""}
            onChange={(e) => handleManualSelect(e.target.value)}
            disabled={changing}
            style={{ opacity: changing ? 0.6 : 1 }}
          >
            <option value="" disabled>{t("today.selectTarget")}</option>
            {targets.map((t) => {
              const info = shortcuts.find((s) => s.id === t.shortcut_id);
              return (
                <option key={t.shortcut_id} value={t.shortcut_id}>
                  {info ? (info.action_zh ?? info.action) : t.shortcut_id}
                </option>
              );
            })}
          </select>
        ) : (
          <button
            className="btn secondary"
            onClick={handleChangeTarget}
            disabled={changing}
            style={{ opacity: changing ? 0.6 : 1 }}
          >
            {changing ? t("today.changing") : t("today.changeTarget")}
          </button>
        )}
        <button className="btn ghost" onClick={() => onNavigate("history")}>
          {t("today.viewHistory")}
        </button>
      </div>
    </div>
  );
}
