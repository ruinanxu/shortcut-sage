import { useTargets } from "../hooks/useTargets";
import { useShortcuts } from "../hooks/useShortcuts";
import { TargetCard } from "../components/TargetCard";

export function Dashboard() {
  const { targets, loading, addTarget, archiveTarget } = useTargets();
  const { recommendations } = useShortcuts();

  if (loading) return <div className="page dim">加载中…</div>;

  return (
    <div className="page">
      <h2>本周目标</h2>
      {targets.length === 0 ? (
        <p className="dim">还没有目标，去快捷键库添加一个吧。</p>
      ) : (
        targets.map((t) => (
          <TargetCard
            key={t.id}
            target={t}
            onArchive={archiveTarget}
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
              </div>
              <button
                className="btn"
                onClick={() => addTarget(r.shortcut_id, "vscode", "windows")}
              >
                添加目标
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
