// SPDX-License-Identifier: Apache-2.0
// Reads BC blocks on the CPU, for devices without those formats and for measuring an encoder. Written from the block
// descriptions of the Khronos Data Format Specification 1.3, sections "BC1" to "BC7".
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
/** The 64 ways a block is split in two, one bit a texel, first texel lowest. BC6H knows the first 32. */
const SHAPES = /* @__PURE__ */ Uint16Array.from([
  0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00,
  0xfff0, 0xf000, 0xf710, 0x008e, 0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c,
  0x17e8, 0x0ff0, 0x718e, 0x399c, 0xaaaa, 0xf0f0, 0x5a5a, 0x33cc, 0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8,
  0x324c, 0x3bdc, 0x6996, 0xc33c, 0x9966, 0x0660, 0x0272, 0x04e4, 0x4e40, 0x2720, 0xc936, 0x936c, 0x39c6, 0x639c,
  0x9336, 0x9cc6, 0x817e, 0xe718, 0xccf0, 0x0fcc, 0x7744, 0xee22
]);
/** The texel of the second region whose index is stored one bit short. */
const ANCHORS = /* @__PURE__ */ Uint8Array.from([
  15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2, 15,
  15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15
]);
const WEIGHTS3 = /* @__PURE__ */ Uint8Array.from([0, 9, 18, 27, 37, 46, 55, 64]);
const WEIGHTS4 = /* @__PURE__ */ Uint8Array.from([0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64]);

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

/** The 64 ways a BC7 block is split in three, two bits a texel, first texel lowest. */
const THIRDS = /* @__PURE__ */ Uint32Array.from([
  0xaa685050, 0x6a5a5040, 0x5a5a4200, 0x5450a0a8, 0xa5a50000, 0xa0a05050, 0x5555a0a0, 0x5a5a5050, 0xaa550000,
  0xaa555500, 0xaaaa5500, 0x90909090, 0x94949494, 0xa4a4a4a4, 0xa9a59450, 0x2a0a4250, 0xa5945040, 0x0a425054,
  0xa5a5a500, 0x55a0a0a0, 0xa8a85454, 0x6a6a4040, 0xa4a45000, 0x1a1a0500, 0x0050a4a4, 0xaaa59090, 0x14696914,
  0x69691400, 0xa08585a0, 0xaa821414, 0x50a4a450, 0x6a5a0200, 0xa9a58000, 0x5090a0a8, 0xa8a09050, 0x24242424,
  0x00aa5500, 0x24924924, 0x24499224, 0x50a50a50, 0x500aa550, 0xaaaa4444, 0x66660000, 0xa5a0a5a0, 0x50a050a0,
  0x69286928, 0x44aaaa44, 0x66666600, 0xaa444444, 0x54a854a8, 0x95809580, 0x96969600, 0xa85454a8, 0x80959580,
  0xaa141414, 0x96960000, 0xaaaa1414, 0xa05050a0, 0xa0a5a5a0, 0x96000000, 0x40804080, 0xa9a8a9a8, 0xaaaaaa44, 0x2a4a5254
]);
/** The texels of the second and the third region whose index is stored one bit short. */
const THIRD_ANCHORS = [
  Uint8Array.from([
    3, 3, 15, 15, 8, 3, 15, 15, 8, 8, 6, 6, 6, 5, 3, 3, 3, 3, 8, 15, 3, 3, 6, 10, 5, 8, 8, 6, 8, 5, 15, 15, 8, 15, 3, 5,
    6, 10, 8, 15, 15, 3, 15, 5, 15, 15, 15, 15, 3, 15, 5, 5, 5, 8, 5, 10, 5, 10, 8, 13, 15, 12, 3, 3
  ]),
  Uint8Array.from([
    15, 8, 8, 3, 15, 15, 3, 8, 15, 15, 15, 15, 15, 15, 15, 8, 15, 8, 15, 3, 15, 8, 15, 8, 3, 15, 6, 10, 15, 15, 10, 8,
    15, 3, 15, 10, 10, 8, 9, 10, 6, 15, 8, 15, 3, 6, 6, 8, 15, 3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 15, 15, 8
  ])
] as const;
const WEIGHTS2 = /* @__PURE__ */ Uint8Array.from([0, 21, 43, 64]);
/**
 * What each BC7 mode stores: regions, shape bits, rotation bits, a bit that swaps the two sets of indices, colour and
 * alpha bits of an end value, lowest bits kept apart for each region, and bits of the two sets of indices.
 */
const BC7_MODES: readonly (readonly number[])[] = [
  [3, 4, 0, 0, 4, 0, 2, 3, 0],
  [2, 6, 0, 0, 6, 0, 1, 3, 0],
  [3, 6, 0, 0, 5, 0, 0, 2, 0],
  [2, 6, 0, 0, 7, 0, 2, 2, 0],
  [1, 0, 2, 1, 5, 6, 0, 2, 3],
  [1, 0, 2, 0, 7, 8, 0, 2, 2],
  [1, 0, 0, 0, 7, 7, 2, 4, 0],
  [2, 6, 0, 0, 5, 5, 2, 2, 0]
];
const bc7Ends = new Uint8Array(24),
  bc7Low = new Uint8Array(6),
  bc7Picks = [new Uint8Array(16), new Uint8Array(16)] as const;
