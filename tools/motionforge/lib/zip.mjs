// SPDX-License-Identifier: Apache-2.0
/**
 * ZIP reading and writing for MotionForge.
 *
 * Written from the PKWARE "APPNOTE.TXT - .ZIP File Format Specification" and using only `node:zlib`. The reader
 * handles the archives MotionForge meets (.docx briefs, OpenRaster files, exported Skill and plugin archives): a
 * single disk, store or deflate, no encryption and no ZIP64. The writer produces deterministic archives.
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { crc32 } from './png.mjs';

/** Default bound on the number of central-directory entries `readZip` accepts. */
export const ZIP_DEFAULT_MAX_ENTRIES = 10000;

/** Default bound on the total declared uncompressed size `readZip` accepts: 256 MiB. */
export const ZIP_DEFAULT_MAX_TOTAL_BYTES = 256 * 1024 * 1024;

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const ZIP64_END_LOCATOR = 0x07064b50;

const FLAG_ENCRYPTED = 0x0001;
const FLAG_DATA_DESCRIPTOR = 0x0008;
const FLAG_STRONG_ENCRYPTION = 0x0040;
const FLAG_UTF8 = 0x0800;
const FLAG_MASKED_HEADERS = 0x2000;
const ENCRYPTION_FLAGS = FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION | FLAG_MASKED_HEADERS;

const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;

/** Version 2.0 of the specification, made on MS-DOS (FAT attributes), as `version made by`. */
const VERSION_MADE_BY = 20;
const MSDOS_DIRECTORY_ATTRIBUTE = 0x10;

/** IBM code page 437, bytes 0x80 to 0xFF: the name encoding the specification names when bit 11 is clear. */
const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅ' +
  'ÉæÆôöòûùÿÖÜ¢£¥₧ƒ' +
  'áíóúñÑªº¿⌐¬½¼¡«»' +
  '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' +
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧' +
  '╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'αßΓπΣσµτΦΘΩδ∞φε∩' +
  '≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const utf8Encoder = new TextEncoder();

/**
 * @typedef {object} ReadZipOptions
 * @property {number} [maxEntries] largest accepted entry count, default {@link ZIP_DEFAULT_MAX_ENTRIES}
 * @property {number} [maxTotalBytes] largest accepted sum of declared uncompressed sizes, default
 *   {@link ZIP_DEFAULT_MAX_TOTAL_BYTES}
 */

/**
 * @typedef {object} CentralRecord
 * @property {string} name
 * @property {Uint8Array} nameBytes
 * @property {number} method
 * @property {number} crc
 * @property {number} compressedSize
 * @property {number} size
 * @property {number} localOffset
 */

/**
 * Reads every file of a ZIP archive.
 *
 * The archive is located through its end-of-central-directory record (a trailing ZIP comment is allowed) and read
 * through its central directory. Each entry must be stored (method 0) or deflated (method 8); its local header
 * must agree with the central directory, its data must inflate to exactly the declared size and its CRC-32 must
 * match. ZIP64 archives, encrypted entries, multi-disk archives, duplicate names and names that are empty,
 * absolute (`/x`, `C:x`), contain a `..` segment, a backslash or a control character are refused. The entry count
 * and the sum of declared uncompressed sizes are checked against the bounds before anything is inflated.
 *
 * Names are UTF-8 when general-purpose flag bit 11 is set. Without it, ASCII names are read as ASCII, other names
 * as UTF-8 when they are valid UTF-8 (as many tools write them without the flag) and as code page 437 otherwise.
 * Directory entries (names ending in `/`) are checked and then left out of the result.
 *
 * @param {Uint8Array} bytes the archive
 * @param {ReadZipOptions} [options]
 * @returns {Map<string, Uint8Array>} file contents by name, in central-directory order
 */
