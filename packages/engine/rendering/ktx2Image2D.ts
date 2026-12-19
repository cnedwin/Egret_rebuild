// SPDX-License-Identifier: Apache-2.0
// 2D pictures from KTX 2.0 files as the Egret content build writes them: one UASTC 4 x 4 level of sRGB colour,
// premultiplied by alpha as a 2D page holds it. A picture is transcoded to the first block format the Host samples,
// which keeps it compressed in GPU memory, or else to RGBA, whose colours are restored to straight alpha so that the
// page premultiplies them as it does every image. Errors carry neutral reasons; the browser entry turns them into
// Egret errors. Nothing here touches the DOM.
import { IMAGE_LIMITS_2D, createCompressedImageData2D, createImageData2D } from '@egret/contracts';
import type { CancellationSignal, CompressedImageData2D, CompressedImageFormat2D, ImageData2D } from '@egret/contracts';
import { readKtx2Page2D } from './ktx2Container.js';
import { Ktx2TranscodeError, abortedReason } from './ktx2Basis.js';
import type { Ktx2Transcoder } from './ktx2Basis.js';

/** The block formats of a 2D page, in the order a picture is transcoded to the first one the Host samples. */
const PAGE_FORMATS: readonly CompressedImageFormat2D[] = Object.freeze(['astc-4x4', 'bc7', 'etc2-rgba8']);

/** How a KTX2 picture is decoded: the transcoder, and the block formats the Host samples. */
export interface Ktx2ImageOptions2D {
  readonly transcoder: Ktx2Transcoder;
  /**
   * The block formats the Host samples, in any order. ASTC 4x4 is chosen first, then BC7, then ETC2 RGBA8; with none
   * of them the picture is decoded to RGBA.
   */
  readonly formats: readonly CompressedImageFormat2D[];
}
/** A decoded KTX2 picture. */
export interface Ktx2Image2D {
  /**
   * Blocks covering the picture with its sides rounded up to multiples of 4, as the file stores them, or the RGBA
   * pixels of the picture itself.
   */
  readonly image: CompressedImageData2D | ImageData2D;
  /** The size of the picture, which the image covers from its top-left corner. */
  readonly width: number;
  readonly height: number;
}
/** What a KTX2 picture is: its size and whether it stores alpha. */
export interface Ktx2ImageInfo2D {
  readonly width: number;
  readonly height: number;
  readonly hasAlpha: boolean;
}

function invalid(message: string, cause?: unknown): never {
  throw new Ktx2TranscodeError('invalid', message, cause === undefined ? undefined : { cause });
}
function output(message: string, cause?: unknown): never {
  throw new Ktx2TranscodeError('output', message, cause === undefined ? undefined : { cause });
}
function read(source: object, key: string, fail: (message: string, cause?: unknown) => never): unknown {
  try {
    return (source as Record<string, unknown>)[key];
  } catch (cause) {
    return fail(key + ' could not be read', cause);
  }
}

/** Checks a file as a 2D picture of the Egret content build and tells its size; it transcodes nothing. */
export function readKtx2ImageInfo2D(bytes: Uint8Array): Ktx2ImageInfo2D {
  if (!(bytes instanceof Uint8Array)) invalid('a KTX2 picture is a Uint8Array');
  const page = readKtx2Page2D(bytes, IMAGE_LIMITS_2D.maxSourceEdge, IMAGE_LIMITS_2D.maxSourcePixels);
  return Object.freeze({ width: page.width, height: page.height, hasAlpha: page.hasAlpha });
}

/** Reads the options once and returns the transcoder and the block format to transcode to, if any. */
function readOptions(options: unknown): { transcoder: Ktx2Transcoder; format: CompressedImageFormat2D | undefined } {
  if (typeof options !== 'object' || options === null) invalid('the options are an object');
  const transcoder = read(options, 'transcoder', invalid),
    formats = read(options, 'formats', invalid);
  if (
    (typeof transcoder !== 'object' && typeof transcoder !== 'function') ||
    transcoder === null ||
    typeof read(transcoder, 'transcode', invalid) !== 'function'
  )
    invalid('transcoder is not a KTX2 transcoder');
  if (!Array.isArray(formats)) invalid('formats is not an array');
  const listed: unknown[] = [...formats];
  for (const format of listed)
    if (typeof format !== 'string' || !(PAGE_FORMATS as readonly string[]).includes(format))
      invalid('formats names a format a 2D page does not take');
  return {
    transcoder: transcoder as Ktx2Transcoder,
    format: PAGE_FORMATS.find(format => listed.includes(format))
  };
}

