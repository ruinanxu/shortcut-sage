import { useState } from "react";
import { useShortcuts } from "../hooks/useShortcuts";
import { useTargets } from "../hooks/useTargets";
import { useDefaultTarget } from "../hooks/useDefaultTarget";
import { ShortcutRow } from "../components/ShortcutRow";

export function Library() {
  const { shortcuts, loading: shortcutsLoading } = useShortcuts();
  const { targets, addTarget, loading: targetsLoading } = useTargets();
  const { defaultApp, defaultPlatform } = useDefaultTarget();
  const [search, setSearch] = useState("");

  const loading = shortcutsLoading || targetsLoading;
  const activeIds = new Set(targets.map((t) => t.shortcut_id));

  const filtered = shortcuts.filter((s) => {
    const q = search.toLowerCase();
    return (
      s.action.toLowerCase().includes(q) ||
      (s.action_zh ?? "").toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q)
    );
  });

  if (loading) return <div className="page dim">加载中…</div>;

  return (
    <div className="page">
      <h2>快捷键库</h2>
      <div style={{ position: "relative", marginBottom: search ? 8 : 16 }}>
        <input
          type="text"
          placeholder="搜索…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            width: "100%",
            padding: "8px 36px 8px 12px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--surface2)",
            background: "var(--surface)",
            color: "var(--text)",
            fontSize: 14,
            boxSizing: "border-box",
          }}
        />
        {search && (
          <button
            onClick={() => setSearch("")}
            style={{
              position: "absolute",
              right: 8,
              top: "50%",
              transform: "translateY(-50%)",
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "var(--dim)",
              fontSize: 16,
              lineHeight: 1,
              padding: "0 4px",
            }}
            aria-label="清除搜索"
          >
            ×
          </button>
        )}
      </div>
      {search && (
        <div className="dim" style={{ fontSize: 12, marginBottom: 12 }}>
          显示 {filtered.length} / {shortcuts.length} 条
        </div>
      )}
      {filtered.map((s) => (
        <ShortcutRow
          key={s.id}
          shortcut={s}
          added={activeIds.has(s.id)}
          onAdd={(id) => addTarget(id, defaultApp, defaultPlatform)}
        />
      ))}
      {filtered.length === 0 && (
        <p className="dim">没有匹配的快捷键。</p>
      )}
    </div>
  );
}
