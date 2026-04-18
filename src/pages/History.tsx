import { useTargets } from "../hooks/useTargets";
import { useShortcuts } from "../hooks/useShortcuts";
import { UsageChart } from "../components/UsageChart";

export function History() {
  const { targets, loading: targetsLoading } = useTargets();
  const { shortcuts, loading: shortcutsLoading } = useShortcuts();

  if (targetsLoading || shortcutsLoading) return <div className="page dim">加载中…</div>;

  const shortcutMap = new Map(shortcuts.map((s) => [s.id, s]));

  if (targets.length === 0) {
    return (
      <div className="page">
        <h2>历史图表</h2>
        <p className="dim">还没有追踪的快捷键。</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h2>历史图表</h2>
      {targets.map((t) => {
        const shortcut = shortcutMap.get(t.shortcut_id);
        const label = shortcut?.action_zh ?? shortcut?.action ?? t.shortcut_id;
        return (
          <div key={t.id} className="card">
            <h3>{label}</h3>
            <UsageChart shortcutId={t.shortcut_id} />
          </div>
        );
      })}
    </div>
  );
}
