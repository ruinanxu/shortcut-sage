interface NavBarProps {
  active: string;
  onChange: (tab: string) => void;
}

const TABS = [
  { id: "today", label: "本周目标" },
  { id: "library", label: "快捷键库" },
  { id: "history", label: "历史" },
  { id: "settings", label: "设置" },
];

export function NavBar({ active, onChange }: NavBarProps) {
  return (
    <nav style={{
      display: "flex",
      gap: "4px",
      padding: "8px 16px",
      background: "var(--surface)",
      borderBottom: "1px solid var(--surface2)",
    }}>
      {TABS.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`nav-item${active === tab.id ? " active" : ""}`}
        >
          {tab.label}
        </button>
      ))}
    </nav>
  );
}
