// SPDX-License-Identifier: Apache-2.0
// A game's icon in the forms the three systems take: the PNG a scene carries,
// which the host shows on its window; the ICO whose pictures the host writes
// into a Windows executable; and the ICNS of a macOS bundle. Every size is
// made from the one picture: each pixel of a smaller size is the mean of the
// source pixels it covers, weighted by the area it covers and with alpha
// premultiplied, and a size larger than the picture is filtered bilinearly.
import {pngBytes, readPng} from './png.mjs';

/** The edges a game's icon may have, in pixels: it is square. */
export const ICON_EDGES = Object.freeze({min: 64, max: 4096});
/** The file a prepared scene keeps its icon in, at most SCENE_ICON_EDGE pixels wide. */
export const SCENE_ICON = 'desktop-icon.png';
export const SCENE_ICON_EDGE = 1024;
/** The sizes of an ICO file: the title bar, taskbar and Explorer sizes at the display scales Windows has. */
export const ICO_SIZES = Object.freeze([16, 20, 24, 32, 40, 48, 64, 256]);
/**
 * The entries of an ICNS file, as iconutil writes them: their type and edge
 * in pixels. The 16 and 32 pixel pictures are ARGB channels compressed by
 * runs, which macOS reads where it reads a PNG of those types as noise; the
 * others are PNG files.
 */
export const ICNS_ENTRIES = Object.freeze([['ic04', 16], ['ic05', 32], ['ic11', 32], ['ic12', 64], ['ic07', 128],
  ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]]);
const ARGB_ENTRIES = new Set(['ic04', 'ic05']);

/** A game's icon read from PNG bytes: square, of ICON_EDGES. `name` names it in a refusal. */
export function readIcon(bytes, name = 'The icon') {
  let image;
  try {
    image = readPng(bytes, {maxEdge: ICON_EDGES.max});
  } catch (error) {
    throw Error(`${name} must be a PNG picture: ${error.message}`);
  }
  if (image.width !== image.height) throw Error(`${name} must be square, not ${image.width} × ${image.height} pixels`);
  if (image.width < ICON_EDGES.min)
    throw Error(`${name} must be at least ${ICON_EDGES.min} pixels wide, not ${image.width}`);
  return image;
}

/** For each pixel of `to`, the pixels of `from` it takes and their weights, which add up to one. */
function weights(from, to) {
  const scale = from / to;
  return Array.from({length: to}, (_, index) => {
    if (to < from) {
      const start = index * scale, end = (index + 1) * scale, taken = [];
      for (let pixel = Math.floor(start); pixel < end && pixel < from; pixel++) {
        const part = Math.min(end, pixel + 1) - Math.max(start, pixel);
        if (part > 0) taken.push([pixel, part / scale]);
      }
      return taken;
    }
    const centre = Math.min(Math.max((index + 0.5) * scale - 0.5, 0), from - 1), pixel = Math.floor(centre);
    const t = centre - pixel;
    return t > 0 ? [[pixel, 1 - t], [pixel + 1, t]] : [[pixel, 1]];
  });
}

/** The square picture `image` at `edge` pixels wide. */
export function resizeIcon(image, edge) {
  const from = image.width;
  if (edge === from) return {width: edge, height: edge, pixels: Buffer.from(image.pixels)};
  const source = new Float32Array(from * from * 4);
  for (let at = 0; at < source.length; at += 4) {
    const alpha = image.pixels[at + 3] / 255;
    source[at] = image.pixels[at] * alpha;
    source[at + 1] = image.pixels[at + 1] * alpha;
    source[at + 2] = image.pixels[at + 2] * alpha;
    source[at + 3] = alpha;
  }
  const spans = weights(from, edge);
  // Across, then down.
  const across = new Float32Array(from * edge * 4);
  for (let y = 0; y < from; y++)
    for (let x = 0; x < edge; x++)
      for (const [pixel, weight] of spans[x])
        for (let c = 0; c < 4; c++) across[(y * edge + x) * 4 + c] += source[(y * from + pixel) * 4 + c] * weight;
  const pixels = Buffer.alloc(edge * edge * 4);
  const sum = new Float32Array(4);
  for (let y = 0; y < edge; y++)
    for (let x = 0; x < edge; x++) {
      sum.fill(0);
      for (const [pixel, weight] of spans[y])
        for (let c = 0; c < 4; c++) sum[c] += across[(pixel * edge + x) * 4 + c] * weight;
      const at = (y * edge + x) * 4, alpha = sum[3];
      pixels[at + 3] = Math.min(255, Math.max(0, Math.round(alpha * 255)));
      if (alpha > 0) for (let c = 0; c < 3; c++) pixels[at + c] = Math.min(255, Math.max(0, Math.round(sum[c] / alpha)));
    }
  return {width: edge, height: edge, pixels};
}

