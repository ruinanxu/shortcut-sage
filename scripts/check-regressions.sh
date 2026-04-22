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
if grep -rEn '\-webkit-app-region:\s*drag' src/windows/pill/ 2>/dev/null; then
  fail "BUG-002 — '-webkit-app-region: drag' found in pill CSS. \
Use JS startDragging() instead; the CSS form blocks right-click and double-click."
fi

# ---------------------------------------------------------------------------
# BUG-007: Every <div className="pill ..."> render branch must wire
# onDoubleClick to open the main window.
# ---------------------------------------------------------------------------
pill_divs=$(grep -cE 'className="pill( [^"]*)?"' src/windows/pill/PillApp.tsx 2>/dev/null || echo 0)
pill_dblclick=$(grep -cE 'className="pill( [^"]*)?".*onDoubleClick' src/windows/pill/PillApp.tsx 2>/dev/null || echo 0)
if [ "$pill_divs" != "$pill_dblclick" ] || [ "$pill_divs" = "0" ]; then
  fail "BUG-007 — pill divs without onDoubleClick: ${pill_divs} divs, ${pill_dblclick} have onDoubleClick. \
Every render branch of <div className=\"pill ...\"> must include onDoubleClick={handleOpenApp}."
fi

# Also: every pill div must wire onContextMenu (covers right-click menu bug).
pill_ctx=$(grep -cE 'className="pill( [^"]*)?".*onContextMenu' src/windows/pill/PillApp.tsx 2>/dev/null || echo 0)
if [ "$pill_divs" != "$pill_ctx" ]; then
  fail "BUG-002b — pill divs without onContextMenu: ${pill_divs} divs, ${pill_ctx} have onContextMenu."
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
# BUG-020: pill window must stay opaque. Transparent windows let mouse events
# fall through hidden regions and intercept clicks on apps below the pill.
# ---------------------------------------------------------------------------
if grep -qE '"transparent"\s*:\s*true' src-tauri/tauri.conf.json && \
   grep -A 20 '"label":\s*"pill"' src-tauri/tauri.conf.json | grep -qE '"transparent"\s*:\s*true'; then
  fail "BUG-020 — pill window has 'transparent: true' in tauri.conf.json. \
Transparent regions intercept clicks on apps below the pill. Keep it opaque."
fi

if [ "$failed" = "0" ]; then
  echo "OK — no regressions detected."
  exit 0
fi

echo
echo "See docs/superpowers/BUGS.md for context on each rule."
exit 1
