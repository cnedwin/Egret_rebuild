// SPDX-License-Identifier: Apache-2.0
/**
 * PNG decoding and encoding for MotionForge.
 *
 * Written from the PNG specification (W3C "Portable Network Graphics (PNG) Specification", ISO/IEC 15948) and
 * using only `node:zlib`. The decoder checks the declared image size against fixed limits before it allocates
 * anything, and every later allocation is bounded by that declared size.
 */
import { deflateSync, inflateSync } from 'node:zlib';

/** Largest accepted width or height, in pixels. */
export const PNG_MAX_DIMENSION = 16384;

/** Largest accepted pixel count (width times height): 64 Mi pixels. */
export const PNG_MAX_PIXELS = 64 * 1024 * 1024;

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

/** Samples per pixel, indexed by colour type; 0 marks a colour type the specification does not define. */
const CHANNELS = [1, 0, 3, 1, 2, 0, 4];

/** Bit depths the specification allows, indexed by colour type. */
const BIT_DEPTHS = [[1, 2, 4, 8, 16], [], [8, 16], [1, 2, 4, 8], [8, 16], [], [8, 16]];

/** Adam7 passes as [first column, first row, column step, row step]. */
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2]
];

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

/**
 * CRC-32 as PNG and ZIP define it (reflected polynomial 0xEDB88320, initial value and final XOR 0xFFFFFFFF).
 *
 * @param {Uint8Array} bytes bytes to checksum
 * @param {number} [previous] CRC of the bytes that precede `bytes`, to continue a running checksum
 * @returns {number} the CRC as an unsigned 32-bit integer
 */
