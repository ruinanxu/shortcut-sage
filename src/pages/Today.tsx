import { useEffect, useState, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import type { TodayStatus, ShortcutInfo, ShortcutTarget, Recommendation, CelebrationKind } from "../types";
import { appDisplayName } from "../lib/appNames";
import { currentPlatform } from "../lib/platform";
import { KeyBadge } from "../components/KeyBadge";
import { pickActionLabel } from "../lib/actionLabel";
import { invokeWithRetry } from "../lib/invokeWithRetry";
import "./Today.css";

interface TodayProps {
  onNavigate: (tab: string) => void;
}

const UNDO_TIMEOUT_MS = 10_000;
const MAX_SLOTS = 3;

/* ── SVG icons ── */

function FlameIcon() {
  // Decorative brand icon — fixed orange/yellow palette, not themed.
  return (
    <svg width="20" height="20" viewBox="0 0 16 16" fill="none" className="flame-icon">
      <path d="M8 1C8 1 3 6 3 9.5C3 12.5 5.2 14.5 8 14.5C10.8 14.5 13 12.5 13 9.5C13 6 8 1 8 1Z" fill="#f97316" opacity="0.9"/>
      <path d="M8 6C8 6 5.5 8.5 5.5 10.2C5.5 11.8 6.6 12.8 8 12.8C9.4 12.8 10.5 11.8 10.5 10.2C10.5 8.5 8 6 8 6Z" fill="#fbbf24"/>
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" style={{ color: "var(--success-bright)" }}>
      <path d="M3 7.5L5.5 10L11 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function CelebrateIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 8.5L6.5 12L13 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M3 3L11 11M11 3L3 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
    </svg>
  );
}

function TargetIcon() {
  // Decorative brand icon — hand-tuned red bullseye + 4-tone blue arrow.
  // Intentionally not themed (would muddy the visual identity).
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="13" r="9.5" fill="#ef4444" />
      <circle cx="11" cy="13" r="7.5" fill="#fff" />
      <circle cx="11" cy="13" r="5.5" fill="#ef4444" />
      <circle cx="11" cy="13" r="3.5" fill="#fff" />
      <circle cx="11" cy="13" r="1.5" fill="#ef4444" />
      <path d="M11 13 L21.5 2.5" stroke="#3b82f6" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M11 13 L13.2 11.8 L12.2 10.8 Z" fill="#1d4ed8" />
      <path d="M21.5 2.5 L19 3 L19.5 5 Z" fill="#2563eb" />
      <path d="M21.5 2.5 L21 5 L19 4.5 Z" fill="#60a5fa" />
    </svg>
  );
}

/* ── Onboarding (cold start) ── */

