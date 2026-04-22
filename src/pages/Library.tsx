import { useState, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useLibrary } from "../hooks/useLibrary";
import { useTargets } from "../hooks/useTargets";
import { useDefaultTarget } from "../hooks/useDefaultTarget";
import { ShortcutRow } from "../components/ShortcutRow";
import "./Library.css";

type SortKey = "difficulty" | "name" | "category";

export function Library() {
  const { t } = useTranslation();
  const { apps, selectedAppId, setSelectedAppId, shortcuts, loading } = useLibrary();
  const { targets, addTarget, archiveTarget, loading: targetsLoading } = useTargets();
  const { defaultApp, defaultPlatform } = useDefaultTarget();
  const [search, setSearch] = useState("");
  const [activeCategories, setActiveCategories] = useState<Set<string>>(new Set());
  const [sortBy, setSortBy] = useState<SortKey>("difficulty");
  const [adding, setAdding] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  const activeIds = useMemo(
    () => new Set(targets.map((t) => t.shortcut_id)),
    [targets]
  );

  const maxReached = targets.length >= 3;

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
    const list = shortcuts.filter((s) => {
      const matchesSearch =
        !q ||
        s.action.toLowerCase().includes(q) ||
        (s.action_zh ?? "").toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q);
      const matchesCategory =
        activeCategories.size === 0 || activeCategories.has(s.category);
      return matchesSearch && matchesCategory;
    });

    return list.sort((a, b) => {
      switch (sortBy) {
        case "difficulty":
          return a.difficulty - b.difficulty;
        case "name":
          return a.action.localeCompare(b.action);
        case "category":
          return a.category.localeCompare(b.category) || a.difficulty - b.difficulty;
        default:
          return 0;
      }
    });
  }, [shortcuts, search, activeCategories, sortBy]);

  const isFiltered = search.length > 0 || activeCategories.size > 0;

  const handleAdd = useCallback(
    async (id: string) => {
      setAdding(id);
      setAddError(null);
      try {
        await addTarget(id, defaultApp, defaultPlatform);
      } catch {
        setAddError(id);
        setTimeout(() => setAddError(null), 3000);
      } finally {
        setAdding(null);
      }
    },
    [addTarget, defaultApp, defaultPlatform]
  );

  const handleRemove = useCallback(
    async (shortcutId: string) => {
      const target = targets.find((t) => t.shortcut_id === shortcutId);
      if (target) {
        try {
          await archiveTarget(target.id);
        } catch (e) {
          console.error("archive failed:", e);
        }
      }
    },
    [targets, archiveTarget]
  );

  if (loading || targetsLoading) return <div className="page dim">{t("common.loading")}</div>;

  return (
    <div className="page">
      <h2>{t("library.title")}</h2>

      {/* Search bar: [app select] [search input] */}
      <div className="lib-search-bar">
        <select
          className="lib-app-select"
          value={selectedAppId}
          onChange={(e) => selectApp(e.target.value)}
        >
          {apps.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <div className="lib-search-wrap">
          <input
            className="lib-search-input"
            type="text"
            placeholder={t("library.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              className="lib-search-clear"
              onClick={() => setSearch("")}
              aria-label={t("library.clearSearch")}
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Category chips */}
      {categories.length > 0 && (
        <div className="lib-categories">
          <button
            className={`lib-chip${activeCategories.size === 0 ? " lib-chip--active" : ""}`}
            onClick={() => setActiveCategories(new Set())}
          >
            {t("common.all")}
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              className={`lib-chip${activeCategories.has(cat) ? " lib-chip--active" : ""}`}
              onClick={() => toggleCategory(cat)}
            >
              {t(`category.${cat}`, { defaultValue: cat })}
            </button>
          ))}
        </div>
      )}

      {/* Count + Sort */}
      <div className="lib-toolbar">
        {isFiltered ? (
          <span className="lib-count">
            {t("library.showCount", { shown: filtered.length, total: shortcuts.length })}
          </span>
        ) : <span />}
        <div className="lib-sort">
          <span className="lib-sort-label">{t("library.sortLabel")}</span>
          {(["difficulty", "name", "category"] as SortKey[]).map((key) => (
            <button
              key={key}
              className={`lib-sort-btn${sortBy === key ? " lib-sort-btn--active" : ""}`}
              onClick={() => setSortBy(key)}
            >
              {t(`library.sort${key.charAt(0).toUpperCase() + key.slice(1)}` as "library.sortDifficulty")}
            </button>
          ))}
        </div>
      </div>

      {/* Shortcut list */}
      <div className="lib-list">
        {filtered.map((s, idx) => (
          <ShortcutRow
            key={s.id}
            shortcut={s}
            index={idx}
            added={activeIds.has(s.id)}
            onAdd={handleAdd}
            onRemove={handleRemove}
            loading={adding === s.id}
            error={addError === s.id}
            disabled={maxReached && !activeIds.has(s.id)}
          />
        ))}
        {filtered.length === 0 && (
          <p className="dim" style={{ padding: "20px 0" }}>{t("library.noMatch")}</p>
        )}
      </div>
    </div>
  );
}