export function crc32(bytes, previous = 0) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('crc32 expects a Uint8Array');
  let c = (previous ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * @typedef {object} RgbaImage
 * @property {number} width image width in pixels
 * @property {number} height image height in pixels
 * @property {Uint8Array} data straight (non-premultiplied) RGBA8 samples, row-major, top-left origin,
 *   `width * height * 4` bytes
 */

/**
 * Decodes a PNG file to straight RGBA8.
 *
 * Every standard PNG is accepted: colour types 0, 2, 3, 4 and 6 at each bit depth the specification allows,
 * palettes with `tRNS`, `tRNS` colour keys for grey and RGB images, Adam7 interlacing, all five filter types and
 * image data split across any number of consecutive IDAT chunks. Grey samples below 8 bits are scaled to the full
 * 0-255 range. 16-bit samples are reduced to 8 bits by rounding to the nearest value, `round(v * 255 / 65535)`,
 * which equals `round(v / 257)`; `tRNS` colour keys are compared with the full 16-bit samples before the
 * reduction. Ancillary chunks other than `tRNS` are ignored, and a suggested palette in an RGB image is ignored.
 *
 * The signature and every chunk CRC are verified. Unknown critical chunks, misplaced or duplicate chunks, data
 * after IEND, palette indices without a palette entry, image data that inflates to more or less than the header
 * declares, and images wider or taller than {@link PNG_MAX_DIMENSION} or larger than {@link PNG_MAX_PIXELS} are
 * refused with an Error (RangeError for the size limits), before any image-sized allocation.
 *
 * @param {Uint8Array} bytes the PNG file
 * @returns {RgbaImage}
 */
export function decodePng(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('decodePng expects a Uint8Array');
  if (bytes.length < SIGNATURE.length || SIGNATURE.some((value, index) => bytes[index] !== value)) {
    throw new Error('PNG: the PNG signature is missing');
  }
  /** @type {ReturnType<typeof readHeader> | null} */
  let header = null;
  /** @type {Uint8Array | null} */
  let palette = null;
  /** @type {Uint8Array | null} */
  let transparency = null;
  /** @type {Uint8Array[]} */
  const imageData = [];
  let imageDataLength = 0;
  // 0 before the first IDAT, 1 inside the run of IDAT chunks, 2 after it.
  let imageDataState = 0;
  let pos = SIGNATURE.length;
  for (;;) {
    if (bytes.length - pos < 12) throw new Error(`PNG: the file ends at byte ${bytes.length} before IEND`);
    const length = readU32(bytes, pos);
    const type = chunkType(bytes, pos + 4);
    if (length > 0x7fffffff || length > bytes.length - pos - 12) {
      throw new Error(`PNG: the ${type} chunk at byte ${pos} is truncated`);
    }
    const dataEnd = pos + 8 + length;
    if (crc32(bytes.subarray(pos + 4, dataEnd)) !== readU32(bytes, dataEnd)) {
      throw new Error(`PNG: CRC mismatch in the ${type} chunk at byte ${pos}`);
    }
    const data = bytes.subarray(pos + 8, dataEnd);
    pos = dataEnd + 4;
    if (header === null && type !== 'IHDR') throw new Error(`PNG: the first chunk is ${type}, not IHDR`);
    if (imageDataState === 1 && type !== 'IDAT') imageDataState = 2;
    if (type === 'IHDR') {
      if (header !== null) throw new Error('PNG: duplicate IHDR chunk');
      header = readHeader(data);
    } else if (type === 'PLTE') {
      if (palette !== null) throw new Error('PNG: duplicate PLTE chunk');
      if (imageDataState !== 0) throw new Error('PNG: PLTE follows image data');
      if (transparency !== null) throw new Error('PNG: PLTE follows tRNS');
      palette = readPalette(data, header);
    } else if (type === 'tRNS') {
      if (transparency !== null) throw new Error('PNG: duplicate tRNS chunk');
      if (imageDataState !== 0) throw new Error('PNG: tRNS follows image data');
      transparency = readTransparency(data, header, palette);
    } else if (type === 'IDAT') {
      if (imageDataState === 2) throw new Error('PNG: IDAT chunks are not consecutive');
      imageDataState = 1;
      imageData.push(data);
      imageDataLength += length;
    } else if (type === 'IEND') {
      if (length !== 0) throw new Error('PNG: IEND chunk is not empty');
      break;
    } else if ((type.charCodeAt(0) & 0x20) === 0) {
      throw new Error(`PNG: unknown critical chunk ${type}`);
    }
  }
  if (pos !== bytes.length) throw new Error(`PNG: ${bytes.length - pos} bytes follow IEND`);
  if (header === null) throw new Error('PNG: no IHDR chunk');
  if (imageData.length === 0) throw new Error('PNG: no IDAT chunk');
  if (header.colorType === 3 && palette === null) throw new Error('PNG: palette image has no PLTE chunk');

  const passes = passesOf(header);
  let expected = 0;
  for (const pass of passes) expected += pass.rows * (pass.rowBytes + 1);
  const raw = inflateImageData(imageData, imageDataLength, expected);

  const lookup = buildLookup(header, palette, transparency);
  const key = colourKey(header, transparency);
  const filterStride = Math.max(1, (header.bitDepth * header.channels) >> 3);
  const out = new Uint8Array(header.width * header.height * 4);
  let offset = 0;
  for (const pass of passes) {
    unfilter(raw, offset, pass.rows, pass.rowBytes, filterStride);
    writePass(raw, offset, pass, header, lookup, key, out);
    offset += pass.rows * (pass.rowBytes + 1);
  }
  return { width: header.width, height: header.height, data: out };
}

/**
 * Encodes straight RGBA8 pixels as a non-interlaced 8-bit RGBA PNG holding only IHDR, one IDAT and IEND.
 *
 * Each row's filter is the one whose filtered bytes, read as signed values, have the smallest sum of absolute
 * values; ties go to the lowest filter type. The filtered rows are compressed with `deflateSync` at level 9. The
 * same pixels always give the same bytes on a given Node.js build (the zlib build decides the compressed bytes).
 *
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image straight RGBA8 pixels,
 *   row-major, top-left origin
 * @returns {Uint8Array} the PNG file
 */
export function encodePng(image) {
  if (image === null || typeof image !== 'object') throw new TypeError('encodePng expects { width, height, data }');
  const { width, height, data } = image;
  checkSize(width, height, 'encodePng');
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) {
    throw new TypeError('encodePng: data must be a Uint8Array of RGBA8 samples');
  }
  const stride = width * 4;
  if (data.length !== stride * height) {
    const needed = stride * height;
    throw new RangeError(`encodePng: data holds ${data.length} bytes; ${width}x${height} RGBA8 takes ${needed}`);
  }
  const filtered = new Uint8Array(height * (stride + 1));
  const t0 = new Uint8Array(stride);
  const t1 = new Uint8Array(stride);
  const t2 = new Uint8Array(stride);
  const t3 = new Uint8Array(stride);
  const t4 = new Uint8Array(stride);
  const trials = [t0, t1, t2, t3, t4];
  for (let y = 0; y < height; y++) {
    const line = y * stride;
    const prior = line - stride;
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    let s3 = 0;
    let s4 = 0;
    for (let i = 0; i < stride; i++) {
      const x = data[line + i];
      const a = i >= 4 ? data[line + i - 4] : 0;
      const b = y > 0 ? data[prior + i] : 0;
      const c = y > 0 && i >= 4 ? data[prior + i - 4] : 0;
      const v1 = (x - a) & 0xff;
      const v2 = (x - b) & 0xff;
      const v3 = (x - ((a + b) >> 1)) & 0xff;
      const v4 = (x - paeth(a, b, c)) & 0xff;
      t0[i] = x;
      t1[i] = v1;
      t2[i] = v2;
      t3[i] = v3;
      t4[i] = v4;
      s0 += x < 128 ? x : 256 - x;
      s1 += v1 < 128 ? v1 : 256 - v1;
      s2 += v2 < 128 ? v2 : 256 - v2;
      s3 += v3 < 128 ? v3 : 256 - v3;
      s4 += v4 < 128 ? v4 : 256 - v4;
    }
    const sums = [s0, s1, s2, s3, s4];
    let best = 0;
    for (let f = 1; f < 5; f++) if (sums[f] < sums[best]) best = f;
    const at = y * (stride + 1);
    filtered[at] = best;
    filtered.set(trials[best], at + 1);
  }
  const header = new Uint8Array(13);
  writeU32(header, 0, width);
  writeU32(header, 4, height);
  header[8] = 8;
  header[9] = 6;
  return joinChunks([
    ['IHDR', header],
    ['IDAT', deflateSync(filtered, { level: 9 })],
    ['IEND', new Uint8Array(0)]
  ]);
}

