import { copyCompressedImageData2DBlocks, copyImageData2DPixels, isCompressedImageData2D } from '@egret/contracts';
import type { CompressedImageData2D, ImageData2D } from '@egret/contracts';
import { decodeSRGBByte } from '@egret/contracts';
/** Selected sRGB transfer. Alpha and tint coefficients are never gamma converted. */
export function decodeSharedSRGB(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}
/** The linear-light value of an sRGB byte, from the written table: the same number in every JavaScript engine. */
export function decodeSharedSRGBByte(code: number): number {
  return decodeSRGBByte(code);
}
/** The recipe and target a frame records for each blend space. */
export const SHARED_BLEND_RECIPES_2D = Object.freeze({
  linear: Object.freeze({
    colorRecipe: 'egret.linear-srgb-pma/1',
    targetRepresentation: 'egret.srgb-pma8-target/1'
  } as const),
  srgb: Object.freeze({
    colorRecipe: 'egret.srgb-pma/1',
    targetRepresentation: 'egret.encoded-srgb-pma8-target/1'
  } as const)
});
/** The blend space of a frame whose recipe and target agree, or undefined. */
export function sharedBlendSpace2D(frame: {
  readonly colorRecipe: string;
  readonly targetRepresentation: string;
}): 'linear' | 'srgb' | undefined {
  for (const space of ['linear', 'srgb'] as const) {
    const recipe = SHARED_BLEND_RECIPES_2D[space];
    if (frame.colorRecipe === recipe.colorRecipe && frame.targetRepresentation === recipe.targetRepresentation)
      return space;
  }
  return undefined;
}
/**
 * Why a Host refuses a frame for its blend space and output alpha: `profile` when the frame was made for another
 * target, `invalid` when an opaque frame clears to less than full alpha, or undefined when it draws the frame.
 */
export function sharedFrameProfileRefusal2D(
  frame: {
    readonly colorRecipe: string;
    readonly targetRepresentation: string;
    readonly outputAlpha: string;
    readonly outputRepresentation: string;
    readonly clearAlpha: number;
  },
  blendSpace: 'linear' | 'srgb',
  outputAlpha: 'premultiplied' | 'opaque'
): 'profile' | 'invalid' | undefined {
  if (
    sharedBlendSpace2D(frame) !== blendSpace ||
    frame.outputAlpha !== outputAlpha ||
    frame.outputRepresentation !==
      (outputAlpha === 'opaque' ? 'egret.srgb-opaque-unorm8/1' : 'egret.srgb-premultiplied-unorm8/1')
  )
    return 'profile';
  if (outputAlpha === 'opaque' && frame.clearAlpha !== 1) return 'invalid';
  return undefined;
}
/**
 * The 0-to-1 value a target of the blend space holds for a channel byte of a colour: its linear light, or the
 * byte as it is written in a target that mixes the codes.
 */
export function sharedTargetChannel2D(space: 'linear' | 'srgb', code: number): number {
  return space === 'srgb' ? (code & 255) / 255 : decodeSRGBByte(code);
}
export function encodeSharedSRGB(value: number): number {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
}
const caps = Object.freeze(
  Array.from({ length: 256 }, (_, alpha) => {
    let code = 0;
    while (code < 255 && decodeSharedSRGB((code + 1) / 255) <= alpha / 255) code++;
    return code;
  })
);
// All alpha and channel inputs are bytes. Precompute the exact scalar rule once. premultiplyImageData2D of
// @egret/contracts applies the same rule for a build tool that compresses a page; tests/rendering/shared-page-
// premultiply.test.mjs holds the two equal for every alpha and channel byte.
const premultipliedSrgb = new Uint8Array(256 * 256);
for (let alpha = 0; alpha < 256; alpha++) {
  const a = alpha / 255,
    cap = caps[alpha]!;
  for (let code = 0; code < 256; code++)
    premultipliedSrgb[(alpha << 8) | code] = Math.min(
      cap,
      Math.floor(255 * encodeSharedSRGB(a * decodeSharedSRGB(code / 255)) + 0.5)
    );
}
// The alpha whose pixels the rule leaves as they are. That the row of full alpha gives every code back is read from the
// table, so that a table that said otherwise would be followed; 256 is the alpha of no pixel.
const keptAlpha = premultipliedSrgb.subarray(255 << 8).every((value, code) => value === code) ? 255 : 256;
/**
 * How many levels a page of this size has when it carries its smaller copies: the page itself, then each copy
 * half as large, rounded down and never below one texel, down to one texel.
 */
