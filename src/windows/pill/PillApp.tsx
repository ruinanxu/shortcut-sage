import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import type { TodayStatus, ShortcutInfo } from '../../types';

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
  const [checkedIn, setCheckedIn] = useState(false);
  const [checking, setChecking] = useState(false);

  const loadStatus = async () => {
    try {
      await invoke('ensure_today_schedule');
      const s = await invoke<TodayStatus>('get_today_status');
      setStatus(s);
    } catch (e) {
      console.error(e);
    }
  };

  const loadShortcuts = async () => {
    try {
      const list = await invoke<ShortcutInfo[]>('list_shortcuts_cmd');
      setShortcuts(list);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    loadStatus();
    loadShortcuts();

    let cancelledCheckin = false;
    let unlistenCheckinFn: (() => void) | null = null;
    listen('checkin:recorded', () => {
      if (!cancelledCheckin) loadStatus();
    }).then((fn) => {
      unlistenCheckinFn = fn;
      if (cancelledCheckin) fn();
    });

    let cancelledSchedule = false;
    let unlistenScheduleFn: (() => void) | null = null;
    listen('schedule:updated', () => {
      if (!cancelledSchedule) loadStatus();
    }).then((fn) => {
      unlistenScheduleFn = fn;
      if (cancelledSchedule) fn();
    });

    return () => {
      cancelledCheckin = true;
      unlistenCheckinFn?.();
      cancelledSchedule = true;
      unlistenScheduleFn?.();
    };
  }, []);

  const handleCheckin = async () => {
    if (!status?.schedule) return;
    if (checking) return;
    setChecking(true);
    try {
      await invoke('record_checkin_cmd', { shortcutId: status.schedule.shortcut_id });
      setCheckedIn(true);
      setTimeout(() => setCheckedIn(false), 2000);
    } catch (e) {
      console.error(e);
    } finally {
      setChecking(false);
    }
  };

  const handleOpenApp = async () => {
    try {
      await invoke('show_main_window');
    } catch (e) {
      console.error(e);
    }
  };

  if (!status?.schedule) {
    return (
      <div className="pill">
        <div className="pill-drag-bg" data-tauri-drag-region />
        <span className="pill-empty" onClick={handleOpenApp}>{t("pill.setTarget")}</span>
      </div>
    );
  }

  const shortcut = shortcuts.find(s => s.id === status.schedule!.shortcut_id);
  const shortcutName = shortcut ? (shortcut.action_zh ?? shortcut.action) : '';

  return (
    <div className="pill">
      <div className="pill-drag-bg" data-tauri-drag-region />
      <span className="pill-shortcut" onClick={handleOpenApp}>
        <span className="key-badge">
          {shortcut ? renderKeyCombo(shortcut.keys) : status.schedule.shortcut_id}
        </span>
        {shortcutName && <span className="pill-name">{shortcutName}</span>}
      </span>
      <span className="pill-divider" />
      <button
        className={`checkin-btn${checkedIn ? ' checked' : ''}`}
        onClick={handleCheckin}
        disabled={checking}
      >
        {checkedIn ? t('pill.checkedIn') : t('pill.checkIn')}
      </button>
    </div>
  );
}
