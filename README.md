<p align="center">
  <img src="brand/png/readme-hero-1600x360.png" alt="Shortcut Sage — daily keyboard shortcut practice for power users whose brain outruns their fingers." width="100%" />
</p>

<h1 align="center">Shortcut Sage</h1>

<p align="center">
  <strong>A focused practice companion that turns shortcuts you know into shortcuts you use.</strong>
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

Pick up to 3 shortcuts at a time. Your targets stay visible while you work.
Practice them in the real app, then tap **Check in**.
Streaks build, muscle memory follows.

> [!NOTE]
> **Status:** alpha (v0.1.x). Single maintainer, breaking DB changes
> possible between minor versions. Issues and PRs welcome.

## Who this is for

**✅ Built for** — keyboard-heavy desktop-tool power users (Windows + VS Code,
JetBrains, Vim, etc.) who already know shortcuts exist but never quite
internalize them.

**❌ Not for** — people who want cloud sync, leaderboards, or auto-detection
of which shortcuts you used.

## Features

Shortcut Sage has two surfaces: a **HUD** that lives on your screen
all day, and a **Dashboard** you open occasionally to set up and review.

### 🪟 HUD — the daily driver

<p align="center">
  <img src="docs/screenshots/hud.png" alt="HUD floating window" width="320" />
</p>

| | |
|:---:|---|
| **Always-on-top widget** | ~320px, sits in a screen corner. Shows today's targets, one tap to **Check in** after each rep. Closeable to tray; reopens instantly. |

### 🗂 Dashboard — setup & review

<p align="center">
  <img src="docs/screenshots/today.png" alt="Today page" width="270" />&nbsp;&nbsp;
  <img src="docs/screenshots/library.png" alt="Library page" width="270" />&nbsp;&nbsp;
  <img src="docs/screenshots/history.png" alt="History page" width="270" />
</p>

| Tab | Description |
|:---:|---|
| **☀️ Today** | Your current practice targets, with full check-in log and streak detail. |
| **🎯 My Targets** | Add, archive, or swap the shortcuts you're practicing. |
| **📚 Library** | 15 apps' worth of curated shortcuts (VS Code, Chrome, Notion, Slack, Vim, Emacs, Excel, Word, JetBrains, PowerShell, Windows Terminal, Terminal.app, Obsidian, and Windows & macOS system). All sourced from official vendor docs — see [`shortcut-data/`](shortcut-data/). |
| **📈 History** | Streak hero (current / total / longest), 30-day calendar with three states (none / partial / full), and a per-day drill-down showing exactly which shortcuts you practiced and when. |
| **⚙️ Settings** | Configure default app, schedule strategy, language, and other preferences. |

## Install

Pre-built installers are published on the [**Releases**](../../releases) page.

| OS | File |
|---|---|
| Windows 10/11 | `Shortcut.Sage_x.y.z_x64-setup.exe` or `.msi` |
| macOS (universal)¹ | `Shortcut.Sage_x.y.z_universal.dmg` |
| Linux | `.AppImage` or `.deb` |

¹ macOS builds ship but aren't daily-driven by the maintainer — Mac
[bug reports](../../issues/new?template=bug_report.yml) are explicitly wanted.

### First launch — binaries are unsigned

Code signing is on the post-v0.1 todo list (the certs cost more than
the project earns). Until then, expect a one-time scary dialog:

**Windows** — Defender SmartScreen will block the unknown publisher.
Click **More info → Run anyway**.

**macOS** — Gatekeeper will refuse to open the app. After dragging it
into Applications, run once:

```bash
xattr -cr "/Applications/Shortcut Sage.app"
```

**Linux** — `.AppImage` needs `chmod +x` first. `.deb` works with
`apt install ./Shortcut.Sage_*.deb`.

## Privacy

Shortcut Sage is **not** a cheat-sheet app or a keylogger-style tracker.

| | |
|---|---|
| 🚫 **No global keyboard hook** | No `rdev`/`pynput` background process, no input-monitoring permission, no keystroke buffer. Check-in is a **deliberate tap**, not silent observation. |
| 🔒 **No telemetry, no account, no network** | Targets, schedules, check-ins, streaks — everything lives in a local SQLite file on your machine. |
| 💾 **No cloud sync** | Data stays local. Want it on another machine? Copy the SQLite file:<br>`%APPDATA%/com.shortcutsage/` (Windows) · `~/Library/Application Support/com.shortcutsage/` (macOS) |

If any of this changes, it will be in the changelog and require opt-in.

## Contributing

Know an app's shortcuts cold? A 30-minute PR adding `<app>.json` ships
that knowledge to every user on the next release. Apps high on the
wishlist: **Figma, Linear, Xcode, Sublime Text**. Drop a JSON in
[`shortcut-data/`](shortcut-data/) following the schema used by
`chrome.json`, source from the vendor's official docs, open a PR.

Full setup, test commands, schema rules, and PR conventions are in
[**CONTRIBUTING.md**](CONTRIBUTING.md). Security reports go through
[**SECURITY.md**](SECURITY.md) — please don't file public issues for those.

## Tech stack

[Tauri 2](https://v2.tauri.app/) (Rust backend, system tray) · React 18 · TypeScript · Vite · SQLite via `rusqlite`

## License

[MIT](LICENSE) © ruinanxu — fork it, ship it, sell it. Brand assets in
[`brand/`](brand/) follow the terms in [`brand/README.md`](brand/README.md).
