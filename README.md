<p align="center">
  <img src="brand/png/readme-hero-1600x360.png" alt="Shortcut Sage — daily keyboard shortcut practice for power users whose brain outruns their fingers." width="100%" />
</p>

<h1 align="center">Shortcut Sage</h1>

<p align="center">
  A desktop coach that helps you actually learn the keyboard shortcuts of the apps you use every day —
  instead of just bookmarking another cheat sheet.
</p>

<p align="center">
  <a href="../../releases"><img alt="Release" src="https://img.shields.io/github/v/release/ruinanxu/shortcut-sage?include_prereleases&label=release"></a>
  <a href="../../actions/workflows/checks.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ruinanxu/shortcut-sage/checks.yml?branch=master&label=CI"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

---

Shortcut Sage gives you a tiny daily practice goal and a one-tap check-in
so you can build muscle memory deliberately. Local-first, no telemetry,
no account, no global keyboard hook.

> **Status:** alpha. The cross-platform schema and Mac data exist, but
> Mac builds haven't been smoke-tested end-to-end. If you try it on a
> Mac, please file an issue.

---

## What it does

- **Daily practice (HUD)** — pick up to 3 shortcuts to focus on; a small
  always-on-top window reminds you and tracks your check-ins.
- **Library** — browse 13 apps' worth of curated shortcuts (Chrome,
  VS Code, Notion, Slack, Vim, Emacs, Excel, Word, PowerShell, Windows
  Terminal, Terminal.app, Windows system, macOS system).
- **Recommendations** — suggests which shortcut to learn next based on
  what you already practice and what you don't.
- **You're in the loop** — practice the shortcut in the real app, then
  tap check-in. No keystroke logging, no accessibility permission prompt.
- **Local-first** — everything stays in a SQLite file on your machine.
  No network calls. No analytics. No "anonymous usage data."

<p align="center">
  <img src="brand/png/social-card-1200x630.png" alt="Shortcut Sage social card" width="640" />
</p>

## Install

Pre-built installers are published to [Releases](../../releases) — pick the file for your OS:

| OS | File |
|---|---|
| Windows | `Shortcut.Sage_x.y.z_x64-setup.exe` or `.msi` |
| macOS | `Shortcut.Sage_x.y.z_universal.dmg` |
| Linux | `.AppImage` or `.deb` |

> Binaries are **unsigned**. On Windows click *More info → Run anyway* past SmartScreen.
> On macOS run `xattr -cr "/Applications/Shortcut Sage.app"` after first install.

### Build from source

```bash
# Prerequisites: Rust toolchain, Node 20+, pnpm 9
# Tauri also needs platform-specific deps:
#   https://v2.tauri.app/start/prerequisites/

git clone https://github.com/ruinanxu/shortcut-sage.git
cd shortcut-sage
pnpm install
pnpm tauri dev      # run in dev mode
pnpm tauri build    # produce a native installer
```

## Privacy

Shortcut Sage **does not observe your keystrokes**. Check-in is a
deliberate action: you practice the shortcut in the real app, then tap
the check-in button here. There is no global keyboard hook, no
accessibility permission prompt on macOS, and no keystroke buffer
anywhere on disk or in memory. All data — targets, schedules, check-ins,
streaks — lives in a local SQLite file. No network calls, ever.

## Tech stack

- **Tauri 2** (Rust backend + system tray; no global keyboard hook)
- **React 18 + TypeScript + Vite**
- **SQLite** for local persistence
- Shortcut data in `shortcut-data/*.json` (cross-platform key arrays —
  see [the schema](src-tauri/src/shortcuts/schema.rs))

## Contributing

Issues and PRs are welcome. A `CONTRIBUTING.md` is on the way; in the
meantime:

- **Adding a new app's shortcuts** — drop a `<app>.json` in `shortcut-data/`
  following the cross-platform format used by `chrome.json`. Source from
  the official vendor docs and link the source in your PR.
- **Bug reports** — please include OS, version, and what you were doing
  when it broke.

## Brand

The full Sprout brand kit lives in [`brand/`](brand/) — sources in `brand/svg/`,
generated PNG/ICO/ICNS in `brand/png/` and `brand/icons/`.
Open `brand/sprout-kit.html` in a browser to preview every variant.
Regenerate binaries with `pnpm build:brand`.

## License

[MIT](LICENSE) © ruinanxu