/**
 * @param {Uint8Array} bytes
 * @param {number} at
 * @returns {number}
 */
function readU32(bytes, at) {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

/**
 * @param {Uint8Array} bytes
 * @param {number} at
 * @param {number} value
 */
function writeU32(bytes, at, value) {
  bytes[at] = value >>> 24;
  bytes[at + 1] = value >>> 16;
  bytes[at + 2] = value >>> 8;
  bytes[at + 3] = value;
}

/**
 * Reads a chunk type, refusing bytes that are not ASCII letters.
 *
 * @param {Uint8Array} bytes
 * @param {number} at
 * @returns {string}
 */
function chunkType(bytes, at) {
  let type = '';
  for (let i = at; i < at + 4; i++) {
    const code = bytes[i];
    if (!((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a))) {
      throw new Error(`PNG: invalid chunk type at byte ${at}`);
    }
    type += String.fromCharCode(code);
  }
  return type;
}

/**
 * @param {unknown} width
 * @param {unknown} height
 * @param {string} context
 */
function checkSize(width, height, context) {
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw new TypeError(`${context}: width and height must be integers`);
  }
  const w = /** @type {number} */ (width);
  const h = /** @type {number} */ (height);
  if (w <= 0 || h <= 0) throw new RangeError(`${context}: image size ${w}x${h} is empty`);
  if (w > PNG_MAX_DIMENSION || h > PNG_MAX_DIMENSION) {
    throw new RangeError(`${context}: image size ${w}x${h} exceeds ${PNG_MAX_DIMENSION} pixels per side`);
  }
  if (w * h > PNG_MAX_PIXELS) {
    throw new RangeError(`${context}: image size ${w}x${h} exceeds ${PNG_MAX_PIXELS} pixels`);
  }
}

/**
 * @param {Uint8Array} data
 */
