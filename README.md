# ShortcutSage 🌱

A desktop coach that helps you actually learn the keyboard shortcuts of the
apps you use every day — instead of just bookmarking another cheat sheet.

ShortcutSage runs in the background, listens for the shortcuts you press,
and gives you a tiny daily practice goal. Local-first, no telemetry, no
account.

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
- **Local-first** — everything stays in a SQLite file on your machine.
  No network calls. No analytics. No "anonymous usage data."

## Install

> Pre-built installers will land in [Releases](../../releases) once the
> CI release pipeline is set up. For now, build from source:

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

ShortcutSage installs a global keyboard hook to detect when you use a
shortcut. **It only matches against the shortcuts you've added as practice
targets** — it does not log keystrokes, transmit anything, or persist raw
key data. The hook code lives in [`src-tauri/src/hook/`](src-tauri/src/hook/);
audit it yourself before granting accessibility permissions.

## Tech stack

- **Tauri 2** (Rust backend + system tray + global hook via `rdev`)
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
- **Internal design notes** are in [`docs/internal/`](docs/internal/) for
  context on past decisions; they may be out of date.

## License

[MIT](LICENSE) © ruinanxu