export function sharedPageLevels2D(width: number, height: number): number {
  return 1 + Math.floor(Math.log2(Math.max(width, height)));
}
/** The size of each level of a page, and where its bytes start in the page's bytes. */
export function sharedPageLevelLayout2D(
  width: number,
  height: number,
  levels: number
): { width: number; height: number; offset: number }[] {
  const layout: { width: number; height: number; offset: number }[] = [];
  let offset = 0;
  for (let level = 0; level < levels; level++) {
    const w = Math.max(1, width >> level),
      h = Math.max(1, height >> level);
    layout.push({ width: w, height: h, offset });
    offset += 4 * w * h;
  }
  return layout;
}
/** The bytes of a page with `levels` levels: the page's own, then those of each smaller copy after it. */
export function sharedPageChainBytes2D(width: number, height: number, levels: number): number {
  const layout = sharedPageLevelLayout2D(width, height, levels),
    last = layout[layout.length - 1]!;
  return last.offset + 4 * last.width * last.height;
}
const roundedCode = (value: number): number => Math.floor(255 * encodeSharedSRGB(value) + 0.5);
// A mean of light is encoded by looking up which code it reaches, with no power taken for a texel. The numbers are
// made on first use: only a page with smaller copies needs them.
interface MeanEncoder {
  /** The code of four equal texels of each code. */
  readonly equal: Uint8Array;
  /** The least light that rounds to each code; the last one is never reached. */
  readonly least: Float64Array;
  /** The highest code that light of each 4096th reaches at its start. */
  readonly start: Uint8Array;
}
let meanEncoder: MeanEncoder | undefined;
function readMeanEncoder(): MeanEncoder {
  if (meanEncoder) return meanEncoder;
  const equal = new Uint8Array(256),
    least = new Float64Array(257).fill(Infinity),
    start = new Uint8Array(4097);
  least[0] = 0;
  for (let code = 0; code < 256; code++) {
    const light = decodeSRGBByte(code);
    equal[code] = roundedCode((light + light + light + light) / 4);
    if (code === 0) continue;
    // Halve the interval until no number lies between its ends.
    let below = least[code - 1]!,
      reached = 1;
    for (;;) {
      const middle = below + (reached - below) / 2;
      if (middle <= below || middle >= reached) break;
      if (roundedCode(middle) >= code) reached = middle;
      else below = middle;
    }
    least[code] = reached;
  }
  for (let i = 0, code = 0; i <= 4096; i++) {
    while (least[code + 1]! <= i / 4096) code++;
    start[i] = code;
  }
  return (meanEncoder = { equal, least, start });
}
/**
 * Writes each smaller level from the one before it. A texel of a level is the mean of the two by two texels of
 * the level above it that it covers, in linear light with alpha premultiplied, then encoded as the page is.
 * A level above that is one texel wide or high gives that texel twice. An odd last row or column of a level
 * is left out of the next, as a GPU leaves it out when it makes the levels itself.
 */
function fillSharedLevels2D(chain: Uint8Array, width: number, height: number, levels: number): void {
  const layout = sharedPageLevelLayout2D(width, height, levels);
  for (let level = 1; level < levels; level++) fillSharedLevel2D(chain, layout[level - 1]!, chain, layout[level]!);
}
type PageLevel2D = ReturnType<typeof sharedPageLevelLayout2D>[number];
function fillSharedLevel2D(source: Uint8Array, above: PageLevel2D, target: Uint8Array, here: PageLevel2D): void {
  const { equal, least, start } = readMeanEncoder(),
    right = above.width > 1 ? 4 : 0;
  for (let y = 0; y < here.height; y++) {
    const upper = above.offset + 4 * above.width * Math.min(2 * y, above.height - 1),
      lower = above.offset + 4 * above.width * Math.min(2 * y + 1, above.height - 1);
    let out = here.offset + 4 * y * here.width;
    for (let x = 0; x < here.width; x++, out += 4) {
      const p = upper + 8 * x,
        q = p + right,
        r = lower + 8 * x,
        s = r + right;
      const alpha = (source[p + 3]! + source[q + 3]! + source[r + 3]! + source[s + 3]! + 2) >> 2,
        cap = caps[alpha]!;
      for (let channel = 0; channel < 3; channel++) {
        const a = source[p + channel]!,
          b = source[q + channel]!,
          c = source[r + channel]!,
          d = source[s + channel]!;
        let code: number;
        if (a === b && a === c && a === d) code = equal[a]!;
        else {
          const light = (decodeSRGBByte(a) + decodeSRGBByte(b) + decodeSRGBByte(c) + decodeSRGBByte(d)) / 4;
          code = start[Math.floor(4096 * light)]!;
          while (light >= least[code + 1]!) code++;
        }
        target[out + channel] = code < cap ? code : cap;
      }
      target[out + 3] = alpha;
    }
  }
}
/**
 * The bytes of a converted page at half its width and height, with the smaller copies after it when the page has
 * them: what a Host holds of a page its device has no room for. The half is the page's own first smaller copy.
 */