/**
 * Decodes a KTX2 picture for a 2D page: to blocks of the first format of `options.formats` in the order ASTC 4x4,
 * BC7, ETC2 RGBA8, or to RGBA with straight alpha when it lists none. Blocks cover the picture rounded up to whole
 * blocks; `width` and `height` are the picture's own. A signal aborted before the picture is decoded rejects with its
 * reason.
 */
export async function transcodeKtx2Image2D(
  bytes: Uint8Array,
  options: Ktx2ImageOptions2D,
  signal?: CancellationSignal
): Promise<Ktx2Image2D> {
  const { transcoder, format } = readOptions(options);
  const { width, height } = readKtx2ImageInfo2D(bytes);
  const before = abortedReason(signal);
  if (before !== undefined) throw before.reason;
  const result: unknown = await transcoder.transcode(
    { file: bytes, target: format ?? 'rgba8', firstLevel: 0, levelCount: 1 },
    signal
  );
  const after = abortedReason(signal);
  if (after !== undefined) throw after.reason;
  if (typeof result !== 'object' || result === null) output('the transcoder returned no result');
  const levels = read(result, 'levels', output);
  if (read(result, 'width', output) !== width || read(result, 'height', output) !== height)
    output('the transcoder returned another size');
  if (!Array.isArray(levels) || levels.length !== 1 || !(levels[0] instanceof Uint8Array))
    output('the transcoder returned another number of levels');
  const level = levels[0] as Uint8Array<ArrayBuffer>;
  const blocksWide = Math.ceil(width / 4),
    blocksHigh = Math.ceil(height / 4);
  const expected = format === undefined ? width * height * 4 : blocksWide * blocksHigh * 16;
  if (level.byteLength !== expected) output('the transcoder returned ' + level.byteLength + ' bytes for ' + expected);
  let image: CompressedImageData2D | ImageData2D;
  try {
    image =
      format === undefined
        ? createImageData2D({ width, height, pixels: restoreStraightAlpha2D(level.slice()) })
        : createCompressedImageData2D({ width: blocksWide * 4, height: blocksHigh * 4, format, blocks: level });
  } catch (cause) {
    output('the transcoded bytes do not make an image', cause);
  }
  return Object.freeze({ image, width, height });
}

// The transfer functions of the page rule, written as the contracts write them: a restored colour premultiplies
// back to the code it came from.
const decode = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const encode = (value: number): number => (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
// Built on first use, as the page's own table: a game that never decodes to RGBA does not pay for it.
let straightTable: Uint8Array | undefined;

function restoreTable(): Uint8Array {
  if (straightTable !== undefined) return straightTable;
  const built = new Uint8Array(256 * 256);
  for (let alpha = 1; alpha < 256; alpha++) {
    const a = alpha / 255;
    for (let code = 0; code < 256; code++)
      built[(alpha << 8) | code] = Math.floor(255 * encode(Math.min(1, decode(code / 255) / a)) + 0.5);
  }
  return (straightTable = built);
}

/**
 * Restores RGBA page bytes, `egret.alpha8-capped-srgb-pma8/1`, to straight sRGB colour in place, and returns them:
 * each colour is decoded to linear light, divided by alpha there and encoded back to sRGB, a light above alpha giving
 * full colour, and a transparent pixel is zero. A colour of the page rule premultiplies back to itself, so a page made
 * of the restored pixels holds the bytes it was decoded from.
 */
export function restoreStraightAlpha2D<T extends Uint8Array>(pixels: T): T {
  const table = restoreTable();
  for (let offset = 0; offset + 3 < pixels.length; offset += 4) {
    const alpha = pixels[offset + 3]!;
    if (alpha === 255) continue;
    if (alpha === 0) {
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 0;
      continue;
    }
    const row = alpha << 8;
    pixels[offset] = table[row | pixels[offset]!]!;
    pixels[offset + 1] = table[row | pixels[offset + 1]!]!;
    pixels[offset + 2] = table[row | pixels[offset + 2]!]!;
  }
  return pixels;
}
