import { useState, useEffect } from "react";

const APPS = ["vscode", "chrome", "figma", "system"] as const;
const PLATFORMS = ["windows", "macos", "linux"] as const;

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      style={{
        width: 42,
        height: 24,
        borderRadius: 12,
        border: "none",
        background: on ? "#4f46e5" : "#374151",
        cursor: "pointer",
        padding: 0,
        position: "relative",
        flexShrink: 0,
        transition: "background 200ms ease",
      }}
      aria-pressed={on}
    >
      <span
        style={{
          position: "absolute",
          top: 3,
          left: on ? 21 : 3,
          width: 18,
          height: 18,
          borderRadius: "50%",
          background: "#fff",
          transition: "left 200ms ease",
        }}
      />
    </button>
  );
}

export function Settings() {
  const [defaultApp, setDefaultApp] = useState(
    () => localStorage.getItem("default_app") ?? "vscode"
  );
  const [defaultPlatform, setDefaultPlatform] = useState(
    () => localStorage.getItem("default_platform") ?? "windows"
  );
  const [notifyEnabled, setNotifyEnabled] = useState(
    () => localStorage.getItem("daily_notification_enabled") === "true"
  );

  useEffect(() => {
    localStorage.setItem("default_app", defaultApp);
  }, [defaultApp]);

  useEffect(() => {
    localStorage.setItem("default_platform", defaultPlatform);
  }, [defaultPlatform]);

  function handleToggle() {
    const next = !notifyEnabled;
    setNotifyEnabled(next);
    localStorage.setItem("daily_notification_enabled", String(next));
  }

  return (
    <div className="page">
      <h2>设置</h2>
      <div className="card">
        <h3>默认应用 / 平台</h3>
        <div style={{ display: "flex", gap: 16, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 14 }}>默认应用:</span>
            <select
              value={defaultApp}
              onChange={(e) => setDefaultApp(e.target.value)}
              style={{
                padding: "4px 8px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--surface2)",
                background: "var(--surface)",
                color: "var(--text)",
                fontSize: 14,
              }}
            >
              {APPS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 14 }}>默认平台:</span>
            <select
              value={defaultPlatform}
              onChange={(e) => setDefaultPlatform(e.target.value)}
              style={{
                padding: "4px 8px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--surface2)",
                background: "var(--surface)",
                color: "var(--text)",
                fontSize: 14,
              }}
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="card row" style={{ alignItems: "center" }}>
        <div style={{ flex: 1 }}>
          <h3>每日摘要通知</h3>
          <p className="dim" style={{ marginTop: 4, fontSize: 13 }}>
            每天 20:00（北京时间）自动发送今日快捷键使用摘要。
          </p>
        </div>
        <Toggle on={notifyEnabled} onToggle={handleToggle} />
      </div>
      <p className="dim" style={{ marginTop: 32, fontSize: 11, textAlign: "center" }}>
        ShortcutSage v0.1 — Phase 2
      </p>
    </div>
  );
}
