import { useEffect, useState, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import i18n from '../../i18n';
import { appDisplayName } from '../../lib/appNames';
import { pickActionLabel } from '../../lib/actionLabel';
import { invokeWithRetry } from '../../lib/invokeWithRetry';
import type { TodayStatus, ShortcutInfo, ShortcutPattern } from '../../types';

const HUD_WIDTH = 360;
const HUD_HEIGHT_SMALL = 160;
const HUD_HEIGHT_FULL = 220;

function invokeWithTimeout<T>(cmd: string, args: Record<string, unknown> | undefined, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`invoke '${cmd}' timed out after ${timeoutMs}ms`)), timeoutMs);
    invokeWithRetry<T>(cmd, args).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

/* ── SVG Icons ── */

function FlameIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
      <path d="M8 1C8 1 3 6 3 9.5C3 12.5 5.2 14.5 8 14.5C10.8 14.5 13 12.5 13 9.5C13 6 8 1 8 1Z" fill="#f97316" opacity="0.9"/>
      <path d="M8 6C8 6 5.5 8.5 5.5 10.2C5.5 11.8 6.6 12.8 8 12.8C9.4 12.8 10.5 11.8 10.5 10.2C10.5 8.5 8 6 8 6Z" fill="#fbbf24"/>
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

function ChordTokens({ group }: { group: string[] }) {
  return (
    <>
      {group.map((k, i) => (
        <span key={i}>
          {i > 0 && <span className="key-sep">+</span>}
          <span className="key-token">{k}</span>
        </span>
      ))}
    </>
  );
}

