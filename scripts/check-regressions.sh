#!/usr/bin/env bash
# Regression guards for shortcut-sage.
# Each rule corresponds to a BUG in docs/superpowers/BUGS.md.
# Exit non-zero on any violation so CI / pre-commit fails loudly.
#
# Run: bash scripts/check-regressions.sh
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

failed=0
fail() {
  echo "REGRESSION: $1"
  failed=1
}

# ---------------------------------------------------------------------------
# BUG-002: CSS -webkit-app-region: drag swallows right-click and double-click
# in WebView2. We dragged via JS startDragging() instead.
# ---------------------------------------------------------------------------
if grep -rEn '\-webkit-app-region:\s*drag' src/windows/hud/ 2>/dev/null; then
  fail "BUG-002 — '-webkit-app-region: drag' found in HUD CSS. \
Use JS startDragging() instead; the CSS form blocks right-click and double-click."
fi

# ---------------------------------------------------------------------------
# BUG-007: Every <div className="hud ..."> render branch must wire
# onDoubleClick to open the main window.
# ---------------------------------------------------------------------------
hud_divs=$(grep -cE 'className="hud( [^"]*)?"' src/windows/hud/HudApp.tsx 2>/dev/null || echo 0)
hud_dblclick=$(grep -cE 'className="hud( [^"]*)?".*onDoubleClick' src/windows/hud/HudApp.tsx 2>/dev/null || echo 0)
if [ "$hud_divs" != "$hud_dblclick" ] || [ "$hud_divs" = "0" ]; then
  fail "BUG-007 — HUD divs without onDoubleClick: ${hud_divs} divs, ${hud_dblclick} have onDoubleClick. \
Every render branch of <div className=\"hud ...\"> must include onDoubleClick={handleOpenApp}."
fi

# Also: every HUD div must wire onContextMenu (covers right-click menu bug).
hud_ctx=$(grep -cE 'className="hud( [^"]*)?".*onContextMenu' src/windows/hud/HudApp.tsx 2>/dev/null || echo 0)
if [ "$hud_divs" != "$hud_ctx" ]; then
  fail "BUG-002b — HUD divs without onContextMenu: ${hud_divs} divs, ${hud_ctx} have onContextMenu."
fi

# ---------------------------------------------------------------------------
# BUG-012: Tauri v2 maps Rust snake_case args to JS camelCase. Passing
# snake_case keys at the call site silently drops them in release builds.
# Flag any invoke('cmd', { foo_bar: ... }) literal.
# ---------------------------------------------------------------------------
matches=$(grep -rEn 'invoke[<(][^)]*\{\s*[a-z]+_[a-z_]+:' src/ 2>/dev/null || true)
if [ -n "$matches" ]; then
  fail "BUG-012 — invoke() called with snake_case argument keys. \
Tauri v2 expects camelCase. Offending sites:"
  echo "$matches"
fi

# ---------------------------------------------------------------------------
# BUG-009 / BUG-011: every Rust mutation command must emit at least one event
# so other windows refresh. Detect commands that touch the DB but never call
# app_handle.emit. Heuristic, not exhaustive — adjust as needed.
# ---------------------------------------------------------------------------
# (Skipped automation here; relies on the BUG doc + reviewer.)

# ---------------------------------------------------------------------------
# BUG-016: html/body must keep overflow: hidden so scroll lives inside .page.
# ---------------------------------------------------------------------------
if ! grep -qE 'html,\s*body[^{]*\{[^}]*overflow:\s*hidden' src/styles.css; then
  fail "BUG-016 — html/body missing 'overflow: hidden' in src/styles.css. \
Removing it brings back the Windows default scrollbar."
fi

# ---------------------------------------------------------------------------
# BUG-020: HUD window must stay opaque. Transparent windows let mouse events
# fall through hidden regions and intercept clicks on apps below the HUD.
# ---------------------------------------------------------------------------
if grep -qE '"transparent"\s*:\s*true' src-tauri/tauri.conf.json && \
   grep -A 20 '"label":\s*"hud"' src-tauri/tauri.conf.json | grep -qE '"transparent"\s*:\s*true'; then
  fail "BUG-020 — HUD window has 'transparent: true' in tauri.conf.json. \
Transparent regions intercept clicks on apps below the HUD. Keep it opaque."
fi

