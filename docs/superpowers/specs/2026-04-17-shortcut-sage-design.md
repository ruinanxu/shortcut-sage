# ShortcutSage — Product Design Spec

**Date:** 2026-04-17
**Status:** Approved

---

## Overview

ShortcutSage is an open-source, cross-platform desktop tool that helps users build keyboard shortcut muscle memory through passive monitoring and weekly goal-setting — without interrupting their workflow.

**Core insight:** The best way to learn shortcuts is not isolated practice, but friction-free nudges during real work.

---

## Goals

- Help users progressively master keyboard shortcuts across multiple apps
- Integrate into daily workflow without disrupting focus
- Provide data-driven insights into shortcut usage habits
- Be extensible by the community (new app shortcut libraries via JSON PR)

---

## Technology Stack

| Layer | Choice | Reason |
|-------|--------|--------|
| Backend | Rust + Tauri | Cross-platform Hook support via `rdev`, lightweight (~15MB) |
| Frontend | React + TypeScript | Community-friendly, efficient UI development |
| Storage | SQLite (via `rusqlite`) | Local-only, no backend required |
| Hook library | `rdev` | Cross-platform keyboard/mouse listener (Windows + macOS) |
| Shortcut data | JSON files | Easy community contribution via PR |

---

## Platform Support (v1)

- Windows 10/11
- macOS 12+

macOS requires Accessibility API permission — onboarding flow will guide users through enabling it.

---

## Core Features (v1)

### 1. Global Keyboard Hook Engine

- Listens to all keyboard events globally via `rdev`
- Filters events against the user's active weekly targets
- Records: key triggered (hit) or not triggered when opportunity arose (miss — v2)
- Runs as background thread, minimal CPU footprint

### 2. Weekly Target System

- User selects 1–3 shortcuts per week as learning targets
- System suggests targets based on:
  - Difficulty rating (new users start low)
  - Miss frequency (prioritize shortcuts the user keeps forgetting)
- "Mastered" criteria: usage rate > 80% over 7 consecutive days
- Mastered shortcuts move to archive; new ones unlock

### 3. Notification System

- **Default:** Daily summary notification ("You missed Ctrl+Shift+P 5 times today")
- **Optional (user setting):** Instant toast on miss, corner overlay
- Supports do-not-disturb time ranges

### 4. Main UI (opened via tray icon)

- This week's targets + progress bars
- Historical usage charts (per shortcut, per week)
- Browse full shortcut library, manually add targets
- Settings: notification mode, do-not-disturb, app filter

### 5. System Tray

- Always-on indicator
- Quick glance: today's hit/miss count
- Right-click: open main UI, pause monitoring, quit

---

## Shortcut Data Format

Community-contributed JSON files, one per app per platform:

```json
{
  "app": "vscode",
  "platform": "windows",
  "version": "1.0.0",
  "shortcuts": [
    {
      "id": "vscode-command-palette",
      "action": "Open Command Palette",
      "action_zh": "打开命令面板",
      "keys": ["Ctrl", "Shift", "P"],
      "category": "navigation",
      "difficulty": 1,
      "mouse_equivalent": {
        "description": "View > Command Palette",
        "detectable": false
      }
    }
  ]
}
```

**Built-in libraries (v1):**
- `windows-system.json` (Windows shortcuts)
- `macos-system.json` (macOS shortcuts)
- `vscode-windows.json` / `vscode-macos.json`
- `chrome-windows.json` / `chrome-macos.json`

---

## Recommendation Algorithm

| User State | Logic |
|------------|-------|
| New user | Sort by `difficulty` ascending |
| Active user | Prioritize high miss-count, low usage-rate shortcuts |
| Mastered check | usage_rate > 80% for 7 consecutive days → archived |

**Usage rate formula:**
`hits / (hits + misses)` — tracked per shortcut per day

> Note: v1 tracks keyboard hits only. Mouse-equivalent miss detection (requires OS Accessibility API per app) is v2.

---

## Data Model (SQLite)

```sql
-- User's learning targets
shortcut_targets (id, shortcut_id, app, platform, added_at, status)

-- Daily usage records
usage_records (id, shortcut_id, date, hits, misses)

-- User settings
settings (key, value)
```

---

## MVP Success Criteria

1. User installs the app and completes onboarding in < 2 minutes
2. Within 7 days, usage statistics show measurable change in shortcut usage rate
3. Community can add a new app's shortcuts by submitting a JSON file PR

---

## Out of Scope (v1)

- Mouse-equivalent operation detection
- Cloud sync / multi-device
- Instant toast notifications (default is daily summary; instant is a setting)
- Linux support
- AI-generated shortcut recommendations

---

## v2 Roadmap

- Mouse-equivalent detection (Windows UI Automation + macOS Accessibility API)
- Instant toast notification mode
- Linux support
- More built-in app libraries (Figma, JetBrains, Terminal, etc.)
