import { useEffect, useState, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import i18n from '../../i18n';
import { appDisplayName } from '../../lib/appNames';
import { pickReplacementShortcutId } from '../../lib/pickReplacement';
import { currentPlatform } from '../../lib/platform';
import type { TodayStatus, ShortcutInfo } from '../../types';

const HUD_WIDTH = 360;
const HUD_HEIGHT_SMALL = 160;
const HUD_HEIGHT_FULL = 220;

function invokeWithTimeout<T>(cmd: string, args: Record<string, unknown> | undefined, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`invoke '${cmd}' timed out after ${timeoutMs}ms`)), timeoutMs);
    invoke<T>(cmd, args).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

/* ── SVG Icons (ANTI-EMOJI policy) ── */

function FlameIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
      <path d="M8 1C8 1 3 6 3 9.5C3 12.5 5.2 14.5 8 14.5C10.8 14.5 13 12.5 13 9.5C13 6 8 1 8 1Z" fill="#f97316" opacity="0.9"/>
      <path d="M8 6C8 6 5.5 8.5 5.5 10.2C5.5 11.8 6.6 12.8 8 12.8C9.4 12.8 10.5 11.8 10.5 10.2C10.5 8.5 8 6 8 6Z" fill="#fbbf24"/>
    </svg>
  );
}

function CheckCircleIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="check-circle-icon">
      <circle cx="14" cy="14" r="13" stroke="#4ade80" strokeWidth="2" opacity="0.3"/>
      <circle cx="14" cy="14" r="13" stroke="#4ade80" strokeWidth="2" strokeDasharray="82" strokeDashoffset="0" className="check-circle-ring"/>
      <path d="M9 14.5L12.5 18L19 11" stroke="#4ade80" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function CheckMini() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" style={{ flexShrink: 0 }}>
      <path d="M3 7.5L5.5 10L11 4" stroke="#4ade80" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function PinIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      style={{ flexShrink: 0, transform: active ? 'rotate(-20deg)' : 'none', transition: 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)' }}
    >
      <path
        d="M10.5 1.5L14.5 5.5L12 8L13 12L4 12L5 8L2.5 5.5L6.5 1.5M8 12L8 14.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={active ? 'currentColor' : 'none'}
      />
    </svg>
  );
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

/* ── Resize helper ── */
function resizeHud(height: number) {
  try {
    getCurrentWindow().setSize(new LogicalSize(HUD_WIDTH, height)).catch(() => {});
  } catch { /* ignore in browser/test */ }
}

