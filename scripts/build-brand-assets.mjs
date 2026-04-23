#!/usr/bin/env node
/**
 * Build brand assets: SVG → PNG (multi-size) + ICO + ICNS.
 *
 * Reads canonical SVGs from brand/svg/ and writes:
 *   brand/png/      — all PNG variants
 *   brand/icons/    — icon.ico (Windows) + icon.icns (macOS)
 *
 * Usage: pnpm build:brand
 */

import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import pngToIco from "png-to-ico";
import png2icons from "png2icons";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const SVG_DIR = join(ROOT, "brand", "svg");
const PNG_DIR = join(ROOT, "brand", "png");
const ICONS_DIR = join(ROOT, "brand", "icons");
const TAURI_ICONS_DIR = join(ROOT, "src-tauri", "icons");
const PUBLIC_ICONS_DIR = join(ROOT, "public", "icons");

async function ensureDir(p) {
  await mkdir(p, { recursive: true });
}

async function svgToPng(svgPath, outPath, size) {
  const svg = await readFile(svgPath);
  await sharp(svg, { density: Math.max(72, size) })
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`  png ${size.toString().padStart(4)} → ${outPath.replace(ROOT + "\\", "").replace(ROOT + "/", "")}`);
}

async function svgToPngExact(svgPath, outPath, width, height) {
  const svg = await readFile(svgPath);
  await sharp(svg, { density: 200 })
    .resize(width, height, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`  png ${width}×${height} → ${outPath.replace(ROOT + "\\", "").replace(ROOT + "/", "")}`);
}

async function buildMaster() {
  console.log("\n[master mark] brand/svg/master.svg");
  const svg = join(SVG_DIR, "master.svg");
  for (const size of [128, 256, 512, 1024]) {
    await svgToPng(svg, join(PNG_DIR, `master-${size}.png`), size);
  }
}

async function buildFavicons() {
  console.log("\n[favicons] master-mini for ≤32px, master for ≥48px");
  const mini = join(SVG_DIR, "master-mini.svg");
  const full = join(SVG_DIR, "master.svg");
  await svgToPng(mini, join(PNG_DIR, "favicon-16.png"), 16);
  await svgToPng(mini, join(PNG_DIR, "favicon-24.png"), 24);
  await svgToPng(mini, join(PNG_DIR, "favicon-32.png"), 32);
  await svgToPng(full, join(PNG_DIR, "favicon-48.png"), 48);
  await svgToPng(full, join(PNG_DIR, "favicon-64.png"), 64);
  await svgToPng(full, join(PNG_DIR, "favicon-96.png"), 96);
  await svgToPng(full, join(PNG_DIR, "favicon-128.png"), 128);
  await svgToPng(full, join(PNG_DIR, "favicon-256.png"), 256);
}

async function buildAppIcons() {
  console.log("\n[app icons]");
  // macOS uses master.svg (already squircle-shaped at 22% radius)
  const mac = join(SVG_DIR, "master.svg");
  for (const size of [16, 32, 64, 128, 256, 512, 1024]) {
    await svgToPng(mac, join(PNG_DIR, `macos-${size}.png`), size);
  }

  // Windows uses windows-icon.svg (full-bleed, smaller corner radius)
  const win = join(SVG_DIR, "windows-icon.svg");
  for (const size of [16, 24, 32, 48, 64, 128, 256]) {
    await svgToPng(win, join(PNG_DIR, `windows-${size}.png`), size);
  }

  // Apple touch (iOS / Safari pinned)
  const touch = join(SVG_DIR, "apple-touch.svg");
  await svgToPng(touch, join(PNG_DIR, "apple-touch-180.png"), 180);
}

async function buildIco() {
  console.log("\n[icon.ico] Windows multi-resolution");
  const sources = [16, 24, 32, 48, 64, 128, 256].map((s) =>
    join(PNG_DIR, `windows-${s}.png`),
  );
  const buf = await pngToIco(sources);
  const out = join(ICONS_DIR, "icon.ico");
  await writeFile(out, buf);
  console.log(`  → ${out.replace(ROOT + "\\", "").replace(ROOT + "/", "")}`);
}

async function buildIcns() {
  console.log("\n[icon.icns] macOS multi-resolution");
  // png2icons takes the largest PNG and downscales internally.
  const src1024 = await readFile(join(PNG_DIR, "macos-1024.png"));
  const out = png2icons.createICNS(src1024, png2icons.BILINEAR, 0);
  if (!out) throw new Error("png2icons.createICNS returned null");
  const outPath = join(ICONS_DIR, "icon.icns");
  await writeFile(outPath, out);
  console.log(`  → ${outPath.replace(ROOT + "\\", "").replace(ROOT + "/", "")}`);
}

async function buildMarketing() {
  console.log("\n[marketing assets]");
  await svgToPngExact(
    join(SVG_DIR, "social-card.svg"),
    join(PNG_DIR, "social-card-1200x630.png"),
    1200, 630,
  );
  await svgToPngExact(
    join(SVG_DIR, "readme-hero.svg"),
    join(PNG_DIR, "readme-hero-1600x360.png"),
    1600, 360,
  );
  await svgToPngExact(
    join(SVG_DIR, "wordmark-horizontal.svg"),
    join(PNG_DIR, "wordmark-horizontal.png"),
    720, 200,
  );
  await svgToPngExact(
    join(SVG_DIR, "wordmark-stacked.svg"),
    join(PNG_DIR, "wordmark-stacked.png"),
    480, 360,
  );
}

async function syncToConsumers() {
  console.log("\n[sync] copying generated assets to consumer dirs");
  await ensureDir(TAURI_ICONS_DIR);
  await ensureDir(PUBLIC_ICONS_DIR);

  // Tauri bundle icons (referenced in src-tauri/tauri.conf.json)
  const tauriCopies = [
    [join(PNG_DIR, "macos-32.png"), join(TAURI_ICONS_DIR, "32x32.png")],
    [join(PNG_DIR, "macos-128.png"), join(TAURI_ICONS_DIR, "128x128.png")],
    [join(PNG_DIR, "macos-256.png"), join(TAURI_ICONS_DIR, "128x128@2x.png")],
    [join(ICONS_DIR, "icon.ico"), join(TAURI_ICONS_DIR, "icon.ico")],
    [join(ICONS_DIR, "icon.icns"), join(TAURI_ICONS_DIR, "icon.icns")],
  ];

  // Web favicons (referenced in index.html)
  const publicCopies = [
    [join(PNG_DIR, "favicon-16.png"), join(PUBLIC_ICONS_DIR, "16x16.png")],
    [join(PNG_DIR, "favicon-32.png"), join(PUBLIC_ICONS_DIR, "32x32.png")],
    [join(PNG_DIR, "apple-touch-180.png"), join(PUBLIC_ICONS_DIR, "apple-touch-icon.png")],
  ];

  for (const [src, dest] of [...tauriCopies, ...publicCopies]) {
    await copyFile(src, dest);
    console.log(`  ${dest.replace(ROOT + "\\", "").replace(ROOT + "/", "")}`);
  }
}

async function main() {
  await ensureDir(PNG_DIR);
  await ensureDir(ICONS_DIR);

  await buildMaster();
  await buildFavicons();
  await buildAppIcons();
  await buildMarketing();
  await buildIco();
  await buildIcns();
  await syncToConsumers();

  console.log("\nDone. Outputs in brand/png/, brand/icons/, src-tauri/icons/, public/icons/");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
