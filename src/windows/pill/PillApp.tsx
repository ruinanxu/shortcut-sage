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

function PillMenu({ onClose, onOpenApp, onQuit, t }: {
  onClose: () => void;
  onOpenApp: () => void;
  onQuit: () => void;
  t: (key: string) => string;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleBlur = () => onClose();
    window.addEventListener('blur', handleBlur);
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handleMouseDown);
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [onClose]);

  return (
    <div ref={menuRef} style={{
      position: 'absolute', left: 8, top: 'calc(100% + 4px)', zIndex: 100,
      background: '#18181b', border: '1px solid rgba(255,255,255,0.12)',
      borderRadius: 8, padding: '4px 0', minWidth: 160,
      boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
    }}>
      <button onClick={() => { onClose(); onOpenApp(); }} style={menuItemStyle}
        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
        {t('pill.openApp')}
      </button>
      <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 0' }} />
      <button onClick={() => { onClose(); onQuit(); }}
        style={{ ...menuItemStyle, color: '#ef4444' }}
        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
        {t('pill.quit')}
      </button>
    </div>
  );
}

const menuItemStyle: React.CSSProperties = {
  display: 'block', width: '100%', padding: '8px 14px',
  background: 'transparent', border: 'none', color: '#e4e4e7',
  fontSize: 13, textAlign: 'left', cursor: 'pointer',
};

export default function PillApp() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [menu, setMenu] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setMenu(true);
  }, []);

  const closeMenu = useCallback(() => setMenu(false), []);

  const handlePillMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.buttons !== 1) return;
    // Don't drag when clicking interactive elements
    if ((e.target as HTMLElement).closest('button, select, a')) return;
    getCurrentWindow().startDragging().catch(() => { /* ignore */ });
  }, []);

  const handleQuit = async () => {
    try { await invoke('quit_app'); } catch { /* app exits */ }
  };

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

  const handleOpenApp = async () => {
    try { await invoke('show_main_window'); } catch (e) { console.error(e); }
  };

  // 0-slot empty state
  if (status && status.slots.length === 0) {
    return (
      <div className="pill" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp} onClick={closeMenu}>
        <span className="pill-empty" onClick={handleOpenApp}>{t('pill.setTarget')}</span>
        {menu && <PillMenu onClose={closeMenu} onOpenApp={handleOpenApp} onQuit={handleQuit} t={t} />}
      </div>
    );
  }

  // Completion state
  if (status?.is_complete) {
    return (
      <div className="pill pill-complete" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp} onClick={closeMenu}>
        <span>🎉 {t('pill.completedToday')}</span>
        <span style={{ color: '#fbbf24' }}>· {t('pill.streakDays', { count: status.streak })}</span>
        {menu && <PillMenu onClose={closeMenu} onOpenApp={handleOpenApp} onQuit={handleQuit} t={t} />}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="pill pill-error" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp} onClick={closeMenu}>
        <span className="pill-error-text">{t('pill.loadFailed')}</span>
        <button className="checkin-mini" onClick={(e) => { e.stopPropagation(); reloadStatus(); loadShortcuts(); }}>
          {t('common.retry')}
        </button>
        {menu && <PillMenu onClose={closeMenu} onOpenApp={handleOpenApp} onQuit={handleQuit} t={t} />}
      </div>
    );
  }

  if (!status) {
    return (
      <div className="pill" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp} onClick={closeMenu}>
        <span className="pill-empty">{t('common.loading')}</span>
        {menu && <PillMenu onClose={closeMenu} onOpenApp={handleOpenApp} onQuit={handleQuit} t={t} />}
      </div>
    );
  }

  return (
    <div className="pill pill-multi" onMouseDown={handlePillMouseDown} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp} onClick={closeMenu}>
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
      {menu && <PillMenu onClose={closeMenu} onOpenApp={handleOpenApp} onQuit={handleQuit} t={t} />}
    </div>
  );
}