export default function HudApp() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[]>([]);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);

  const lastMouseDownRef = useRef<number>(0);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    invoke('show_hud_menu').catch((err) => console.error('[hud] show_hud_menu failed:', err));
  }, []);

  const handleOpenApp = useCallback(async () => {
    try { await invoke('show_main_window'); } catch (e) { console.error(e); }
  }, []);

  const handleHudMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.buttons !== 1) return;
    if ((e.target as HTMLElement).closest('button, select, a')) return;

    const now = Date.now();
    if (now - lastMouseDownRef.current < 350) {
      lastMouseDownRef.current = 0;
      handleOpenApp();
      return;
    }
    lastMouseDownRef.current = now;

    if (pinned) return;
    getCurrentWindow().startDragging().catch(() => {});
  }, [handleOpenApp, pinned]);

  const handleTogglePin = useCallback(async () => {
    const next = !pinned;
    setPinned(next);
    try {
      await invoke('set_hud_pinned', { pinned: next });
    } catch (e) {
      console.error('[hud] set_hud_pinned failed:', e);
      setPinned(!next);
    }
  }, [pinned]);

  const pinButton = (
    <button
      type="button"
      className={`hud-pin-btn${pinned ? ' hud-pin-btn--active' : ''}`}
      onClick={(e) => { e.stopPropagation(); handleTogglePin(); }}
      title={t(pinned ? 'hud.unpinWindow' : 'hud.pinWindow')}
      aria-label={t(pinned ? 'hud.unpinWindow' : 'hud.pinWindow')}
      aria-pressed={pinned}
    >
      <PinIcon active={pinned} />
    </button>
  );

  const reloadStatus = async () => {
    try {
      const s = await invokeWithTimeout<TodayStatus>('get_today_status', undefined, 8000);
      setStatus(s);
      setLoadError(null);
    } catch (e) {
      console.error('[hud] get_today_status failed:', e);
      setLoadError(String(e));
    }
  };

  const loadShortcuts = async () => {
    try {
      const list = await invokeWithTimeout<ShortcutInfo[]>('list_all_shortcuts_cmd', undefined, 8000);
      setShortcuts(list);
    } catch (e) {
      console.error('[hud] list_all_shortcuts_cmd failed:', e);
    }
  };

  useEffect(() => {
    reloadStatus();
    loadShortcuts();
    invoke<boolean>('get_hud_pinned')
      .then((v) => setPinned(v))
      .catch((e) => console.error('[hud] get_hud_pinned failed:', e));

    let cancelled = false;
    let unlistenCheckin: (() => void) | null = null;
    let unlistenSchedule: (() => void) | null = null;
    let unlistenTargets: (() => void) | null = null;

    listen('checkin:recorded', () => { if (!cancelled) reloadStatus(); }).then((fn) => {
      unlistenCheckin = fn; if (cancelled) fn();
    });
    listen('schedule:updated', () => { if (!cancelled) { reloadStatus(); loadShortcuts(); } }).then((fn) => {
      unlistenSchedule = fn; if (cancelled) fn();
    });
    listen('targets:changed', () => { if (!cancelled) { reloadStatus(); loadShortcuts(); } }).then((fn) => {
      unlistenTargets = fn; if (cancelled) fn();
    });

    let unlistenLang: (() => void) | null = null;
    listen<string>('language:changed', (ev) => {
      if (!cancelled && ev.payload) i18n.changeLanguage(ev.payload);
    }).then((fn) => {
      unlistenLang = fn; if (cancelled) fn();
    });

    return () => {
      cancelled = true;
      unlistenCheckin?.();
      unlistenSchedule?.();
      unlistenTargets?.();
      unlistenLang?.();
    };
  }, []);

  // Dynamic window resize based on state
  useEffect(() => {
    if (!status) return;
    const hasSlots = status.slots.length > 0 && !status.is_complete;
    resizeHud(hasSlots ? HUD_HEIGHT_FULL : HUD_HEIGHT_SMALL);
  }, [status]);

  const handleCheckin = async (slot: number, shortcutId: string) => {
    if (busy.has(slot)) return;
    setBusy((prev) => new Set(prev).add(slot));
    try {
      const s = await invoke<TodayStatus>('record_checkin_cmd', { shortcutId });
      setStatus(s);
    } catch (e) {
      console.error(e);
    } finally {
      setBusy((prev) => { const next = new Set(prev); next.delete(slot); return next; });
    }
  };

  const handleReplace = async (slot: number) => {
    if (busy.has(slot)) return;
    setBusy((prev) => new Set(prev).add(slot));
    try {
      const usedIds = (status?.slots ?? []).map((s) => s.shortcut_id);
      const pick = await pickReplacementShortcutId(usedIds);
      if (!pick) {
        console.warn('[hud] no candidate available for replacement');
        return;
      }
      const s = await invoke<TodayStatus>('replace_today_slot_cmd', {
        slot,
        shortcutId: pick.id,
        app: pick.app,
        platform: currentPlatform(),
      });
      setStatus(s);
    } catch (e) {
      console.error(e);
    } finally {
      setBusy((prev) => { const next = new Set(prev); next.delete(slot); return next; });
    }
  };

  const dragProps = { onMouseDown: handleHudMouseDown };
  const pinnedProps = pinned ? { 'data-pinned': 'true' } : {};

  // ── Cold start (no targets) ──
  if (status && status.slots.length === 0) {
    return (
      <div className="hud hud-card hud-coldstart" {...pinnedProps} {...dragProps} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
        <div className="hud-header">
          <span className="status-dot" />
          <span className="brand">{t('hud.brand')}</span>
          {pinButton}
        </div>
        <div className="hud-body coldstart-body">
          <div className="coldstart-text">
            <div className="coldstart-title">{t('hud.coldStartTitle')}</div>
            <div className="coldstart-sub">{t('hud.coldStartSubtitle')}</div>
          </div>
          <button className="coldstart-cta" onClick={handleOpenApp}>
            {t('hud.coldStartCta')}
          </button>
        </div>
      </div>
    );
  }

  // ── Completion ──
  if (status?.is_complete) {
    return (
      <div className="hud hud-card hud-complete" {...pinnedProps} {...dragProps} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
        <div className="hud-header">
          <span className="status-dot status-dot-done" />
          <span className="brand">{t('hud.completedToday')}</span>
          <span className="header-meta header-meta-streak">
            <FlameIcon size={11} />
            <span>{t('hud.streakDays', { count: status.streak })}</span>
          </span>
          {pinButton}
        </div>
        <div className="hud-body complete-body">
          <CheckCircleIcon />
          <div className="complete-sub">{t('hud.footerHint')}</div>
        </div>
      </div>
    );
  }

  // ── Error ──
  if (loadError) {
    return (
      <div className="hud hud-card hud-error" {...pinnedProps} {...dragProps} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
        <div className="hud-header">
          <span className="status-dot status-dot-error" />
          <span className="brand">{t('hud.brand')}</span>
          {pinButton}
        </div>
        <div className="hud-body error-body">
          <span className="hud-error-text">{t('hud.loadFailed')}</span>
          <button
            className="checkin-mini"
            onClick={(e) => { e.stopPropagation(); reloadStatus(); loadShortcuts(); }}
          >
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  // ── Loading ──
  if (!status) {
    return (
      <div className="hud hud-card hud-loading" {...pinnedProps} {...dragProps} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
        <div className="hud-header">
          <span className="status-dot" />
          <span className="brand">{t('hud.brand')}</span>
          {pinButton}
        </div>
        <div className="hud-body loading-body">
          <span>{t('common.loading')}</span>
        </div>
      </div>
    );
  }

  // ── Active: 1-3 slots ──
  const total = status.slots.length;
  const done = status.slots.filter((s) => s.checkin_count > 0).length;

  return (
    <div className="hud hud-card hud-multi" {...pinnedProps} {...dragProps} onContextMenu={handleContextMenu} onDoubleClick={handleOpenApp}>
      <div className="hud-header">
        <span className={`status-dot${done === total ? ' status-dot-done' : ''}`} />
        <span className="brand">{t('hud.todayProgress', { done, total })}</span>
        <span className="header-meta header-meta-streak">
          <FlameIcon size={11} />
          <span>{t('hud.streakDays', { count: status.streak })}</span>
        </span>
        {pinButton}
      </div>
      <div className="hud-body multi-body">
        {status.slots.map((slot) => {
          const sc = shortcuts.find((s) => s.id === slot.shortcut_id);
          const checked = slot.checkin_count > 0;
          const slotBusy = busy.has(slot.slot);
          return (
            <div key={slot.slot} className={`hud-row${checked ? ' hud-row--done' : ''}`}>
              {sc && <span className={`app-tag app-tag--${sc.app}`}>{appDisplayName(sc.app)}</span>}
              <span className="key-badge" onClick={handleOpenApp}>
                {sc ? renderKeyCombo(sc.keys) : slot.shortcut_id}
              </span>
              <span className="row-action-name">
                {sc ? (sc.action_zh ?? sc.action) : ''}
              </span>
              {checked ? (
                <span className="checked-mini"><CheckMini /></span>
              ) : (
                <button
                  className="checkin-mini"
                  onClick={() => handleCheckin(slot.slot, slot.shortcut_id)}
                  disabled={slotBusy}
                >
                  {t('hud.checkIn')}
                </button>
              )}
              {!checked && (
                <button
                  className="replace-btn"
                  onClick={() => handleReplace(slot.slot)}
                  disabled={slotBusy}
                  title={t('hud.replace')}
                >
                  {t('hud.replace')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
