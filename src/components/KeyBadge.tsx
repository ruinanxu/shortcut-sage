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
              minWidth: 30,
              height: 26,
              padding: "0 8px",
              background: isModifier
                ? "linear-gradient(180deg, #1e293b 0%, #0f172a 100%)"
                : "linear-gradient(180deg, #27272a 0%, #18181b 100%)",
              border: `1px solid ${isModifier ? "rgba(59,130,246,0.3)" : "rgba(255,255,255,0.12)"}`,
              borderBottom: `3px solid ${isModifier ? "#0c1629" : "#09090b"}`,
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 600,
              color: isModifier ? "#60a5fa" : "#e4e4e7",
              boxShadow: "0 1px 0 rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.06)",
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
