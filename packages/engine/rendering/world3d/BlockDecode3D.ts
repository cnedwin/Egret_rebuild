// SPDX-License-Identifier: Apache-2.0
// Reads BC5 and BC6H blocks on the CPU, for devices without those formats and for measuring an encoder. Written from
// the block descriptions of the Khronos Data Format Specification 1.3, sections "BC5" and "BC6H" (BPTC float).
import { World3DError } from './core3D.js';
import type { CompressedPixels3D, HalfFloatPixels3D, TexturePixels3D } from './Texture3D.js';

/** The eight values of one BC4 block, 0 to 255, unrounded; `out` takes them in index order. */
function bc4Palette(a: number, b: number, out: Float64Array): void {
  out[0] = a;
  out[1] = b;
  if (a > b) for (let i = 1; i < 7; i++) out[i + 1] = ((7 - i) * a + i * b) / 7;
  else {
    for (let i = 1; i < 5; i++) out[i + 1] = ((5 - i) * a + i * b) / 5;
    out[6] = 0;
    out[7] = 255;
  }
}
/** Decode one 8-byte single-channel block into 16 values from 0 to 255, rows from the top. */
export function decodeBc4Block3D(source: Uint8Array, at: number, palette: Float64Array, out: Float64Array): void {
  bc4Palette(source[at]!, source[at + 1]!, palette);
  // 48 bits of 3-bit indices, read as two halves of eight texels.
  for (let half = 0; half < 2; half++) {
    let bits = source[at + 2 + half * 3]! | (source[at + 3 + half * 3]! << 8) | (source[at + 4 + half * 3]! << 16);
    for (let i = 0; i < 8; i++) {
      out[half * 8 + i] = palette[bits & 7]!;
      bits >>= 3;
    }
  }
}

/*
 * Where each mode keeps its endpoint bits. Endpoints are w and x of the first region, y and z of the second, in r, g
 * and b. A field is `channel endpoint high low`, the bits it holds, stored lowest first; a field whose first number
 * is the smaller is stored highest bit first. The shape number, for two regions, follows the fields.
 */
