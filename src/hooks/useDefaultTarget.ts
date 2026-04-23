// localStorage key kept as "default_app" for backwards compatibility with
// existing user installs; semantically it's now just a Library page filter hint.
const STORAGE_KEY = "default_app";

export function getLibraryDefaultApp(): string | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage.getItem(STORAGE_KEY);
}

export function setLibraryDefaultApp(appId: string): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(STORAGE_KEY, appId);
}

export function useLibraryDefaultApp(): string | null {
  return getLibraryDefaultApp();
}