export function readZip(bytes, options = {}) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('readZip expects a Uint8Array');
  const maxEntries = options.maxEntries ?? ZIP_DEFAULT_MAX_ENTRIES;
  const maxTotalBytes = options.maxTotalBytes ?? ZIP_DEFAULT_MAX_TOTAL_BYTES;
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 0) {
    throw new TypeError('readZip: maxEntries must be a non-negative integer');
  }
  if (!Number.isSafeInteger(maxTotalBytes) || maxTotalBytes < 0) {
    throw new TypeError('readZip: maxTotalBytes must be a non-negative integer');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEndOfCentralDirectory(bytes, view);
  if (end >= 20 && view.getUint32(end - 20, true) === ZIP64_END_LOCATOR) {
    throw new Error('ZIP: ZIP64 archives are not supported');
  }
  const disk = view.getUint16(end + 4, true);
  const directoryDisk = view.getUint16(end + 6, true);
  const diskEntries = view.getUint16(end + 8, true);
  const entryCount = view.getUint16(end + 10, true);
  const directorySize = view.getUint32(end + 12, true);
  const directoryOffset = view.getUint32(end + 16, true);
  if (
    diskEntries === 0xffff ||
    entryCount === 0xffff ||
    directorySize === 0xffffffff ||
    directoryOffset === 0xffffffff
  ) {
    throw new Error('ZIP: ZIP64 archives are not supported');
  }
  if (disk !== 0 || directoryDisk !== 0 || diskEntries !== entryCount) {
    throw new Error('ZIP: multi-disk archives are not supported');
  }
  if (entryCount > maxEntries) {
    throw new RangeError(`ZIP: the archive holds ${entryCount} entries; at most ${maxEntries} are accepted`);
  }
  const directoryEnd = directoryOffset + directorySize;
  if (directoryEnd > end) throw new Error('ZIP: the central directory lies outside the archive');

  /** @type {CentralRecord[]} */
  const records = [];
  const names = new Set();
  let declaredTotal = 0;
  let at = directoryOffset;
  for (let index = 0; index < entryCount; index++) {
    if (directoryEnd - at < 46 || view.getUint32(at, true) !== CENTRAL_HEADER) {
      throw new Error(`ZIP: central directory entry ${index} is malformed`);
    }
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const compressedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const startDisk = view.getUint16(at + 34, true);
    const localOffset = view.getUint32(at + 42, true);
    const next = at + 46 + nameLength + extraLength + commentLength;
    if (next > directoryEnd) throw new Error(`ZIP: central directory entry ${index} is truncated`);
    const nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
    const name = decodeName(nameBytes, flags);
    if (flags & ENCRYPTION_FLAGS) throw new Error(`ZIP: ${JSON.stringify(name)} is encrypted`);
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff || startDisk === 0xffff) {
      throw new Error('ZIP: ZIP64 archives are not supported');
    }
    if (startDisk !== 0) throw new Error('ZIP: multi-disk archives are not supported');
    const problem = unsafeNameProblem(name);
    if (problem !== null) throw new Error(`ZIP: entry name ${JSON.stringify(name)} ${problem}`);
    if (names.has(name)) throw new Error(`ZIP: duplicate entry name ${JSON.stringify(name)}`);
    names.add(name);
    if (method !== METHOD_STORE && method !== METHOD_DEFLATE) {
      throw new Error(`ZIP: ${JSON.stringify(name)} uses unsupported compression method ${method}`);
    }
    if (method === METHOD_STORE && compressedSize !== size) {
      throw new Error(`ZIP: stored entry ${JSON.stringify(name)} declares different stored and file sizes`);
    }
    declaredTotal += size;
    if (declaredTotal > maxTotalBytes) {
      throw new RangeError(`ZIP: the entries declare more than ${maxTotalBytes} uncompressed bytes`);
    }
    records.push({ name, nameBytes, method, crc, compressedSize, size, localOffset });
    at = next;
  }
  if (at !== directoryEnd) throw new Error('ZIP: the central directory size does not match its entries');

  /** @type {Map<string, Uint8Array>} */
  const files = new Map();
  for (const record of records) {
    const label = JSON.stringify(record.name);
    const local = record.localOffset;
    if (local + 30 > directoryOffset || view.getUint32(local, true) !== LOCAL_HEADER) {
      throw new Error(`ZIP: the local header of ${label} is missing`);
    }
    const localFlags = view.getUint16(local + 6, true);
    const localNameLength = view.getUint16(local + 26, true);
    const localExtraLength = view.getUint16(local + 28, true);
    const dataStart = local + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + record.compressedSize;
    if (dataEnd > directoryOffset) throw new Error(`ZIP: the data of ${label} runs past the central directory`);
    if (localFlags & ENCRYPTION_FLAGS) throw new Error(`ZIP: ${label} is encrypted`);
    if (
      view.getUint16(local + 8, true) !== record.method ||
      localNameLength !== record.nameBytes.length ||
      !sameBytes(bytes, local + 30, record.nameBytes)
    ) {
      throw new Error(`ZIP: the local header of ${label} disagrees with the central directory`);
    }
    if (
      (localFlags & FLAG_DATA_DESCRIPTOR) === 0 &&
      (view.getUint32(local + 14, true) !== record.crc ||
        view.getUint32(local + 18, true) !== record.compressedSize ||
        view.getUint32(local + 22, true) !== record.size)
    ) {
      throw new Error(`ZIP: the local header of ${label} disagrees with the central directory`);
    }
    const stored = bytes.subarray(dataStart, dataEnd);
    /** @type {Uint8Array} */
    let content;
    if (record.method === METHOD_STORE) {
      content = stored.slice();
    } else {
      try {
        content = new Uint8Array(inflateRawSync(stored, { maxOutputLength: Math.max(1, record.size) }));
      } catch (error) {
        const cause = /** @type {Error} */ (error);
        throw new Error(`ZIP: ${label} does not inflate to its declared ${record.size} bytes`, { cause });
      }
    }
    if (content.length !== record.size) {
      throw new Error(`ZIP: ${label} holds ${content.length} bytes; the archive declares ${record.size}`);
    }
    if (crc32(content) !== record.crc) throw new Error(`ZIP: CRC mismatch in ${label}`);
    if (record.name.endsWith('/')) {
      if (record.size !== 0) throw new Error(`ZIP: directory entry ${label} holds data`);
      continue;
    }
    files.set(record.name, content);
  }
  return files;
}

