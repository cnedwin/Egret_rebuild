// SPDX-License-Identifier: Apache-2.0
/**
 * Shrinks the art of a template, staged or imported, without changing what a player sees:
 *
 * 1. The style picture, `assets/style.png`, becomes a JPEG 1024 pixels wide, `assets/style.jpg` (Wing finds a game's
 *    style picture as `.png`, `.jpg` or `.webp`).
 * 2. An icon (`assets/icon.png`, `assets/app-icon.png`) over 600 KB and wider than 512 pixels becomes a PNG 512 pixels
 *    wide.
 * 3. A picture of `assets/` over 300 KB that is opaque everywhere, a background or a full-screen scene, becomes a JPEG
 *    of the same size at quality 0.86, and every mention of its file name in the game's text files (its slots, code,
 *    tests, tables and documents) names the JPEG. The studio agents draw such pictures as PNGs, which keep every
 *    stroke of painted art losslessly: a 1360×765 background took 2.8 MB, where the JPEG takes a tenth of that. A
 *    picture `release.json` names stays a PNG, as the stores take PNGs, and so do the icons.
 * 4. Every other PNG of `assets/` is written again without loss: an alpha channel opaque everywhere is dropped, each
 *    row takes the filter that compresses best and the data is deflated at level 9. A picture is replaced only by a
 *    smaller one that decodes to the same pixels.
 *
 * The pictures are drawn again in a headless Edge or Chrome, the browser Wing's playtests use. It changes the folder
 * it is given: run it on a staged copy or a template in the repository, never on a game in Wing's home.
 *
 *   node Wing/scripts/templates/shrink-art.mjs <game folder>
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { decodePngToRgba } from '../../server/atlas-baker.mjs';
import { findBrowser } from '../../server/playtest.mjs';

const STYLE_WIDTH = 1024;
const STYLE_QUALITY = 0.86;
const ICON_WIDTH = 512;
const ICON_OVER_BYTES = 600 * 1024;
const PICTURE_OVER_BYTES = 300 * 1024;
const PICTURE_QUALITY = 0.86;
const ICONS = ['icon.png', 'app-icon.png'];
/** The text files whose mentions of a picture's file name follow it to its JPEG. */
const TEXT_FILE = /\.(?:json|ts|mts|mjs|cjs|js|md|html|css|txt)$/i;
const SKIPPED_FOLDERS = new Set(['node_modules', '.wing', 'dist', '.git']);

const [dir] = process.argv.slice(2);
if (!dir || !fs.existsSync(path.join(dir, 'wing.project.json'))) {
  console.error('Usage: node shrink-art.mjs <game folder>  (the folder holds wing.project.json)');
  process.exit(2);
}
const kb = bytes => `${Math.round(bytes / 1024)} KB`;

