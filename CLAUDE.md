# Shortcut Sage — Project Context for Claude Code

> Project-specific context for any Claude session working in this repo.
> Personal/global preferences live in `~/.claude/CLAUDE.md`; this file is project-only.

---

## What is this

Shortcut Sage is a cross-platform desktop app (Tauri 2 + Rust + React 18 + TypeScript) that helps users build muscle memory for the keyboard shortcuts of apps they use every day. Local-first (SQLite), no telemetry, no account.

**Stage:** alpha. Feature-complete, brand assets and CI release pipeline just landed, preparing the first v0.1.0 release.

**Primary user:** Windows + VS Code power users. Mac data exists but the build path is not end-to-end tested.

---

## Tech Stack (hard constraints)

- **Package manager:** `pnpm@9.15.0` — **do not use npm/yarn** (lockfile incompatible)
- **Node:** 20+
- **Rust:** 1.77.2+
- **Desktop framework:** Tauri 2 (NOT Tauri 1 — APIs differ significantly)
- **Frontend:** React 18 + Vite + TypeScript
- **Persistence:** SQLite via `rusqlite` (bundled feature) — **purely local**, no cloud sync
- **Check-in model:** user-initiated only. **No keystroke detection.** See
  [`DECISIONS.md`](DECISIONS.md) (2026-04-24 entry). The legacy `rdev`
  global hook in `src-tauri/src/hook/` is slated for removal — do not
  extend it.
- **i18n:** `react-i18next`, English + Chinese
- **Charts:** `recharts`

---

## Directory Layout

```
.
├── src/                          ← Frontend (React)
│   ├── pages/                    ← Today / My Targets / Library / History / Settings
│   ├── windows/hud/              ← HUD floating window (separate entry hud.html)
│   ├── components/, hooks/, lib/, i18n/, test/
│   └── types.ts                  ← TS types, manually kept in sync with Rust structs
├── src-tauri/                    ← Rust backend
│   ├── src/
│   │   ├── lib.rs                ← Tauri command entrypoint
│   │   ├── db/                   ← SQLite schema + queries
│   │   ├── hook/                 ← Legacy global keyboard listener (deprecated; pending removal — see DECISIONS.md, 2026-04-24 entry)
│   │   ├── shortcuts/            ← Shortcut data loading & parsing
│   │   ├── notification.rs       ← Daily summary notification
│   │   └── recommendation.rs     ← Recommendation algorithm
│   ├── icons/                    ← Tauri-bundled app icons
│   └── tauri.conf.json
├── shortcut-data/                ← 13 apps' shortcut JSON (per-platform schema)
├── brand/                        ← Sprout brand assets (see brand/README.md)
├── public/icons/                 ← Web favicon
├── tests/
│   ├── e2e-web/                  ← Playwright web E2E
│   └── e2e-desktop/              ← WDIO desktop E2E
├── scripts/                      ← Build/check scripts
├── docs/                         ← Internal specs/plans/reviews (gitignored)
└── .github/workflows/            ← checks.yml + release.yml
```

---

## Key Commands

| Task | Command |
|---|---|
| Dev (full Tauri app) | `pnpm tauri dev` |
| Frontend-only dev | `pnpm dev` |
| TypeScript check | `pnpm exec tsc --noEmit` |
| Unit tests (vitest) | `pnpm test:unit` |
| Web E2E (Playwright) | `pnpm test:e2e` |
| Desktop E2E (WDIO) | `pnpm test:desktop` |
| Rust unit tests | `cargo test --manifest-path src-tauri/Cargo.toml --lib` |
| **Regression guards (mandatory)** | `pnpm check:regressions` |
| Regenerate brand assets | `pnpm build:brand` |
| Build installers | `pnpm tauri build` |

**Before any change to `src/windows/hud/`, `src-tauri/src/lib.rs`, or `src-tauri/src/db/schedule.rs`, run:**

```bash
pnpm check:regressions && pnpm test:unit && cargo test --manifest-path src-tauri/Cargo.toml --lib db::
```

