import { useState, useMemo, useCallback } from "react";
import { useLibrary } from "../hooks/useLibrary";
import { useTargets } from "../hooks/useTargets";
import { useDefaultTarget } from "../hooks/useDefaultTarget";
import { ShortcutRow } from "../components/ShortcutRow";

export function Library() {
  const { apps, selectedAppId, setSelectedAppId, shortcuts, loading } = useLibrary();
  const { targets, addTarget, loading: targetsLoading } = useTargets();
  const { defaultApp, defaultPlatform } = useDefaultTarget();
  const [search, setSearch] = useState("");
  const [activeCategories, setActiveCategories] = useState<Set<string>>(new Set());

  const activeIds = useMemo(
    () => new Set(targets.map((t) => t.shortcut_id)),
    [targets]
  );

  const categories = useMemo(() => {
    const cats = Array.from(new Set(shortcuts.map((s) => s.category)));
    return cats.sort();
  }, [shortcuts]);

  function selectApp(appId: string) {
    setSelectedAppId(appId);
    setActiveCategories(new Set());
  }

  function toggleCategory(cat: string) {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return shortcuts.filter((s) => {
      const matchesSearch =
        !q ||
        s.action.toLowerCase().includes(q) ||
        (s.action_zh ?? "").toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q);
      const matchesCategory =
        activeCategories.size === 0 || activeCategories.has(s.category);
      return matchesSearch && matchesCategory;
    });
  }, [shortcuts, search, activeCategories]);

  const isFiltered = search.length > 0 || activeCategories.size > 0;

  const handleAdd = useCallback(
    (id: string) => addTarget(id, defaultApp, defaultPlatform),
    [addTarget, defaultApp, defaultPlatform]
  );

  if (loading || targetsLoading) return <div className="page dim">加载中…</div>;

  return (
    <div className="page" style={{ padding: 0 }}>
      {/* Search */}
      <div style={{ padding: "12px 16px 8px", position: "relative" }}>
        <h2 style={{ margin: "0 0 8px" }}>快捷键库</h2>
        <div style={{ position: "relative" }}>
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
      </div>

      {/* App tabs */}
      <div
        style={{
          display: "flex",
          gap: 4,
          padding: "0 16px 10px",
          overflowX: "auto",
          flexWrap: "nowrap",
          borderBottom: "1px solid var(--surface2)",
        }}
      >
        {apps.map((a) => (
          <button
            key={a.id}
            onClick={() => selectApp(a.id)}
            style={{
              padding: "5px 12px",
              borderRadius: 20,
              border: "1px solid var(--surface2)",
              background: a.id === selectedAppId ? "var(--accent)" : "var(--surface)",
              color: a.id === selectedAppId ? "#fff" : "var(--dim)",
              fontSize: 13,
              cursor: "pointer",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {a.name}
          </button>
        ))}
      </div>

      {/* Category chips */}
      {categories.length > 0 && (
        <div style={{ display: "flex", gap: 6, padding: "10px 16px 8px", flexWrap: "wrap" }}>
          <button
            onClick={() => setActiveCategories(new Set())}
            style={{
              padding: "3px 10px",
              borderRadius: 12,
              border: `1px solid ${activeCategories.size === 0 ? "var(--accent)" : "var(--surface2)"}`,
              background:
                activeCategories.size === 0
                  ? "color-mix(in srgb, var(--accent) 15%, transparent)"
                  : "var(--surface)",
              color: activeCategories.size === 0 ? "var(--accent)" : "var(--dim)",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            全部
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => toggleCategory(cat)}
              style={{
                padding: "3px 10px",
                borderRadius: 12,
                border: `1px solid ${activeCategories.has(cat) ? "var(--accent)" : "var(--surface2)"}`,
                background: activeCategories.has(cat)
                  ? "color-mix(in srgb, var(--accent) 15%, transparent)"
                  : "var(--surface)",
                color: activeCategories.has(cat) ? "var(--accent)" : "var(--dim)",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Count */}
      {isFiltered && (
        <div className="dim" style={{ fontSize: 12, padding: "0 16px 8px" }}>
          显示 {filtered.length} / {shortcuts.length} 条
        </div>
      )}

      {/* Shortcut list */}
      <div style={{ padding: "0 16px 16px" }}>
        {filtered.map((s) => (
          <ShortcutRow
            key={s.id}
            shortcut={s}
            added={activeIds.has(s.id)}
            onAdd={handleAdd}
          />
        ))}
        {filtered.length === 0 && (
          <p className="dim">没有匹配的快捷键。</p>
        )}
      </div>
    </div>
  );
}
