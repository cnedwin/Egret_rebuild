// SPDX-License-Identifier: Apache-2.0
// A PNG with embedded credentials remains the source of record. The strict texture loader
// gets a separate display copy. A derivative cannot inherit the original's credentials.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';

const signature = Buffer.from('89504e470d0a1a0a', 'hex');
const maxBytes = 16 * 1024 * 1024;
export function hasPngManifest(bytes) {
  if (!bytes.subarray(0, 8).equals(signature) || !bytes.includes('caBX')) return false;
  for (let i = 8; i + 12 <= bytes.length; i += 12 + bytes.readUInt32BE(i)) {
    if (bytes.toString('latin1', i + 4, i + 8) === 'caBX') return true;
  }
  return false;
}

// Restrict the conversion to a single pre-image manifest on RGB/RGBA8.
// Do not decode, resample, reinterpret color, remove unknown fields or repair bad CRCs.
// The texture provider still owns its full structural, color and decoding checks.
// Direct loads must satisfy the game's original limits before removing any bytes.
export function gameTextureBytes(bytes) {
  if (bytes.length > 8 * 1024 * 1024) return bytes;
  return displayBytes(bytes, 1024) ?? bytes;
}
function displayBytes(bytes, chunkLimit = 4096) {
  if (
    !hasPngManifest(bytes) ||
    bytes.length < 57 ||
    bytes[24] !== 8 ||
    ![2, 6].includes(bytes[25]) ||
    bytes[26] ||
    bytes[27] ||
    bytes[28]
  )
    return null;
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  // What the engine takes: `IMAGE_LIMITS_2D`.
  if (!width || !height || width > 4096 || height > 4096) return null;
  let start = 0,
    end = 0,
    data = 0,
    count = 0;
  for (let i = 8; i + 12 <= bytes.length; ) {
    const size = bytes.readUInt32BE(i);
    const next = i + 12 + size;
    if (
      ++count > chunkLimit ||
      next > bytes.length ||
      crc32(bytes.subarray(i + 4, next - 4)) !== bytes.readUInt32BE(next - 4)
    )
      return null;
    const type = bytes.toString('latin1', i + 4, i + 8);
    if (i === 8) {
      if (type !== 'IHDR' || size !== 13) return null;
    } else if (type === 'caBX') {
      if (start || data || !size) return null;
      start = i;
      end = next;
    } else if (type === 'IDAT') {
      if (!start) return null;
      data += size;
    } else if (type === 'IEND') {
      return start && data && next === bytes.length && size === 0
        ? Buffer.concat([bytes.subarray(0, start), bytes.subarray(end)])
        : null;
    } else if (data || !['gAMA', 'sRGB', 'cHRM'].includes(type)) return null;
    i = next;
  }
  return null;
}

export function displayTextureName(name) {
  return /^wing-display-[a-f0-9]{64}\.png$/.test(name);
}

export function displayTextureMatches(dir, name, source) {
  if (!displayTextureName(name) || typeof source !== 'string' || !source) return false;
  const pathName = source.replaceAll('\\', '/').replace(/^\.\//, '');
  const root = path.resolve(dir, 'assets');
  const original = path.resolve(root, pathName.replace(/^assets\//, ''));
  const display = path.join(root, name);
  return display !== original && studioTexture(dir, original, null, true) === display;
}

/** Returns the original path, or a content-addressed path confined to the same project's ordinary assets. */
export function studioTexture(dir, file, cutout, existingOnly = false) {
  const root = path.resolve(dir, 'assets');
  const relative = path.relative(root, file);
  if (path.isAbsolute(relative) || relative.split(path.sep).includes('..')) return file;
  try {
    let parent = root;
    for (const part of ['', ...relative.split(path.sep).slice(0, -1)]) {
      parent = path.join(parent, part);
      if (!fs.lstatSync(parent).isDirectory()) return file;
    }
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > maxBytes) return file;
    const original = fs.readFileSync(file);
    const display = displayBytes(original);
    if (!display) return file;
    const bytes = cutout ? cutout(display) : display;
    const name = 'wing-display-' + createHash('sha256').update(bytes).digest('hex') + '.png';
    const output = path.join(root, name);
    const existing = fs.lstatSync(output, { throwIfNoEntry: false });
    if (existing) {
      if (!existing.isFile() || existing.size !== bytes.length || !fs.readFileSync(output).equals(bytes)) return file;
    } else {
      if (existingOnly) return file;
      fs.writeFileSync(output, bytes, { flag: 'wx' });
    }
    return output;
  } catch {
    // A failure to prepare a texture must not make the source unreadable or overwrite another file.
    return file;
  }
}
