import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import type { TodayStatus, ShortcutInfo, ShortcutTarget, Recommendation } from "../types";
import { appDisplayName } from "../lib/appNames";
import { currentPlatform } from "../lib/platform";
import { pickReplacementShortcutId } from "../lib/pickReplacement";
import { KeyBadge } from "../components/KeyBadge";
import "./Today.css";

interface TodayProps {
  onNavigate: (tab: string) => void;
}

/* ── SVG icons (replacing emoji per taste ANTI-EMOJI policy) ── */

function FlameIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="flame-icon">
      <path
        d="M8 1C8 1 3 6 3 9.5C3 12.5 5.2 14.5 8 14.5C10.8 14.5 13 12.5 13 9.5C13 6 8 1 8 1Z"
        fill="#f97316"
        opacity="0.9"
      />
      <path
        d="M8 6C8 6 5.5 8.5 5.5 10.2C5.5 11.8 6.6 12.8 8 12.8C9.4 12.8 10.5 11.8 10.5 10.2C10.5 8.5 8 6 8 6Z"
        fill="#fbbf24"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path d="M3 7.5L5.5 10L11 4" stroke="#4ade80" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function TargetIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {/* Target: 5 alternating rings (emoji 🎯 style) */}
      <circle cx="11" cy="13" r="9.5" fill="#ef4444" />
      <circle cx="11" cy="13" r="7.5" fill="#fff" />
      <circle cx="11" cy="13" r="5.5" fill="#ef4444" />
      <circle cx="11" cy="13" r="3.5" fill="#fff" />
      <circle cx="11" cy="13" r="1.5" fill="#ef4444" />
      {/* Arrow shaft (blue, from upper-right into bullseye) */}
      <path
        d="M11 13 L21.5 2.5"
        stroke="#3b82f6"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Arrow head (darker blue tip at bullseye) */}
      <path
        d="M11 13 L13.2 11.8 L12.2 10.8 Z"
        fill="#1d4ed8"
      />
      {/* Arrow fletching (blue tail, two vanes) */}
      <path
        d="M21.5 2.5 L19 3 L19.5 5 Z"
        fill="#2563eb"
      />
      <path
        d="M21.5 2.5 L21 5 L19 4.5 Z"
        fill="#60a5fa"
      />
    </svg>
  );
}

/* ── Onboarding (cold start) ── */

