import { useEffect, useState, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import { appDisplayName } from '../../lib/appNames';
import type { TodayStatus, ShortcutInfo } from '../../types';

function invokeWithTimeout<T>(cmd: string, args: Record<string, unknown> | undefined, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`invoke '${cmd}' timed out after ${timeoutMs}ms`)), timeoutMs);
    invoke<T>(cmd, args).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

function renderKeyCombo(keys: string[]) {
  return (
    <>
      {keys.map((k, i) => (
        <span key={i}>
          {i > 0 && <span className="key-sep">+</span>}
          <span className="key-token">{k}</span>
        </span>
      ))}
    </>
  );
}

export default function PillApp() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);

  const lastMouseDownRef = useRef<number>(0);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    invoke('show_pill_menu').catch((err) => console.error('[pill] show_pill_menu failed:', err));
  }, []);

  const handleOpenApp = useCallback(async () => {
    try { await invoke('show_main_window'); } catch (e) { console.error(e); }
  }, []);

  const handlePillMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.buttons !== 1) return;
    // Don't drag or trigger open when clicking interactive elements
    if ((e.target as HTMLElement).closest('button, select, a')) return;

    // Detect double-click manually: native startDragging() consumes mousedowns,
    // so React's synthetic onDoubleClick never fires reliably on the pill.
    const now = Date.now();
    if (now - lastMouseDownRef.current < 350) {
      lastMouseDownRef.current = 0;
      handleOpenApp();
      return;
    }
    lastMouseDownRef.current = now;

    getCurrentWindow().startDragging().catch(() => { /* ignore */ });
  }, [handleOpenApp]);

  const reloadStatus = async () => {
    try {
      const s = await invokeWithTimeout<TodayStatus>('get_today_status', undefined, 8000);
      setStatus(s);
      setLoadError(null);
    } catch (e) {
      console.error('[pill] get_today_status failed:', e);
      setLoadError(String(e));
    }
  };

  const loadShortcuts = async () => {
    try {
      const list = await invokeWithTimeout<ShortcutInfo[]>('list_all_shortcuts_cmd', undefined, 8000);
      setShortcuts(list);
    } catch (e) {
      console.error('[pill] list_all_shortcuts_cmd failed:', e);
    }
  };

  useEffect(() => {
    reloadStatus();
    loadShortcuts();

    let cancelled = false;
    let unlistenCheckin: (() => void) | null = null;
    let unlistenSchedule: (() => void) | null = null;
    let unlistenTargets: (() => void) | null = null;

    listen('checkin:recorded', () => { if (!cancelled) reloadStatus(); }).then((fn) => {
      unlistenCheckin = fn;
      if (cancelled) fn();
    });
    listen('schedule:updated', () => { if (!cancelled) { reloadStatus(); loadShortcuts(); } }).then((fn) => {
      unlistenSchedule = fn;
      if (cancelled) fn();
    });
    listen('targets:changed', () => { if (!cancelled) { reloadStatus(); loadShortcuts(); } }).then((fn) => {
      unlistenTargets = fn;
      if (cancelled) fn();
    });

    return () => {
      cancelled = true;
      unlistenCheckin?.();
      unlistenSchedule?.();
      unlistenTargets?.();
    };
  }, []);

  const handleCheckin = async (slot: number, shortcutId: string) => {
    if (busy.has(slot)) return;
    setBusy((prev) => new Set(prev).add(slot));
    try {
      const s = await invoke<TodayStatus>('record_checkin_cmd', { shortcutId });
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
      const s = await invoke<TodayStatus>('replace_today_slot_cmd', { slot });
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


  // 0-slot empty state
  if (status && status.slots.length === 0) {
    return (
      <div className="pill" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
        <span className="pill-empty" onClick={handleOpenApp}>{t('pill.setTarget')}</span>
      </div>
    );
  }

  // Completion state
  if (status?.is_complete) {
    return (
      <div className="pill pill-complete" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
        <span>🎉 {t('pill.completedToday')}</span>
        <span style={{ color: '#fbbf24' }}>· {t('pill.streakDays', { count: status.streak })}</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="pill pill-error" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
        <span className="pill-error-text">{t('pill.loadFailed')}</span>
        <button className="checkin-mini" onClick={(e) => { e.stopPropagation(); reloadStatus(); loadShortcuts(); }}>
          {t('common.retry')}
        </button>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="pill" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
        <span className="pill-empty">{t('common.loading')}</span>
      </div>
    );
  }

  return (
    <div className="pill pill-multi" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
      {status.slots.map((slot) => {
        const sc = shortcuts.find((s) => s.id === slot.shortcut_id);
        const checked = slot.checkin_count > 0;
        const slotBusy = busy.has(slot.slot);
        return (
          <div key={slot.slot} className="pill-row">
            {sc && <span className="app-tag">{appDisplayName(sc.app)}</span>}
            <span className="key-badge" onClick={handleOpenApp}>
              {sc ? renderKeyCombo(sc.keys) : slot.shortcut_id}
            </span>
            <span className="row-action-name">
              {sc ? (sc.action_zh ?? sc.action) : ''}
            </span>
            {checked ? (
              <span className="checked-mini">✓</span>
            ) : (
              <button
                className="checkin-mini"
                onClick={() => handleCheckin(slot.slot, slot.shortcut_id)}
                disabled={slotBusy}
              >
                {t('pill.checkIn')}
              </button>
            )}
            {!checked && (
              <button
                className="replace-btn"
                onClick={() => handleReplace(slot.slot)}
                disabled={slotBusy}
                title={t('pill.replace')}
              >
                ↻
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