export function halveSharedPagePixels(
  pixels: Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
  levels: number
): Uint8Array<ArrayBuffer> {
  const half = 4 * width * height;
  if (levels > 1) return pixels.subarray(half);
  // Only the half is allocated: this runs where memory is short already.
  const [whole, smaller] = sharedPageLevelLayout2D(width, height, 2),
    target = new Uint8Array(4 * smaller!.width * smaller!.height);
  fillSharedLevel2D(pixels, whole!, target, { ...smaller!, offset: 0 });
  return target;
}
/** The size and the levels of a page at half its width and height, or undefined for one that is not halved. */
export function sharedHalfPage2D(
  image: ImageData2D | CompressedImageData2D,
  levels: number
): { readonly width: number; readonly height: number; readonly levels: number; readonly bytes: number } | undefined {
  // Blocks cannot be made smaller, and a page this small gives a device no room worth the look of it.
  if (image.format !== 'rgba8unorm' || image.width < 2 || image.height < 2 || image.width * image.height < 16384)
    return undefined;
  const width = image.width >> 1,
    height = image.height >> 1,
    kept = Math.max(1, levels - 1);
  return { width, height, levels: kept, bytes: sharedPageChainBytes2D(width, height, kept) };
}
/** Plain Host-owned observation only; no allocator, callback or resource authority. */
export interface SharedPageCopyDiagnostics2D {
  canonicalBytes: number;
  scratchBytes: number;
  highCanonicalBytes: number;
  highScratchBytes: number;
  highTemporaryBytes: number;
  saturated: boolean;
}
function sampleCopy(diagnostics: SharedPageCopyDiagnostics2D): void {
  diagnostics.highCanonicalBytes = Math.max(diagnostics.highCanonicalBytes, diagnostics.canonicalBytes);
  diagnostics.highScratchBytes = Math.max(diagnostics.highScratchBytes, diagnostics.scratchBytes);
  const excess = diagnostics.canonicalBytes > Number.MAX_SAFE_INTEGER - diagnostics.scratchBytes;
  if (excess) diagnostics.saturated = true;
  diagnostics.highTemporaryBytes = Math.max(
    diagnostics.highTemporaryBytes,
    excess ? Number.MAX_SAFE_INTEGER : diagnostics.canonicalBytes + diagnostics.scratchBytes
  );
}
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
/**
 * Premultiplies the first `length` bytes where they are. An opaque pixel is already what the rule gives, so an opaque
 * page is only read.
 */
function premultiplyInPlace(bytes: Uint8Array<ArrayBuffer>, length: number): void {
  if (LITTLE_ENDIAN && bytes.byteOffset % 4 === 0) {
    const words = new Int32Array(bytes.buffer, bytes.byteOffset, length / 4);
    let i = 0;
    while (i < words.length) {
      if (words[i]! >>> 24 === keptAlpha) {
        i++;
        continue;
      }
      // Opaque pixels come in runs, and so do the others: sixteen at a time without asking, where alphas differ.
      for (const end = Math.min(i + 16, words.length); i < end; i++) {
        const word = words[i]!,
          row = (word >>> 24) << 8;
        words[i] =
          (row << 16) |
          (premultipliedSrgb[row | ((word >>> 16) & 255)]! << 16) |
          (premultipliedSrgb[row | ((word >>> 8) & 255)]! << 8) |
          premultipliedSrgb[row | (word & 255)]!;
      }
    }
    return;
  }
  for (let offset = 0; offset < length; offset += 4) {
    const row = bytes[offset + 3]! << 8;
    if (row === keptAlpha << 8) continue;
    bytes[offset] = premultipliedSrgb[row | bytes[offset]!]!;
    bytes[offset + 1] = premultipliedSrgb[row | bytes[offset + 1]!]!;
    bytes[offset + 2] = premultipliedSrgb[row | bytes[offset + 2]!]!;
  }
}

