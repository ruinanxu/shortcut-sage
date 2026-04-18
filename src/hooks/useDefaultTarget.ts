export function useDefaultTarget() {
  const defaultApp = localStorage.getItem("default_app") ?? "vscode";
  const defaultPlatform = localStorage.getItem("default_platform") ?? "windows";
  return { defaultApp, defaultPlatform };
}