function readHeader(data) {
  if (data.length !== 13) throw new Error(`PNG: IHDR holds ${data.length} bytes, not 13`);
  const width = readU32(data, 0);
  const height = readU32(data, 4);
  const bitDepth = data[8];
  const colorType = data[9];
  checkSize(width, height, 'PNG');
  const channels = colorType < CHANNELS.length ? CHANNELS[colorType] : 0;
  if (channels === 0) throw new Error(`PNG: unknown colour type ${colorType}`);
  if (!BIT_DEPTHS[colorType].includes(bitDepth)) {
    throw new Error(`PNG: bit depth ${bitDepth} is not allowed for colour type ${colorType}`);
  }
  if (data[10] !== 0) throw new Error(`PNG: unknown compression method ${data[10]}`);
  if (data[11] !== 0) throw new Error(`PNG: unknown filter method ${data[11]}`);
  if (data[12] > 1) throw new Error(`PNG: unknown interlace method ${data[12]}`);
  return { width, height, bitDepth, colorType, channels, interlace: data[12] };
}

/**
 * @param {Uint8Array} data
 * @param {ReturnType<typeof readHeader>} header
 * @returns {Uint8Array}
 */
function readPalette(data, header) {
  if (header.colorType === 0 || header.colorType === 4) {
    throw new Error(`PNG: colour type ${header.colorType} does not allow a PLTE chunk`);
  }
  if (data.length === 0 || data.length > 768 || data.length % 3 !== 0) {
    throw new Error(`PNG: PLTE holds ${data.length} bytes, not 3 to 768 bytes in whole entries`);
  }
  return data;
}

/**
 * @param {Uint8Array} data
 * @param {ReturnType<typeof readHeader>} header
 * @param {Uint8Array | null} palette
 * @returns {Uint8Array}
 */
function readTransparency(data, header, palette) {
  switch (header.colorType) {
    case 0:
      if (data.length !== 2) throw new Error(`PNG: grey tRNS holds ${data.length} bytes, not 2`);
      return data;
    case 2:
      if (data.length !== 6) throw new Error(`PNG: RGB tRNS holds ${data.length} bytes, not 6`);
      return data;
    case 3:
      if (palette === null) throw new Error('PNG: tRNS precedes PLTE');
      if (data.length > palette.length / 3) {
        throw new Error(`PNG: tRNS holds ${data.length} alpha values for ${palette.length / 3} palette entries`);
      }
      return data;
    default:
      throw new Error(`PNG: colour type ${header.colorType} does not allow a tRNS chunk`);
  }
}

/**
 * @param {ReturnType<typeof readHeader>} header
 */
function passesOf(header) {
  const bitsPerPixel = header.bitDepth * header.channels;
  const layout = header.interlace === 1 ? ADAM7 : [[0, 0, 1, 1]];
  const passes = [];
  for (const [x0, y0, dx, dy] of layout) {
    const columns = header.width > x0 ? Math.ceil((header.width - x0) / dx) : 0;
    const rows = header.height > y0 ? Math.ceil((header.height - y0) / dy) : 0;
    if (columns === 0 || rows === 0) continue;
    passes.push({ x0, y0, dx, dy, columns, rows, rowBytes: Math.ceil((columns * bitsPerPixel) / 8) });
  }
  return passes;
}

/**
 * Inflates the zlib stream carried by the IDAT chunks, refusing output larger or smaller than `expected`.
 *
 * @param {Uint8Array[]} parts
 * @param {number} length
 * @param {number} expected
 * @returns {Uint8Array}
 */
function inflateImageData(parts, length, expected) {
  let stream = parts[0];
  if (parts.length > 1) {
    stream = new Uint8Array(length);
    let at = 0;
    for (const part of parts) {
      stream.set(part, at);
      at += part.length;
    }
  }
  let raw;
  try {
    raw = inflateSync(stream, { maxOutputLength: expected });
  } catch (error) {
    const cause = /** @type {Error & { code?: string }} */ (error);
    if (cause.code === 'ERR_BUFFER_TOO_LARGE') {
      throw new Error(`PNG: image data inflates to more than the ${expected} bytes the header declares`, { cause });
    }
    throw new Error(`PNG: image data does not inflate (${cause.message})`, { cause });
  }
  if (raw.length !== expected) {
    throw new Error(`PNG: image data inflates to ${raw.length} bytes; the header declares ${expected}`);
  }
  return raw;
}

/**
 * Reverses the per-row filters of one pass in place.
 *
 * @param {Uint8Array} raw
 * @param {number} start offset of the pass's first filter-type byte
 * @param {number} rows
 * @param {number} rowBytes bytes per row, without the filter-type byte
 * @param {number} bpp bytes per complete pixel, at least 1
 */
