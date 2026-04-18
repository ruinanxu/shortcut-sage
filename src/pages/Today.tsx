import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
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
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [targets, setTargets] = useState<ShortcutTarget[]>([]);
  const [strategy, setStrategy] = useState<ScheduleStrategy>("sequential");
  const [loading, setLoading] = useState(true);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justCheckedIn, setJustCheckedIn] = useState(false);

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

  const handleChangeTarget = async () => {
    if (!window.confirm("确定要更换今日目标吗？")) return;
    setChanging(true);
    try {
      await invoke("change_today_schedule");
      await loadAll();
    } catch (e) {
      setError("更换失败，请重试");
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
      setError("设置失败，请重试");
      console.error(e);
    } finally {
      setChanging(false);
    }
  };

  if (loading) {
    return <div className="page dim">加载中…</div>;
  }

  if (error) {
    return (
      <div className="today-error">
        <p>加载失败</p>
        <p className="today-error-detail">{error}</p>
        <button className="btn" onClick={loadAll}>重试</button>
      </div>
    );
  }

  if (shortcuts.length === 0) {
    return (
      <div className="today-page">
        <h2>今日练习</h2>
        <div className="empty-state">
          <span>还没有添加快捷键</span>
          <button className="btn" onClick={() => onNavigate("library")}>
            去添加
          </button>
        </div>
      </div>
    );
  }

  const todayShortcut = status?.schedule
    ? shortcuts.find((s) => s.id === status.schedule!.shortcut_id)
    : null;

  return (
    <div className="today-page">
      <h2>今日练习</h2>

      <div className={`shortcut-card${justCheckedIn ? ' shortcut-card--pulse' : ''}`}>
        {todayShortcut ? (
          <>
            <KeyCombo keys={todayShortcut.keys} />
            <div className="shortcut-name">
              {todayShortcut.action_zh ?? todayShortcut.action}
            </div>
            <div className="shortcut-app">{todayShortcut.category}</div>
          </>
        ) : (
          <div className="dim">暂无今日目标</div>
        )}
      </div>

      <p className="today-hint">在顶部气泡点击 ✓ 用了 即可打卡</p>

      <div className="streak-row">
        <div className="stat-item">
          <span className="stat-value">🔥 {status?.streak ?? 0}</span>
          <span className="stat-label">连续天</span>
        </div>
        <div className="streak-sep" />
        <div className="stat-item">
          <span className="stat-value">{status?.checkin_count ?? 0}</span>
          <span className="stat-label">今日打卡</span>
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
            <option value="" disabled>选择今日目标</option>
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
            {changing ? "更换中…" : "更换今日目标"}
          </button>
        )}
        <button className="btn ghost" onClick={() => onNavigate("history")}>
          查看历史
        </button>
      </div>
    </div>
  );
}
