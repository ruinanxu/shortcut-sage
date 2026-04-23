import { useState, useCallback } from "react";
import { useTargets } from "../hooks/useTargets";
import { useShortcuts } from "../hooks/useShortcuts";
import { TargetCard } from "../components/TargetCard";
import type { ShortcutInfo } from "../types";

interface Props {
  onChange: (tab: string) => void;
}

export function Dashboard({ onChange }: Props) {
  const { targets, loading, addTarget, archiveTarget } = useTargets();
  const { shortcuts, recommendations } = useShortcuts();
  const [toast, setToast] = useState(false);

  const handleArchive = useCallback((id: string) => {
    archiveTarget(id);
    setToast(true);
    setTimeout(() => setToast(false), 3000);
  }, [archiveTarget]);

  const shortcutMap = new Map<string, ShortcutInfo>(shortcuts.map((s) => [s.id, s]));

  if (loading) return <div className="page dim">加载中…</div>;

  return (
    <div className="page">
      <h2>本周目标</h2>
      {targets.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: 32 }}>
          <p className="dim" style={{ marginBottom: 12 }}>还没有学习目标</p>
          <button className="btn" onClick={() => onChange("library")}>
            去快捷键库添加第一个目标
          </button>
        </div>
      ) : (
        targets.map((t) => (
          <TargetCard
            key={t.id}
            target={t}
            shortcutInfo={shortcutMap.get(t.shortcut_id)}
            onArchive={handleArchive}
          />
        ))
      )}

      {recommendations.length > 0 && (
        <>
          <h2 style={{ marginTop: 24 }}>推荐学习</h2>
          {recommendations.map((r) => (
            <div key={r.shortcut_id} className="card row">
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{r.action}</div>
                {r.action_zh && <div className="dim" style={{ fontSize: 12 }}>{r.action_zh}</div>}
                <div style={{ marginTop: 4 }}>
                  {r.keys.map((k) => <kbd key={k} className="kbd">{k}</kbd>)}
                </div>
                <span style={{ fontSize: 11, color: "var(--dim)" }}>
                  {r.reason === "new_user" ? "新手推荐" : "最近很少用"} · 难度 {r.difficulty}
                </span>
              </div>
              <button
                className="btn"
                onClick={() => addTarget({
                  id: r.shortcut_id,
                  action: r.action,
                  action_zh: r.action_zh,
                  keys: r.keys,
                  category: r.category,
                  difficulty: r.difficulty,
                  app: r.app,
                })}
              >
                添加目标
              </button>
            </div>
          ))}
        </>
      )}

      {toast && (
        <div
          style={{
            position: "fixed",
            bottom: 24,
            left: "50%",
            transform: "translateX(-50%)",
            background: "#1f2133",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 8,
            padding: "10px 20px",
            color: "#f1f5f9",
            zIndex: 1000,
            pointerEvents: "none",
          }}
        >
          已归档
        </div>
      )}
    </div>
  );
}
