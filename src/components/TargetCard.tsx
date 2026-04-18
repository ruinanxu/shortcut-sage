import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ShortcutTarget, UsageRecord, ShortcutInfo } from "../types";

interface Props {
  target: ShortcutTarget;
  shortcutInfo?: ShortcutInfo;
  onArchive: (id: string) => void;
}

export function TargetCard({ target, shortcutInfo, onArchive }: Props) {
  const [usage, setUsage] = useState<UsageRecord[]>([]);

  useEffect(() => {
    invoke<UsageRecord[]>("get_usage_cmd", {
      shortcut_id: target.shortcut_id,
      days: 7,
    }).then(setUsage).catch(console.error);
  }, [target.shortcut_id]);

  const totalHits = usage.reduce((sum, r) => sum + r.hits, 0);
  const pct = Math.min(100, Math.round((totalHits / 50) * 100));
  const isMastered = pct >= 80;

  return (
    <div className="card">
      <div className="row">
        <span style={{ fontWeight: 600 }}>
          {shortcutInfo?.action ?? target.shortcut_id}
        </span>
        {isMastered && (
          <span style={{ color: "var(--accent2)", fontSize: 12 }}>✓ 已掌握</span>
        )}
        <span className="spacer" />
        <button
          className="btn secondary"
          onClick={() => onArchive(target.id)}
          style={{ fontSize: 12, padding: "3px 10px" }}
        >
          归档
        </button>
      </div>
      {shortcutInfo && shortcutInfo.keys.length > 0 && (
        <div style={{ marginTop: 4 }}>
          {shortcutInfo.keys.map((k) => <kbd key={k} className="kbd">{k}</kbd>)}
        </div>
      )}
      <div className="dim" style={{ marginTop: 4, fontSize: 12 }}>
        <span>App: {target.app}</span>
        <span style={{ marginLeft: 12 }}>过去 7 天：{totalHits} 次</span>
      </div>
      <div className="progress-bar">
        <div
          className="progress-bar__fill"
          style={{
            width: `${pct}%`,
            background: isMastered ? "var(--accent2)" : "var(--accent)",
          }}
        />
      </div>
      <div className="dim" style={{ marginTop: 4, fontSize: 11 }}>
        {pct}% 进度（50 次 / 周 = 100%）
      </div>
    </div>
  );
}