/** The PNG a scene keeps: the icon as 8-bit RGBA, at most SCENE_ICON_EDGE pixels wide. */
export function sceneIconBytes(image) {
  const edge = Math.min(image.width, SCENE_ICON_EDGE);
  return pngBytes(edge, edge, resizeIcon(image, edge).pixels);
}

/**
 * One picture of an ICO file as a 32-bit bitmap: the header, the BGRA rows
 * from the bottom up, and the mask that marks fully transparent pixels.
 */
function bitmapPicture({width, height, pixels}) {
  const maskStride = Math.ceil(width / 32) * 4, colour = width * height * 4;
  const out = Buffer.alloc(40 + colour + maskStride * height);
  out.writeUInt32LE(40, 0);
  out.writeInt32LE(width, 4);
  out.writeInt32LE(height * 2, 8);
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  out.writeUInt32LE(colour + maskStride * height, 20);
  for (let y = 0; y < height; y++) {
    const row = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const from = (row * width + x) * 4, to = 40 + (y * width + x) * 4;
      out[to] = pixels[from + 2];
      out[to + 1] = pixels[from + 1];
      out[to + 2] = pixels[from];
      out[to + 3] = pixels[from + 3];
      if (pixels[from + 3] === 0) out[40 + colour + y * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return out;
}

/** The ICO file of the icon: ICO_SIZES, as bitmaps below 256 pixels and as a PNG at 256. */
export function icoFile(image) {
  const pictures = ICO_SIZES.map(edge => {
    const picture = resizeIcon(image, edge);
    return {edge, data: edge >= 256 ? pngBytes(edge, edge, picture.pixels) : bitmapPicture(picture)};
  });
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let offset = head.length;
  pictures.forEach(({edge, data}, index) => {
    const at = 6 + 16 * index;
    head[at] = head[at + 1] = edge >= 256 ? 0 : edge;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pictures.map(picture => picture.data)]);
}

/**
 * One channel compressed as ICNS files compress them: a byte below 128 is
 * followed by that many bytes plus one, copied; a byte of 128 or more by one
 * byte repeated that many times less 125.
 */
export function icnsRuns(channel) {
  const out = [];
  for (let at = 0; at < channel.length;) {
    let run = 1;
    while (at + run < channel.length && run < 130 && channel[at + run] === channel[at]) run++;
    if (run >= 3) {
      out.push(0x80 + run - 3, channel[at]);
      at += run;
      continue;
    }
    const start = at;
    do at++;
    while (at < channel.length && at - start < 128 &&
      !(channel[at] === channel[at + 1] && channel[at] === channel[at + 2] && at + 2 < channel.length));
    out.push(at - start - 1, ...channel.subarray(start, at));
  }
  return Buffer.from(out);
}

/** A picture as the data of an ARGB entry: the four channels, each compressed. */
function argbEntry({pixels}) {
  const channels = [3, 0, 1, 2].map(offset => {
    const channel = Buffer.alloc(pixels.length / 4);
    for (let index = 0; index < channel.length; index++) channel[index] = pixels[index * 4 + offset];
    return icnsRuns(channel);
  });
  return Buffer.concat([Buffer.from('ARGB', 'latin1'), ...channels]);
}

/**
 * The ICNS file of the icon: the ICNS_ENTRIES no larger than the picture, or
 * than 256 pixels for a smaller one.
 */
export function icnsFile(image) {
  const largest = Math.max(image.width, 256), made = new Map(), parts = [];
  for (const [type, edge] of ICNS_ENTRIES) {
    if (edge > largest) continue;
    const argb = ARGB_ENTRIES.has(type), key = `${edge}${argb ? 'argb' : 'png'}`;
    if (!made.has(key)) {
      const picture = resizeIcon(image, edge);
      made.set(key, argb ? argbEntry(picture) : pngBytes(edge, edge, picture.pixels));
    }
    const data = made.get(key), head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32BE(data.length + 8, 4);
    parts.push(head, data);
  }
  const body = Buffer.concat(parts), head = Buffer.alloc(8);
  head.write('icns', 0, 'latin1');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

/** The entries of an ICNS file: their types and data. */
export function icnsEntries(bytes) {
  if (bytes.length < 8 || bytes.toString('latin1', 0, 4) !== 'icns' || bytes.readUInt32BE(4) !== bytes.length)
    throw Error('Not an ICNS file');
  const entries = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at + 4);
    if (length < 8 || at + length > bytes.length) throw Error('An ICNS entry lies outside the file');
    entries.push({type: bytes.toString('latin1', at, at + 4), data: bytes.subarray(at + 8, at + length)});
    at += length;
  }
  return entries;
}