# ---------------------------------------------------------------------------
# P1 invariant S2/S3: streak must be computed from the daily_schedule snapshot.
# schedule.rs must never JOIN/read shortcut_targets at runtime, otherwise
# archiving a target retroactively breaks yesterday's streak.
# Comments are allowed (the invariant itself is documented in-source).
# See docs/superpowers/specs/today-model-redesign.md
# ---------------------------------------------------------------------------
if grep -nE 'shortcut_targets' src-tauri/src/db/schedule.rs 2>/dev/null \
   | grep -vE '^\s*[0-9]+:\s*(//|/\*|\*)' >/dev/null; then
  fail "P1-S2/S3 — src-tauri/src/db/schedule.rs references 'shortcut_targets' in code. \
Streak/snapshot logic must stay independent of the live targets table."
fi

# ---------------------------------------------------------------------------
# P1: targets are soft-deleted (status='archived'). Physical DELETE on
# shortcut_targets would erase historical schedule context and break
# AC-12 (archived shortcut still resolvable in today's snapshot).
# ---------------------------------------------------------------------------
if grep -rnE 'DELETE\s+FROM\s+shortcut_targets' src-tauri/src/ 2>/dev/null; then
  fail "P1 — physical DELETE on shortcut_targets is forbidden. \
Use status='archived' (soft delete) so historical snapshots remain valid."
fi

# ---------------------------------------------------------------------------
# P1: 'manual' strategy was removed. Any new branch reading strategy='manual'
# for special handling is dead code. Known legacy sites (deprecated
# set_today_slot path + legacy migration in get_strategy) are tagged with
# `ALLOW-LEGACY-MANUAL` and removed in P3 along with set_today_slot itself.
# ---------------------------------------------------------------------------
manual_hits=$(grep -rnE "strategy.*['\"]manual['\"]|['\"]manual['\"].*strategy" src-tauri/src/ 2>/dev/null \
              | grep -v 'ALLOW-LEGACY-MANUAL' || true)
if [ -n "$manual_hits" ]; then
  fail "P1 — residual reference to strategy='manual' found without ALLOW-LEGACY-MANUAL marker. \
The manual strategy was removed; tag intentional legacy sites or rewrite. Offending sites:"
  echo "$manual_hits"
fi

# ---------------------------------------------------------------------------
# P2: db/usage.rs and db/targets.rs must not call chrono Local::now()/Utc::now()
# directly. Time must flow through the Clock trait so MockClock can drive tests.
# Allowed sites tag the line with ALLOW-CLOCK-RAW (test ground-truth assertions
# against SQL datetime('now'), or sanity imports).
# ---------------------------------------------------------------------------
for f in src-tauri/src/db/usage.rs; do
  hits=$(grep -nE 'Local::now\(\)|Utc::now\(\)' "$f" 2>/dev/null \
         | grep -v 'ALLOW-CLOCK-RAW' || true)
  if [ -n "$hits" ]; then
    fail "P2 — $f calls chrono Local::now()/Utc::now() directly. Use clock: &dyn Clock instead."
    echo "$hits"
  fi
done

# targets.rs: archive sites are tagged ALLOW-CLOCK-RAW (SQL datetime('now')
# ground-truth assertions in tests).
hits=$(grep -nE 'Local::now\(\)|Utc::now\(\)' src-tauri/src/db/targets.rs 2>/dev/null \
       | grep -v 'ALLOW-CLOCK-RAW' || true)
if [ -n "$hits" ]; then
  fail "P2 — src-tauri/src/db/targets.rs has untagged Local::now()/Utc::now(). \
Tag intentional sites with ALLOW-CLOCK-RAW or route through &dyn Clock."
  echo "$hits"
fi

if [ "$failed" = "0" ]; then
  echo "OK — no regressions detected."
  exit 0
fi

echo
echo "See docs/superpowers/BUGS.md for context on each rule."
exit 1
