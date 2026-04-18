import { useTranslation } from "react-i18next";

interface NavBarProps {
  active: string;
  onChange: (tab: string) => void;
}

const TAB_IDS = ["today", "library", "history", "settings"] as const;

export function NavBar({ active, onChange }: NavBarProps) {
  const { t } = useTranslation();

  return (
    <nav style={{
      display: "flex",
      gap: "4px",
      padding: "8px 16px",
      background: "var(--surface)",
      borderBottom: "1px solid var(--surface2)",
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