interface Bc6hMode {
  /** Bits of the base endpoint, and of the other endpoints in r, g and b. */
  readonly base: number;
  readonly delta: readonly [number, number, number];
  /** The other endpoints are differences from the first. */
  readonly relative: boolean;
  readonly regions: 1 | 2;
  /** Endpoint (0 to 11: channel + 3 * endpoint) and bit, for each stored bit after the mode bits. */
  readonly bits: Uint8Array;
}
function mode(
  regions: 1 | 2,
  relative: boolean,
  base: number,
  delta: readonly [number, number, number],
  fields: string
): Bc6hMode {
  const bits: number[] = [];
  for (const field of fields.split(' ')) {
    const [, channel, endpoint, first, last] = /^([rgb])([wxyz])(\d+)(?:-(\d+))?$/.exec(field)!;
    const slot = 'rgb'.indexOf(channel!) + 3 * 'wxyz'.indexOf(endpoint!),
      from = Number(first),
      to = Number(last ?? first);
    for (let bit = from; ; bit += to > from ? 1 : -1) {
      bits.push(slot * 16 + bit);
      if (bit === to) break;
    }
  }
  return { base, delta, relative, regions, bits: Uint8Array.from(bits) };
}
/** Modes by the value of their mode bits: two bits for 0 and 1, five for the others; other values are reserved. */
const MODES: Readonly<Record<number, Bc6hMode>> = {
  0: mode(
    2,
    true,
    10,
    [5, 5, 5],
    'gy4 by4 bz4 rw0-9 gw0-9 bw0-9 rx0-4 gz4 gy0-3 gx0-4 bz0 gz0-3 bx0-4 bz1 by0-3 ry0-4 bz2 rz0-4 bz3'
  ),
  1: mode(
    2,
    true,
    7,
    [6, 6, 6],
    'gy5 gz4 gz5 rw0-6 bz0 bz1 by4 gw0-6 by5 bz2 gy4 bw0-6 bz3 bz5 bz4 rx0-5 gy0-3 gx0-5 gz0-3 bx0-5 by0-3 ry0-5 rz0-5'
  ),
  2: mode(
    2,
    true,
    11,
    [5, 4, 4],
    'rw0-9 gw0-9 bw0-9 rx0-4 rw10 gy0-3 gx0-3 gw10 bz0 gz0-3 bx0-3 bw10 bz1 by0-3 ry0-4 bz2 rz0-4 bz3'
  ),
  6: mode(
    2,
    true,
    11,
    [4, 5, 4],
    'rw0-9 gw0-9 bw0-9 rx0-3 rw10 gz4 gy0-3 gx0-4 gw10 gz0-3 bx0-3 bw10 bz1 by0-3 ry0-3 bz0 bz2 rz0-3 gy4 bz3'
  ),
  10: mode(
    2,
    true,
    11,
    [4, 4, 5],
    'rw0-9 gw0-9 bw0-9 rx0-3 rw10 by4 gy0-3 gx0-3 gw10 bz0 gz0-3 bx0-4 bw10 by0-3 ry0-3 bz1 bz2 rz0-3 bz4 bz3'
  ),
  14: mode(
    2,
    true,
    9,
    [5, 5, 5],
    'rw0-8 by4 gw0-8 gy4 bw0-8 bz4 rx0-4 gz4 gy0-3 gx0-4 bz0 gz0-3 bx0-4 bz1 by0-3 ry0-4 bz2 rz0-4 bz3'
  ),
  18: mode(
    2,
    true,
    8,
    [6, 5, 5],
    'rw0-7 gz4 by4 gw0-7 bz2 gy4 bw0-7 bz3 bz4 rx0-5 gy0-3 gx0-4 bz0 gz0-3 bx0-4 bz1 by0-3 ry0-5 rz0-5'
  ),
  22: mode(
    2,
    true,
    8,
    [5, 6, 5],
    'rw0-7 bz0 by4 gw0-7 gy5 gy4 bw0-7 gz5 bz4 rx0-4 gz4 gy0-3 gx0-5 gz0-3 bx0-4 bz1 by0-3 ry0-4 bz2 rz0-4 bz3'
  ),
  26: mode(
    2,
    true,
    8,
    [5, 5, 6],
    'rw0-7 bz1 by4 gw0-7 by5 gy4 bw0-7 bz5 bz4 rx0-4 gz4 gy0-3 gx0-4 bz0 gz0-3 bx0-5 by0-3 ry0-4 bz2 rz0-4 bz3'
  ),
  30: mode(
    2,
    false,
    6,
    [6, 6, 6],
    'rw0-5 gz4 bz0 bz1 by4 gw0-5 gy5 by5 bz2 gy4 bw0-5 gz5 bz3 bz5 bz4 rx0-5 gy0-3 gx0-5 gz0-3 bx0-5 by0-3 ry0-5 rz0-5'
  ),
  3: mode(1, false, 10, [10, 10, 10], 'rw0-9 gw0-9 bw0-9 rx0-9 gx0-9 bx0-9'),
  7: mode(1, true, 11, [9, 9, 9], 'rw0-9 gw0-9 bw0-9 rx0-8 rw10 gx0-8 gw10 bx0-8 bw10'),
  11: mode(1, true, 12, [8, 8, 8], 'rw0-9 gw0-9 bw0-9 rx0-7 rw11-10 gx0-7 gw11-10 bx0-7 bw11-10'),
  15: mode(1, true, 16, [4, 4, 4], 'rw0-9 gw0-9 bw0-9 rx0-3 rw15-10 gx0-3 gw15-10 bx0-3 bw15-10')
};
/** The 32 ways a block is split in two, one bit a texel, first texel lowest. */
const SHAPES = Uint16Array.from([
  0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00,
  0xfff0, 0xf000, 0xf710, 0x008e, 0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c,
  0x17e8, 0x0ff0, 0x718e, 0x399c
]);
/** The texel of the second region whose index is stored one bit short. */
const ANCHORS = Uint8Array.from([
  15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2
]);
const WEIGHTS3 = Uint8Array.from([0, 9, 18, 27, 37, 46, 55, 64]);
const WEIGHTS4 = Uint8Array.from([0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64]);

const ends = new Int32Array(12);
/** Decode one 16-byte unsigned BC6H block into 16 RGBA half-float texels. */
export function decodeBc6hBlock3D(source: Uint8Array, at: number, out: Uint16Array): void {
  let position = 0;
  const take = (count: number): number => {
    let value = 0;
    for (let i = 0; i < count; i++, position++) value |= ((source[at + (position >> 3)]! >> (position & 7)) & 1) << i;
    return value;
  };
  let kind = take(2);
  if (kind > 1) kind |= take(3) << 2;
  const layout = MODES[kind];
  if (!layout) {
    // A reserved mode is opaque black.
    for (let i = 0; i < 16; i++) {
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 0;
      out[i * 4 + 3] = 0x3c00;
    }
    return;
  }
  ends.fill(0);
  for (const bit of layout.bits) ends[bit >> 4]! |= take(1) << (bit & 15);
  const { base, delta, relative, regions } = layout,
    mask = base === 16 ? 0xffff : (1 << base) - 1;
  const shape = regions === 2 ? take(5) : 0;
  for (let i = 0; i < regions * 6; i++) {
    let value = ends[i]!;
    if (relative && i >= 3) {
      const width = delta[i % 3]!;
      if (value & (1 << (width - 1))) value -= 1 << width;
      value = (value + ends[i % 3]!) & mask;
    }
    if (i >= 3 || !relative) ends[i] = value;
  }
  for (let i = 0; i < regions * 6; i++) {
    const value = ends[i]!;
    if (base < 15) ends[i] = value === 0 ? 0 : value === mask ? 0xffff : ((value << 16) + 0x8000) >> base;
  }
  const split = regions === 2 ? SHAPES[shape]! : 0,
    anchor = regions === 2 ? ANCHORS[shape]! : 0,
    width = regions === 2 ? 3 : 4,
    weights = regions === 2 ? WEIGHTS3 : WEIGHTS4;
  for (let i = 0; i < 16; i++) {
    const region = (split >> i) & 1,
      short = i === 0 || (region === 1 && i === anchor),
      weight = weights[take(short ? width - 1 : width)]!;
    for (let c = 0; c < 3; c++) {
      const a = ends[region * 6 + c]!,
        b = ends[region * 6 + 3 + c]!;
      // The scale by 31/64 keeps the largest value below infinity.
      out[i * 4 + c] = (((a * (64 - weight) + b * weight + 32) >> 6) * 31) >> 6;
    }
    out[i * 4 + 3] = 0x3c00;
  }
}

