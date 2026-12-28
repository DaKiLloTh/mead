#!/usr/bin/env node
// Builds every icon from the one source of the art: frontend/src/lib/pixelBee.ts (Meadow, the mug of
// mead, their grids and palette). Nothing here is drawn by hand and nothing is resampled: each art pixel
// becomes a whole square of screen pixels. Only the edge of the app icon's rounded tile is anti-aliased.
//
//   node scripts/icons/build.mjs          write the files
//   node scripts/icons/build.mjs --check  exit 1 if a committed file differs from the art
//
// Writes build/appicon.png (1024), build/icons.icns (every size macOS asks for) and the menu bar
// template images in internal/app/menubaricon/.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  MUG,
  MUG_TEMPLATE,
  MUG_TEMPLATE_ALERT,
  ICON_ROWS,
  PIXEL_PALETTE,
  iconRows,
} from "../../frontend/src/lib/pixelBee.ts";
import { decodePng, encodePng } from "./png.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// The tile: the honey of the app (style.css --honey-top and --honey-bottom, darkened so Meadow's gold stands out).
const TILE_TOP = hex("#f6c451");
const TILE_BOTTOM = hex("#c4750c");

/** Apple's icon grid: the tile is 824 of 1024 and its corners are about 22.4% of its side. */
function tileGeometry(size) {
  if (size <= 16) return { tile: size, radius: 3 };
  if (size <= 32) return { tile: size - 2, radius: Math.round(size * 0.22) };
  const tile = Math.round((size * 824) / 1024);
  return { tile, radius: tile * 0.2245 };
}

/** How much of a pixel at (px, py) a rounded square covers, by 4x4 sampling. Only used on the tile's edge. */
function coverage(px, py, x0, y0, side, r) {
  let hit = 0;
  for (let sy = 0; sy < 4; sy++)
    for (let sx = 0; sx < 4; sx++) {
      const x = px + (sx + 0.5) / 4 - x0;
      const y = py + (sy + 0.5) / 4 - y0;
      const dx = Math.max(r - x, x - (side - r), 0);
      const dy = Math.max(r - y, y - (side - r), 0);
      if (
        dx * dx + dy * dy <= r * r &&
        x >= 0 &&
        y >= 0 &&
        x <= side &&
        y <= side
      )
        hit++;
    }
  return hit / 16;
}

function over(pixels, i, [r, g, b], a) {
  const da = pixels[i + 3] / 255;
  const oa = a + da * (1 - a);
  if (oa === 0) return;
  for (let k = 0; k < 3; k++)
    pixels[i + k] = Math.round(
      ([r, g, b][k] * a + pixels[i + k] * da * (1 - a)) / oa,
    );
  pixels[i + 3] = Math.round(oa * 255);
}

/** The app icon at one size: a honey tile with Meadow holding the mug. At 16 px there is room for the mug only. */
export function renderAppIcon(size) {
  const pixels = new Uint8Array(size * size * 4);
  const { tile, radius } = tileGeometry(size);
  const x0 = Math.floor((size - tile) / 2);
  const y0 = Math.floor((size - tile) / 2);
  // A soft shadow under the tile, from 64 px up.
  if (size >= 64) {
    const blur = size * 0.022;
    const lift = size * 0.012;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const cx = Math.max(
          Math.abs(x + 0.5 - (x0 + tile / 2)) - (tile / 2 - radius),
          0,
        );
        const cy = Math.max(
          Math.abs(y + 0.5 - lift - (y0 + tile / 2)) - (tile / 2 - radius),
          0,
        );
        const d = Math.hypot(cx, cy) - radius;
        if (d < blur)
          over(
            pixels,
            (y * size + x) * 4,
            [50, 25, 0],
            0.22 * (1 - Math.max(d, 0) / blur) ** 2,
          );
      }
  }
  for (let y = 0; y < tile + 1; y++)
    for (let x = 0; x < tile + 1; x++) {
      const px = x0 + x;
      const py = y0 + y;
      if (px >= size || py >= size) continue;
      const cov = coverage(px, py, x0, y0, tile, radius);
      if (cov === 0) continue;
      const t = Math.min(1, (y + 0.5) / tile);
      const col = TILE_TOP.map((c, k) =>
        Math.round(c + (TILE_BOTTOM[k] - c) * t),
      );
      over(pixels, (py * size + px) * 4, col, cov);
    }
  const art = size <= 16 ? MUG : iconRows();
  const cols = art[0].length;
  const rows = art.length;
  const scale = Math.max(
    1,
    Math.floor((tile * (size <= 32 ? 0.95 : 0.86)) / Math.max(cols, rows)),
  );
  const ax = x0 + Math.floor((tile - cols * scale) / 2);
  const ay = y0 + Math.floor((tile - rows * scale) / 2);
  const pal = PIXEL_PALETTE.light;
  art.forEach((row, gy) =>
    [...row].forEach((c, gx) => {
      if (c === ".") return;
      const col = hex(pal[c]);
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) {
          const px = ax + gx * scale + dx;
          const py = ay + gy * scale + dy;
          if (px < 0 || py < 0 || px >= size || py >= size) continue;
          const i = (py * size + px) * 4;
          pixels.set([...col, 255], i);
        }
    }),
  );
  return { width: size, height: size, pixels };
}