// ---- Lossless PNG ----------------------------------------------------------------------------------------------

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** The chunks of a PNG, in order, as `{ type, data }`. */
function chunks(buf) {
  const list = [];
  for (let at = 8; at + 8 <= buf.length; ) {
    const length = buf.readUInt32BE(at);
    list.push({ type: buf.toString('ascii', at + 4, at + 8), data: buf.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return list;
}
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
/** The scanlines of `pixels`, `channels` bytes a pixel, each with the filter whose bytes sum smallest. */
function filtered(pixels, width, height, channels) {
  const stride = width * channels;
  const out = Buffer.alloc(height * (stride + 1));
  const line = Buffer.alloc(stride);
  const best = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const row = pixels.subarray(y * stride, (y + 1) * stride);
    const up = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    let chosen = 0;
    let smallest = Infinity;
    for (let filter = 0; filter < 5; filter++) {
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? row[i - channels] : 0;
        const b = up ? up[i] : 0;
        const c = up && i >= channels ? up[i - channels] : 0;
        const predicted = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
        line[i] = (row[i] - predicted) & 0xff;
        sum += line[i] < 128 ? line[i] : 256 - line[i];
      }
      if (sum < smallest) {
        smallest = sum;
        chosen = filter;
        line.copy(best);
      }
    }
    out[y * (stride + 1)] = chosen;
    best.copy(out, y * (stride + 1) + 1);
  }
  return out;
}
/** Whether every pixel of an RGBA image is opaque. */
function opaque(rgba) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false;
  return true;
}
/** `original`, an 8-bit RGB or RGBA PNG, encoded again without loss; null for another kind of PNG. */
function recompressed(original) {
  const header = chunks(original)[0]?.data;
  if (!header || header[8] !== 8 || ![2, 6].includes(header[9]) || header[12] !== 0) return null;
  const { width, height, rgba } = decodePngToRgba(original);
  const solid = opaque(rgba);
  let pixels = Buffer.from(rgba);
  if (solid) {
    pixels = Buffer.alloc(width * height * 3);
    for (let p = 0, q = 0; p < rgba.length; p += 4, q += 3) {
      pixels[q] = rgba[p];
      pixels[q + 1] = rgba[p + 1];
      pixels[q + 2] = rgba[p + 2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = solid ? 2 : 6;
  // The colour chunks the picture carried stay with it, so that it is shown as it was.
  const colour = chunks(original).filter(c => ['gAMA', 'cHRM', 'sRGB', 'iCCP'].includes(c.type));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...colour.map(c => chunk(c.type, Buffer.from(c.data))),
    chunk('IDAT', zlib.deflateSync(filtered(pixels, width, height, solid ? 3 : 4), { level: 9, memLevel: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
  const again = decodePngToRgba(png);
  if (again.width !== width || again.height !== height || !Buffer.from(again.rgba).equals(Buffer.from(rgba))) {
    throw new Error('a picture written again did not decode to the same pixels');
  }
  return png;
}

// ---- Text files that name a picture --------------------------------------------------------------------------

/** The game's text files, outside the folders Wing and tools keep. */
function textFiles(root, at = root, found = []) {
  for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
    if (SKIPPED_FOLDERS.has(entry.name)) continue;
    const full = path.join(at, entry.name);
    if (entry.isDirectory()) textFiles(root, full, found);
    else if (TEXT_FILE.test(entry.name)) found.push(full);
  }
  return found;
}
/** Every mention of `name.png` as a whole file name, not as the end of a longer one. */
function mentionOf(name) {
  return new RegExp(`(?<![\\w.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.png(?![\\w])`, 'g');
}
/** The PNG file names `release.json` names: the store takes PNGs. */
function releasePictures(root) {
  try {
    const text = fs.readFileSync(path.join(root, 'release.json'), 'utf8');
    return new Set([...text.matchAll(/([\w.-]+\.png)/g)].map(match => match[1]));
  } catch {
    return new Set();
  }
}

// ---- The browser that draws pictures again --------------------------------------------------------------------

const executablePath = findBrowser();
if (!executablePath) throw new Error('No Edge or Chrome found: set WING_BROWSER_EXE to the browser');
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
/** The picture `bytes` drawn again at most `width` wide, as `type`. */
const convert = async (bytes, { width = Infinity, type, quality }) =>
  Buffer.from(
    await page.evaluate(
      async ({ data, width, type, quality }) => {
        const image = new Image();
        image.src = data;
        await image.decode();
        const scale = Math.min(1, width / image.naturalWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL(type, quality).split(',')[1];
      },
      {
        data: `data:image/png;base64,${bytes.toString('base64')}`,
        width: Number.isFinite(width) ? width : 1e9,
        type,
        quality
      }
    ),
    'base64'
  );

try {
  const assets = path.join(dir, 'assets');
  let before = 0;
  let after = 0;
  const style = path.join(assets, 'style.png');
  if (fs.existsSync(style)) {
    const size = fs.statSync(style).size;
    const jpeg = await convert(fs.readFileSync(style), {
      width: STYLE_WIDTH,
      type: 'image/jpeg',
      quality: STYLE_QUALITY
    });
    fs.writeFileSync(path.join(assets, 'style.jpg'), jpeg);
    fs.rmSync(style);
    before += size;
    after += jpeg.length;
    console.log(`assets/style.png ${kb(size)} -> assets/style.jpg ${kb(jpeg.length)}`);
  }
  for (const name of ICONS) {
    const icon = path.join(assets, name);
    if (!fs.existsSync(icon) || fs.statSync(icon).size < ICON_OVER_BYTES) continue;
    // An icon already as small as that is left to the lossless pass below.
    if (fs.readFileSync(icon).readUInt32BE(16) <= ICON_WIDTH) continue;
    const size = fs.statSync(icon).size;
    const png = await convert(fs.readFileSync(icon), { width: ICON_WIDTH, type: 'image/png' });
    fs.writeFileSync(icon, png);
    before += size;
    after += png.length;
    console.log(`assets/${name} ${kb(size)} -> ${kb(png.length)}`);
  }
  // Opaque pictures over the line become JPEGs, and what names them follows.
  const kept = new Set([...ICONS, ...releasePictures(dir)]);
  const renamed = [];
  for (const name of fs
    .readdirSync(assets)
    .filter(file => /\.png$/i.test(file))
    .sort()) {
    const file = path.join(assets, name);
    const size = fs.statSync(file).size;
    const base = name.slice(0, -4);
    if (size <= PICTURE_OVER_BYTES || kept.has(name) || fs.existsSync(path.join(assets, `${base}.jpg`))) continue;
    const bytes = fs.readFileSync(file);
    let image;
    try {
      image = decodePngToRgba(bytes);
    } catch {
      continue;
    }
    if (!opaque(image.rgba)) continue;
    const jpeg = await convert(bytes, { type: 'image/jpeg', quality: PICTURE_QUALITY });
    fs.writeFileSync(path.join(assets, `${base}.jpg`), jpeg);
    fs.rmSync(file);
    renamed.push(base);
    before += size;
    after += jpeg.length;
    console.log(`assets/${name} ${kb(size)} -> assets/${base}.jpg ${kb(jpeg.length)}`);
  }
  if (renamed.length) {
    for (const file of textFiles(dir)) {
      const text = fs.readFileSync(file, 'utf8');
      let changed = text;
      for (const base of renamed) changed = changed.replace(mentionOf(base), `${base}.jpg`);
      if (changed !== text) {
        fs.writeFileSync(file, changed);
        console.log(`  names the JPEGs: ${path.relative(dir, file).replaceAll('\\', '/')}`);
      }
    }
  }
  // The other PNGs, written again without loss.
  let lossless = 0;
  for (const name of fs.readdirSync(assets).filter(file => /\.png$/i.test(file))) {
    const file = path.join(assets, name);
    const bytes = fs.readFileSync(file);
    const png = recompressed(bytes);
    if (!png || png.length >= bytes.length) continue;
    fs.writeFileSync(file, png);
    before += bytes.length;
    after += png.length;
    lossless++;
  }
  console.log(
    `${renamed.length} pictures as JPEGs, ${lossless} PNGs written again without loss: ${kb(before)} -> ${kb(after)}`
  );
} finally {
  await browser.close();
}
