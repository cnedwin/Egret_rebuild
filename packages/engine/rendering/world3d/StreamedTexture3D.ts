// SPDX-License-Identifier: Apache-2.0
// A texture whose small levels are in memory and whose large ones stay in a KTX2 file, read level by level when a
// renderer asks. KTX2 stores the smallest level first, so the start of the file holds all that is needed to begin.
import { World3DError } from './core3D.js';
import { isKtx23D, storedKtx2Format3D, storedLevelBytes3D } from './Ktx23D.js';
import { TEXTURE3D_LIMITS, Texture3D } from './Texture3D.js';
import type { CompressedFormat3D, CompressedPixels3D, TextureColorSpace3D } from './Texture3D.js';
import type { TextureOptions3D, TextureSource3D } from './Texture3D.js';

/** Says that bytes asked for are no longer needed; a page's `AbortSignal` is one. */
export interface TextureReadSignal3D {
  readonly aborted: boolean;
  readonly reason?: unknown;
}
/**
 * Reads `length` bytes of a file from `offset`, or fewer where the file ends. The array is used once and may be a view
 * of a larger one. It is asked again later when it rejects.
 */
export type TextureRangeReader3D = (offset: number, length: number, signal: TextureReadSignal3D) => Promise<Uint8Array>;

/** How a streamed texture is opened, besides how it is sampled. */
export interface StreamedTextureOptions3D extends TextureOptions3D {
  /** The longest edge kept in memory from the start; 128 by default. Every texture takes this room for its whole life. */
  readonly tailEdge?: number;
  /**
   * How finely this texture is read against what the screen shows: 2 asks for one level more, 0.5 for one less. 1 by
   * default.
   */
  readonly detailScale?: number;
  /** Refuse a file whose format the device cannot draw: give the renderer's `supportsCompressedFormat`. */
  readonly supports?: (format: CompressedFormat3D, colorSpace: TextureColorSpace3D) => boolean;
  readonly signal?: TextureReadSignal3D;
}

interface StoredLevel {
  readonly offset: number;
  readonly byteLength: number;
}
interface StreamedFile {
  readonly read: TextureRangeReader3D;
  readonly width: number;
  readonly height: number;
  readonly format: CompressedFormat3D;
  readonly levels: readonly StoredLevel[];
  readonly tailLevel: number;
  readonly tail: CompressedPixels3D;
}
/** Bytes read at first: the header, the index and the small levels of a usual file. */
const HEAD_BYTES = 65536;
/** Bytes between two levels that are read and thrown away rather than asked for apart. */
const GAP_BYTES = 65536;

function invalid(message: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', 'streamed texture: ' + message);
}

function checkRead(signal: TextureReadSignal3D): void {
  if (signal.aborted) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'load cancelled', signal.reason);
}

/**
 * A texture that a renderer sharpens and blurs with its size on the screen, within `textureStreaming.budgetBytes`. Its
 * `source` holds the small levels only; the renderer reads the others through `readLevels`. Use it as any `Texture3D`;
 * its pixels cannot be replaced. Made by `createStreamedTexture3D` and `loadStreamedTexture3D`.
 */
export class StreamedTexture3D extends Texture3D {
  /** Size of the largest level in the file. */
  readonly width: number;
  readonly height: number;
  readonly format: CompressedFormat3D;
  readonly levelCount: number;
  /** The first level that is always in memory; 0 when the whole file is small. */
  readonly tailLevel: number;
  /** See `StreamedTextureOptions3D.detailScale`; may be changed at any time. */
  detailScale: number;
  readonly #levels: readonly StoredLevel[];
  readonly #read: TextureRangeReader3D;
  /** Use `createStreamedTexture3D`. */
  constructor(file: StreamedFile, options: StreamedTextureOptions3D) {
    super(file.tail, options);
    this.width = file.width;
    this.height = file.height;
    this.format = file.format;
    this.levelCount = file.levels.length;
    this.tailLevel = file.tailLevel;
    this.detailScale = options.detailScale ?? 1;
    this.#levels = file.levels;
    this.#read = file.read;
  }
  override setSource(_source: TextureSource3D): void {
    invalid('its pixels come from its file; make another texture to show others');
  }
  /** Bytes that levels `first` and smaller take on the graphics card. */
  chainBytes(first: number): number {
    if (!Number.isInteger(first) || first < 0 || first > this.levelCount) invalid('first level ' + first);
    let bytes = 0;
    for (let level = first; level < this.levelCount; level++) bytes += this.#levels[level]!.byteLength;
    return bytes;
  }
  /** Read levels `first` to `end - 1`, largest first. */
  async readLevels(first: number, end: number, signal: TextureReadSignal3D): Promise<readonly Uint8Array[]> {
    this.assertLive();
    if (!Number.isInteger(first) || !Number.isInteger(end) || first < 0 || end <= first || end > this.levelCount)
      invalid('levels ' + first + ' to ' + end);
    checkRead(signal);
    const levels = await readStored(this.#read, this.#levels.slice(first, end), signal);
    this.assertLive();
    checkRead(signal);
    return levels;
  }
}

async function readRange(
  read: TextureRangeReader3D,
  offset: number,
  length: number,
  signal: TextureReadSignal3D
): Promise<Uint8Array> {
  const bytes = await read(offset, length, signal);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < length)
    throw new World3DError(
      'WORLD3D_RESOURCE_FAILED',
      'streamed texture: ' +
        length +
        ' bytes were asked for at ' +
        offset +
        ' and ' +
        (bytes?.byteLength ?? 0) +
        ' came'
    );
  return bytes.byteLength === length ? bytes : bytes.subarray(0, length);
}
async function readStored(
  read: TextureRangeReader3D,
  levels: readonly StoredLevel[],
  signal: TextureReadSignal3D
): Promise<Uint8Array[]> {
  let start = Infinity,
    end = 0,
    bytes = 0;
  for (const level of levels) {
    start = Math.min(start, level.offset);
    end = Math.max(end, level.offset + level.byteLength);
    bytes += level.byteLength;
  }
  if (end - start - bytes <= GAP_BYTES) {
    const all = await readRange(read, start, end - start, signal);
    return levels.map(level => all.subarray(level.offset - start, level.offset - start + level.byteLength));
  }
  return Promise.all(levels.map(level => readRange(read, level.offset, level.byteLength, signal)));
}

