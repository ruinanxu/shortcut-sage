#!/usr/bin/env node
/**
 * One-shot generator for README placeholder screenshots.
 * Pure Node (zlib + manual PNG) — no native deps.
 *
 * Output: docs/screenshots/{today,hud,library,history}.png
 *
 * After the user captures real screenshots, this script becomes obsolete
 * and can be deleted along with this file.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, "..", "docs", "screenshots");
mkdirSync(OUT, { recursive: true });

// Dark theme palette (matches src/styles.css tokens)
const BG = [10, 10, 11];        // --bg #0a0a0b
const SURFACE = [22, 22, 24];   // --surface #161618
const SURFACE2 = [35, 35, 39];  // --surface2 #232327
const TEXT_DIM = [113, 113, 122];
const ACCENT = [59, 130, 246];

function makePNG(width, height, paint) {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = paint(x, y, width, height);
      const i = (y * width + x) * 4;
      buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
    }
  }
  // Wrap raw RGBA into PNG. One filter byte (0) per scanline.
  const filtered = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    filtered[y * (1 + width * 4)] = 0;
    buf.copy(filtered, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = deflateSync(filtered, { level: 9 });

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = chunk("IHDR", Buffer.concat([
    u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0]),
  ]));
  const idatChunk = chunk("IDAT", idat);
  const iend = chunk("IEND", Buffer.alloc(0));
  return Buffer.concat([sig, ihdr, idatChunk, iend]);
}

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}

function chunk(type, data) {
  const len = u32(data.length);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = u32(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Geometry helpers — composed regions are simple rectangles for readability.
function inRect(x, y, rx, ry, rw, rh) {
  return x >= rx && x < rx + rw && y >= ry && y < ry + rh;
}

function paintBase(label, sublabel) {
  return (x, y, w, h) => {
    // Base bg
    let color = BG;

    // Top nav strip (52px)
    if (y < 52) color = SURFACE;

    // Centered placeholder block
    const blockW = Math.min(w - 64, 520);
    const blockH = 100;
    const bx = (w - blockW) >> 1;
    const by = ((h - blockH) >> 1) + 10;
    if (inRect(x, y, bx, by, blockW, blockH)) color = SURFACE2;
    // Block border (1px)
    if (
      (x === bx || x === bx + blockW - 1) && y >= by && y < by + blockH ||
      (y === by || y === by + blockH - 1) && x >= bx && x < bx + blockW
    ) color = TEXT_DIM;

    // Diagonal stripes inside the block to signal "placeholder"
    if (inRect(x, y, bx + 1, by + 1, blockW - 2, blockH - 2)) {
      if (((x + y) % 16) < 1) color = [SURFACE2[0] + 6, SURFACE2[1] + 6, SURFACE2[2] + 6];
    }

    // Dummy nav-item underline accent
    if (y === 50 && x >= 72 && x < 144) color = ACCENT;

    return color;
  };
}

const targets = [
  { name: "today",   w: 800, h: 600, label: "Today",   sub: "screenshot placeholder" },
  { name: "library", w: 800, h: 600, label: "Library", sub: "screenshot placeholder" },
  { name: "history", w: 800, h: 600, label: "History", sub: "screenshot placeholder" },
  { name: "hud",     w: 360, h: 160, label: "HUD",     sub: "placeholder" },
];

for (const t of targets) {
  const png = makePNG(t.w, t.h, paintBase(t.label, t.sub));
  const path = resolve(OUT, `${t.name}.png`);
  writeFileSync(path, png);
  console.log(`wrote ${path} (${t.w}x${t.h})`);
}
