import { useTargets } from "../hooks/useTargets";
import { UsageChart } from "../components/UsageChart";

export function History() {
  const { targets, loading } = useTargets();

  if (loading) return <div className="page dim">加载中…</div>;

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
      {targets.map((t) => (
        <div key={t.id} className="card">
          <h3>{t.shortcut_id}</h3>
          <UsageChart shortcutId={t.shortcut_id} />
        </div>
      ))}
    </div>
  );
}