function KeyCombo({ keys, pattern, t }: { keys: string[][]; pattern: ShortcutPattern; t: (k: string, opts?: Record<string, unknown>) => string }) {
  const resolved = pattern ?? (keys.length > 1 ? 'sequence' : 'chord');

  if (resolved === 'double_tap') {
    const k = keys[0]?.[0] ?? '';
    return (
      <span aria-label={t('keys.doubleTapAria', { key: k })}>
        <span className="key-token">{k}</span>
        <span aria-hidden="true" className="key-doubletap-dot">·</span>
        <span className="key-token">{k}</span>
        <span aria-hidden="true" className="key-doubletap-x2">×2</span>
      </span>
    );
  }

  if (resolved === 'sequence') {
    const combos = keys.map((g) => g.join(' ')).join(t('keys.then'));
    return (
      <span aria-label={t('keys.sequenceAria', { combos })}>
        {keys.map((group, gi) => (
          <span key={gi}>
            {gi > 0 && <span aria-hidden="true" className="key-seq-sep">→</span>}
            <ChordTokens group={group} />
          </span>
        ))}
      </span>
    );
  }

  // "chord" and "hold" fall through here. KeyBadge has a dedicated HoldRow,
  // but no hold-using shortcut data exists today; revisit when first hold
  // app lands so we don't duplicate the dashed-cap UI in three places.
  return <ChordTokens group={keys[0] ?? []} />;
}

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

  // Refresh status + shortcut metadata. Both invoke calls fire in parallel
  // and are bounded by an 8s timeout each. React batches the state updates;
  // event bursts (checkin + schedule:updated) tolerate overlap because each
  // payload is the full snapshot.
  const reload = useCallback(async (): Promise<void> => {
    try {
      const [s, list] = await Promise.all([
        invokeWithTimeout<TodayStatus>('get_today_status', undefined, 8000),
        invokeWithTimeout<ShortcutInfo[]>('list_all_shortcuts_cmd', undefined, 8000),
      ]);
      setStatus(s);
      setShortcuts(list);
      setLoadError(null);
    } catch (e) {
      console.error('[hud] reload failed:', e);
      setLoadError(String(e));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    // P4 spec: HUD must call ensure_today_schedule_cmd on mount so the slots
    // exist before first paint (covers cold-start after midnight). Fire-and-
    // forget — reload runs immediately so the test/mount path doesn't depend
    // on the ensure call's microtask chain.
    invokeWithRetry('ensure_today_schedule').catch((e) =>
      console.warn('[hud] ensure_today_schedule failed:', e),
    );
    reload();

    invokeWithRetry<boolean>('get_hud_pinned')
      .then((v) => { if (!cancelled) setPinned(v); })
      .catch((e) => console.error('[hud] get_hud_pinned failed:', e));

    const wire = (event: string) =>
      listen(event, () => { if (!cancelled) reload(); }).then((fn) => {
        if (cancelled) fn(); else unlisteners.push(fn);
      });

    wire('checkin:recorded');
    wire('schedule:updated');
    wire('targets:changed');

    // Cross-midnight: re-ensure schedule then reload.
    listen('day:rolled', async () => {
      if (cancelled) return;
      try { await invoke('ensure_today_schedule'); } catch (e) { console.warn('[hud] ensure on day:rolled failed:', e); }
      if (!cancelled) reload();
    }).then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    listen<string>('language:changed', (ev) => {
      if (!cancelled && ev.payload) i18n.changeLanguage(ev.payload);
    }).then((fn) => { if (cancelled) fn(); else unlisteners.push(fn); });

    return () => {
      cancelled = true;
      for (const u of unlisteners) u();
    };
  }, [reload]);

  // Dynamic window resize. Spec P4 removes the hud-complete branch; the multi
  // body always carries the slots, so total size depends only on slot count.
  useEffect(() => {
    if (!status) return;
    const hasSlots = status.slots.length > 0;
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

  const dragProps = { onMouseDown: handleHudMouseDown };
  const pinnedProps = pinned ? { 'data-pinned': 'true' } : {};

  // ── Cold start (no targets / no slots) ──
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
            onClick={(e) => { e.stopPropagation(); reload(); }}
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

  // ── Active: 1-N slots (no separate "complete" page anymore) ──
  const total = status.slots.length;
  const done = status.slots.filter((s) => s.checkin_count > 0).length;
  const isComplete = total > 0 && done === total;
  const progressPct = total > 0 ? (done / total) * 100 : 0;

  return (
    <div
      className={`hud hud-card hud-multi${isComplete ? ' hud-multi--complete' : ''}`}
      {...pinnedProps}
      {...dragProps}
      onContextMenu={handleContextMenu}
      onDoubleClick={handleOpenApp}
    >
      <div className="hud-header">
        <span className={`status-dot${isComplete ? ' status-dot-done' : ''}`} />
        <span className="brand">{t('hud.todayProgress', { done, total })}</span>
        <span className="header-meta header-meta-streak">
          <FlameIcon size={11} />
          <span>{t('hud.streakDays', { count: status.streak })}</span>
        </span>
        {pinButton}
      </div>

      <div className="hud-progress">
        <div
          className={`hud-progress-fill${isComplete ? ' hud-progress-fill--complete' : ''}`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="hud-body multi-body">
        {status.slots.map((slot) => {
          const sc = shortcuts.find((s) => s.id === slot.shortcut_id);
          const checked = slot.checkin_count > 0;
          const slotBusy = busy.has(slot.slot);
          const countLabel = slot.checkin_count >= 100
            ? t('today.checkinCountTruncated')
            : slot.checkin_count >= 1
              ? t('today.checkinCountSuffix', { count: slot.checkin_count })
              : '';
          return (
            <div key={slot.slot} className={`hud-row${checked ? ' hud-row--done' : ''}`}>
              {sc && <span className={`app-tag app-tag--${sc.app}`}>{appDisplayName(sc.app)}</span>}
              <span className="key-badge" onClick={handleOpenApp}>
                {sc ? <KeyCombo keys={sc.keys} pattern={sc.pattern} t={t} /> : slot.shortcut_id}
              </span>
              <span className="row-action-name">
                {sc ? pickActionLabel(sc, i18n.language) : ''}
                {slot.is_archived && (
                  <span className="hud-archived-tag" title={t('today.archivedTag')}>
                    {t('today.archivedTag')}
                  </span>
                )}
              </span>
              {checked ? (
                <button
                  type="button"
                  className="recheckin-mini"
                  onClick={() => handleCheckin(slot.slot, slot.shortcut_id)}
                  disabled={slotBusy}
                  title={t('hud.recheckin')}
                  aria-label={t('hud.recheckin')}
                >
                  <CheckMini />
                  {countLabel && <span className="recheckin-mini-count">{countLabel}</span>}
                </button>
              ) : (
                <button
                  className="checkin-mini"
                  onClick={() => handleCheckin(slot.slot, slot.shortcut_id)}
                  disabled={slotBusy}
                >
                  {t('hud.checkIn')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
