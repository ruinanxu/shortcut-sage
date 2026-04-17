import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { TodayStatus, ShortcutInfo } from "../types";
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
  const [loading, setLoading] = useState(true);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      const [s, list] = await Promise.all([
        invoke<TodayStatus>("get_today_status"),
        invoke<ShortcutInfo[]>("list_shortcuts_cmd"),
      ]);
      setStatus(s);
      setShortcuts(list);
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
      if (!cancelled) loadStatus();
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
    setChanging(true);
    try {
      await invoke("change_today_schedule");
      await loadAll();
    } catch (e) {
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

      <div className="shortcut-card">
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

      <div className="streak-row">
        <span className="streak-fire">🔥</span>
        <span>连续</span>
        <span className="streak-count">{status?.streak ?? 0}</span>
        <span>天</span>
        <span className="streak-sep">·</span>
        <span>今日已打卡</span>
        <span className="streak-count">{status?.checkin_count ?? 0}</span>
        <span>次</span>
      </div>

      <div className="action-buttons">
        <button
          className="btn secondary"
          onClick={handleChangeTarget}
          disabled={changing}
          style={{ opacity: changing ? 0.6 : 1 }}
        >
          更换今日目标
        </button>
        <button className="btn secondary" onClick={() => onNavigate("history")}>
          查看历史
        </button>
      </div>
    </div>
  );
}
