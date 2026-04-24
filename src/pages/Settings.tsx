import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { ScheduleStrategy } from "../types";
import { appDisplayName } from "../lib/appNames";
import { invokeWithRetry } from "../lib/invokeWithRetry";
import { getLibraryDefaultApp, setLibraryDefaultApp } from "../hooks/useDefaultTarget";
import {
  getThemePreference,
  setThemePreference,
  type ThemePreference,
} from "../lib/theme";
import type { AppInfo } from "../hooks/useLibrary";
import "./Library.css";
import "./Settings.css";

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      className={`settings-toggle${on ? " settings-toggle--on" : ""}`}
      aria-pressed={on}
    >
      <span className="settings-toggle-knob" />
    </button>
  );
}

export function Settings() {
  const { t, i18n } = useTranslation();
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [defaultApp, setDefaultApp] = useState<string>(
    () => getLibraryDefaultApp() ?? ""
  );
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [strategy, setStrategy] = useState<ScheduleStrategy>("sequential");
  const [theme, setTheme] = useState<ThemePreference>(() => getThemePreference());

  useEffect(() => {
    invokeWithRetry<AppInfo[]>("list_apps_cmd")
      .then((list) => {
        setApps(list);
        setDefaultApp((current) => {
          if (current && list.some((a) => a.id === current)) return current;
          return list[0]?.id ?? "";
        });
      })
      .catch((e) => console.error("list_apps_cmd failed:", e));
    invokeWithRetry<boolean>("get_notification_enabled")
      .then(setNotifyEnabled)
      .catch(e => console.error("get_notification_enabled failed:", e));
    invokeWithRetry<string>("get_schedule_strategy")
      .then(s => setStrategy(s as ScheduleStrategy))
      .catch(e => console.error("get_schedule_strategy failed:", e));
  }, []);

  useEffect(() => {
    if (defaultApp) setLibraryDefaultApp(defaultApp);
  }, [defaultApp]);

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
        <h3>{t("settings.libraryDefaultApp")}</h3>
        <div className="settings-row">
          <label className="settings-label">
            <span>{t("settings.defaultApp")}</span>
            <select
              className="lib-app-select"
              value={defaultApp}
              onChange={(e) => setDefaultApp(e.target.value)}
              disabled={apps.length === 0}
            >
              {apps.map((a) => (
                <option key={a.id} value={a.id}>{appDisplayName(a.id)}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="card row settings-notify-card">
        <div className="settings-notify-text">
          <h3>{t("settings.notification")}</h3>
          <p className="dim">{t("settings.notificationDesc")}</p>
        </div>
        <Toggle on={notifyEnabled} onToggle={handleToggle} />
      </div>
      <div className="card">
        <h3>{t("settings.strategy")}</h3>
        <div className="settings-row">
          <label className="settings-label">
            <span>{t("settings.strategyLabel")}</span>
            <select
              className="lib-app-select"
              value={strategy}
              onChange={(e) => handleStrategyChange(e.target.value as ScheduleStrategy)}
            >
              <option value="sequential">{t("settings.strategySequential")}</option>
              <option value="weakest">{t("settings.strategyWeakest")}</option>
            </select>
          </label>
        </div>
      </div>
      <div className="card">
        <h3>{t("settings.language")}</h3>
        <div className="settings-row">
          <label className="settings-label">
            <span>{t("settings.languageLabel")}</span>
            <select
              className="lib-app-select"
              value={i18n.language}
              onChange={(e) => {
                const lang = e.target.value;
                i18n.changeLanguage(lang);
                emit('language:changed', lang).catch(() => {});
              }}
            >
              <option value="zh">中文</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
      </div>
      <div className="card">
        <h3>{t("settings.theme")}</h3>
        <div className="settings-row">
          <label className="settings-label">
            <span>{t("settings.themeLabel")}</span>
            <select
              className="lib-app-select"
              data-testid="theme-select"
              value={theme}
              onChange={(e) => {
                const next = e.target.value as ThemePreference;
                setTheme(next);
                setThemePreference(next);
              }}
            >
              <option value="system">{t("settings.themeSystem")}</option>
              <option value="light">{t("settings.themeLight")}</option>
              <option value="dark">{t("settings.themeDark")}</option>
            </select>
          </label>
        </div>
      </div>
      <p className="dim settings-footer">Shortcut Sage v0.1.0</p>
    </div>
  );
}
