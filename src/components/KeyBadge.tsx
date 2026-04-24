import { useTranslation } from "react-i18next";
import type { ShortcutPattern } from "../types";

const MODIFIER_KEYS = new Set(["Ctrl", "Shift", "Alt", "Cmd", "Option", "⌘", "⌃", "⌥", "⇧"]);
const KEYCAP_FONT = "'JetBrains Mono', 'SF Mono', 'Cascadia Code', monospace";
const SEPARATOR_COLOR = "var(--text-muted)";

interface Props {
  // Outer list = chord groups (sequence steps), inner list = keys pressed
  // simultaneously. `pattern` selects the row variant; if omitted we infer
  // sequence vs chord from group count.
  keys: string[][];
  pattern?: ShortcutPattern;
  /** Optional hold duration in milliseconds; only meaningful for `hold`. */
  holdMs?: number;
}

export function KeyBadge({ keys, pattern, holdMs }: Props) {
  const resolved = pattern ?? inferPattern(keys);

  if (resolved === "double_tap") {
    return <DoubleTapRow keys={keys} />;
  }
  if (resolved === "sequence") {
    return <SequenceRow keys={keys} />;
  }
  if (resolved === "hold") {
    return <HoldRow group={keys[0] ?? []} ms={holdMs} />;
  }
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

/** Hold: dashed-border keycap + small `hold` pill (with optional `ms`). */
function HoldRow({ group, ms }: { group: string[]; ms?: number }) {
  const { t } = useTranslation();
  const key = group.join(" ");
  const ariaKey = ms != null
    ? t("keys.holdAriaWithMs", { key, ms })
    : t("keys.holdAria", { key });
  const pillText = ms != null ? t("keys.holdWithMs", { ms }) : t("keys.hold");
  return (
    <span
      style={{ display: "inline-flex", alignItems: "center" }}
      aria-label={ariaKey}
    >
      {group.map((k, i) => (
        <Keycap key={`${k}-${i}`} label={k} borderStyle="dashed" />
      ))}
      <span
        aria-hidden="true"
        style={{
          display: "inline-block",
          marginLeft: 6,
          padding: "1px 6px",
          borderRadius: 4,
          background: "var(--hover-overlay)",
          border: `1px solid ${SEPARATOR_COLOR}`,
          color: SEPARATOR_COLOR,
          fontFamily: KEYCAP_FONT,
          fontSize: 10,
          fontWeight: 600,
          letterSpacing: "0.04em",
        }}
      >
        {pillText}
      </span>
    </span>
  );
}

function Keycap({ label, borderStyle = "solid" }: { label: string; borderStyle?: "solid" | "dashed" }) {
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
        background: "var(--surface-2)",
        border: `1px ${borderStyle} var(--border-strong)`,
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
