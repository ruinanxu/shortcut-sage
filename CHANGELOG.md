# Changelog

All notable changes to Shortcut Sage are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] — 2026-04-25

First public alpha. Local-first desktop coach for keyboard-shortcut muscle
memory practice. Windows-tested; macOS and Linux builds ship from the
release matrix but have not been smoke-tested end-to-end.

### Added

- **Today**, **My Targets**, **Library**, **History**, **Settings** pages.
- **HUD** floating window with always-on-top, drag-to-move, and pin.
- 13 curated shortcut packs: Chrome, VS Code, Notion, Slack, Vim, Emacs,
  Excel, Word, PowerShell, Windows Terminal, Terminal.app, Windows
  system, macOS system, Obsidian, JetBrains.
- Shortcut pattern rendering: chord, sequence (`Ctrl+K → Ctrl+S`),
  double-tap, and hold.
- Streak tracking with three-state history calendar (none / partial /
  full) and per-shortcut drill-down.
- Recommendations based on what you've practiced and what you haven't.
- Daily summary notification at 20:00 local time (opt-in, off by default).
- Day-rollover handling that survives the app being open across midnight.
- English and Chinese UI, switchable from Settings.
- Bundle SQLite via `rusqlite` — no external DB required.

### Security

- No keyboard hook: the app does **not** read your keystrokes. You
  practice shortcuts in the real app, then tap check-in.
- No telemetry, no account, no network calls.
- Strict Content Security Policy (`script-src 'self'`).

### Known limitations

- Installers are unsigned. Windows users will see SmartScreen ("More
  info → Run anyway"); macOS users need `xattr -cr` after install.
- macOS and Linux end-to-end install/launch paths have not been
  verified by the maintainer; please file an issue if you try them.

[0.1.0]: https://github.com/ruinanxu/shortcut-sage/releases/tag/v0.1.0
