#!/usr/bin/env node
/**
 * Migrate shortcut-data/*.json from the legacy flat key list to the
 * Phase 1 grouped form (a single chord becomes a one-group list).
 *
 *   keys.windows: ["Ctrl", "C"]            ->  [["Ctrl", "C"]]
 *   keys.mac:     [["Cmd", "K"], ["S"]]    ->  unchanged (already grouped)
 *
 * Idempotent: re-running on already-grouped data is a no-op. Bumps the
 * file's top-level `version` to "2.0.0" only when something actually changed.
 *
 * Usage: node scripts/migrate-shortcut-data.mjs
 */

import { readFile, writeFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const DATA_DIR = join(ROOT, "shortcut-data");
const TARGET_VERSION = "2.0.0";

/**
 * Returns `[migrated, changed]` where `migrated` is the grouped form and
 * `changed` is true if the input was a flat array that needed wrapping.
 */
function migrateKeyList(value) {
  if (!Array.isArray(value)) {
    // Non-array (null/undefined/object) — leave alone, caller decides.
    return [value, false];
  }
  if (value.length === 0) {
    return [value, false];
  }
  // Already grouped: every item is itself an array.
  if (value.every((item) => Array.isArray(item))) {
    return [value, false];
  }
  // Flat: every item is a string. Wrap into a single chord group.
  if (value.every((item) => typeof item === "string")) {
    return [[value], true];
  }
  // Mixed shape — bail loudly so we can hand-fix.
  throw new Error(`unrecognised key list shape: ${JSON.stringify(value)}`);
}

function migrateShortcut(sc) {
  let changed = false;
  const keys = sc.keys;
  if (Array.isArray(keys)) {
    // Legacy single-platform flat list at the shortcut level.
    const [next, didChange] = migrateKeyList(keys);
    if (didChange) {
      sc.keys = next;
      changed = true;
    }
  } else if (keys && typeof keys === "object") {
    for (const platform of ["windows", "mac"]) {
      if (platform in keys) {
        const [next, didChange] = migrateKeyList(keys[platform]);
        if (didChange) {
          keys[platform] = next;
          changed = true;
        }
      }
    }
  }
  return changed;
}

async function migrateFile(path) {
  const raw = await readFile(path, "utf8");
  const doc = JSON.parse(raw);
  let changed = false;
  if (Array.isArray(doc.shortcuts)) {
    for (const sc of doc.shortcuts) {
      if (migrateShortcut(sc)) changed = true;
    }
  }
  if (changed && doc.version !== TARGET_VERSION) {
    doc.version = TARGET_VERSION;
  }
  if (!changed) return false;
  // 2-space indent matching repo style. Then collapse the innermost key
  // arrays back to a single line so the diff is mechanical (one row per
  // chord) instead of one element per line.
  let out = JSON.stringify(doc, null, 2);
  out = collapseInnermostStringArrays(out);
  await writeFile(path, out + "\n", "utf8");
  return true;
}

/**
 * Walks the pretty-printed JSON and rewrites every array that contains
 * only string literals onto a single line. Leaves arrays-of-arrays and
 * arrays-of-objects formatted as the multi-line default.
 *
 * Example:
 *   "windows": [
 *     "Ctrl",
 *     "T"
 *   ]
 * becomes
 *   "windows": ["Ctrl", "T"]
 */
function collapseInnermostStringArrays(src) {
  // Match an opening "[", then only whitespace + quoted strings + commas,
  // then a closing "]". Multiline. Non-greedy on the body.
  const pattern = /\[\s*((?:"(?:[^"\\]|\\.)*"\s*,\s*)*"(?:[^"\\]|\\.)*")\s*\]/g;
  return src.replace(pattern, (_, body) => {
    // Normalise inner whitespace: split on commas, trim each item, rejoin.
    const items = body
      .split(/\s*,\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    return `[${items.join(", ")}]`;
  });
}

async function main() {
  const entries = await readdir(DATA_DIR);
  const jsonFiles = entries.filter((n) => n.endsWith(".json")).sort();
  const changed = [];
  const unchanged = [];
  for (const name of jsonFiles) {
    const path = join(DATA_DIR, name);
    const didChange = await migrateFile(path);
    (didChange ? changed : unchanged).push(name);
  }
  console.log(`Migrated ${changed.length}/${jsonFiles.length} files to grouped key schema (v${TARGET_VERSION}).`);
  if (changed.length) {
    console.log("Changed:");
    for (const n of changed) console.log(`  ${n}`);
  }
  if (unchanged.length) {
    console.log(`Unchanged (already grouped): ${unchanged.length}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