function unfilter(raw, start, rows, rowBytes, bpp) {
  let prior = -1;
  let pos = start;
  for (let y = 0; y < rows; y++) {
    const filter = raw[pos];
    const line = pos + 1;
    const end = line + rowBytes;
    if (filter === 1 || (filter === 4 && prior < 0)) {
      // Paeth on the first row predicts from the left neighbour alone, which is Sub.
      for (let i = line + bpp; i < end; i++) raw[i] += raw[i - bpp];
    } else if (filter === 2) {
      if (prior >= 0) for (let i = line, j = prior; i < end; i++, j++) raw[i] += raw[j];
    } else if (filter === 3) {
      if (prior < 0) {
        for (let i = line + bpp; i < end; i++) raw[i] += raw[i - bpp] >> 1;
      } else {
        for (let i = line, j = prior; i < end; i++, j++) {
          raw[i] += ((i - line >= bpp ? raw[i - bpp] : 0) + raw[j]) >> 1;
        }
      }
    } else if (filter === 4) {
      for (let i = line, j = prior; i < end; i++, j++) {
        const left = i - line >= bpp;
        raw[i] += paeth(left ? raw[i - bpp] : 0, raw[j], left ? raw[j - bpp] : 0);
      }
    } else if (filter !== 0) {
      throw new Error(`PNG: row ${y} of a pass uses unknown filter type ${filter}`);
    }
    prior = line;
    pos = end;
  }
}

/**
 * The Paeth predictor of the PNG specification.
 *
 * @param {number} a left
 * @param {number} b above
 * @param {number} c above left
 * @returns {number}
 */
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * Builds an RGBA table indexed by sample value, for palette images and for grey images of 8 bits or fewer.
 *
 * @param {ReturnType<typeof readHeader>} header
 * @param {Uint8Array | null} palette
 * @param {Uint8Array | null} transparency
 * @returns {{ table: Uint8Array, entries: number } | null}
 */
function buildLookup(header, palette, transparency) {
  if (header.colorType === 3 && palette !== null) {
    const entries = palette.length / 3;
    const table = new Uint8Array(entries * 4);
    for (let i = 0; i < entries; i++) {
      table[i * 4] = palette[i * 3];
      table[i * 4 + 1] = palette[i * 3 + 1];
      table[i * 4 + 2] = palette[i * 3 + 2];
      table[i * 4 + 3] = transparency !== null && i < transparency.length ? transparency[i] : 255;
    }
    return { table, entries };
  }
  if (header.colorType === 0 && header.bitDepth <= 8) {
    const entries = 1 << header.bitDepth;
    const factor = 255 / (entries - 1);
    const keyed = transparency !== null ? (transparency[0] << 8) | transparency[1] : -1;
    const table = new Uint8Array(entries * 4);
    for (let v = 0; v < entries; v++) {
      const grey = v * factor;
      table[v * 4] = grey;
      table[v * 4 + 1] = grey;
      table[v * 4 + 2] = grey;
      table[v * 4 + 3] = v === keyed ? 0 : 255;
    }
    return { table, entries };
  }
  return null;
}

/**
 * The tRNS colour key of a grey or RGB image as 16-bit sample values, or null.
 *
 * @param {ReturnType<typeof readHeader>} header
 * @param {Uint8Array | null} transparency
 * @returns {number[] | null}
 */
function colourKey(header, transparency) {
  if (transparency === null || header.colorType === 3) return null;
  const key = [];
  for (let i = 0; i < transparency.length; i += 2) key.push((transparency[i] << 8) | transparency[i + 1]);
  return key;
}

/**
 * Converts the unfiltered rows of one pass to RGBA8 and places them in the output image.
 *
 * @param {Uint8Array} raw
 * @param {number} start
 * @param {{ x0: number, y0: number, dx: number, dy: number, columns: number, rows: number, rowBytes: number }} pass
 * @param {ReturnType<typeof readHeader>} header
 * @param {{ table: Uint8Array, entries: number } | null} lookup
 * @param {number[] | null} key
 * @param {Uint8Array} out
 */
