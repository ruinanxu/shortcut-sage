# Decisions

Architectural and product decisions worth preserving for future contributors.
Newest first. Each entry is self-contained — read the one you need, ignore the rest.

---

## 2026-04-24 — Drop keystroke detection; rely on user-initiated check-in

**Status:** Approved (execution pending — see "Code" below)
**Scope:** Product direction; affects hook subsystem, schema roadmap, README/CLAUDE.md framing

### Context

Until now Shortcut Sage was framed as "we listen for the shortcuts you press and count them automatically." The implementation lives in `src-tauri/src/hook/` (rdev-based global keyboard hook) and matches keystrokes against the user's active targets.

Three forces pushed us off this path:

1. **Detection accuracy is brittle.** rdev's coverage varies across OSes. Hold / double-tap / sequence patterns all need a state-machine matcher to detect correctly — that's a multi-day workstream just to *not lose ground* against the current chord-only model.
2. **OS permission cost.** Global keyboard hook requires accessibility permission on macOS and triggers SmartScreen anxiety on Windows. For a habit-coaching app, the trust ask is disproportionate to the value detection delivers.
3. **The product doesn't actually need it.** Streak / muscle-memory growth is driven by *intent + repetition*, not by silent telemetry. A user who taps "I used it" closes the loop just as well — and stays in conscious control of their own practice log.

### Decision

**Remove keystroke detection from the product surface.** Check-in is a deliberate, user-initiated action: the user opens the app (or the HUD) and taps the check-in button for the shortcut they just used.

Concretely:

- **No automatic hit/miss tracking.** `usage_records` (if it stays) is fed exclusively by explicit check-ins.
- **No global keyboard hook in shipped binaries.** rdev becomes dead code; the `src-tauri/src/hook/` module is slated for removal in a follow-up.
- **No accessibility permission prompt** on macOS. No SmartScreen-amplifying global-hook capability on Windows.
- **Privacy story simplifies dramatically:** the app never observes keystrokes at all.

### What this changes

**Product framing**
- README, CLAUDE.md, brand brief, and store copy all need to drop "listens for the shortcuts you press" language.
- New framing: *"You practice; you tap to log. Shortcut Sage tracks the streak and tells you what to learn next."*

**Schema roadmap**
- The "matcher must be rewritten as a state machine" cost goes away. Sequence / double-tap / hold become *display-only* concerns: schema + UI must still represent them correctly so users learn the right motor pattern, but the app does not have to detect them.
- This shrinks the input-patterns roadmap from a `schema + UI + matcher` joint release down to a `schema + UI` release.

**Code (deferred — separate plan)**
- Delete `src-tauri/src/hook/` and its registration.
- Remove rdev from `Cargo.toml`.
- Remove the rdev/hook line from `tauri.conf.json` capabilities.
- Update `scripts/check-regressions.sh` if any guard mentions hook code paths.
- Audit `usage_records` write sites: confirm only check-in writes survive; if there are auto-write sites, delete them.
- Frontend: nothing that *reads* check-in data should change; anything that distinguishes "auto-detected" vs "manual" check-ins collapses to one path.

**Tests**
- Any unit/integration test that simulates a keystroke through the hook is deleted, not migrated.
- Check-in flow tests stay as-is — they were always the source of truth.

### What did NOT change

- **Streak logic** (`db/schedule.rs`) is unaffected; it already reads only `daily_schedule` + `checkins`.
- **Recommendation engine** still works off explicit check-in counts.
- **HUD / Today / History pages** — UI is unchanged. The "check in" button users already tap is now the *only* signal source, instead of one of two.

### Why this is reversible

- The hook code is in git history; restoring it is a revert.
- No DB schema is being deleted — `usage_records` can stay and be re-fed later if we add detection back.
- We are *not* committing to "never detect keystrokes." We are saying: not in the v0.x line, and not as the primary signal.

### Trigger to revisit

- **Friction signal:** ≥3 distinct user reports tagged "check-in friction" within any 4-week window, *or* check-in completion drops below 50% for users with ≥1 active target across 4+ consecutive weeks.
- **Platform-native signal:** macOS or Windows publishes an opt-in API for shortcut/command telemetry that does not require accessibility permission.

Until then, the product is honest about what it does: a coach you check in with — not a silent observer.