function OnboardingCard({ onNavigate, t }: {
  onNavigate: (tab: string) => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    invoke<Recommendation[]>("get_recommendations_cmd")
      .then(setRecs)
      .catch(() => {});
  }, []);

  const handleQuickAdd = useCallback(async (rec: Recommendation) => {
    setAddingId(rec.shortcut_id);
    try {
      await invoke("add_target_cmd", {
        shortcutId: rec.shortcut_id,
        app: rec.app,
        platform: currentPlatform(),
      });
      setAddedIds((prev) => new Set(prev).add(rec.shortcut_id));
    } catch (e) {
      console.error(e);
    } finally {
      setAddingId(null);
    }
  }, []);

  return (
    <div className="onboarding">
      <div className="onboarding-hero">
        <h3 className="onboarding-title"><TargetIcon /> {t("today.emptyTitle")}</h3>
        <p className="onboarding-desc">{t("today.emptyDesc")}</p>
      </div>

      {recs.length > 0 && (
        <div className="onboarding-recs">
          <div className="onboarding-recs-label">{t("today.emptyQuickAdd")}</div>
          {recs.map((rec) => {
            const added = addedIds.has(rec.shortcut_id);
            const loading = addingId === rec.shortcut_id;
            return (
              <div key={rec.shortcut_id} className="onboarding-rec-row">
                <div className="onboarding-rec-info">
                  <KeyBadge keys={rec.keys} />
                  <span className="onboarding-rec-name">
                    {rec.action_zh ?? rec.action}
                  </span>
                </div>
                {added ? (
                  <span className="onboarding-added"><CheckIcon /> {t("library.added")}</span>
                ) : (
                  <button
                    className="btn btn-sm"
                    onClick={() => handleQuickAdd(rec)}
                    disabled={loading}
                  >
                    {loading ? "..." : t("library.addTarget")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="onboarding-footer">
        <button className="btn ghost" onClick={() => onNavigate("library")}>
          {t("today.emptyAction")}
        </button>
        <span className="onboarding-tip">{t("today.emptyTip")}</span>
      </div>
    </div>
  );
}

/* ── Main Today component ── */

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
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || "Checkin failed");
      setTimeout(() => setError(null), 3000);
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
      const usedIds = (status?.slots ?? []).map((s) => s.shortcut_id);
      const pick = await pickReplacementShortcutId(usedIds);
      if (!pick) {
        setError(t("today.replaceNoCandidate"));
        return;
      }
      const s = await invoke<TodayStatus>("replace_today_slot_cmd", {
        slot,
        shortcutId: pick.id,
        app: pick.app,
        platform: currentPlatform(),
      });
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
    } catch (e) {
      console.error("remove failed:", e);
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

  // No active targets — onboarding
  if (targets.length === 0 || !status || status.slots.length === 0) {
    return (
      <div className="page">
        <h2>{t("today.title")}</h2>
        <OnboardingCard onNavigate={onNavigate} t={t} />
      </div>
    );
  }

  const doneCount = status.slots.filter((s) => s.checkin_count > 0).length;
  const totalCount = status.slots.length;
  const progressPct = totalCount > 0 ? (doneCount / totalCount) * 100 : 0;

  return (
    <div className="page">
      <h2>{t("today.title")}</h2>

      {/* ── Header: streak + progress ── */}
      <header className="today-header">
        <div className="today-header-left">
          <div className="streak-badge">
            <FlameIcon />
            <span className="streak-num">{status.streak}</span>
            <span className="streak-label">{t("today.streak")}</span>
          </div>
        </div>
        <div className="today-header-right">
          <span className="progress-text">{doneCount}/{totalCount}</span>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </header>

      {status.is_complete && (
        <div className="today-complete-banner">
          <CheckIcon />
          <span>{t("today.completedToday")}</span>
        </div>
      )}

      {/* ── Slot list ── */}
      <div className="slot-list" role="list">
        {status.slots.map((slot, idx) => {
          const sc = shortcuts.find((s) => s.id === slot.shortcut_id);
          const checked = slot.checkin_count > 0;
          const isBusy = busy.has(slot.slot);
          return (
            <div
              key={slot.slot}
              className={`slot-row${checked ? " slot-row--done" : ""}`}
              style={{ "--index": idx } as React.CSSProperties}
              role="listitem"
            >
              {/* Left indicator */}
              <div className={`slot-indicator${checked ? " slot-indicator--checked" : ""}`} />

              {/* Content */}
              <div className="slot-content">
                <div className="slot-top-line">
                  {sc && <span className={`app-tag app-tag--${sc.app}`}>{appDisplayName(sc.app)}</span>}
                  {sc && <KeyBadge keys={sc.keys} />}
                </div>
                <div className="slot-action-name">
                  {sc ? (sc.action_zh ?? sc.action) : slot.shortcut_id}
                </div>
              </div>

              {/* Actions */}
              <div className="slot-actions">
                {checked ? (
                  <>
                    <span className="slot-done-badge">
                      <CheckIcon />
                      <span>{t("today.checkedIn")}</span>
                      {slot.checkin_count > 1 && (
                        <span className="slot-done-count">{slot.checkin_count}</span>
                      )}
                    </span>
                    <button
                      className="btn ghost btn-sm slot-remove-btn"
                      onClick={() => handleRemoveTarget(slot.shortcut_id)}
                      disabled={isBusy}
                    >
                      {t("target.archive")}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="btn btn-sm"
                      onClick={() => handleCheckin(slot.slot, slot.shortcut_id)}
                      disabled={isBusy}
                    >
                      {t("today.checkin")}
                    </button>
                    <button
                      className="btn ghost btn-sm"
                      onClick={() => handleReplace(slot.slot)}
                      disabled={isBusy}
                    >
                      {t("today.replace")}
                    </button>
                    <button
                      className="btn ghost btn-sm slot-remove-btn"
                      onClick={() => handleRemoveTarget(slot.shortcut_id)}
                      disabled={isBusy}
                    >
                      {t("target.archive")}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Footer ── */}
      <div className="today-footer">
        <div className="today-footer-actions">
          <button className="btn ghost btn-sm" onClick={() => onNavigate("library")}>
            {t("today.emptyAction")}
          </button>
          <button className="btn ghost btn-sm" onClick={() => onNavigate("history")}>
            {t("today.viewHistory")}
          </button>
        </div>
        <p className="today-tip">{t("today.emptyTip")}</p>
      </div>
    </div>
  );
}
