export const APP_DISPLAY_NAMES: Record<string, string> = {
  vscode: "VS Code",
  emacs: "Emacs",
  chrome: "Chrome",
  excel: "Excel",
  notion: "Notion",
  slack: "Slack",
  word: "Word",
  "windows-system": "Windows",
};

export function appDisplayName(appId: string): string {
  return APP_DISPLAY_NAMES[appId] ?? appId;
}
