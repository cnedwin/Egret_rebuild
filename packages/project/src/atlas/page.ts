// SPDX-License-Identifier: Apache-2.0
// An atlas page is identified by its own first bytes, never by its name. The planner reads the
// container: its framing, its checksums where it has them, and the size it declares. It decodes no
// pixels; the decoder that later makes a texture from the same bytes applies its own profile.
import type { AtlasPageFormat, AtlasPageImage } from './types.js';

export interface PageSize {
  readonly format: AtlasPageFormat;
  readonly width: number;
  readonly height: number;
}
export type PageBytesFault = 'type' | 'empty' | 'limit';

const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype) as object;
const getter = (owner: object, key: PropertyKey): ((this: unknown) => unknown) =>
  Object.getOwnPropertyDescriptor(owner, key)!.get! as (this: unknown) => unknown;
const tagGetter = getter(typedArrayPrototype, Symbol.toStringTag);
const bufferGetter = getter(typedArrayPrototype, 'buffer');
const offsetGetter = getter(typedArrayPrototype, 'byteOffset');
const lengthGetter = getter(typedArrayPrototype, 'byteLength');
const bufferLengthGetter = getter(ArrayBuffer.prototype, 'byteLength');
const resizableGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'resizable')?.get;

/**
 * A view of the caller's page bytes over the same storage. Only a genuine Uint8Array over a fixed,
 * unshared ArrayBuffer is read; the intrinsic accessors run no caller code.
 */
export function viewPageBytes(value: unknown, maxBytes: number): Uint8Array | PageBytesFault {
  if (Reflect.apply(tagGetter, value, []) !== 'Uint8Array') return 'type';
  const buffer = Reflect.apply(bufferGetter, value, []) as ArrayBuffer;
  try {
    // A SharedArrayBuffer has no ArrayBuffer byteLength: its bytes could change while they are read.
    Reflect.apply(bufferLengthGetter, buffer, []);
  } catch {
    return 'type';
  }
  if (resizableGetter !== undefined && Reflect.apply(resizableGetter, buffer, []) === true) return 'type';
  const offset = Reflect.apply(offsetGetter, value, []) as number,
    length = Reflect.apply(lengthGetter, value, []) as number;
  if (length === 0) return 'empty';
  if (length > maxBytes) return 'limit';
  return new Uint8Array(buffer, offset, length);
}

const ascii = (bytes: Uint8Array, at: number, text: string): boolean => {
  for (let k = 0; k < text.length; k++) if (bytes[at + k] !== text.charCodeAt(k)) return false;
  return true;
};
const fourcc = (bytes: Uint8Array, at: number): string =>
  String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
const u32be = (bytes: Uint8Array, at: number): number =>
  bytes[at]! * 0x1000000 + ((bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!);
const u32le = (bytes: Uint8Array, at: number): number =>
  bytes[at + 3]! * 0x1000000 + ((bytes[at + 2]! << 16) | (bytes[at + 1]! << 8) | bytes[at]!);
const u24le = (bytes: Uint8Array, at: number): number => bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
const u16le = (bytes: Uint8Array, at: number): number => bytes[at]! | (bytes[at + 1]! << 8);

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The format the first bytes name, before the container is read. */
export function sniffPageFormat(bytes: Uint8Array): AtlasPageFormat | undefined {
  if (bytes.length >= 8 && PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return 'png';
  if (bytes.length >= 12 && ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) return 'webp';
  return undefined;
}

/** The format and declared size of a complete, well-framed page, or undefined. */
export function inspectPage(bytes: Uint8Array): PageSize | undefined {
  const format = sniffPageFormat(bytes);
  return format === 'png' ? inspectPng(bytes) : format === 'webp' ? inspectWebp(bytes) : undefined;
}

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array, start: number, end: number): number {
  if (crcTable === undefined) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** Bit depths each PNG colour type admits. */
const PNG_DEPTHS: Readonly<Record<number, readonly number[]>> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16]
};
const letter = (c: number): boolean => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
/**
 * Every chunk framed and its CRC correct; IHDR first and valid; a palette where the colour type needs
 * one; consecutive IDAT; IEND last with nothing after it. Unknown critical chunks are refused, since a
 * decoder cannot read past them.
 */