function writePass(raw, start, pass, header, lookup, key, out) {
  const { bitDepth, colorType, width } = header;
  const { x0, y0, dx, dy, columns, rows, rowBytes } = pass;
  const step = dx * 4;
  const mask = (1 << bitDepth) - 1;
  for (let y = 0; y < rows; y++) {
    const line = start + y * (rowBytes + 1) + 1;
    let o = ((y0 + y * dy) * width + x0) * 4;
    if (lookup !== null) {
      const { table, entries } = lookup;
      for (let x = 0; x < columns; x++, o += step) {
        let s;
        if (bitDepth === 8) {
          s = raw[line + x];
        } else {
          const bit = x * bitDepth;
          s = (raw[line + (bit >> 3)] >> (8 - bitDepth - (bit & 7))) & mask;
        }
        if (s >= entries) throw new Error(`PNG: palette index ${s} has no palette entry`);
        const t = s * 4;
        out[o] = table[t];
        out[o + 1] = table[t + 1];
        out[o + 2] = table[t + 2];
        out[o + 3] = table[t + 3];
      }
    } else if (bitDepth === 8) {
      if (colorType === 2) {
        for (let x = 0, p = line; x < columns; x++, p += 3, o += step) {
          const r = raw[p];
          const g = raw[p + 1];
          const b = raw[p + 2];
          out[o] = r;
          out[o + 1] = g;
          out[o + 2] = b;
          out[o + 3] = key !== null && r === key[0] && g === key[1] && b === key[2] ? 0 : 255;
        }
      } else if (colorType === 4) {
        for (let x = 0, p = line; x < columns; x++, p += 2, o += step) {
          out[o] = raw[p];
          out[o + 1] = raw[p];
          out[o + 2] = raw[p];
          out[o + 3] = raw[p + 1];
        }
      } else {
        for (let x = 0, p = line; x < columns; x++, p += 4, o += step) {
          out[o] = raw[p];
          out[o + 1] = raw[p + 1];
          out[o + 2] = raw[p + 2];
          out[o + 3] = raw[p + 3];
        }
      }
    } else {
      const channels = header.channels;
      for (let x = 0, p = line; x < columns; x++, p += channels * 2, o += step) {
        const v0 = (raw[p] << 8) | raw[p + 1];
        if (colorType === 0) {
          const grey = to8(v0);
          out[o] = grey;
          out[o + 1] = grey;
          out[o + 2] = grey;
          out[o + 3] = key !== null && v0 === key[0] ? 0 : 255;
        } else if (colorType === 4) {
          const grey = to8(v0);
          out[o] = grey;
          out[o + 1] = grey;
          out[o + 2] = grey;
          out[o + 3] = to8((raw[p + 2] << 8) | raw[p + 3]);
        } else {
          const v1 = (raw[p + 2] << 8) | raw[p + 3];
          const v2 = (raw[p + 4] << 8) | raw[p + 5];
          out[o] = to8(v0);
          out[o + 1] = to8(v1);
          out[o + 2] = to8(v2);
          if (colorType === 6) {
            out[o + 3] = to8((raw[p + 6] << 8) | raw[p + 7]);
          } else {
            out[o + 3] = key !== null && v0 === key[0] && v1 === key[1] && v2 === key[2] ? 0 : 255;
          }
        }
      }
    }
  }
}

/**
 * Reduces a 16-bit sample to 8 bits by rounding: `round(v / 257)`, which never falls on a tie.
 *
 * @param {number} value
 * @returns {number}
 */
function to8(value) {
  return ((value + 128) / 257) | 0;
}

/**
 * Serializes the PNG signature followed by the given chunks.
 *
 * @param {[string, Uint8Array][]} chunks
 * @returns {Uint8Array}
 */
function joinChunks(chunks) {
  let total = SIGNATURE.length;
  for (const [, data] of chunks) total += 12 + data.length;
  const out = new Uint8Array(total);
  out.set(SIGNATURE, 0);
  let at = SIGNATURE.length;
  for (const [type, data] of chunks) {
    writeU32(out, at, data.length);
    for (let i = 0; i < 4; i++) out[at + 4 + i] = type.charCodeAt(i);
    out.set(data, at + 8);
    const end = at + 8 + data.length;
    writeU32(out, end, crc32(out.subarray(at + 4, end)));
    at = end + 4;
  }
  return out;
}
