import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { ScheduleStrategy } from "../types";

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
  const { t, i18n } = useTranslation();
  const [defaultApp, setDefaultApp] = useState(
    () => localStorage.getItem("default_app") ?? "vscode"
  );
  const [defaultPlatform, setDefaultPlatform] = useState(
    () => localStorage.getItem("default_platform") ?? "windows"
  );
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [strategy, setStrategy] = useState<ScheduleStrategy>("sequential");

  useEffect(() => {
    invoke<boolean>("get_notification_enabled")
      .then(setNotifyEnabled)
      .catch(e => console.error("get_notification_enabled failed:", e));
    invoke<string>("get_schedule_strategy")
      .then(s => setStrategy(s as ScheduleStrategy))
      .catch(e => console.error("get_schedule_strategy failed:", e));
  }, []);

  useEffect(() => {
    localStorage.setItem("default_app", defaultApp);
  }, [defaultApp]);

  useEffect(() => {
    localStorage.setItem("default_platform", defaultPlatform);
  }, [defaultPlatform]);

  function handleToggle() {
    const next = !notifyEnabled;
    setNotifyEnabled(next);
    invoke("set_notification_enabled", { enabled: next }).catch(console.error);
  }

  function handleStrategyChange(val: ScheduleStrategy) {
    setStrategy(val);
    invoke("set_schedule_strategy", { strategy: val });
  }

  return (
    <div className="page">
      <h2>{t("settings.title")}</h2>
      <div className="card">
        <h3>{t("settings.defaultAppPlatform")}</h3>
        <div style={{ display: "flex", gap: 16, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 14 }}>{t("settings.defaultApp")}</span>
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
            <span style={{ fontSize: 14 }}>{t("settings.defaultPlatform")}</span>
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
          <h3>{t("settings.notification")}</h3>
          <p className="dim" style={{ marginTop: 4, fontSize: 13 }}>
            {t("settings.notificationDesc")}
          </p>
        </div>
        <Toggle on={notifyEnabled} onToggle={handleToggle} />
      </div>
      <div className="card">
        <h3>{t("settings.strategy")}</h3>
        <div style={{ display: "flex", gap: 16, marginTop: 12, alignItems: "center" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 14 }}>{t("settings.strategyLabel")}</span>
            <select
              value={strategy}
              onChange={(e) => handleStrategyChange(e.target.value as ScheduleStrategy)}
              style={{
                padding: "4px 8px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--surface2)",
                background: "var(--surface)",
                color: "var(--text)",
                fontSize: 14,
              }}
            >
              <option value="sequential">{t("settings.strategySequential")}</option>
              <option value="weakest">{t("settings.strategyWeakest")}</option>
            </select>
          </label>
        </div>
      </div>
      <div className="card">
        <h3>{t("settings.language")}</h3>
        <div style={{ display: "flex", gap: 16, marginTop: 12, alignItems: "center" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 14 }}>{t("settings.languageLabel")}</span>
            <select
              value={i18n.language}
              onChange={(e) => {
                const lang = e.target.value;
                i18n.changeLanguage(lang);
                emit('language:changed', lang).catch(() => {});
              }}
              style={{
                padding: "4px 8px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--surface2)",
                background: "var(--surface)",
                color: "var(--text)",
                fontSize: 14,
              }}
            >
              <option value="zh">中文</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
      </div>
      <p className="dim" style={{ marginTop: 32, fontSize: 11, textAlign: "center" }}>
        ShortcutSage v0.1 — Phase 3
      </p>
    </div>
  );
}