function inspectPng(bytes: Uint8Array): PageSize | undefined {
  let at = 8,
    first = true,
    width = 0,
    height = 0,
    colorType = -1,
    palette = false,
    idat: 0 | 1 | 2 = 0,
    ended = false;
  while (at < bytes.length) {
    if (ended || bytes.length - at < 12) return undefined;
    const length = u32be(bytes, at),
      type = at + 4,
      data = at + 8;
    if (length > 0x7fffffff || length > bytes.length - data - 4) return undefined;
    for (let k = 0; k < 4; k++) if (!letter(bytes[type + k]!)) return undefined;
    if (crc32(bytes, type, data + length) !== u32be(bytes, data + length)) return undefined;
    const name = fourcc(bytes, type);
    if (first) {
      if (name !== 'IHDR' || length !== 13) return undefined;
      width = u32be(bytes, data);
      height = u32be(bytes, data + 4);
      const depth = bytes[data + 8]!,
        color = bytes[data + 9]!;
      if (width === 0 || height === 0 || width > 0x7fffffff || height > 0x7fffffff) return undefined;
      if (!PNG_DEPTHS[color]?.includes(depth)) return undefined;
      if (bytes[data + 10] !== 0 || bytes[data + 11] !== 0 || bytes[data + 12]! > 1) return undefined;
      colorType = color;
      first = false;
    } else if (name === 'IHDR') return undefined;
    else if (name === 'PLTE') {
      if (palette || idat !== 0 || colorType === 0 || colorType === 4 || length === 0 || length > 768 || length % 3)
        return undefined;
      palette = true;
    } else if (name === 'IDAT') {
      if (idat === 2) return undefined;
      idat = 1;
    } else if (name === 'IEND') {
      if (length !== 0 || idat === 0) return undefined;
      ended = true;
    } else {
      if ((bytes[type]! & 0x20) === 0) return undefined;
      if (idat === 1) idat = 2;
    }
    at = data + length + 4;
  }
  if (!ended || (colorType === 3 && !palette)) return undefined;
  return { format: 'png', width, height };
}