/**
 * @typedef {object} ZipEntry
 * @property {string} name the entry name: relative, `/`-separated; a name ending in `/` is a directory
 * @property {Uint8Array | string} data the file contents; a string is written as UTF-8
 * @property {boolean} [store] write the entry uncompressed
 */

/**
 * Writes a deterministic ZIP archive.
 *
 * Entries are written in the order given, each with a local header, its data and a central-directory record, with
 * no extra fields and no comments. Names are UTF-8 with general-purpose flag bit 11 set. An entry is deflated (raw
 * deflate, level 9) unless `store` is true or deflating would not make it smaller, in which case it is stored.
 * Every entry carries the same DOS timestamp: 1980-01-01 00:00:00 by default, or the UTC fields of
 * `options.date` (DOS timestamps carry no time zone; UTC keeps the bytes independent of the machine's zone, and
 * odd seconds round down). An OpenRaster file therefore starts with its `mimetype` entry stored and readable at
 * byte 38 when that entry is given first with `store: true`.
 *
 * Names are checked by the same rules {@link readZip} applies, and archives that would need ZIP64 are refused.
 *
 * @param {ZipEntry[]} entries
 * @param {{ date?: Date }} [options]
 * @returns {Uint8Array} the archive
 */
export function writeZip(entries, options = {}) {
  if (!Array.isArray(entries)) throw new TypeError('writeZip expects an array of entries');
  if (entries.length >= 0xffff) throw new RangeError(`writeZip: ${entries.length} entries would need ZIP64`);
  const { date, time } = dosTimestamp(options.date);
  const names = new Set();
  const prepared = entries.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || typeof entry.name !== 'string') {
      throw new TypeError(`writeZip: entry ${index} needs a string name`);
    }
    const { name } = entry;
    const problem = unsafeNameProblem(name);
    if (problem !== null) throw new Error(`writeZip: entry name ${JSON.stringify(name)} ${problem}`);
    const nameBytes = utf8Encoder.encode(name);
    if (strictUtf8.decode(nameBytes) !== name) {
      throw new Error(`writeZip: entry name ${JSON.stringify(name)} is not well-formed Unicode`);
    }
    if (nameBytes.length > 0xffff) throw new RangeError(`writeZip: entry name ${index} is too long`);
    if (names.has(name)) throw new Error(`writeZip: duplicate entry name ${JSON.stringify(name)}`);
    names.add(name);
    let data;
    if (typeof entry.data === 'string') data = utf8Encoder.encode(entry.data);
    else if (entry.data instanceof Uint8Array) data = entry.data;
    else throw new TypeError(`writeZip: the data of ${JSON.stringify(name)} must be a Uint8Array or a string`);
    const directory = name.endsWith('/');
    if (directory && data.length !== 0) throw new Error(`writeZip: directory entry ${JSON.stringify(name)} holds data`);
    if (data.length >= 0xffffffff) throw new RangeError(`writeZip: ${JSON.stringify(name)} would need ZIP64`);
    let method = METHOD_STORE;
    let body = data;
    if (!entry.store && data.length > 0) {
      const packed = deflateRawSync(data, { level: 9 });
      if (packed.length < data.length) {
        method = METHOD_DEFLATE;
        body = packed;
      }
    }
    const versionNeeded = method === METHOD_DEFLATE || directory ? 20 : 10;
    return { nameBytes, data, body, method, versionNeeded, directory, crc: crc32(data) };
  });

  let localTotal = 0;
  let directorySize = 0;
  for (const item of prepared) {
    localTotal += 30 + item.nameBytes.length + item.body.length;
    directorySize += 46 + item.nameBytes.length;
  }
  if (localTotal >= 0xffffffff || directorySize >= 0xffffffff || localTotal + directorySize + 22 > 0xffffffff) {
    throw new RangeError('writeZip: the archive would need ZIP64');
  }
  const out = new Uint8Array(localTotal + directorySize + 22);
  const view = new DataView(out.buffer);
  const offsets = [];
  let at = 0;
  for (const item of prepared) {
    offsets.push(at);
    view.setUint32(at, LOCAL_HEADER, true);
    view.setUint16(at + 4, item.versionNeeded, true);
    view.setUint16(at + 6, FLAG_UTF8, true);
    view.setUint16(at + 8, item.method, true);
    view.setUint16(at + 10, time, true);
    view.setUint16(at + 12, date, true);
    view.setUint32(at + 14, item.crc, true);
    view.setUint32(at + 18, item.body.length, true);
    view.setUint32(at + 22, item.data.length, true);
    view.setUint16(at + 26, item.nameBytes.length, true);
    view.setUint16(at + 28, 0, true);
    out.set(item.nameBytes, at + 30);
    out.set(item.body, at + 30 + item.nameBytes.length);
    at += 30 + item.nameBytes.length + item.body.length;
  }
  const directoryOffset = at;
  prepared.forEach((item, index) => {
    view.setUint32(at, CENTRAL_HEADER, true);
    view.setUint16(at + 4, VERSION_MADE_BY, true);
    view.setUint16(at + 6, item.versionNeeded, true);
    view.setUint16(at + 8, FLAG_UTF8, true);
    view.setUint16(at + 10, item.method, true);
    view.setUint16(at + 12, time, true);
    view.setUint16(at + 14, date, true);
    view.setUint32(at + 16, item.crc, true);
    view.setUint32(at + 20, item.body.length, true);
    view.setUint32(at + 24, item.data.length, true);
    view.setUint16(at + 28, item.nameBytes.length, true);
    // Extra field length, comment length, start disk and internal attributes stay 0.
    view.setUint32(at + 38, item.directory ? MSDOS_DIRECTORY_ATTRIBUTE : 0, true);
    view.setUint32(at + 42, offsets[index], true);
    out.set(item.nameBytes, at + 46);
    at += 46 + item.nameBytes.length;
  });
  view.setUint32(at, END_OF_CENTRAL_DIRECTORY, true);
  view.setUint16(at + 8, prepared.length, true);
  view.setUint16(at + 10, prepared.length, true);
  view.setUint32(at + 12, directorySize, true);
  view.setUint32(at + 16, directoryOffset, true);
  return out;
}