CI (`.github/workflows/checks.yml`) runs the same three plus `tauri build --debug --no-bundle` smoke.

---

## Shortcut Data Schema (important)

`shortcut-data/<app>.json` uses the **per-platform, grouped-keys schema**.
`keys.windows` and `keys.mac` are each a list of **chord groups** (`string[][]`):
the outer list is the sequence of chord steps a user presses in order; the
inner list is the keys held simultaneously in each step. Single chord = one
group of N keys; sequence = many groups; double-tap = one group containing
the key once (renderer doubles it); hold = one group with `pattern: "hold"`.

```json
{
  "app": "demo",
  "version": "2.1.0",
  "shortcuts": [
    {
      "id": "demo-chord",
      "action": "Open New Tab",
      "action_zh": "打开新标签页",
      "keys": { "windows": [["Ctrl", "T"]], "mac": [["Cmd", "T"]] },
      "category": "tabs",
      "difficulty": 1,
      "pattern": "chord",
      "mouse_equivalent": { "description": "...", "detectable": false }
    },
    {
      "id": "demo-sequence",
      "action": "Save Workspace As",
      "action_zh": "另存工作区",
      "keys": {
        "windows": [["Ctrl", "K"], ["Ctrl", "S"]],
        "mac":     [["Cmd", "K"],  ["Cmd", "S"]]
      },
      "category": "files",
      "difficulty": 2,
      "pattern": "sequence"
    },
    {
      "id": "demo-double-tap",
      "action": "Search Everywhere",
      "action_zh": "全局搜索",
      "keys": { "windows": [["Shift"]], "mac": [["Shift"]] },
      "category": "search",
      "difficulty": 1,
      "pattern": "double_tap"
    },
    {
      "id": "demo-hold",
      "action": "Press-and-hold accent menu",
      "action_zh": "长按调出重音菜单",
      "keys": { "windows": [["A"]], "mac": [["A"]] },
      "category": "editing",
      "difficulty": 1,
      "pattern": "hold"
    }
  ]
}
```

**Pattern values:**
- `chord` — keys pressed simultaneously (one group). Default if `pattern` omitted and a single group is present.
- `sequence` — chord groups pressed in order, e.g. Emacs `C-x C-f`, Vim `:wq`. Loader infers this when group count > 1, but new entries should set it explicitly.
- `double_tap` — single key tapped twice in quick succession (e.g. JetBrains double-Shift). Encoded as one group with one key; renderer draws it twice.
- `hold` — single chord held briefly. Renderer uses dashed keycap + "hold" pill.

**Rules:**
- `id` is globally unique, prefix `<app>-`
- `keys` MUST be an object with `windows` and `mac`, each containing the grouped form (`string[][]`). Do not use the legacy flat-array form (loader still accepts it for migration but new data must be grouped).
- When adding a new app, list keys for both platforms; don't ship a partial app
- Set `pattern` explicitly on every new entry — loader inference is a migration aid, not a substitute for declared intent
- Don't flatten leader sequences (e.g. `C-x C-f`) or double-taps (e.g. `Shift Shift`) into a single chord group; the regression guard in `scripts/check-regressions.sh` will fail CI if you do
- Schema definition: `src-tauri/src/shortcuts/schema.rs`

---

## Known Risk Points (Regression Watchlist)

Full list in `docs/superpowers/BUGS.md`. Read before touching related code:

