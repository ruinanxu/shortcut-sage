import { useTranslation } from "react-i18next";
import type { ShortcutInfo } from "../types";
import { KeyBadge } from "./KeyBadge";
import { pickActionLabel } from "../lib/actionLabel";
import { MAX_ACTIVE_TARGETS } from "../lib/constants";

interface Props {
  shortcut: ShortcutInfo;
  index?: number;
  onAdd: (id: string) => void;
  onRemove?: (id: string) => void;
  added: boolean;
  loading?: boolean;
  error?: boolean;
  disabled?: boolean;
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" style={{ flexShrink: 0 }}>
      <path d="M3 7.5L5.5 10L11 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

export function ShortcutRow({ shortcut, index = 0, onAdd, onRemove, added, loading, error, disabled }: Props) {
  const { t, i18n } = useTranslation();

  return (
    <div
      className={`lib-row${added ? " lib-row--added" : ""}`}
      style={{ "--index": index } as React.CSSProperties}
    >
      <div className="lib-row-content">
        <div className="lib-row-top">
          <KeyBadge keys={shortcut.keys} pattern={shortcut.pattern} />
          <span className="lib-row-action">
            {pickActionLabel(shortcut, i18n.language)}
          </span>
        </div>
        <div className="lib-row-meta">
          {t("common.difficulty")} {shortcut.difficulty} · {t(`category.${shortcut.category}`, { defaultValue: shortcut.category })}
        </div>
      </div>
      <div className="lib-row-actions">
        {added ? (
          <button
            className="btn ghost btn-sm lib-row-added-btn"
            onClick={() => onRemove?.(shortcut.id)}
          >
            <CheckIcon /> {t("library.added")}
          </button>
        ) : error ? (
          <span className="lib-row-error">{t("library.addFailed")}</span>
        ) : (
          <button
            className="btn btn-sm"
            onClick={() => onAdd(shortcut.id)}
            disabled={loading || disabled}
            style={{ opacity: (loading || disabled) ? 0.5 : 1 }}
            title={disabled ? t("library.maxTargets", { count: MAX_ACTIVE_TARGETS }) : undefined}
          >
            {loading ? "..." : t("library.addTarget")}
          </button>
        )}
      </div>
    </div>
  );
}
