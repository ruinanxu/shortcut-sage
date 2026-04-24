<p align="center">
  <img src="brand/png/readme-hero-1600x360.png" alt="Shortcut Sage — daily keyboard shortcut practice for power users whose brain outruns their fingers." width="100%" />
</p>

<h1 align="center">Shortcut Sage</h1>

<p align="center">
  Build muscle memory for the keyboard shortcuts you already wish you used —
  one tiny daily practice goal at a time.
</p>

<p align="center">
  <a href="../../releases"><img alt="Release" src="https://img.shields.io/github/v/release/ruinanxu/shortcut-sage?include_prereleases&label=release"></a>
  <a href="../../actions/workflows/checks.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ruinanxu/shortcut-sage/checks.yml?branch=master&label=CI"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="../../issues/new?template=bug_report.yml">Report a bug</a> ·
  <a href="../../issues/new?template=app_request.yml">Request an app</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

---

<p align="center">
  <img src="docs/screenshots/today.png" alt="Today page showing three daily practice slots" width="720" />
</p>

You pick up to 3 shortcuts. The HUD floats in a corner all day. You
practice them in the real app, then tap **Check in**. Streaks build,
muscle memory follows.

Built and tested daily on **Windows + VS Code**. macOS data exists in
the library, but Mac builds aren't end-to-end smoke-tested yet.

> **Status:** alpha (v0.1.x). Single maintainer, breaking DB changes
> possible between minor versions. Issues and PRs welcome.

## Privacy — what this app does NOT do

This is the wedge that makes Shortcut Sage different from a cheat-sheet
app or a key-logger-style tracker:

- **No global keyboard hook.** Shortcut Sage does not listen to keys you
  press in other apps. There is no `rdev`/`pynput` background process,
  no input-monitoring permission prompt on macOS, no keystroke buffer
  in memory or on disk. Check-in is a **deliberate tap**, not a
  silent observation.
- **No telemetry, no account, no network calls.** Everything —
  targets, schedules, check-ins, streaks — lives in a local SQLite
  file on your machine.
- **No cloud sync.** If you want your data on another machine, copy
  the SQLite file. (Path:
  `%APPDATA%/com.shortcutsage/` on Windows,
  `~/Library/Application Support/com.shortcutsage/` on macOS.)

If any of this changes, it will be in the changelog and require an
opt-in toggle.

## What's inside

<table>
<tr>
<td width="60%">

**Today / HUD** — pick up to 3 shortcuts. The HUD floats above
whatever you're working in and tracks today's check-ins. One click
per practice rep.

</td>
<td><img src="docs/screenshots/hud.png" alt="HUD floating window" width="280" /></td>
</tr>
<tr>
<td>

**Library** — 15 apps' worth of curated shortcuts (VS Code, Chrome,
Notion, Slack, Vim, Emacs, Excel, Word, PowerShell, Windows Terminal,
Terminal.app, Windows + macOS system, and more — see
[`shortcut-data/`](shortcut-data/)). Sourced from official vendor docs.

</td>
<td><img src="docs/screenshots/library.png" alt="Library page" width="280" /></td>
</tr>
<tr>
<td>

**History** — streak hero (current / total / longest), 30-day calendar
with three states (none / partial / full), and a per-day drill-down
showing exactly which shortcuts you practiced and when.

</td>
<td><img src="docs/screenshots/history.png" alt="History page" width="280" /></td>
</tr>
</table>

## Install

> Pre-built installers are published to the
> [**Releases**](../../releases) page. Pick the file for your OS:
>
> | OS | File |
> |---|---|
> | Windows 10/11 | `Shortcut.Sage_x.y.z_x64-setup.exe` or `.msi` |
> | macOS (universal) | `Shortcut.Sage_x.y.z_universal.dmg` |
> | Linux | `.AppImage` or `.deb` |

### First launch (binaries are unsigned)

Code signing is on the post-v0.1 todo list. Until then:

**Windows** — Defender SmartScreen will block the unknown publisher.
Click **More info → Run anyway**.

**macOS** — Gatekeeper will refuse to open the app. Run this once
after dragging it into Applications:

```bash
xattr -cr "/Applications/Shortcut Sage.app"
```

Then double-click as normal.

**Linux** — `.AppImage` needs `chmod +x` first. `.deb` works with
`apt install ./Shortcut.Sage_*.deb`.

> **macOS users:** the build is shipped, but the maintainer doesn't
> daily-drive a Mac yet. If something is broken, please
> [file an issue](../../issues/new?template=bug_report.yml) — Mac
> reports are explicitly wanted.

## Who this is (and isn't) for

**Built for:** Windows + VS Code power users (and other keyboard-heavy
desktop tools) who already know shortcuts exist but never quite
internalize them.

**Not built for:** people who want cloud sync across devices,
gamification / leaderboards / streaks-as-social, or a tool that
*automatically* detects which shortcuts you used. (That last one would
require the global keyboard hook this project explicitly refuses.)

## Contributing

The single highest-leverage contribution is **adding a new app's
shortcut JSON** — drop a `<app>.json` in
[`shortcut-data/`](shortcut-data/) following the schema used by
`chrome.json`, source from the vendor's official docs, and open a PR.

Full setup, test commands, schema rules, and PR conventions are in
[**CONTRIBUTING.md**](CONTRIBUTING.md). Security reports go through
[**SECURITY.md**](SECURITY.md), please don't file public issues for
those.

## Tech stack

Tauri 2 (Rust backend, system tray) · React 18 · TypeScript · Vite ·
SQLite via `rusqlite`. No global keyboard hook, no accessibility
permissions, no native cloud SDKs.

## License

[MIT](LICENSE) © ruinanxu — fork it, ship it, sell it. Brand assets in
[`brand/`](brand/) follow the terms in `brand/README.md`.