1. **Cross-window data sync:** every Tauri command that writes to the DB MUST `app_handle.emit(...)` at least one event from `{ targets:changed, schedule:updated, checkin:recorded, day:rolled }`, otherwise Today / HUD show stale data. **Not covered by automated tests.** Cross-day refresh is handled by the `day_rollover` task emitting `day:rolled` from a tokio interval (see `src-tauri/src/day_rollover.rs`).
2. **HUD drag vs. double-click:** use JS `getCurrentWindow().startDragging()`, never CSS `-webkit-app-region: drag` (a grep guard already exists)
3. **Time injection via Clock trait:** `schedule.rs`, `usage.rs`, and `targets::add_target` all read time through `&dyn Clock` (not bare `Local::now()` / `Utc::now()`). Tests use `MockClock` to drive cross-day scenarios. The `scripts/check-regressions.sh` `ALLOW-CLOCK-RAW` guard enforces this — tag intentional exceptions inline. The single remaining `datetime('now')` site (`archive_target`) writes a UTC timestamp and is reconciled by `was_archived_today` via the Clock — see comments in `targets.rs`.
4. **Mutex poison is unrecoverable:** an `Arc<Mutex<Connection>>` panic blocks all subsequent commands. Prefer `?` + `Result` over unwrap/expect in Rust
5. **Front/back type drift:** `ShortcutInfo` / `TodayStatus` / `SlotStatus` are defined twice — once in Rust (`lib.rs`) and once in TS (`src/types.ts`). **Manually kept in sync.** New fields require both halves; e.g. `SlotStatus.is_archived` (P3) ships in both.
6. **Streak invariant:** `db::schedule::streak` and `date_was_complete` MUST read only `daily_schedule` + `checkins`. Any reference to `shortcut_targets` from `schedule.rs` is a bug — archive must not retroactively break a streak. Backed by a grep guard in `scripts/check-regressions.sh` (P5 / spec AC-20).

---

## Code Style & Conventions

- **Tauri command naming:** snake_case + `_cmd` suffix, e.g. `list_apps_cmd`
- **TS naming:** camelCase, types in PascalCase
- **i18n:** never hardcode UI copy; route through `useTranslation()` + `src/i18n/locales/*.json`
- **When adding a new Tauri command:** register it in `lib.rs` `invoke_handler!`, otherwise frontend `invoke` fails silently
- **DB migrations:** wrap in transactions (`BEGIN; ... COMMIT;`), see `src-tauri/src/db/mod.rs`
- **No leftover `console.log`:** vitest setup will catch them

---

## Testing Strategy

- **Prefer vitest + cargo test:** fast, mandatory in CI
- **Playwright web E2E uses `defaultResponses` mocks:** see `src/test/setup.ts`. When adding a new Tauri command, add the mock at the same time, or E2E will fail with "command not found"
- **Desktop E2E is slow and requires a real Tauri build:** run locally on demand, not in CI

---

## Git & PR Workflow

- **Commit messages:** conventional commits (`feat:` / `fix:` / `chore:` / `docs:` / `ci:`)
- **PR title:** human-readable summary, **no** conventional prefix (`feat:` etc.)
- **Always create PRs as draft:** `gh pr create --draft`
- **Co-author trailer:** end commits with `Co-Authored-By: ruinanxu <18603769186@163.com>` — **do not** add Claude as co-author
- **Always confirm before commit:** show draft → ask y/n → execute

---

## Release Workflow

Push a tag to trigger automated builds:

```bash
git tag v0.1.0
git push origin v0.1.0
```

`.github/workflows/release.yml` runs a 3-platform matrix (Windows / macOS universal / Linux) and uploads artifacts to a **draft GitHub Release**. Inspect artifacts, then click Publish manually.

**Version numbers are single-use.** During the draft phase you may re-tag; once published, only bump up.

---

## Current Priorities (2026-04-22)

In order of importance:

1. **Fix notification toggle bug** (lib.rs:472-493 — notification thread ignores the Settings toggle)
2. **Fix strategy override bug** (lib.rs:298 — hardcoded `"sequential"` overwrites user setting)
3. **Fix sequential scanning archived shortcuts** (schedule.rs:47-53 — doesn't filter archived)
4. **Standardize on local time** (change `usage.rs` to `Local::now()`)
5. **Smoke-test v0.1.0 on real machine** → tag → release

Details in `docs/superpowers/code-review/2026-04-18-second-review.md`.

---

## Further Reading

- `README.md` — public-facing intro and install instructions
- `brand/README.md` — brand asset usage
- `docs/superpowers/BUGS.md` — full regression watchlist
- `docs/superpowers/specs/` — feature design docs
- `docs/superpowers/plans/` — implementation plans

---

*Last updated: 2026-04-24. Keep this file in sync as the project structure evolves.*