/**
 * Finds the end-of-central-directory record whose comment runs exactly to the end of the archive.
 *
 * @param {Uint8Array} bytes
 * @param {DataView} view
 * @returns {number} offset of the record
 */
function findEndOfCentralDirectory(bytes, view) {
  const lowest = Math.max(0, bytes.length - 22 - 0xffff);
  for (let at = bytes.length - 22; at >= lowest; at--) {
    if (view.getUint32(at, true) !== END_OF_CENTRAL_DIRECTORY) continue;
    if (at + 22 + view.getUint16(at + 20, true) === bytes.length) return at;
  }
  throw new Error('ZIP: no end-of-central-directory record (not a ZIP archive, or truncated)');
}

/**
 * @param {Uint8Array} nameBytes
 * @param {number} flags
 * @returns {string}
 */
function decodeName(nameBytes, flags) {
  if (flags & FLAG_UTF8) {
    try {
      return strictUtf8.decode(nameBytes);
    } catch {
      throw new Error('ZIP: an entry name marked UTF-8 is not valid UTF-8');
    }
  }
  let ascii = true;
  for (const byte of nameBytes) if (byte >= 0x80) ascii = false;
  if (!ascii) {
    try {
      return strictUtf8.decode(nameBytes);
    } catch {
      // Not UTF-8 either: the specification's default, code page 437.
    }
  }
  let name = '';
  for (const byte of nameBytes) name += byte < 0x80 ? String.fromCharCode(byte) : CP437_HIGH[byte - 0x80];
  return name;
}

