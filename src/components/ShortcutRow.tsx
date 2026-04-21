import { useTranslation } from "react-i18next";
import type { ShortcutInfo } from "../types";
import { KeyBadge } from "./KeyBadge";

interface Props {
  shortcut: ShortcutInfo;
  onAdd: (id: string) => void;
  added: boolean;
  loading?: boolean;
  error?: boolean;
}

export function ShortcutRow({ shortcut, onAdd, added, loading, error }: Props) {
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
        <span style={{ color: "var(--accent2)", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>
          ✓ {t("library.added")}
        </span>
      ) : error ? (
        <span style={{ color: "var(--warn)", fontSize: 12, whiteSpace: "nowrap" }}>
          {t("library.addFailed")}
        </span>
      ) : (
        <button
          className="btn"
          onClick={() => onAdd(shortcut.id)}
          disabled={loading}
          style={{ opacity: loading ? 0.6 : 1 }}
        >
          {loading ? "…" : t("library.addTarget")}
        </button>
      )}
    </div>
  );
}
