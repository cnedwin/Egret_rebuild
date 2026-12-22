// SPDX-License-Identifier: Apache-2.0
/**
 * What a player downloads of a game's art, and how to make it smaller without changing what they see.
 *
 * The size of a game's pictures and models, and so the time they take over a network, is part of what a player meets
 * of it. The studio agents draw every picture as a PNG, which keeps every stroke of painted art losslessly: a
 * 1360×765 background took 2.8 MB, and Wing's eleven official templates came to 247.6 MB. So Wing holds a game's art
 * to what a player needs:
 *
 * - `shippedAssets` names the files of `assets/` the game uses: those its slots name, and those its code, tables or
 *   page name by file or by name. The style picture, `assets/style.*`, is the project's: the agent draws every other
 *   picture from it, and it stays in the project, at full size, but no player downloads it.
 * - `artWeight` measures the shipped pictures against a player's download. What a game must not ship (`findings`): an
 *   opaque picture over 300 KB still kept as a PNG, a picture both over 2048 pixels and more than twice the stage on
 *   its long side, all of them together over 32 MB, and the style picture loaded by the game. What Wing advises
 *   (`advice`): a picture over 1 MB, and all of them together over 16 MB. Wing's readiness holds a game to the first
 *   and tells it the second (`下载体积`).
 * - `slimPictures` makes them smaller: an opaque picture over 300 KB becomes a JPEG of the same size, quality 0.86,
 *   and every mention of its file name in the game's text files follows it; every other PNG is written again without
 *   loss (an alpha channel opaque everywhere dropped, each row with its best filter, deflated at level 9), kept only
 *   when smaller and decoding to the same pixels. A picture `release.json` names stays a PNG, as the stores take PNGs,
 *   and so do the icons. It returns a `restore` that puts every file back as it was.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { hasPngManifest, displayTextureName, displayTextureMatches } from './studio-texture.mjs';
import { decodePngToRgba } from './atlas-baker.mjs';
import { findBrowser } from './playtest.mjs';
import { referenceGuard } from './design-folder.mjs';

/** An opaque picture over this many bytes is stored as a JPEG. */
export const OPAQUE_PNG_MAX_BYTES = 300 * 1024;
/** A single shipped picture over this many bytes is too heavy. */
export const PICTURE_MAX_BYTES = 1024 * 1024;
/** All the pictures a player downloads, together, past which Wing advises drawing fewer or smaller. */
export const SHIPPED_PICTURES_ADVISED_BYTES = 16 * 1024 * 1024;
/** All the pictures a player downloads, together, at most: about what a WeChat mini game's packages hold, 30 MB. */
export const SHIPPED_PICTURES_MAX_BYTES = 32 * 1024 * 1024;
/** How much larger than the stage's long side a picture may be: enough for a screen of twice the density. */
export const PICTURE_MAX_SCALE = 2;
/** A picture up to this many pixels on its long side is never too large: a sprite sheet or an atlas may need it. */
export const PICTURE_ALWAYS_FITS = 2048;
/** The quality an opaque picture is stored at as a JPEG. */
export const JPEG_QUALITY = 0.86;

const PICTURE = /\.(?:png|jpe?g|webp|gif)$/i;
const ICONS = new Set(['icon.png', 'app-icon.png']);
/** The text files that may name a picture: code, tables, slots, page, tests and documents. */
const TEXT_FILE = /\.(?:json|ts|mts|mjs|cjs|js|md|html|css|txt)$/i;
const SKIPPED_FOLDERS = new Set(['node_modules', '.wing', 'dist', '.git', 'store']);

/** Whether the file `name` of `assets/` belongs to the project rather than to the game: the style picture. */
export function projectOnly(name) {
  return /^style\.(?:png|jpe?g|webp|svg)$/i.test(path.basename(name));
}