function eachBlock(
  width: number,
  height: number,
  decode: (at: number) => void,
  put: (texel: number, block: number) => void
): void {
  const columns = Math.ceil(width / 4),
    rows = Math.ceil(height / 4);
  for (let by = 0; by < rows; by++)
    for (let bx = 0; bx < columns; bx++) {
      decode((by * columns + bx) * 16);
      for (let y = 0; y < 4 && by * 4 + y < height; y++)
        for (let x = 0; x < 4 && bx * 4 + x < width; x++) put((by * 4 + y) * width + bx * 4 + x, y * 4 + x);
    }
}
function decodeBc5(width: number, height: number, blocks: Uint8Array): Uint8Array {
  const out = new Uint8Array(width * height * 4),
    palette = new Float64Array(8),
    red = new Float64Array(16),
    green = new Float64Array(16);
  eachBlock(
    width,
    height,
    at => {
      decodeBc4Block3D(blocks, at, palette, red);
      decodeBc4Block3D(blocks, at + 8, palette, green);
    },
    (texel, i) => {
      const x = red[i]! / 127.5 - 1,
        y = green[i]! / 127.5 - 1;
      out[texel * 4] = Math.round(red[i]!);
      out[texel * 4 + 1] = Math.round(green[i]!);
      out[texel * 4 + 2] = Math.round((Math.sqrt(Math.max(0, 1 - x * x - y * y)) + 1) * 127.5);
      out[texel * 4 + 3] = 255;
    }
  );
  return out;
}
function decodeBc6h(width: number, height: number, blocks: Uint8Array): Uint16Array {
  const out = new Uint16Array(width * height * 4),
    block = new Uint16Array(64);
  eachBlock(
    width,
    height,
    at => decodeBc6hBlock3D(blocks, at, block),
    (texel, i) => {
      for (let c = 0; c < 4; c++) out[texel * 4 + c] = block[i * 4 + c]!;
    }
  );
  return out;
}

/**
 * Decode BC5 to RGBA8 with the third direction of the normal worked out, or BC6H to half-float RGBA with every stored
 * level, on the calling thread. A device without the format draws the result as it would have drawn the blocks, in
 * four times the memory for BC5 and eight times for BC6H. `maxEdge` skips the levels that are larger, as far as the
 * chain has smaller ones. Decode while the game loads: a 1024 x 1024 level takes some tens of milliseconds.
 */
export function decodeBlockTexture3D(
  source: CompressedPixels3D,
  options: { readonly maxEdge?: number } = {}
): TexturePixels3D | HalfFloatPixels3D {
  if (source?.format !== 'bc5' && source?.format !== 'bc6h')
    throw new World3DError('WORLD3D_INPUT_INVALID', 'only bc5 and bc6h blocks are decoded here');
  const { maxEdge = Infinity } = options;
  if (!(maxEdge >= 1)) throw new World3DError('WORLD3D_INPUT_INVALID', 'maxEdge');
  let first = 0;
  while (first < source.levels.length - 1 && Math.max(source.width, source.height) >> first > maxEdge) first++;
  const size = (level: number): [number, number] => [
    Math.max(1, source.width >> level),
    Math.max(1, source.height >> level)
  ];
  const [width, height] = size(first);
  if (source.format === 'bc5') return { width, height, data: decodeBc5(width, height, source.levels[first]!) };
  const levels = source.levels.slice(first).map((level, i) => decodeBc6h(...size(first + i), level)),
    [data, ...mips] = levels;
  return { width, height, data: data!, ...(mips.length > 0 ? { mips } : {}) };
}
