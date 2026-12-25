// SPDX-License-Identifier: Apache-2.0
/** Reads the resource lists of a classic project: what each name stands for, and the parts inside of its sheets. */
import fs from 'node:fs';
import path from 'node:path';
import { external, filesUnder, isFile, isFolder, withoutQuery } from '../classic-project.mjs';
import { isPacked } from './bones/dbbin.mjs';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

/** The files below a folder as paths in it, with slashes on every system. */
export const keysUnder = folder =>
  filesUnder(folder).map(file => path.relative(folder, file).split(path.sep).join('/'));

/** What a picture file is by its first bytes, for some games call a JPEG `.png`; nothing for other files. */
export function pictureKind(bytes) {
  if (bytes.length < 32) return undefined;
  if (bytes.readUInt32BE(0) === 0x89504e47) return '.png';
  if (bytes.readUInt16BE(0) === 0xffd8) return '.jpg';
  const mark = bytes.toString('latin1', 0, 12);
  return /^RIFF.{4}WEBP$/s.test(mark) ? '.webp' : /^GIF8/.test(mark) ? '.gif' : undefined;
}

/** Width and height of a picture file, from its first bytes. */
export function pictureSize(file) {
  return pictureSizeOf(fs.readFileSync(file));
}

/** Also used on the exact bytes selected by convert and inspect. */
export function pictureSizeOf(bytes) {
  const kind = pictureKind(bytes);
  if (kind === '.png') return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (kind === '.gif') return [bytes.readUInt16LE(6), bytes.readUInt16LE(8)];
  if (kind === '.webp') {
    const form = bytes.toString('latin1', 12, 16);
    if (form === 'VP8X') return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
    if (form === 'VP8L') return [1 + (bytes.readUInt32LE(21) & 0x3fff), 1 + ((bytes.readUInt32LE(21) >> 14) & 0x3fff)];
    return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  }
  if (kind === '.jpg')
    for (let at = 2; at + 9 < bytes.length; ) {
      if (bytes[at] !== 0xff) at++;
      else if (bytes[at + 1] >= 0xc0 && bytes[at + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(bytes[at + 1]))
        return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
      else at += 2 + bytes.readUInt16BE(at + 2);
    }
  return null;
}

/** The first bytes of a file, which tell some kinds from others. */
function headOf(file) {
  const bytes = Buffer.alloc(16),
    handle = fs.openSync(file, 'r');
  try {
    return bytes.subarray(0, fs.readSync(handle, bytes));
  } finally {
    fs.closeSync(handle);
  }
}

/** What a JSON resource is, from what stands in it. */
export function jsonKind(value) {
  if (!value || typeof value !== 'object') return 'data';
  if (Array.isArray(value.armature)) return 'bones';
  if (Array.isArray(value.SubTexture)) return 'bones-atlas';
  if (value.mc && value.res) return 'frames';
  if (value.frames && value.file) return 'sheet';
  if (value.file && value.chars) return 'font';
  if (['maxParticles', 'emissionRate', 'lifespan'].filter(name => name in value).length >= 2) return 'particle';
  return 'data';
}

/**
 * The folder that the addresses of a list begin at. A game says it where it loads the list, often as a folder above; it
 * is the one where the files are.
 */
function baseOf(file, root, resources) {
  const asked = resources
    .map(one => one.url)
    .filter(url => typeof url === 'string' && !external(url))
    .slice(0, 200);
  let best = path.dirname(file),
    most = -1;
  for (let folder = best; ; folder = path.dirname(folder)) {
    const found = asked.filter(url => isFile(path.join(folder, withoutQuery(url)))).length;
    if (found > most) (best = folder), (most = found);
    if (folder === root || found === asked.length) return best;
  }
}

export function readResources(owner) {
  const items = new Map(),
    problems = [],
    lists = [];
  const root = path.join(owner, 'resource');
  if (!isFolder(root)) return { items, lists, problems };
  for (const key of keysUnder(root)
    .filter(one => /\.res\.json$/.test(one))
    .sort()) {
    const file = path.join(root, key);
    let list;
    try {
      list = readJson(file) ?? {};
    } catch (error) {
      problems.push(`resource/${key}: ${error.message}`);
      continue;
    }
    // The old engine takes an entry without a url, and only fails when the game asks for it.
    const isRead = one => typeof one?.name === 'string' && typeof (one.url ?? '') === 'string',
      entries = (list.resources ?? []).filter(isRead);
    for (const one of list.resources ?? [])
      if (!isRead(one) || !one.url)
        problems.push(`resource/${key}: an entry lacks its name or url: ${JSON.stringify(one)}`);
    const base = baseOf(file, root, entries);
    lists.push({
      file: `resource/${key}`,
      base: path.relative(owner, base).split(path.sep).join('/'),
      groups: (list.groups ?? []).map(({ name, keys }) => ({ name, keys: String(keys).split(',').filter(Boolean) }))
    });
    for (const { name, type, url, soundType, scale9grid } of entries) {
      const one = {
        name,
        type,
        url,
        list: `resource/${key}`,
        ...(soundType && { soundType }),
        ...(scale9grid && { grid: scale9grid })
      };
      if (external(url)) one.outside = true;
      else {
        const at = path.join(base, withoutQuery(url ?? ''));
        one.file = path.relative(owner, at).split(path.sep).join('/');
        if (!isFile(at)) one.missing = true;
        else if (/\.(?:png|jpe?g|webp|gif)$/i.test(at)) one.size = pictureSize(at);
        else if (/\.json$/i.test(at))
          try {
            const value = readJson(at),
              kind = jsonKind(value);
            one.holds = kind;
            const parts = kind === 'sheet' || kind === 'frames' ? Object.keys(value.frames ?? value.res) : [];
            if (parts.length) one.parts = parts;
            if (value.file) one.picture = path.posix.join(path.posix.dirname(one.file), withoutQuery(value.file));
          } catch (error) {
            problems.push(`${one.file}: ${error.message}`);
          }
        else if (/\.fnt$/i.test(at)) one.holds = 'font';
        else if (isPacked(headOf(at))) one.holds = 'bones';
      }
      items.set(name, one);
    }
  }
  // A part of a sheet is asked for by its own name or as `sheet.part`.
  const parts = new Map();
  for (const one of items.values())
    if (one.holds === 'sheet')
      for (const part of one.parts ?? []) parts.set(part, one.name), parts.set(`${one.name}.${part}`, one.name);
  return { items, parts, lists, problems };
}
