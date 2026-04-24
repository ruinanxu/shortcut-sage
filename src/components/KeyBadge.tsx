const MODIFIER_KEYS = new Set(["Ctrl", "Shift", "Alt", "Cmd", "⌘", "⌃", "⌥", "⇧"]);

interface Props {
  // Phase 1 grouped schema: outer list = chord groups (sequence steps),
  // inner list = keys pressed simultaneously. Phase 1 keeps the visual
  // identical by flattening; Phase 2 introduces a real dispatcher.
  keys: string[][];
}

export function KeyBadge({ keys }: Props) {
  const flat = keys.flat();
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      {flat.map((k) => {
        const isModifier = MODIFIER_KEYS.has(k);
        return (
          <span
            key={k}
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
              fontFamily: "'JetBrains Mono', 'SF Mono', 'Cascadia Code', monospace",
              letterSpacing: "0.02em",
            }}
          >
            {k}
          </span>
        );
      })}
    </span>
  );
}
