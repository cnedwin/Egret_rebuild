// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures an agent is shown, made small. Codex keeps every picture a session is shown in the session's log: a
 * playtest's seven screenshots after every playtest, and the game's style picture (often a few megabytes of PNG) with
 * every request. The logs of December 2026's builds grew to between 130 and 577 MB, and Codex crashed with its stack
 * overflowed. An agent is now shown a JPEG of each PNG, at most 960 pixels on its longer side, at quality 80, and a JPEG
 * or a WebP as it is; the creator keeps the pictures as they were taken.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { decodePngToRgba } from './atlas-baker.mjs';
import { encodeRgbaToJpeg } from './jpeg-encoder.mjs';

/** The longest side of a picture an agent is shown, and the quality of its JPEG. */
export const AGENT_PICTURE_SIDE = 960;
export const AGENT_PICTURE_QUALITY = 80;

/** A PNG this small and no larger than `AGENT_PICTURE_SIDE` is shown as it is: making it a JPEG saves nothing. */
export const AGENT_PICTURE_KEEP_BYTES = 64 * 1024;

/** Where the copies are kept, inside the studio folder Wing removes once the game is made. */
const AGENT_PICTURES = path.join('.wing', 'studio', 'agent-pictures');

/** A PNG's width and height, read from its header; null when it is not a PNG. */
function pngSize(file) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(24);
      fs.readSync(fd, head, 0, 24, 0);
      if (head.readUInt32BE(0) !== 0x89504e47 || head.toString('ascii', 12, 16) !== 'IHDR') return null;
      return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * RGBA pixels made at most `maxSide` on their longer side, each pixel the average of those under it, alpha weighted;
 * the same pixels when they already fit.
 */
export function fitRgba({ width, height, rgba }, maxSide = AGENT_PICTURE_SIDE) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  if (scale >= 1) return { width, height, rgba };
  const outWidth = Math.max(1, Math.round(width * scale));
  const outHeight = Math.max(1, Math.round(height * scale));
  const out = Buffer.alloc(outWidth * outHeight * 4);
  const sx = width / outWidth;
  const sy = height / outHeight;
  for (let y = 0; y < outHeight; y++) {
    const top = Math.floor(y * sy);
    const bottom = Math.max(top + 1, Math.min(height, Math.floor((y + 1) * sy)));
    for (let x = 0; x < outWidth; x++) {
      const left = Math.floor(x * sx);
      const right = Math.max(left + 1, Math.min(width, Math.floor((x + 1) * sx)));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let v = top; v < bottom; v++) {
        for (let u = left; u < right; u++) {
          const at = (v * width + u) * 4;
          const alpha = rgba[at + 3];
          r += rgba[at] * alpha;
          g += rgba[at + 1] * alpha;
          b += rgba[at + 2] * alpha;
          a += alpha;
          count++;
        }
      }
      const at = (y * outWidth + x) * 4;
      if (a) {
        out[at] = Math.round(r / a);
        out[at + 1] = Math.round(g / a);
        out[at + 2] = Math.round(b / a);
      }
      out[at + 3] = Math.round(a / count);
    }
  }
  return { width: outWidth, height: outHeight, rgba: out };
}

/** Where the copy of `file` lies: beside the studio, by its place in the game's folder, or by a digest of its path. */
function copyOf(file, dir) {
  const relative = path.relative(dir, file);
  const inside = relative && !relative.startsWith('..') && !path.isAbsolute(relative);
  const studio = path.join('.wing', 'studio') + path.sep;
  const place = inside
    ? relative.startsWith(studio)
      ? relative.slice(studio.length)
      : relative
    : path.join(
        'outside',
        `${crypto.createHash('sha256').update(path.resolve(file)).digest('hex').slice(0, 10)}-${path.basename(file)}`
      );
  return path.join(dir, AGENT_PICTURES, place.replace(/\.png$/i, '.jpg'));
}

/**
 * The picture an agent is shown for `file`, a picture of the game in `dir` or of the creator's: a PNG larger than
 * `AGENT_PICTURE_KEEP_BYTES` or than `maxSide` on a side becomes a JPEG at most `maxSide` on its longer side, made once
 * and kept under the studio folder; any other picture, or one that cannot be read, is shown as it is.
 */
export function pictureForAgent(
  file,
  dir,
  { maxSide = AGENT_PICTURE_SIDE, quality = AGENT_PICTURE_QUALITY, refresh = false } = {}
) {
  if (typeof file !== 'string' || !/\.png$/i.test(file)) return file;
  const size = pngSize(file);
  if (!size) return file;
  let source;
  try {
    source = fs.statSync(file);
  } catch {
    return file;
  }
  if (source.size <= AGENT_PICTURE_KEEP_BYTES && size.width <= maxSide && size.height <= maxSide) return file;
  const out = copyOf(file, dir);
  try {
    // A timestamp cannot certify that a compressed review copy still depicts a verified source.
    if (!refresh && fs.statSync(out).mtimeMs >= source.mtimeMs) return out;
  } catch {}
  try {
    const fitted = fitRgba(decodePngToRgba(fs.readFileSync(file)), maxSide);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, encodeRgbaToJpeg(fitted.width, fitted.height, fitted.rgba, quality));
    return out;
  } catch {
    return file;
  }
}
