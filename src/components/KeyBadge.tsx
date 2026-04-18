const MODIFIER_KEYS = new Set(["Ctrl", "Shift", "Alt", "Cmd", "⌘", "⌃", "⌥", "⇧"]);

interface Props {
  keys: string[];
}

export function KeyBadge({ keys }: Props) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      {keys.map((k) => {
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
              padding: "0 6px",
              background: "#1a1b2e",
              border: `1px solid ${isModifier ? "#4f46e5" : "#4b5563"}`,
              borderBottom: `2px solid ${isModifier ? "#3730a3" : "#374151"}`,
              borderRadius: 5,
              fontSize: 12,
              fontWeight: 500,
              color: isModifier ? "#a5b4fc" : "#e5e7eb",
              boxShadow: "0 1px 0 0 #374151",
              fontFamily: "inherit",
            }}
          >
            {k}
          </span>
        );
      })}
    </span>
  );
}