function OnboardingCard({ onNavigate, t, lang }: {
  onNavigate: (tab: string) => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
  lang: string;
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
                  <KeyBadge keys={rec.keys} pattern={rec.pattern} />
                  <span className="onboarding-rec-name">
                    {pickActionLabel(rec, lang)}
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

/* ── Celebration banner (inline, auto-dismisses after 6s) ── */

function CelebrateBanner({ kind, onDismiss, t }: {
  kind: Exclude<CelebrationKind, "None">;
  onDismiss: () => void;
  t: (key: string) => string;
}) {
  useEffect(() => {
    const id = setTimeout(onDismiss, 6000);
    return () => clearTimeout(id);
  }, [onDismiss]);

  const title = kind === "AllDone"
    ? t("today.completedToday")
    : t("today.celebrateDoneAfterTrim");
  const sub = kind === "AllDone"
    ? t("today.celebrateAllDone")
    : t("today.celebrateDoneAfterTrim");

  return (
    <div className="celebrate-banner" role="status" aria-live="polite">
      <span className="celebrate-icon"><CelebrateIcon /></span>
      <div className="celebrate-content">
        <div className="celebrate-title">{title}</div>
        {kind === "AllDone" && <div className="celebrate-sub">{sub}</div>}
      </div>
      <button
        type="button"
        className="celebrate-close"
        onClick={onDismiss}
        aria-label={t("today.celebrateClose")}
      >
        <CloseIcon />
      </button>
    </div>
  );
}

/* ── Undo toast (10s) ── */

function UndoToast({ originalName, onUndo, onDismiss, t }: {
  originalName: string;
  onUndo: () => void;
  onDismiss: () => void;
  t: (key: string) => string;
}) {
  useEffect(() => {
    const id = setTimeout(onDismiss, UNDO_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [onDismiss]);

  return (
    <div className="undo-toast" role="status" aria-live="polite">
      <span className="undo-toast-text">
        <strong>{t("today.swapped")}</strong> {originalName}
      </span>
      <button type="button" className="undo-toast-action" onClick={onUndo}>
        {t("today.undo")}
      </button>
    </div>
  );
}

/* ── Main Today component ── */

interface UndoState {
  swapInSlot: number;
  originalShortcutId: string;
  originalName: string;
}

export function Today({ onNavigate }: TodayProps) {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [targets, setTargets] = useState<ShortcutTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [undo, setUndo] = useState<UndoState | null>(null);
  const [celebrationDismissed, setCelebrationDismissed] = useState(false);
  const lastCelebrationKindRef = useRef<CelebrationKind>("None");

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, list, activeTargets] = await Promise.all([
        invokeWithRetry("ensure_today_schedule").then(() => invokeWithRetry<TodayStatus>("get_today_status")),
        invokeWithRetry<ShortcutInfo[]>("list_all_shortcuts_cmd"),
        invokeWithRetry<ShortcutTarget[]>("get_active_targets"),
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

  // Reset celebration dismissal whenever the kind changes
  useEffect(() => {
    const kind = status?.should_celebrate ?? "None";
    if (kind !== lastCelebrationKindRef.current) {
      lastCelebrationKindRef.current = kind;
      setCelebrationDismissed(false);
    }
  }, [status?.should_celebrate]);

  // Mark celebrated on mount of banner (only after render)
  useEffect(() => {
    const kind = status?.should_celebrate ?? "None";
    if (kind === "None" || celebrationDismissed) return;
    const today = new Date().toISOString().slice(0, 10);
    invoke("mark_celebrated_cmd", { date: today }).catch((e) =>
      console.warn("[today] mark_celebrated_cmd failed:", e),
    );
  }, [status?.should_celebrate, celebrationDismissed]);

  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    loadAll();

    // Sequential reload helper to prevent overlapping loads (AC-19c flicker guard).
    const reloadStatus = () =>
      invoke<TodayStatus>("get_today_status").then(setStatus).catch(console.error);

    listen("checkin:recorded", () => { if (!cancelled) reloadStatus(); })
      .then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    listen("targets:changed", () => { if (!cancelled) loadAll(); })
      .then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    listen("schedule:updated", () => { if (!cancelled) reloadStatus(); })
      .then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    // Cross-midnight: full reload (schedule may have rolled to a new day)
    listen("day:rolled", async () => {
      if (cancelled) return;
      await loadAll();
      setUndo(null);
    }).then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    return () => {
      cancelled = true;
      for (const u of unlisteners) u();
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

  // Swap = backend picks candidate from active pool with global strategy.
  // No-candidate → set inline error with "Go to Library" affordance.
  const handleSwap = async (slot: number, currentShortcutId: string, currentName: string) => {
    if (busy.has(slot)) return;
    setBusy((prev) => new Set(prev).add(slot));
    try {
      const s = await invoke<TodayStatus>("swap_today_slot_cmd", { slot });
      setStatus(s);
      // The swap-in lands at MAX(slot)+1 — pick the largest slot whose
      // shortcut_id changed relative to the previous render. Heuristic: the
      // active row whose slot index is the largest.
      const swapInSlot = s.slots
        .filter((row) => !row.is_archived)
        .reduce((max, row) => (row.slot > max ? row.slot : max), -1);
      if (swapInSlot >= 0) {
        setUndo({
          swapInSlot,
          originalShortcutId: currentShortcutId,
          originalName: currentName,
        });
      }
    } catch (e: unknown) {
      const msg = String(e);
      if (msg.includes("already checked in")) return;
      if (msg === "no_candidates" || msg.includes("no_candidates")) {
        setError(t("today.swapNoCandidate"));
        setTimeout(() => setError(null), 4000);
      } else {
        setError(msg);
        setTimeout(() => setError(null), 3000);
      }
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(slot);
        return next;
      });
    }
  };

  const handleUndoSwap = async () => {
    if (!undo) return;
    const u = undo;
    setUndo(null);
    try {
      const next = await invoke<TodayStatus>("undo_swap_cmd", {
        slot: u.swapInSlot,
        originalShortcutId: u.originalShortcutId,
      });
      setStatus(next);
    } catch (e) {
      console.warn("[today] undo failed:", e);
    }
  };
  // "Skip for today" = remove the slot only, keep target. Done slots hide this button.
  const handleSkipForToday = async (slot: number) => {
    if (busy.has(slot)) return;
    setBusy((prev) => new Set(prev).add(slot));
    try {
      const s = await invoke<TodayStatus>("remove_today_slot_cmd", { slot });
      setStatus(s);
    } catch (e: unknown) {
      const msg = String(e);
      if (msg.includes("already checked in")) return; // silent no-op per spec
      console.error("[today] remove_today_slot failed:", e);
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(slot);
        return next;
      });
    }
  };

  if (loading) return <div className="page dim">{t("common.loading")}</div>;

  if (error && !status) {
    return (
      <div className="today-error">
        <p>{t("today.loadFailed")}</p>
        <p className="today-error-detail">{error}</p>
        <button className="btn" onClick={loadAll}>{t("common.retry")}</button>
      </div>
    );
  }

  // No active targets ever → onboarding.
  if (targets.length === 0) {
    return (
      <div className="page">
        <h2>{t("today.title")}</h2>
        <OnboardingCard onNavigate={onNavigate} t={t} lang={i18n.language} />
      </div>
    );
  }

  // User has targets but trimmed today's schedule down to zero → distinct empty.
  if (!status || status.slots.length === 0) {
    return (
      <div className="page">
        <h2>{t("today.title")}</h2>
        <div className="empty-today">
          <h3 className="empty-today-title">{t("today.emptyTodayTitle")}</h3>
          <p className="empty-today-desc">{t("today.emptyTodayDesc")}</p>
          <button className="btn ghost" onClick={() => onNavigate("library")}>
            {t("today.emptyTodayAction")}
          </button>
        </div>
      </div>
    );
  }

  const doneCount = status.slots.filter((s) => s.checkin_count > 0).length;
  const totalCount = status.slots.length;
  const progressPct = totalCount > 0 ? (doneCount / totalCount) * 100 : 0;
  const isComplete = status.is_complete;
  const activeSlotCount = status.slots.filter((s) => !s.is_archived).length;
  const showAddSlotRow = activeSlotCount > 0 && activeSlotCount < MAX_SLOTS;

  const showCelebration =
    !celebrationDismissed && status.should_celebrate !== "None";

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
            <div
              className={`progress-fill${isComplete ? " progress-fill--complete" : ""}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </header>

      {showCelebration && status.should_celebrate !== "None" && (
        <CelebrateBanner
          kind={status.should_celebrate as Exclude<CelebrationKind, "None">}
          onDismiss={() => setCelebrationDismissed(true)}
          t={t}
        />
      )}

      {error && (
        <div className="today-complete-banner" role="alert" style={{ background: "var(--warn-soft-bg)", borderColor: "var(--warn-soft-border)", color: "var(--warn-bright)" }}>
          <span>{error}</span>
          {error === t("today.swapNoCandidate") && (
            <button className="btn btn-sm ghost" style={{ marginLeft: "auto" }} onClick={() => onNavigate("library")}>
              {t("today.swapNoCandidateGoLibrary")}
            </button>
          )}
        </div>
      )}

      {/* ── Slot list ── */}
      <div className="slot-list" role="list">
        {status.slots.map((slot, idx) => {
          const sc = shortcuts.find((s) => s.id === slot.shortcut_id);
          const checked = slot.checkin_count > 0;
          const isBusy = busy.has(slot.slot);
          const actionName = sc ? pickActionLabel(sc, i18n.language) : slot.shortcut_id;
          const countLabel = slot.checkin_count >= 100
            ? t("today.checkinCountTruncated")
            : t("today.checkinCountSuffix", { count: slot.checkin_count });

          return (
            <div
              key={slot.slot}
              className={`slot-row${checked ? " slot-row--done" : ""}`}
              style={{ "--index": idx } as React.CSSProperties}
              role="listitem"
            >
              <div className={`slot-indicator${checked ? " slot-indicator--checked" : ""}`} />

              <div className="slot-content">
                <div className="slot-top-line">
                  {sc && <span className={`app-tag app-tag--${sc.app}`}>{appDisplayName(sc.app)}</span>}
                  {sc && <KeyBadge keys={sc.keys} pattern={sc.pattern} />}
                </div>
                <div className="slot-action-name">
                  {actionName}
                  {slot.is_archived && (
                    <span className="archived-tag" title={t("today.archivedTag")}>
                      {t("today.archivedTag")}
                    </span>
                  )}
                  {slot.checkin_count >= 1 && (
                    <span className="checkin-count-badge">{countLabel}</span>
                  )}
                </div>
              </div>

              <div className="slot-actions">
                {checked ? (
                  // Done: re-checkin only. Swap & skip hidden by spec.
                  <button
                    className="btn ghost btn-sm"
                    onClick={() => handleCheckin(slot.slot, slot.shortcut_id)}
                    disabled={isBusy}
                  >
                    {t("today.checkin")}
                  </button>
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
                      onClick={() => handleSwap(slot.slot, slot.shortcut_id, actionName)}
                      disabled={isBusy}
                      title={t("today.swap")}
                    >
                      {t("today.swap")}
                    </button>
                    <button
                      className="btn ghost btn-sm slot-remove-btn"
                      onClick={() => handleSkipForToday(slot.slot)}
                      disabled={isBusy}
                      title={t("today.skipForTodayHint")}
                    >
                      {t("today.skipForToday")}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
        {showAddSlotRow && (
          <button
            type="button"
            className="add-slot-row"
            onClick={() => onNavigate("myTargets")}
          >
            <span className="add-slot-row-label">{t("today.addSlot")}</span>
          </button>
        )}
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

      {undo && (
        <UndoToast
          originalName={undo.originalName}
          onUndo={handleUndoSwap}
          onDismiss={() => setUndo(null)}
          t={t}
        />
      )}
    </div>
  );
}
