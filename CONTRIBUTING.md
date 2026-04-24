# Contributing to Shortcut Sage

Thanks for being here. Issues and PRs are both welcome — no CLA, just
MIT.

## Quick start

You'll need:

- **Node 20+** and **pnpm 9.15.0** (the lockfile is pnpm-only — npm/yarn
  will not work)
- **Rust 1.77.2+** with the toolchain `tauri` needs for your OS
  (see [Tauri prerequisites](https://tauri.app/start/prerequisites/))

Then:

```bash
pnpm install
pnpm tauri dev      # full app
# or
pnpm dev            # frontend only, no Rust backend
```

## Before opening a PR

Run the same checks CI runs:

```bash
pnpm check:regressions          # repo-wide regression guards
pnpm test:unit                  # vitest
pnpm exec tsc --noEmit          # type check
cargo test --manifest-path src-tauri/Cargo.toml --lib   # Rust unit tests
```

If your change touches the HUD window, the Tauri command surface, or the
schedule/streak logic, also run those three together — that's the
combination CI smokes on every PR.

End-to-end suites (`pnpm test:e2e`, `pnpm test:desktop`) are slower and
not required for most contributions, but please run the relevant one if
you touched UI flows.

## Commit messages and PRs

- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/)
  — `feat:`, `fix:`, `chore:`, `docs:`, `ci:`, `refactor:`, `test:`.
- **PR title:** plain, human-readable summary. **No** conventional
  prefix in the title itself (the squash-merge keeps the commit
  history clean).
- Open as a **draft** until CI is green and you've self-reviewed the
  diff. Mark ready when you want eyes on it.

## Adding a new app's shortcuts

This is the easiest way to contribute and the one most likely to land
fast.

1. Create `shortcut-data/<app>.json` following the cross-platform schema
   used by `shortcut-data/chrome.json`. Schema definition lives at
   `src-tauri/src/shortcuts/schema.rs`.
2. Each entry needs:
   - a globally unique `id` prefixed with `<app>-` (e.g. `chrome-new-tab`)
   - both `windows` and `mac` keys under `keys` (don't ship a
     half-platform app — leave it out instead)
   - an English `action` and, ideally, a Chinese `action_zh`
   - a `category`, `difficulty` (1-3), and a `mouse_equivalent` block
3. **Source from the vendor's official docs** and link the source in
   your PR description. We will not merge data scraped from blogs.
4. Run `pnpm check:regressions` — the schema guard will catch the
   common mistakes.

## Adding a Tauri command

If you're adding a new `#[tauri::command]`:

- Register it in `src-tauri/src/lib.rs`'s `invoke_handler!` macro,
  otherwise the frontend `invoke` will silently fail.
- Mirror the new types in `src/types.ts` — frontend/backend types are
  manually kept in sync.
- If the command writes to the DB, emit at least one of
  `targets:changed | schedule:updated | checkin:recorded | day:rolled`
  via `app_handle.emit(...)`. This is what keeps Today / HUD in sync
  across windows. Cross-window sync is **not** covered by automated
  tests — please test by hand.
- Add a mock in `src/test/setup.ts` `defaultResponses`, or web E2E will
  fail with "command not found".

## Bug reports

Please include:

- OS and version (`Windows 11 26100`, `macOS 14.4`, etc.)
- Shortcut Sage version (Settings page or `--version`)
- Steps to reproduce
- What you expected vs what you got
- Logs if you have them (`%APPDATA%/com.shortcutsage/logs/` on Windows,
  `~/Library/Logs/com.shortcutsage/` on macOS)

There's an issue template that walks you through this.

## Security issues

Please **don't** file public issues for security reports — see
[SECURITY.md](SECURITY.md).
