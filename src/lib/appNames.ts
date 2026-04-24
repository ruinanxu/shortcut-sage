export const APP_DISPLAY_NAMES: Record<string, string> = {
  vscode: "VS Code",
  emacs: "Emacs",
  chrome: "Chrome",
  excel: "Excel",
  notion: "Notion",
  slack: "Slack",
  word: "Word",
  vim: "Vim",
  powershell: "PowerShell",
  terminal: "Terminal",
  "windows-system": "Windows",
  "windows-terminal": "Windows Terminal",
  "mac-system": "macOS",
  obsidian: "Obsidian",
  jetbrains: "JetBrains IDE",
};

export function appDisplayName(appId: string): string {
  return APP_DISPLAY_NAMES[appId] ?? appId;
}