/**
 * Describes why an entry name is unsafe to extract, or returns null for a safe name.
 *
 * @param {string} name
 * @returns {string | null}
 */
function unsafeNameProblem(name) {
  if (name.length === 0) return 'is empty';
  if (/[\u0000-\u001f\u007f]/.test(name)) return 'contains a control character';
  if (name.includes('\\')) return 'contains a backslash';
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return 'is absolute';
  if (name.split('/').includes('..')) return 'contains a ".." segment';
  return null;
}

/**
 * @param {Uint8Array} bytes
 * @param {number} at
 * @param {Uint8Array} expected
 * @returns {boolean}
 */
function sameBytes(bytes, at, expected) {
  if (at + expected.length > bytes.length) return false;
  for (let i = 0; i < expected.length; i++) if (bytes[at + i] !== expected[i]) return false;
  return true;
}

/**
 * @param {Date | undefined} value
 * @returns {{ date: number, time: number }}
 */
function dosTimestamp(value) {
  if (value === undefined) return { date: (1 << 5) | 1, time: 0 };
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new TypeError('writeZip: options.date must be a valid Date');
  }
  const year = value.getUTCFullYear();
  if (year < 1980 || year > 2107) throw new RangeError(`writeZip: DOS timestamps cannot hold the year ${year}`);
  return {
    date: ((year - 1980) << 9) | ((value.getUTCMonth() + 1) << 5) | value.getUTCDate(),
    time: (value.getUTCHours() << 11) | (value.getUTCMinutes() << 5) | (value.getUTCSeconds() >> 1)
  };
}