/**
 * Open a KTX2 file for streaming: its header and small levels are read now, the others when a renderer needs them. The
 * file holds one 2D picture in BC1, BC3, BC5, BC6H, BC7, ETC2 or ASTC 4 x 4 blocks with its mip levels and no
 * supercompression, as `tools/encode-textures3d.mjs` writes it; its sides are best powers of two. `read` gives ranges
 * of the file.
 */
export async function createStreamedTexture3D(
  read: TextureRangeReader3D,
  options: StreamedTextureOptions3D = {}
): Promise<StreamedTexture3D> {
  const { tailEdge = 128, detailScale = 1 } = options;
  if (typeof read !== 'function') invalid('give a function that reads a range of the file');
  if (!Number.isInteger(tailEdge) || tailEdge < 4 || tailEdge > 1024) invalid('tailEdge is 4 to 1024');
  if (!(detailScale > 0 && detailScale < Infinity)) invalid('detailScale is a number above 0');
  if (options.flipY) invalid('rows of a block-compressed file cannot be flipped; store them the other way');
  const signal: TextureReadSignal3D = options.signal ?? { aborted: false };
  checkRead(signal);
  const head = await read(0, HEAD_BYTES, signal);
  checkRead(signal);
  if (!(head instanceof Uint8Array) || head.byteLength < 104 || !isKtx23D(head)) invalid('not a KTX2 file');
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength),
    word = (at: number): number => view.getUint32(at, true);
  const vkFormat = word(12),
    width = word(20),
    height = word(24),
    levelCount = word(40),
    known = storedKtx2Format3D(vkFormat);
  if (word(28) !== 0 || word(32) !== 0 || word(36) !== 1)
    invalid('only one 2D picture is read, no cube, array or volume');
  if (word(44) !== 0) invalid('the file is supercompressed, so its levels cannot be read apart; store them plain');
  if (!known || known.format === 'rgba8' || known.format === 'rgba16f')
    invalid(
      'vkFormat ' + vkFormat + ' is not block-compressed for a graphics card; encode with tools/encode-textures3d.mjs'
    );
  const format = known.format as CompressedFormat3D;
  const longest = Math.max(width, height);
  if (width === 0 || height === 0 || longest > TEXTURE3D_LIMITS.maxEdge) invalid('size ' + width + ' x ' + height);
  if (levelCount < 1 || levelCount > 1 + Math.floor(Math.log2(longest))) invalid('level count ' + levelCount);
  const indexEnd = 80 + levelCount * 24;
  if (indexEnd > head.byteLength) invalid('incomplete level index');
  // With no supercompression, image bytes follow the index, descriptor and key/value data.
  const dataStart = Math.max(indexEnd, word(48) + word(52), word(56) + word(60));
  const colorSpace = options.colorSpace ?? known.colorSpace;
  if (options.supports && !options.supports(format, colorSpace))
    throw new World3DError('WORLD3D_RESOURCE_FAILED', 'streamed texture: this device cannot draw ' + format);
  const levels: StoredLevel[] = [];
  for (let level = 0; level < levelCount; level++) {
    const base = 80 + level * 24,
      offset = Number(view.getBigUint64(base, true)),
      byteLength = Number(view.getBigUint64(base + 8, true));
    if (
      byteLength !== storedLevelBytes3D(format, width, height, level) ||
      Number(view.getBigUint64(base + 16, true)) !== byteLength ||
      !Number.isSafeInteger(offset + byteLength)
    )
      invalid('level ' + level + ' has the wrong size');
    if (
      offset < dataStart ||
      levels.some(other => offset < other.offset + other.byteLength && other.offset < offset + byteLength)
    )
      invalid('level ' + level + ' overlaps metadata or another level');
    levels.push({ offset, byteLength });
  }
  // Every level that may come first must be whole blocks in size, or its coordinates would shift.
  let tailLevel = 0;
  while (
    tailLevel < levelCount - 1 &&
    longest >> tailLevel > tailEdge &&
    width % (8 << tailLevel) === 0 &&
    height % (8 << tailLevel) === 0
  )
    tailLevel++;
  if (longest >> tailLevel > 1024)
    invalid(
      width +
        ' x ' +
        height +
        ' with ' +
        levelCount +
        ' levels has no small level to begin with; use sides that are ' +
        'powers of two and store every level'
    );
  const wanted = levels.slice(tailLevel),
    inHead = wanted.every(level => level.offset + level.byteLength <= head.byteLength),
    stored = inHead
      ? wanted.map(level => head.subarray(level.offset, level.offset + level.byteLength))
      : await readStored(read, wanted, signal);
  checkRead(signal);
  const tail: CompressedPixels3D = {
    width: width >> tailLevel,
    height: height >> tailLevel,
    format,
    // Copied, so that a small picture does not keep the bytes it was cut from.
    levels: stored.map(level => new Uint8Array(level))
  };
  const { tailEdge: _tail, supports: _supports, signal: _signal, ...sampling } = options;
  return new StreamedTexture3D(
    { read, width, height, format, levels, tailLevel, tail },
    { ...sampling, colorSpace, mipmaps: levelCount > 1 }
  );
}