/** The size a VP8 key frame or a VP8L header declares, or undefined. */
function bitstream(name: string, bytes: Uint8Array, data: number, size: number): PageSize | undefined {
  if (name === 'VP8L') {
    if (size < 5 || bytes[data] !== 0x2f) return undefined;
    const bits = u32le(bytes, data + 1);
    if (bits >>> 29 !== 0) return undefined;
    return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (size < 10) return undefined;
  const tag = u24le(bytes, data);
  // A still picture is one shown key frame whose first partition lies inside the chunk.
  if (tag & 1 || ((tag >>> 1) & 7) > 3 || !((tag >>> 4) & 1) || tag >>> 5 > size - 10) return undefined;
  if (bytes[data + 3] !== 0x9d || bytes[data + 4] !== 0x01 || bytes[data + 5] !== 0x2a) return undefined;
  const width = u16le(bytes, data + 6) & 0x3fff,
    height = u16le(bytes, data + 8) & 0x3fff;
  return width === 0 || height === 0 ? undefined : { format: 'webp', width, height };
}
/**
 * A RIFF file whose length is exactly its declared size, framed into padded chunks. The simple formats
 * hold one VP8 or VP8L chunk. The extended format starts with VP8X and holds one still image, with an
 * optional colour profile before it and alpha before a lossy image; an animation is refused rather
 * than read as its first frame. Metadata and unknown chunks are skipped, as decoders skip them.
 */
function inspectWebp(bytes: Uint8Array): PageSize | undefined {
  if (bytes.length < 20 || u32le(bytes, 4) !== bytes.length - 8) return undefined;
  let at = 12,
    first = true,
    canvas: { width: number; height: number } | undefined,
    image: PageSize | undefined,
    profile = false,
    alpha = false;
  while (at < bytes.length) {
    if (bytes.length - at < 8) return undefined;
    const name = fourcc(bytes, at),
      size = u32le(bytes, at + 4),
      data = at + 8,
      padded = size + (size & 1);
    if (padded > bytes.length - data || (size & 1 && bytes[data + size] !== 0)) return undefined;
    if (first) {
      first = false;
      if (name === 'VP8X') {
        // Reserved bits are ignored, as readers are told to; the animation flag is not.
        if (size !== 10 || bytes[data]! & 0x02) return undefined;
        canvas = { width: u24le(bytes, data + 4) + 1, height: u24le(bytes, data + 7) + 1 };
      } else if (name === 'VP8 ' || name === 'VP8L') {
        image = bitstream(name, bytes, data, size);
        if (image === undefined || data + padded !== bytes.length) return undefined;
      } else return undefined;
    } else if (name === 'VP8X' || name === 'ANIM' || name === 'ANMF') return undefined;
    else if (name === 'ICCP') {
      if (profile || alpha || image) return undefined;
      profile = true;
    } else if (name === 'ALPH') {
      if (alpha || image || size === 0) return undefined;
      alpha = true;
    } else if (name === 'VP8 ' || name === 'VP8L') {
      if (image || (alpha && name === 'VP8L')) return undefined;
      image = bitstream(name, bytes, data, size);
      if (image === undefined) return undefined;
    }
    at = data + padded;
  }
  if (image === undefined) return undefined;
  if (canvas && (canvas.width !== image.width || canvas.height !== image.height)) return undefined;
  return image;
}

// The standard SHA-256 constants are mathematical parameters, not imported code.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);
/** SHA-256 of exactly these bytes, as lowercase hexadecimal. */
export function sha256Bytes(bytes: Uint8Array): string {
  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ]);
  const w = new Uint32Array(64);
  const block = (source: Uint8Array, start: number): void => {
    for (let i = 0; i < 16; i++) {
      const j = start + i * 4;
      w[i] = (source[j]! << 24) | (source[j + 1]! << 16) | (source[j + 2]! << 8) | source[j + 3]!;
    }
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!,
        b = w[i - 2]!;
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let a = state[0]!,
      b = state[1]!,
      c = state[2]!,
      d = state[3]!,
      e = state[4]!,
      f = state[5]!,
      g = state[6]!,
      h = state[7]!;
    for (let i = 0; i < 64; i++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + s1 + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) >>> 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    state[0] = state[0]! + a;
    state[1] = state[1]! + b;
    state[2] = state[2]! + c;
    state[3] = state[3]! + d;
    state[4] = state[4]! + e;
    state[5] = state[5]! + f;
    state[6] = state[6]! + g;
    state[7] = state[7]! + h;
  };
  const whole = bytes.length - (bytes.length % 64);
  for (let start = 0; start < whole; start += 64) block(bytes, start);
  // The tail, the 0x80 marker and the length in bits fill one or two final blocks.
  const rest = bytes.length - whole,
    tail = new Uint8Array(rest < 56 ? 64 : 128);
  for (let i = 0; i < rest; i++) tail[i] = bytes[whole + i]!;
  tail[rest] = 0x80;
  const bits = bytes.length * 8;
  for (let i = 0; i < 8; i++) tail[tail.length - 1 - i] = Math.floor(bits / 2 ** (i * 8)) & 0xff;
  for (let start = 0; start < tail.length; start += 64) block(tail, start);
  return Array.from(state, word => word.toString(16).padStart(8, '0')).join('');
}

const MEDIA_TYPES: Readonly<Record<AtlasPageFormat, AtlasPageImage['mediaType']>> = {
  png: 'image/png',
  webp: 'image/webp'
};
/** The record a plan keeps of page bytes that passed inspection. */
export function pageImage(format: AtlasPageFormat, bytes: Uint8Array): AtlasPageImage {
  return {
    format,
    mediaType: MEDIA_TYPES[format],
    byteLength: bytes.length,
    sha256: sha256Bytes(bytes),
    hashVerification: 'computed_from_bytes'
  };
}
