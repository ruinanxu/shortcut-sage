// Theme preference: persisted in localStorage, applied as `data-theme` attribute
// on <html>. Three states: "system" (follow OS), "light", "dark".
//
// HUD window does NOT call applyTheme — it stays dark glass regardless
// (tokens are scoped under --hud-* in HudApp.css).

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "theme";

function isPreference(v: unknown): v is ThemePreference {
  return v === "system" || v === "light" || v === "dark";
}

export function getThemePreference(): ThemePreference {
  if (typeof localStorage === "undefined") return "system";
  const v = localStorage.getItem(STORAGE_KEY);
  return isPreference(v) ? v : "system";
}

export function setThemePreference(pref: ThemePreference): void {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, pref);
  }
  applyTheme(pref);
}

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function applyTheme(pref: ThemePreference): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", resolveTheme(pref));
}

let mediaQuery: MediaQueryList | null = null;
let mediaListener: ((e: MediaQueryListEvent) => void) | null = null;

// Initialize at app boot. Applies the persisted preference and starts listening
// to OS theme changes (only takes effect when preference is "system").
export function initTheme(): void {
  const pref = getThemePreference();
  applyTheme(pref);

  if (typeof window === "undefined" || !window.matchMedia) return;
  if (mediaQuery && mediaListener) {
    mediaQuery.removeEventListener("change", mediaListener);
  }
  mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  mediaListener = () => {
    if (getThemePreference() === "system") {
      applyTheme("system");
    }
  };
  mediaQuery.addEventListener("change", mediaListener);
}
