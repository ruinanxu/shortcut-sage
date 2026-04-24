<p align="center">
  <img src="brand/png/readme-hero-1600x360.png" alt="Shortcut Sage — daily keyboard shortcut practice for power users whose brain outruns their fingers." width="100%" />
</p>

<h1 align="center">Shortcut Sage</h1>

<p align="center">
  <strong>Build muscle memory for the keyboard shortcuts you already wish you used —<br>one tiny daily practice goal at a time.</strong>
</p>

<p align="center">
  <a href="../../releases"><img alt="Release" src="https://img.shields.io/github/v/release/ruinanxu/shortcut-sage?include_prereleases&label=release&style=flat-square"></a>
  <a href="../../actions/workflows/checks.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ruinanxu/shortcut-sage/checks.yml?branch=master&label=CI&style=flat-square"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#install">Install</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="../../issues/new?template=bug_report.yml">Report a bug</a> ·
  <a href="../../issues/new?template=app_request.yml">Request an app</a>
</p>

---

You pick up to 3 shortcuts. The HUD floats in a corner all day.
You practice them in the real app, then tap **Check in**.
Streaks build, muscle memory follows.

<p align="center">
  <img src="docs/screenshots/hud.png" alt="HUD floating window" width="720" />
</p>

> [!NOTE]
> **Status:** alpha (v0.1.x). Single maintainer, breaking DB changes
> possible between minor versions. Issues and PRs welcome.

## Features

<p align="center">
  <img src="docs/screenshots/today.png" alt="Today page" width="270" />&nbsp;&nbsp;
  <img src="docs/screenshots/library.png" alt="Library page" width="270" />&nbsp;&nbsp;
  <img src="docs/screenshots/history.png" alt="History page" width="270" />
</p>

| | |
|:---:|---|
| **🎯 Today / HUD** | Pick up to 3 shortcuts. The HUD floats above whatever you're working in and tracks today's check-ins — one click per practice rep. |
| **📚 Library** | 15 apps' worth of curated shortcuts (VS Code, Chrome, Notion, Slack, Vim, Emacs, Excel, Word, JetBrains, PowerShell, Windows Terminal, Terminal.app, Obsidian, and Windows & macOS system). All sourced from official vendor docs — see [`shortcut-data/`](shortcut-data/). |
| **📈 History** | Streak hero (current / total / longest), 30-day calendar with three states (none / partial / full), and a per-day drill-down showing exactly which shortcuts you practiced and when. |

## Install

Pre-built installers are published on the [**Releases**](../../releases) page.

| OS | File |
|---|---|
| Windows 10/11 | `Shortcut.Sage_x.y.z_x64-setup.exe` or `.msi` |
| macOS (universal) | `Shortcut.Sage_x.y.z_universal.dmg` |
| Linux | `.AppImage` or `.deb` |

<details>
<summary><strong>First launch — binaries are unsigned</strong></summary>

Code signing is on the post-v0.1 todo list. Until then:

**Windows** — Defender SmartScreen will block the unknown publisher.
Click **More info → Run anyway**.

**macOS** — Gatekeeper will refuse to open the app. Run once after
dragging it into Applications:

```bash
xattr -cr "/Applications/Shortcut Sage.app"
```

**Linux** — `.AppImage` needs `chmod +x` first. `.deb` works with
`apt install ./Shortcut.Sage_*.deb`.

</details>

> [!TIP]
> **macOS users:** the build is shipped, but the maintainer doesn't
> daily-drive a Mac yet. If something is broken, please
> [file an issue](../../issues/new?template=bug_report.yml) — Mac
> reports are explicitly wanted.

## Privacy

Shortcut Sage is **not** a cheat-sheet app or a keylogger-style tracker.

| | |
|---|---|
| 🚫 **No global keyboard hook** | No `rdev`/`pynput` background process, no input-monitoring permission, no keystroke buffer. Check-in is a **deliberate tap**, not silent observation. |
| 🔒 **No telemetry, no account, no network** | Targets, schedules, check-ins, streaks — everything lives in a local SQLite file on your machine. |
| 💾 **No cloud sync** | Data stays local. Want it on another machine? Copy the SQLite file:<br>`%APPDATA%/com.shortcutsage/` (Windows) · `~/Library/Application Support/com.shortcutsage/` (macOS) |

If any of this changes, it will be in the changelog and require opt-in.

## Who this is for

**✅ Built for** — keyboard-heavy desktop-tool power users (Windows + VS Code,
JetBrains, Vim, etc.) who already know shortcuts exist but never quite
internalize them.

**❌ Not for** — people who want cloud sync, gamification / leaderboards,
or a tool that *automatically* detects which shortcuts you used (that would
require the global keyboard hook this project explicitly refuses).

## Contributing

The single highest-leverage contribution is **adding a new app's shortcut data** —
drop a `<app>.json` in [`shortcut-data/`](shortcut-data/) following the schema
used by `chrome.json`, source from the vendor's official docs, and open a PR.

Full setup, test commands, schema rules, and PR conventions are in
[**CONTRIBUTING.md**](CONTRIBUTING.md). Security reports go through
[**SECURITY.md**](SECURITY.md) — please don't file public issues for those.

## Tech stack

[Tauri 2](https://v2.tauri.app/) (Rust backend, system tray) · React 18 · TypeScript · Vite · SQLite via `rusqlite`

No global keyboard hook · No accessibility permissions · No native cloud SDKs

## License

[MIT](LICENSE) © ruinanxu — fork it, ship it, sell it. Brand assets in
[`brand/`](brand/) follow the terms in [`brand/README.md`](brand/README.md).
