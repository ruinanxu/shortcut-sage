import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { TodayStatus } from '../../types';

export default function PillApp() {
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [checkedIn, setCheckedIn] = useState(false);

  const loadStatus = async () => {
    try {
      await invoke('ensure_today_schedule');
      const s = await invoke<TodayStatus>('get_today_status');
      setStatus(s);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    loadStatus();
    const unlisten = listen('schedule:updated', loadStatus);
    return () => { unlisten.then(fn => fn()); };
  }, []);

  const handleCheckin = async () => {
    if (!status?.schedule) return;
    try {
      await invoke('record_checkin_cmd', { shortcutId: status.schedule.shortcut_id });
      setCheckedIn(true);
      setTimeout(() => setCheckedIn(false), 2000);
      await loadStatus();
    } catch (e) {
      console.error(e);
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
      <div className="pill" data-tauri-drag-region>
        <span className="pill-empty" onClick={handleOpenApp}>设置今日目标 →</span>
      </div>
    );
  }

  return (
    <div className="pill" data-tauri-drag-region>
      <span className="pill-shortcut" onClick={handleOpenApp}>
        <span className="key-badge">{status.schedule.shortcut_id}</span>
      </span>
      <span className="pill-divider" />
      <button
        className={`checkin-btn${checkedIn ? ' checked' : ''}`}
        onClick={handleCheckin}
      >
        {checkedIn ? '✓ 已打卡！' : '✓ 用了'}
      </button>
    </div>
  );
}