/** Converts rows of straight pixels to those of a page, where they are. */
export function premultiplySharedRows(rows: Uint8Array<ArrayBuffer>): void {
  premultiplyInPlace(rows, rows.byteLength);
}
type CopyRows = (
  image: ImageData2D,
  y: number,
  rows: number,
  x?: number,
  width?: number
) => Uint8Array<ArrayBuffer> | undefined;
interface Region2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
type Changes = (
  image: object,
  since: number
) => { readonly version: number; readonly rects: readonly Region2D[] | undefined } | undefined;
const capabilities = copyImageData2DPixels as unknown as { readonly [key: symbol]: unknown };
const copyRows = capabilities[Symbol.for('egret.contracts.imageData2D.rows')] as CopyRows | undefined;
const changes = capabilities[Symbol.for('egret.contracts.imageData2D.changes')] as Changes | undefined;
const heldBytes = capabilities[Symbol.for('egret.contracts.imageData2D.heldBytes')] as
  | ((image: ImageData2D) => number)
  | undefined;
/** Bytes an image keeps in memory: none for one that reads its pixels again when they are asked for. */
export const sharedPageSourceBytes = (image: ImageData2D | CompressedImageData2D): number =>
  isCompressedImageData2D(image) ? image.byteLength : (heldBytes?.(image) ?? image.byteLength);
/** What was written to an image since a version of it; undefined for one whose pixels never change. */
export function sharedPageChanges(image: object, since: number): ReturnType<Changes> {
  return changes?.(image, since);
}
/** The converted pixels of one rectangle of a writable image, whose pixels are in memory. */
export function copySharedPageRegion(
  image: ImageData2D,
  { x, y, width, height }: Region2D,
  encoding: 'page' | 'data'
): Uint8Array<ArrayBuffer> {
  const copy = copyRows!(image, y, height, x, width)!;
  if (encoding === 'page') premultiplySharedRows(copy);
  return copy;
}
/** Whole rows of a page of one level, converted, or undefined for an image whose pixels are read whole. */
export function copySharedPageRows(image: ImageData2D, y: number, rows: number): Uint8Array<ArrayBuffer> | undefined {
  const copy = copyRows?.(image, y, rows);
  if (copy) premultiplySharedRows(copy);
  return copy;
}

/**
 * The bytes a Host uploads for a page: a copy of its pixels, converted where they lie, and each smaller copy after
 * them when the page has levels, for which the copy is held beside the whole page while it is moved. A compressed
 * page is already in the page's colours: its blocks are copied as they are, and it has one level. So are the bytes of
 * an image held as `data`.
 */
export function copySharedPagePixels(
  image: ImageData2D | CompressedImageData2D,
  diagnostics?: SharedPageCopyDiagnostics2D,
  levels = 1,
  encoding: 'page' | 'data' = 'page'
): Uint8Array<ArrayBuffer> {
  if ((encoding === 'data' || isCompressedImageData2D(image)) && levels !== 1)
    throw new RangeError('A compressed page has one level, and so has one of data');
  const copy = isCompressedImageData2D(image) ? copyCompressedImageData2DBlocks(image) : copyImageData2DPixels(image);
  if (levels === 1) {
    if (diagnostics) {
      diagnostics.canonicalBytes += copy.byteLength;
      sampleCopy(diagnostics);
    }
    if (!isCompressedImageData2D(image) && encoding === 'page') premultiplyInPlace(copy, copy.byteLength);
    return copy;
  }
  let chain: Uint8Array<ArrayBuffer> | undefined;
  if (diagnostics) {
    diagnostics.scratchBytes += copy.byteLength;
    sampleCopy(diagnostics);
  }
  try {
    chain = new Uint8Array(sharedPageChainBytes2D(image.width, image.height, levels));
    if (diagnostics) {
      diagnostics.canonicalBytes += chain.byteLength;
      sampleCopy(diagnostics);
    }
    chain.set(copy);
    premultiplyInPlace(chain, copy.byteLength);
    fillSharedLevels2D(chain, image.width, image.height, levels);
    return chain;
  } catch (cause) {
    if (diagnostics && chain) diagnostics.canonicalBytes -= chain.byteLength;
    throw cause;
  } finally {
    if (diagnostics) diagnostics.scratchBytes -= copy.byteLength;
  }
}