/** The pixel size and format of a picture's bytes: `{ format, width, height }`; null for another kind of file. */
export function pictureSize(bytes) {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { format: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    // The first start-of-frame marker holds the size.
    for (let at = 2; at + 9 < bytes.length; ) {
      if (bytes[at] !== 0xff) {
        at++;
        continue;
      }
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { format: 'jpeg', width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2;
        continue;
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
    return { format: 'jpeg', width: 0, height: 0 };
  }
  if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const kind = bytes.toString('ascii', 12, 16);
    if (kind === 'VP8 ')
      return { format: 'webp', width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = bytes.readUInt32LE(21);
      return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X')
      return { format: 'webp', width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  }
  if (bytes.length >= 10 && bytes.toString('ascii', 0, 3) === 'GIF') {
    return { format: 'gif', width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }
  return null;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** The game's text files, outside the folders Wing, tools and the store keep. */
function textFiles(root, at = root, found = []) {
  let entries = [];
  try {
    entries = fs.readdirSync(at, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (SKIPPED_FOLDERS.has(entry.name) || (at === root && entry.name === 'assets')) continue;
    const full = path.join(at, entry.name);
    if (entry.isDirectory()) textFiles(root, full, found);
    else if (TEXT_FILE.test(entry.name)) found.push(full);
  }
  return found;
}

/** The files of `assets/`, by their path inside it. */
function assetFiles(dir) {
  const root = path.join(dir, 'assets');
  const found = [];
  const walk = at => {
    let entries = [];
    try {
      entries = fs.readdirSync(at, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else found.push(path.relative(root, full).replaceAll('\\', '/'));
    }
  };
  walk(root);
  return found;
}

/**
 * The files of `assets/` a player downloads, by their path inside it: those a slot names, and those the game's code,
 * tables, page or slots name by file or by name (a picture whose name a table gives the game to build a path from).
 * The project's own files (`projectOnly`) are left out.
 */
export function shippedAssets(dir) {
  const files = assetFiles(dir);
  const named = new Set();
  const current = readJson(path.join(dir, 'slots.json'));
  // A signed input remains available in the source project. Count its display copy
  // for the slot and still include the source if a different consumer names it.
  const prepared = new Map();
  for (const slot of Array.isArray(current?.slots) ? current.slots : []) {
    const match = typeof slot?.url === 'string' && /^\/games-live\/[^/]+\/assets\/([^/]+)$/.exec(slot.url);
    if (match && typeof slot.file === 'string' && !slot.cutout && displayTextureMatches(dir, match[1], slot.file))
      prepared.set(slot.id, slot.file);
  }
  const sources = new Set();
  const slotDocs = new Set([path.join(dir, 'wing.game.json'), path.join(dir, 'slots.json')]);
  for (const doc of [readJson(path.join(dir, 'wing.game.json')), current]) {
    for (const slot of Array.isArray(doc?.slots) ? doc.slots : []) {
      const original = slot && typeof slot.file === 'string' && prepared.get(slot.id) === slot.file;
      if (original) sources.add(slot.file.replace(/^(?:\.\/)?assets\//, ''));
      for (const value of [original ? null : slot?.file, slot?.url]) {
        const at = typeof value === 'string' ? value.split(/[?#]/)[0].split('/assets/') : [];
        if (at.length > 1) named.add(at.at(-1));
        else if (typeof value === 'string' && value.startsWith('assets/')) named.add(value.slice(7));
      }
    }
  }
  // What the game's code and data say, outside its tests and documents.
  const text = textFiles(dir)
    .filter(file => !/[\\/]tests?[\\/]|\.md$/i.test(file))
    .map(file => [file, fs.readFileSync(file, 'utf8')]);
  const said = text.map(([, s]) => s).join('\n');
  const outsideSlots = sources.size
    ? text
        .filter(([file]) => !slotDocs.has(file))
        .map(([, s]) => s)
        .join('\n')
    : '';
  return new Set(
    files.filter(file => {
      if (projectOnly(file)) return false;
      if (named.has(file)) return true;
      const base = path.basename(file);
      const used = sources.has(file) ? outsideSlots : said;
      const stem = base.replace(/\.[^.]+$/, '');
      return (
        used.includes(base) || new RegExp(`['"\`/]${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`.]`).test(used)
      );
    })
  );
}

/** Whether every pixel of an RGBA image is opaque. */
function opaque(rgba) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false;
  return true;
}

/** Whether the PNG `bytes` is opaque everywhere; null when it cannot be read. */
function opaquePng(bytes) {
  try {
    return opaque(decodePngToRgba(bytes).rgba);
  } catch {
    return null;
  }
}

/** Code without its `//` and block comments, near enough to read the strings it holds. */
function uncommented(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/[^\n]*/g, '$1');
}

/**
 * What a player downloads of the game in `dir`'s pictures, on a stage `width` × `height`: `{ pictures, bytes,
 * findings, advice }`, where `pictures` are the shipped pictures with their size, and each finding or advice a line in
 * English naming what is heavy and what to do.
 */
export function artWeight(dir, { width = 960, height = 540 } = {}) {
  const shipped = shippedAssets(dir);
  const longest = Math.max(Math.max(width, height) * PICTURE_MAX_SCALE, PICTURE_ALWAYS_FITS);
  const pictures = [];
  for (const name of [...shipped].filter(file => PICTURE.test(file)).sort()) {
    const bytes = fs.readFileSync(path.join(dir, 'assets', name));
    const size = pictureSize(bytes) || { format: path.extname(name).slice(1), width: 0, height: 0 };
    pictures.push({ name, bytes: bytes.length, ...size, opaque: size.format === 'png' ? opaquePng(bytes) : null });
  }
  const total = pictures.reduce((sum, picture) => sum + picture.bytes, 0);
  const kb = bytes => `${Math.round(bytes / 1024)} KB`;
  const some = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const findings = [];
  const advice = [];
  // The icons, and the pictures the store page names, stay PNGs.
  const store = releasePictures(dir);
  const heavyPng = pictures.filter(
    p =>
      p.format === 'png' &&
      p.opaque &&
      p.bytes > OPAQUE_PNG_MAX_BYTES &&
      !ICONS.has(path.basename(p.name)) &&
      !store.has(path.basename(p.name))
  );
  if (heavyPng.length) {
    findings.push(
      `${some(heavyPng.length, 'opaque picture')} over ${kb(OPAQUE_PNG_MAX_BYTES)} ${heavyPng.length === 1 ? 'is a PNG' : 'are PNGs'} (${heavyPng
        .slice(0, 4)
        .map(p => `${p.name} ${kb(p.bytes)}`)
        .join(', ')}): store them as JPEGs`
    );
  }
  if (heavyPng.some(p => displayTextureName(p.name)))
    advice.push(
      'For a generated wing-display texture, optimise a separate source copy and assign it to the slot. Keep the original with its credentials and leave the generated file intact.'
    );
  const large = pictures.filter(p => Math.max(p.width, p.height) > longest);
  if (large.length) {
    findings.push(
      `${some(large.length, 'picture')} ${large.length === 1 ? 'is' : 'are'} over ${longest} pixels on the long side, more than ${PICTURE_MAX_SCALE}× the stage's ${Math.max(width, height)} (${large
        .slice(0, 4)
        .map(p => `${p.name} ${p.width}×${p.height}`)
        .join(', ')}): draw them at most ${longest} pixels on their long side`
    );
  }
  const heavy = pictures.filter(p => p.bytes > PICTURE_MAX_BYTES);
  if (heavy.length) {
    advice.push(
      `${some(heavy.length, 'picture')} ${heavy.length === 1 ? 'is' : 'are'} over ${kb(PICTURE_MAX_BYTES)} (${heavy
        .slice(0, 4)
        .map(p => `${p.name} ${kb(p.bytes)}`)
        .join(', ')}): draw them smaller, and keep transparency only where a picture needs it`
    );
  }
  if (total > SHIPPED_PICTURES_MAX_BYTES) {
    findings.push(`the pictures a player downloads come to ${kb(total)}, over ${kb(SHIPPED_PICTURES_MAX_BYTES)}`);
  } else if (total > SHIPPED_PICTURES_ADVISED_BYTES) {
    advice.push(`the pictures a player downloads come to ${kb(total)}, over ${kb(SHIPPED_PICTURES_ADVISED_BYTES)}`);
  }
  // The code without its comments: a comment that names the style picture, as the model kit's does, loads nothing.
  const code = textFiles(path.join(dir, 'src'))
    .map(file => uncommented(fs.readFileSync(file, 'utf8')))
    .join('\n');
  if (/assets\/style\.(?:png|jpe?g|webp|svg)|['"`]style\.(?:png|jpe?g|webp|svg)['"`]/.test(code)) {
    findings.push(
      'the game loads assets/style.*, the picture its art is drawn from: it belongs to the project, and no player gets it'
    );
  }
  return { pictures, bytes: total, findings, advice };
}

// ---- Writing a picture again ---------------------------------------------------------------------------------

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
        const predicted =
          filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c);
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

/** `original`, an 8-bit RGB or RGBA PNG, encoded again without loss; null for another kind of PNG. */
export function recompressedPng(original) {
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

/** Every mention of `stem.png` as a whole file name, not as the end of a longer one. */
function mentionOf(stem) {
  return new RegExp(`(?<![\\w.-])${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.png(?![\\w])`, 'g');
}

/**
 * `value`, a JSON value, with every mention of the pictures `slimPictures` made JPEGs of (`stems`) naming the JPEG, as
 * it renames them in the game's text files. Wing holds some of a game's files while it slims them, as the slots an
 * edit brings back before it writes `slots.json`; what it holds follows the pictures with this.
 */
export function namingJpegs(value, stems) {
  if (!stems?.length) return value;
  let text = JSON.stringify(value);
  for (const stem of stems) text = text.replace(mentionOf(stem), `${stem}.jpg`);
  return JSON.parse(text);
}

/** The PNG file names `release.json` names: the store takes PNGs. */
function releasePictures(dir) {
  try {
    const text = fs.readFileSync(path.join(dir, 'release.json'), 'utf8');
    return new Set([...text.matchAll(/([\w.-]+\.png)/g)].map(match => match[1]));
  } catch {
    return new Set();
  }
}

/**
 * Makes the pictures of `assets/` in `dir` smaller, as this module's header says. `toJpeg(bytes, quality)` draws a
 * PNG again as a JPEG of the same size (Wing draws it in a headless browser). Resolves with `{ jpegs, recompressed,
 * before, after, restore }`: the stems of the pictures now JPEGs, how many PNGs were written again, the bytes of the
 * pictures changed before and after, and `restore()`, which puts every file it changed back as it was. With `lossless`
 * false the other PNGs are left as they are: a game may check a picture's bytes, as A Stitch of Light checks its
 * puppets' against the signatures their rigs were cut for, and a picture written again with the same pixels broke them.
 */
export async function slimPictures(dir, toJpeg, { lossless = true } = {}) {
  const assets = path.join(dir, 'assets');
  const saved = new Map();
  const created = [];
  const keep = file => {
    if (!saved.has(file)) saved.set(file, fs.readFileSync(file));
  };
  const restore = () => {
    for (const file of created) fs.rmSync(file, { force: true });
    for (const [file, bytes] of saved) fs.writeFileSync(file, bytes);
  };
  let before = 0;
  let after = 0;
  const jpegs = [];
  if (!fs.existsSync(assets)) return { jpegs, recompressed: 0, before, after, restore };
  try {
    // Keep reference copies recognisable to the export and version checks.
    const guard = referenceGuard(dir);
    const kept = new Set([...ICONS, ...releasePictures(dir)]);
    for (const name of fs
      .readdirSync(assets)
      .filter(file => /\.png$/i.test(file))
      .sort()) {
      const file = path.join(assets, name);
      const stem = name.slice(0, -4);
      const bytes = fs.readFileSync(file);
      if (
        bytes.length <= OPAQUE_PNG_MAX_BYTES ||
        guard.matches(bytes) ||
        kept.has(name) ||
        projectOnly(name) ||
        displayTextureName(name) ||
        hasPngManifest(bytes)
      )
        continue;
      if (fs.existsSync(path.join(assets, `${stem}.jpg`)) || !opaquePng(bytes)) continue;
      const jpeg = await toJpeg(bytes, JPEG_QUALITY);
      if (!jpeg?.length || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg.length >= bytes.length) continue;
      keep(file);
      const target = path.join(assets, `${stem}.jpg`);
      fs.writeFileSync(target, jpeg);
      created.push(target);
      fs.rmSync(file);
      jpegs.push(stem);
      before += bytes.length;
      after += jpeg.length;
    }
    if (jpegs.length) {
      for (const file of textFiles(dir)) {
        const text = fs.readFileSync(file, 'utf8');
        let changed = text;
        for (const stem of jpegs) changed = changed.replace(mentionOf(stem), `${stem}.jpg`);
        if (changed === text) continue;
        keep(file);
        fs.writeFileSync(file, changed);
      }
    }
    let recompressed = 0;
    for (const name of lossless ? fs.readdirSync(assets).filter(file => /\.png$/i.test(file)) : []) {
      if (projectOnly(name)) continue;
      const file = path.join(assets, name);
      const bytes = fs.readFileSync(file);
      if (guard.matches(bytes) || displayTextureName(name) || hasPngManifest(bytes)) continue;
      let png = null;
      try {
        png = recompressedPng(bytes);
      } catch {
        png = null;
      }
      if (!png || png.length >= bytes.length) continue;
      keep(file);
      fs.writeFileSync(file, png);
      before += bytes.length;
      after += png.length;
      recompressed++;
    }
    return { jpegs, recompressed, before, after, restore };
  } catch (error) {
    restore();
    throw error;
  }
}

/**
 * `slimPictures` with Edge or Chrome as installed drawing the JPEGs (`browserPath`, the browser of Wing's playtests),
 * started only when a picture is to become one. Resolves with what `slimPictures` does, or null without a browser.
 */
export async function slimPicturesInBrowser(dir, { browserPath = findBrowser(), lossless = true } = {}) {
  if (!browserPath) return null;
  let browser = null;
  let page = null;
  const toJpeg = async (bytes, quality) => {
    if (!page) {
      const { chromium } = await import('playwright-core');
      browser = await chromium.launch({ executablePath: browserPath, headless: true });
      page = await browser.newPage();
    }
    return Buffer.from(
      await page.evaluate(
        async ({ data, quality }) => {
          const image = new Image();
          image.src = data;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          canvas.getContext('2d').drawImage(image, 0, 0);
          return canvas.toDataURL('image/jpeg', quality).split(',')[1];
        },
        { data: `data:image/png;base64,${bytes.toString('base64')}`, quality }
      ),
      'base64'
    );
  };
  try {
    return await slimPictures(dir, toJpeg, { lossless });
  } finally {
    await browser?.close();
  }
}