/** The menu bar mug in black, centred in a canvas of 22 points. macOS tints it. `scale` is 2 for 1x, 4 for 2x. */
export function renderMenuBar(rows, scale) {
  const size = 22 * (scale / 2);
  const pixels = new Uint8Array(size * size * 4);
  const w = rows[0].length * scale;
  const ox = Math.floor((size - w) / 2);
  const oy = Math.floor((size - rows.length * scale) / 2);
  rows.forEach((row, gy) =>
    [...row].forEach((c, gx) => {
      if (c !== "x") return;
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++)
          pixels.set(
            [0, 0, 0, 255],
            ((oy + gy * scale + dy) * size + ox + gx * scale + dx) * 4,
          );
    }),
  );
  return { width: size, height: size, pixels };
}

// icns chunk types and the pixel size each holds.
const ICNS = [
  ["icp4", 16],
  ["icp5", 32],
  ["ic11", 32],
  ["ic12", 64],
  ["ic07", 128],
  ["ic13", 256],
  ["ic08", 256],
  ["ic14", 512],
  ["ic09", 512],
  ["ic10", 1024],
];

function buildIcns() {
  const cache = new Map();
  const png = (s) => {
    if (!cache.has(s)) {
      const { width, height, pixels } = renderAppIcon(s);
      cache.set(s, encodePng(width, height, pixels));
    }
    return cache.get(s);
  };
  const parts = ICNS.map(([type, s]) => {
    const data = png(s);
    const head = Buffer.alloc(8);
    head.write(type, 0, "ascii");
    head.writeUInt32BE(8 + data.length, 4);
    return Buffer.concat([head, data]);
  });
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write("icns", 0, "ascii");
  head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

/** Every file this script owns, as path (from the repo root) to bytes. */
export function allFiles() {
  const icon = renderAppIcon(1024);
  const bar = (rows, s) => encodePng(...Object.values(renderMenuBar(rows, s)));
  return {
    "build/appicon.png": encodePng(icon.width, icon.height, icon.pixels),
    "build/icons.icns": buildIcns(),
    "internal/app/menubaricon/idle.png": bar(MUG_TEMPLATE, 4),
    "internal/app/menubaricon/idle@1x.png": bar(MUG_TEMPLATE, 2),
    "internal/app/menubaricon/alert.png": bar(MUG_TEMPLATE_ALERT, 4),
    "internal/app/menubaricon/alert@1x.png": bar(MUG_TEMPLATE_ALERT, 2),
  };
}

/** The pixels of a file's PNG data, or of each PNG inside an icns, as hashes, so the zlib version can't matter. */
export function pixelHashes(path, bytes) {
  const h = (png) => {
    const d = decodePng(png);
    return `${d.width}x${d.height}:${createHash("sha256").update(d.pixels).digest("hex")}`;
  };
  if (!path.endsWith(".icns")) return [h(bytes)];
  const out = [];
  for (let pos = 8; pos < bytes.length;) {
    const len = bytes.readUInt32BE(pos + 4);
    out.push(
      `${bytes.toString("ascii", pos, pos + 4)} ${h(bytes.subarray(pos + 8, pos + len))}`,
    );
    pos += len;
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = allFiles();
  if (process.argv.includes("--check")) {
    let bad = 0;
    for (const [path, bytes] of Object.entries(files)) {
      let have;
      try {
        have = pixelHashes(path, readFileSync(join(root, path)));
      } catch {
        have = [];
      }
      if (JSON.stringify(have) !== JSON.stringify(pixelHashes(path, bytes))) {
        console.error(
          `${path} does not match the art. Run: npm --prefix frontend run icons`,
        );
        bad++;
      }
    }
    process.exit(bad ? 1 : 0);
  }
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
    console.log(`wrote ${path}`);
  }
}
