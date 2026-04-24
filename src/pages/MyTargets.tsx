import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import type { ShortcutTarget, ShortcutInfo, TodayStatus } from "../types";
import { KeyBadge } from "../components/KeyBadge";
import { appDisplayName } from "../lib/appNames";
import "./MyTargets.css";

interface MyTargetsProps {
  onNavigate: (tab: string) => void;
}

function ArchiveIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path
        d="M2 4h10M5.5 7h3M3 4v7a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4M5 4V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// MVP shortcut: English unit literals (`3d ago`) interpolated into the
// localized template. Renders as "3d ago添加" in zh — acknowledged in
// BACKLOG B2; lift to Intl.RelativeTimeFormat in a follow-up if user
// feedback warrants.
function formatRelative(
  addedAtIso: string,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  const ms = Date.now() - new Date(addedAtIso).getTime();
  const days = Math.max(0, Math.floor(ms / 86_400_000));
  if (days < 1) return t("myTargets.row.added", { rel: "today" });
  if (days < 7) return t("myTargets.row.added", { rel: `${days}d ago` });
  if (days < 30) return t("myTargets.row.added", { rel: `${Math.floor(days / 7)}w ago` });
  return t("myTargets.row.added", { rel: `${Math.floor(days / 30)}mo ago` });
}

export function MyTargets({ onNavigate }: MyTargetsProps) {
  const { t } = useTranslation();
  const [targets, setTargets] = useState<ShortcutTarget[] | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [todayIds, setTodayIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tList, sList, status] = await Promise.all([
        invoke<ShortcutTarget[]>("get_active_targets"),
        invoke<ShortcutInfo[]>("list_all_shortcuts_cmd"),
        invoke<TodayStatus>("get_today_status"),
      ]);
      setTargets(tList);
      setShortcuts(sList);
      setTodayIds(new Set(status.slots.map((s) => s.shortcut_id)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const reloadTodayIds = useCallback(async () => {
    try {
      const status = await invoke<TodayStatus>("get_today_status");
      setTodayIds(new Set(status.slots.map((s) => s.shortcut_id)));
    } catch (e) {
      console.warn("[my-targets] get_today_status refresh failed:", e);
    }
  }, []);

  const reloadTargets = useCallback(async () => {
    try {
      const tList = await invoke<ShortcutTarget[]>("get_active_targets");
      setTargets(tList);
    } catch (e) {
      console.warn("[my-targets] get_active_targets refresh failed:", e);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    loadAll();

    listen("targets:changed", () => { if (!cancelled) reloadTargets(); })
      .then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    listen("schedule:updated", () => { if (!cancelled) reloadTodayIds(); })
      .then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    listen("day:rolled", () => { if (!cancelled) loadAll(); })
      .then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    return () => {
      cancelled = true;
      for (const u of unlisteners) u();
    };
  }, [loadAll, reloadTargets, reloadTodayIds]);

  const handleArchive = useCallback(async (targetId: string) => {
    try {
      await invoke("archive_target_cmd", { targetId });
      // Backend emits targets:changed → reloadTargets fires; no manual refresh.
    } catch (e) {
      console.error("[my-targets] archive_target_cmd failed:", e);
    }
  }, []);

  if (loading && targets === null) {
    return <div className="page my-targets-page dim">{t("common.loading")}</div>;
  }

  if (error) {
    return (
      <div className="page my-targets-page">
        <h2>{t("myTargets.title")}</h2>
        <div className="my-targets-error">
          <p className="my-targets-error-msg">{t("myTargets.error.load")}</p>
          <button className="btn" onClick={loadAll}>{t("myTargets.error.retry")}</button>
        </div>
      </div>
    );
  }

  const list = targets ?? [];
  const shortcutMap = new Map<string, ShortcutInfo>(shortcuts.map((s) => [s.id, s]));

  if (list.length === 0) {
    return (
      <div className="page my-targets-page">
        <h2>{t("myTargets.title")}</h2>
        <div className="my-targets-empty">
          <div className="my-targets-empty-headline">{t("myTargets.empty.headline")}</div>
          <div className="my-targets-empty-body">{t("myTargets.empty.body")}</div>
          <button className="btn" onClick={() => onNavigate("library")}>
            {t("myTargets.empty.cta")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page my-targets-page">
      <header className="my-targets-header">
        <div className="my-targets-header-meta">
          <h2>{t("myTargets.title")}</h2>
          <span className="my-targets-count">{list.length} {t("myTargets.countSuffix")}</span>
        </div>
        <button
          type="button"
          className="my-targets-add-link"
          onClick={() => onNavigate("library")}
        >
          {t("myTargets.addFromLibrary")}
        </button>
      </header>

      <div className="my-targets-list" role="list">
        {list.map((target) => {
          const sc = shortcutMap.get(target.shortcut_id);
          const inToday = todayIds.has(target.shortcut_id);
          const actionName = sc ? (sc.action_zh ?? sc.action) : target.shortcut_id;

          return (
            <div key={target.id} className="my-targets-row" role="listitem">
              {inToday ? (
                <span
                  className="my-targets-in-today-dot"
                  title={t("myTargets.row.inToday")}
                  aria-label={t("myTargets.row.inToday")}
                />
              ) : (
                <span className="my-targets-in-today-spacer" aria-hidden="true" />
              )}

              <div className="my-targets-action-name">{actionName}</div>

              {sc ? (
                <span className={`app-tag app-tag--${sc.app}`}>{appDisplayName(sc.app)}</span>
              ) : (
                <span aria-hidden="true" />
              )}

              {sc ? <KeyBadge keys={sc.keys} /> : <span aria-hidden="true" />}

              <span className="my-targets-added">{formatRelative(target.added_at, t)}</span>

              <button
                type="button"
                className="my-targets-archive-btn"
                onClick={() => handleArchive(target.id)}
                aria-label={t("myTargets.row.archive")}
                title={t("myTargets.row.archive")}
              >
                <ArchiveIcon />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
