import { useTranslation } from "react-i18next";

interface NavBarProps {
  active: string;
  onChange: (tab: string) => void;
}

const TAB_IDS = ["today", "myTargets", "library", "history", "settings"] as const;

export function NavBar({ active, onChange }: NavBarProps) {
  const { t } = useTranslation();

  return (
    <nav style={{
      display: "flex",
      alignItems: "center",
      height: 44,
      padding: "0 24px",
      background: "var(--surface)",
      borderBottom: "1px solid rgba(255,255,255,0.06)",
      gap: 0,
    }}>
      {TAB_IDS.map((id) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          className={`nav-item${active === id ? " active" : ""}`}
        >
          {t(`nav.${id}`)}
        </button>
      ))}
    </nav>
  );
}
