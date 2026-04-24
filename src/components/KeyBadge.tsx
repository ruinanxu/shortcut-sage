import { useTranslation } from "react-i18next";
import type { ShortcutPattern } from "../types";

const MODIFIER_KEYS = new Set(["Ctrl", "Shift", "Alt", "Cmd", "Option", "⌘", "⌃", "⌥", "⇧"]);
const KEYCAP_FONT = "'JetBrains Mono', 'SF Mono', 'Cascadia Code', monospace";
const SEPARATOR_COLOR = "#8a8a92";

interface Props {
  // Outer list = chord groups (sequence steps), inner list = keys pressed
  // simultaneously. `pattern` selects the row variant; if omitted we infer
  // sequence vs chord from group count.
  keys: string[][];
  pattern?: ShortcutPattern;
}

export function KeyBadge({ keys, pattern }: Props) {
  const resolved = pattern ?? inferPattern(keys);

  if (resolved === "double_tap") {
    return <DoubleTapRow keys={keys} />;
  }
  if (resolved === "sequence") {
    return <SequenceRow keys={keys} />;
  }
  // "chord" and "hold" (Phase 3 will give hold a dedicated row).
  return <ChordRow group={keys[0] ?? []} />;
}

function inferPattern(keys: string[][]): ShortcutPattern {
  if (keys.length <= 1) return "chord";
  // Same single key repeated across every group → double-tap. Catches the
  // `[["Shift"], ["Shift"]]` shape if a caller forgets to set pattern.
  const first = keys[0];
  if (
    first.length === 1 &&
    keys.every((g) => g.length === 1 && g[0] === first[0])
  ) {
    return "double_tap";
  }
  return "sequence";
}

/** Single chord: `[ Ctrl ] [ T ]`. Pure presentational. */
function ChordRow({ group }: { group: string[] }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      {group.map((k, i) => (
        <Keycap key={`${k}-${i}`} label={k} />
      ))}
    </span>
  );
}

/** Sequence: chord groups joined by a dimmed `→`. */
function SequenceRow({ keys }: { keys: string[][] }) {
  const { t } = useTranslation();
  const combos = keys.map((g) => g.join(" ")).join(t("keys.then"));
  return (
    <span
      style={{ display: "inline-flex", alignItems: "center" }}
      aria-label={t("keys.sequenceAria", { combos })}
    >
      {keys.map((group, gi) => (
        <span key={gi} style={{ display: "inline-flex", alignItems: "center" }}>
          {gi > 0 && (
            <span
              aria-hidden="true"
              style={{
                color: SEPARATOR_COLOR,
                margin: "0 8px",
                fontFamily: KEYCAP_FONT,
                fontSize: 11,
              }}
            >
              →
            </span>
          )}
          <ChordRow group={group} />
        </span>
      ))}
    </span>
  );
}

/** Double-tap: render the key once, mid-dot, again, and a `×2` badge. */
function DoubleTapRow({ keys }: { keys: string[][] }) {
  const { t } = useTranslation();
  const key = keys[0]?.[0] ?? "";
  return (
    <span
      style={{ display: "inline-flex", alignItems: "center" }}
      aria-label={t("keys.doubleTapAria", { key })}
    >
      <Keycap label={key} />
      <span
        aria-hidden="true"
        style={{
          color: SEPARATOR_COLOR,
          margin: "0 4px",
          fontFamily: KEYCAP_FONT,
          fontSize: 11,
        }}
      >
        ·
      </span>
      <Keycap label={key} />
      <span
        aria-hidden="true"
        style={{
          color: SEPARATOR_COLOR,
          marginLeft: 4,
          fontFamily: KEYCAP_FONT,
          fontSize: 11,
          fontWeight: 600,
        }}
      >
        ×2
      </span>
    </span>
  );
}

function Keycap({ label }: { label: string }) {
  const isModifier = MODIFIER_KEYS.has(label);
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minWidth: 28,
        height: 22,
        padding: "0 7px",
        background: "var(--surface2)",
        border: "1px solid var(--border-strong)",
        borderRadius: "var(--radius-sm)",
        fontSize: 12,
        fontWeight: 600,
        color: isModifier ? "var(--accent)" : "var(--text)",
        fontFamily: KEYCAP_FONT,
        letterSpacing: "0.02em",
      }}
    >
      {label}
    </span>
  );
}
