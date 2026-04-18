import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import zh from "./locales/zh.json";
import en from "./locales/en.json";

const savedLang =
  typeof localStorage !== "undefined" && typeof localStorage.getItem === "function"
    ? localStorage.getItem("language")
    : null;

i18n.use(initReactI18next).init({
  resources: {
    zh: { translation: zh },
    en: { translation: en },
  },
  lng: savedLang || "zh",
  fallbackLng: "zh",
  interpolation: { escapeValue: false },
});

// Keep html lang attribute in sync
i18n.on("languageChanged", (lng) => {
  document.documentElement.lang = lng;
  localStorage.setItem("language", lng);
});

// Set initial html lang
document.documentElement.lang = i18n.language;

export default i18n;
