import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import type { TodayStatus, ShortcutInfo, ShortcutTarget } from "../types";
import { appDisplayName } from "../lib/appNames";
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<number>>(new Set());

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, list, activeTargets] = await Promise.all([
        invoke("ensure_today_schedule").then(() => invoke<TodayStatus>("get_today_status")),
        invoke<ShortcutInfo[]>("list_all_shortcuts_cmd"),
        invoke<ShortcutTarget[]>("get_active_targets"),
      ]);
      setStatus(s);
      setShortcuts(list);
      setTargets(activeTargets);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || "Failed to load");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    let unlistenCheckin: (() => void) | null = null;
    let unlistenTargets: (() => void) | null = null;
    let unlistenSchedule: (() => void) | null = null;

    loadAll();

    // Refresh when window becomes visible (e.g. opened from pill/tray)
    const handleFocus = () => { if (!cancelled) loadAll(); };
    window.addEventListener("focus", handleFocus);

    listen("checkin:recorded", () => {
      if (!cancelled) {
        invoke<TodayStatus>("get_today_status").then(setStatus).catch(console.error);
      }
    }).then((fn) => { unlistenCheckin = fn; if (cancelled) fn(); });

    listen("targets:changed", () => {
      if (!cancelled) loadAll();
    }).then((fn) => { unlistenTargets = fn; if (cancelled) fn(); });

    listen("schedule:updated", () => {
      if (!cancelled) {
        invoke<TodayStatus>("get_today_status").then(setStatus).catch(console.error);
      }
    }).then((fn) => { unlistenSchedule = fn; if (cancelled) fn(); });

    return () => {
      cancelled = true;
      window.removeEventListener("focus", handleFocus);
      unlistenCheckin?.();
      unlistenTargets?.();
      unlistenSchedule?.();
    };
  }, []);

  const handleCheckin = async (slot: number, shortcutId: string) => {
    if (busy.has(slot)) return;
    setBusy((prev) => new Set(prev).add(slot));
    try {
      const s = await invoke<TodayStatus>("record_checkin_cmd", { shortcutId });
      setStatus(s);
    } catch (e) {
      console.error(e);
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(slot);
        return next;
      });
    }
  };

  const handleReplace = async (slot: number) => {
    if (busy.has(slot)) return;
    setBusy((prev) => new Set(prev).add(slot));
    try {
      const s = await invoke<TodayStatus>("replace_today_slot_cmd", { slot });
      setStatus(s);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || "Failed to replace");
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(slot);
        return next;
      });
    }
  };

  const handleRemoveTarget = async (shortcutId: string) => {
    const target = targets.find((t) => t.shortcut_id === shortcutId);
    if (!target) return;
    try {
      await invoke("archive_target_cmd", { targetId: target.id });
      // Refresh handled by targets:changed event
    } catch (e) {
      console.error("archive failed:", e);
    }
  };

  if (loading) return <div className="page dim">{t("common.loading")}</div>;

  if (error) {
    return (
      <div className="today-error">
        <p>{t("today.loadFailed")}</p>
        <p className="today-error-detail">{error}</p>
        <button className="btn" onClick={loadAll}>{t("common.retry")}</button>
      </div>
    );
  }

  // No active targets
  if (targets.length === 0 || !status || status.slots.length === 0) {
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

      {status.is_complete && (
        <div className="today-complete-banner">
          🎉 {t("today.completedToday")}
        </div>
      )}

      <div className="slot-list">
        {status.slots.map((slot) => {
          const sc = shortcuts.find((s) => s.id === slot.shortcut_id);
          const checked = slot.checkin_count > 0;
          const isBusy = busy.has(slot.slot);
          return (
            <div key={slot.slot} className={`slot-card${checked ? ' slot-card--done' : ''}`}>
              <div className="slot-meta">
                {sc && <span className="app-tag">{appDisplayName(sc.app)}</span>}
                {sc && <KeyCombo keys={sc.keys} />}
              </div>
              <div className="slot-name">
                {sc ? (sc.action_zh ?? sc.action) : slot.shortcut_id}
              </div>
              <div className="slot-actions">
                {checked ? (
                  <span className="slot-done">✓ {t("today.checkedIn")} ({slot.checkin_count})</span>
                ) : (
                  <>
                    <button
                      className="btn"
                      onClick={() => handleCheckin(slot.slot, slot.shortcut_id)}
                      disabled={isBusy}
                    >
                      {t("today.checkin")}
                    </button>
                    <button
                      className="btn ghost"
                      onClick={() => handleReplace(slot.slot)}
                      disabled={isBusy}
                    >
                      ↻ {t("today.replace")}
                    </button>
                    <button
                      className="btn ghost"
                      onClick={() => handleRemoveTarget(slot.shortcut_id)}
                      disabled={isBusy}
                      style={{ color: "var(--warn)" }}
                    >
                      ✕ {t("target.archive")}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="streak-row">
        <div className="stat-item">
          <span className="stat-value">🔥 {status.streak}</span>
          <span className="stat-label">{t("today.streak")}</span>
        </div>
        <div className="streak-sep" />
        <div className="stat-item">
          <span className="stat-value">
            {status.slots.filter((s) => s.checkin_count > 0).length}/{status.slots.length}
          </span>
          <span className="stat-label">{t("today.todayProgress")}</span>
        </div>
      </div>

      <div className="action-buttons">
        <button className="btn ghost" onClick={() => onNavigate("history")}>
          {t("today.viewHistory")}
        </button>
      </div>
    </div>
  );
}
