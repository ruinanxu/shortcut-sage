import { useTranslation } from "react-i18next";
import type { ShortcutInfo } from "../types";
import { KeyBadge } from "./KeyBadge";

interface Props {
  shortcut: ShortcutInfo;
  onAdd: (id: string) => void;
  onRemove?: (id: string) => void;
  added: boolean;
  loading?: boolean;
  error?: boolean;
  disabled?: boolean;
}

export function ShortcutRow({ shortcut, onAdd, onRemove, added, loading, error, disabled }: Props) {
  const { t } = useTranslation();

  return (
    <div className="card row" style={{ marginBottom: 8 }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600 }}>
          {shortcut.action}
          {shortcut.action_zh && (
            <span className="dim" style={{ fontWeight: 400, marginLeft: 8, fontSize: 12 }}>
              {shortcut.action_zh}
            </span>
          )}
        </div>
        <div style={{ marginTop: 4 }}>
          <KeyBadge keys={shortcut.keys} />
          <span className="dim" style={{ marginLeft: 8, fontSize: 11 }}>
            {t("common.difficulty")} {shortcut.difficulty} · {t(`category.${shortcut.category}`, { defaultValue: shortcut.category })}
          </span>
        </div>
      </div>
      {added ? (
        <button
          className="btn secondary"
          onClick={() => onRemove?.(shortcut.id)}
          style={{ fontSize: 12, padding: "4px 10px" }}
        >
          ✓ {t("library.added")}
        </button>
      ) : error ? (
        <span style={{ color: "var(--warn)", fontSize: 12, whiteSpace: "nowrap" }}>
          {t("library.addFailed")}
        </span>
      ) : (
        <button
          className="btn"
          onClick={() => onAdd(shortcut.id)}
          disabled={loading || disabled}
          style={{ opacity: (loading || disabled) ? 0.5 : 1 }}
          title={disabled ? t("library.maxTargets") : undefined}
        >
          {loading ? "…" : t("library.addTarget")}
        </button>
      )}
    </div>
  );
}