/** Decode one 16-byte BC7 block into 16 RGBA8 texels. */
function decodeBc7Block(source: Uint8Array, at: number, out: Uint8Array): void {
  const first = source[at]!;
  // The reserved mode is transparent black.
  if (first === 0) {
    out.fill(0);
    return;
  }
  const mode = 31 - Math.clz32(first & -first),
    [regions, shapeBits, turnBits, swapBits, colourBits, alphaBits, lowBits, bits, moreBits] = BC7_MODES[mode]! as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number
    ];
  let position = mode + 1;
  const take = (count: number): number => {
    let value = 0;
    for (let i = 0; i < count; i++, position++) value |= ((source[at + (position >> 3)]! >> (position & 7)) & 1) << i;
    return value;
  };
  const shape = take(shapeBits),
    turn = take(turnBits),
    swap = take(swapBits),
    count = regions * 2;
  for (let c = 0; c < 4; c++)
    for (let end = 0; end < count; end++) bc7Ends[end * 4 + c] = c < 3 ? take(colourBits) : take(alphaBits);
  if (lowBits === 2) for (let end = 0; end < count; end++) bc7Low[end] = take(1);
  else if (lowBits === 1)
    for (let region = 0; region < regions; region++) bc7Low.fill(take(1), region * 2, region * 2 + 2);
  for (let end = 0; end < count; end++)
    for (let c = 0; c < 4; c++) {
      let width = c < 3 ? colourBits : alphaBits,
        value = bc7Ends[end * 4 + c]!;
      if (width === 0) {
        bc7Ends[end * 4 + c] = 255;
        continue;
      }
      if (lowBits > 0) {
        value = (value << 1) | bc7Low[end]!;
        width++;
      }
      value <<= 8 - width;
      bc7Ends[end * 4 + c] = value | (value >> width);
    }
  const regionOf = (i: number): number =>
    regions === 1 ? 0 : regions === 2 ? (SHAPES[shape]! >> i) & 1 : (THIRDS[shape]! >>> (i * 2)) & 3;
  const [picks, morePicks] = bc7Picks;
  for (let i = 0; i < 16; i++) {
    const short =
      i === 0 ||
      (regions === 2 && i === ANCHORS[shape]!) ||
      (regions === 3 && (i === THIRD_ANCHORS[0][shape]! || i === THIRD_ANCHORS[1][shape]!));
    picks[i] = take(short ? bits - 1 : bits);
  }
  if (moreBits > 0) for (let i = 0; i < 16; i++) morePicks[i] = take(i === 0 ? moreBits - 1 : moreBits);
  const weigh = (width: number, pick: number): number =>
    (width === 2 ? WEIGHTS2 : width === 3 ? WEIGHTS3 : WEIGHTS4)[pick]!;
  for (let i = 0; i < 16; i++) {
    const from = regionOf(i) * 8,
      one = weigh(bits, picks[i]!),
      other = moreBits > 0 ? weigh(moreBits, morePicks[i]!) : one,
      colour = swap ? other : one,
      alpha = swap ? one : other;
    for (let c = 0; c < 4; c++) {
      const weight = c < 3 ? colour : alpha;
      out[i * 4 + c] = (bc7Ends[from + c]! * (64 - weight) + bc7Ends[from + 4 + c]! * weight + 32) >> 6;
    }
    if (turn > 0) {
      const kept = out[i * 4 + 3]!;
      out[i * 4 + 3] = out[i * 4 + turn - 1]!;
      out[i * 4 + turn - 1] = kept;
    }
  }
}
const colours = new Uint8Array(16);
/** Decode one 8-byte BC1 block into 16 RGBA8 texels; `four` keeps the four-colour table, as BC3 does. */
function decodeBc1Block(source: Uint8Array, at: number, four: boolean, out: Uint8Array): void {
  const a = source[at]! | (source[at + 1]! << 8),
    b = source[at + 2]! | (source[at + 3]! << 8);
  for (let end = 0; end < 2; end++) {
    const value = end === 0 ? a : b,
      red = value >> 11,
      green = (value >> 5) & 63,
      blue = value & 31;
    colours[end * 4] = (red << 3) | (red >> 2);
    colours[end * 4 + 1] = (green << 2) | (green >> 4);
    colours[end * 4 + 2] = (blue << 3) | (blue >> 2);
  }
  const whole = four || a > b;
  for (let c = 0; c < 3; c++) {
    const x = colours[c]!,
      y = colours[4 + c]!;
    colours[8 + c] = Math.round(whole ? (x * 2 + y) / 3 : (x + y) / 2);
    colours[12 + c] = whole ? Math.round((x + y * 2) / 3) : 0;
  }
  colours[3] = colours[7] = colours[11] = 255;
  colours[15] = whole ? 255 : 0;
  for (let i = 0; i < 16; i++) {
    const pick = (source[at + 4 + (i >> 2)]! >> ((i & 3) * 2)) & 3;
    for (let c = 0; c < 4; c++) out[i * 4 + c] = colours[pick * 4 + c]!;
  }
}
/** RGBA8 rows of a BC1, BC3 or BC7 level, for the small levels of a streamed picture on a device without the format. */
export function decodeColorBlocks3D(
  format: 'bc1' | 'bc3' | 'bc7',
  width: number,
  height: number,
  blocks: Uint8Array
): Uint8Array {
  const out = new Uint8Array(width * height * 4),
    block = new Uint8Array(64),
    palette = new Float64Array(8),
    alpha = new Float64Array(16);
  eachBlock(
    width,
    height,
    at => {
      if (format === 'bc7') decodeBc7Block(blocks, at, block);
      else if (format === 'bc1') decodeBc1Block(blocks, at / 2, false, block);
      else {
        decodeBc4Block3D(blocks, at, palette, alpha);
        decodeBc1Block(blocks, at + 8, true, block);
        for (let i = 0; i < 16; i++) block[i * 4 + 3] = Math.round(alpha[i]!);
      }
    },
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
