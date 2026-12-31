// SPDX-License-Identifier: Apache-2.0
// KTX 2.0 container reader for 2D textures and cube maps. Block-compressed and
// RGBA8 payloads are read directly, including levels wrapped in Zstandard or
// zlib supercompression. Basis Universal payloads of 2D textures need a
// transcoder, which the caller injects so this module stays dependency-free
// and DOM-free. The header and level index are read by the container reader
// 2D pages share; its refusals keep the World3D codes and messages.
import { Ktx2ContainerError, isKtx2File, readKtx2Container } from '../ktx2Container.js';
import type { Ktx2Container } from '../ktx2Container.js';
import { decompressZstd3D, inflate3D } from './Compression3D.js';
import { World3DError } from './core3D.js';
import { BLOCK_BYTES_3D, isCompressedPixels3D, isHalfFloatPixels3D, isTexturePixels3D } from './Texture3D.js';
import type {
  BlockFormat3D,
  BlockPixels3D,
  CompressedPixels3D,
  HalfFloatPixels3D,
  TextureColorSpace3D,
  TexturePixels3D
} from './Texture3D.js';

/** What a KTX2 file holds: its format, size, levels and supercompression. */
export interface Ktx2Info3D {
  /** Vulkan format number; 0 marks a Basis Universal payload. */
  readonly vkFormat: number;
  readonly width: number;
  readonly height: number;
  readonly levelCount: number;
  /** 0 none, 1 BasisLZ, 2 Zstandard, 3 zlib. */
  readonly supercompression: number;
  /** Stored level byte ranges, largest level first. */
  readonly levels: readonly Uint8Array[];
  /** The complete file, for transcoders that parse the container themselves. */
  readonly file: Uint8Array;
  /** First requested mip in the original file, when an edge budget is supplied. */
  readonly firstLevel?: number;
  /**
   * The colour space the texture will be made in, when the caller chose one: a transcoder picks a format the device
   * samples in it rather than in the file's own.
   */
  readonly colorSpace?: TextureColorSpace3D;
}
/** A transcoded KTX2 texture: its pixels and color space. */
export interface Ktx2Result3D {
  readonly source: TexturePixels3D | CompressedPixels3D;
  readonly colorSpace: TextureColorSpace3D;
}
/** A desktop KTX2 texture, including half-float pixels, BC5 and BC6H. */
export interface DesktopKtx2Result3D {
  readonly source: TexturePixels3D | HalfFloatPixels3D | BlockPixels3D;
  readonly colorSpace: TextureColorSpace3D;
}
/** How a KTX2 file is transcoded for the GPU in use. */
export interface Ktx2Options3D {
  /** Largest allowed edge in pixels. Use the largest stored mip that fits, or fail with WORLD3D_BUDGET. */
  readonly maxEdge?: number;
  /** Convert supercompressed or unknown-format payloads, overriding built-in decompression when provided. */
  readonly transcode?: (info: Ktx2Info3D) => Promise<Ktx2Result3D> | Ktx2Result3D;
  /**
   * The colour space the texture will be made in, when it is not the file's own. It is passed to `transcode`, which
   * picks a format the device samples in it.
   */
  readonly colorSpace?: TextureColorSpace3D;
}
/** A KTX2 cube map: its six faces in +X, -X, +Y, -Y, +Z, -Z order, as `CubeTexture3D` takes them, and their color space. */
export interface Ktx2CubeResult3D {
  readonly faces: readonly (TexturePixels3D | CompressedPixels3D)[];
  readonly colorSpace: TextureColorSpace3D;
}
/** Six desktop KTX2 faces, including half-float pixels, BC5 and BC6H. */
export interface DesktopKtx2CubeResult3D {
  /** RGBA8 faces hold their largest level; half-float and block-compressed faces hold every stored level. */
  readonly faces: readonly (TexturePixels3D | HalfFloatPixels3D | BlockPixels3D)[];
  readonly colorSpace: TextureColorSpace3D;
}

/** What a stored level holds: blocks, or whole texels. */
export type StoredFormat3D = BlockFormat3D | 'rgba8' | 'rgba16f';
const FORMATS: Readonly<Record<number, { format: StoredFormat3D; colorSpace: TextureColorSpace3D }>> = Object.freeze({
  97: { format: 'rgba16f', colorSpace: 'linear' },
  141: { format: 'bc5', colorSpace: 'linear' },
  143: { format: 'bc6h', colorSpace: 'linear' },
  37: { format: 'rgba8', colorSpace: 'linear' },
  43: { format: 'rgba8', colorSpace: 'srgb' },
  133: { format: 'bc1', colorSpace: 'linear' },
  134: { format: 'bc1', colorSpace: 'srgb' },
  137: { format: 'bc3', colorSpace: 'linear' },
  138: { format: 'bc3', colorSpace: 'srgb' },
  145: { format: 'bc7', colorSpace: 'linear' },
  146: { format: 'bc7', colorSpace: 'srgb' },
  147: { format: 'etc2-rgb8', colorSpace: 'linear' },
  148: { format: 'etc2-rgb8', colorSpace: 'srgb' },
  151: { format: 'etc2-rgba8', colorSpace: 'linear' },
  152: { format: 'etc2-rgba8', colorSpace: 'srgb' },
  157: { format: 'astc-4x4', colorSpace: 'linear' },
  158: { format: 'astc-4x4', colorSpace: 'srgb' }
});
/** The format and colour space of a VkFormat this reader knows, or undefined. */
export function storedKtx2Format3D(
  vkFormat: number
): { readonly format: StoredFormat3D; readonly colorSpace: TextureColorSpace3D } | undefined {
  return FORMATS[vkFormat];
}
const KTX2_LIMITS = Object.freeze({ maxEdge: 8192, maxLevels: 14 } as const);

/** True when `bytes` starts with the KTX 2.0 file identifier. */
export function isKtx23D(bytes: Uint8Array): boolean {
  return isKtx2File(bytes);
}
function fail(detail: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', 'ktx2: ' + detail);
}

/**
 * A KTX2 file's header and the stored byte ranges of its levels, largest first. The format comes from the header
 * alone, so the data format descriptor is not read.
 */
function readContainer(bytes: Uint8Array, faces: 1 | 6): Ktx2Container {
  try {
    return readKtx2Container(bytes, faces, KTX2_LIMITS.maxEdge, KTX2_LIMITS.maxLevels, false);
  } catch (error) {
    if (!(error instanceof Ktx2ContainerError)) throw error;
    if (error.reason !== 'shape') return fail(error.message);
    const { depth, layers, faces: faceCount } = error.shape!;
    throw new World3DError(
      'WORLD3D_GLTF_UNSUPPORTED',
      faces === 1
        ? faceCount === 6 && depth === 0 && layers === 0
          ? 'ktx2: a cube map; read it with parseKtx2Cube3D'
          : 'ktx2: only single 2D textures are supported'
        : 'ktx2: not a single cube map'
    );
  }
}
/** Bytes of one face image of `level` in a known format. */
export function storedLevelBytes3D(format: StoredFormat3D, width: number, height: number, level: number): number {
  const w = Math.max(1, width >> level),
    h = Math.max(1, height >> level);
  return format === 'rgba8'
    ? w * h * 4
    : format === 'rgba16f'
      ? w * h * 8
      : Math.ceil(w / 4) * Math.ceil(h / 4) * BLOCK_BYTES_3D[format];
}
/** Unpack Zstandard or zlib levels in place, after checking each stated size against the format. */
function unpackLevels(container: Ktx2Container, format: StoredFormat3D, first: number): void {
  const { width, height, faces, levelCount, supercompression, levels, unpackedSizes } = container;
  // Validate the whole chain before a decoder can allocate from a declared size.
  for (let level = 0; level < levelCount; level++)
    if (unpackedSizes[level] !== faces * storedLevelBytes3D(format, width, height, level)) fail('level size');
  const decompress = supercompression === 2 ? decompressZstd3D : inflate3D;
  const end = format === 'rgba8' ? first + 1 : levelCount;
  for (let level = first; level < end; level++) {
    const size = unpackedSizes[level]!;
    const unpacked = decompress(levels[level]!, { sizeHint: size, maxBytes: size });
    if (unpacked.byteLength !== size) fail('level does not unpack to its stated size');
    levels[level] = unpacked;
  }
}

function validateStored(container: Ktx2Container, format: StoredFormat3D): void {
  const { width, height, levels, faces } = container;
  for (let i = 0; i < levels.length; i++)
    if (
      levels[i]!.byteLength !== faces * storedLevelBytes3D(format, width, height, i) ||
      container.unpackedSizes[i] !== levels[i]!.byteLength
    )
      fail(format === 'rgba8' || format === 'rgba16f' ? format + ' level size' : 'compressed level size');
}
/** Why a payload cannot be read from the header alone, for a format this reader does not know. */
function unreadable(vkFormat: number, otherwise: string): string {
  return vkFormat === 142 || vkFormat === 144
    ? 'ktx2: signed BC5 and BC6H are not read; encode the file as unsigned (vkFormat 141 or 143)'
    : otherwise;
}
/** Half-float levels from their stored little-endian bytes, copied so that they start on an even address. */
function halfFloats(width: number, height: number, levels: readonly Uint8Array[]): HalfFloatPixels3D {
  const read = levels.map(level => new Uint16Array(new Uint8Array(level).buffer)),
    [data, ...mips] = read;
  return { width, height, data: data!, ...(mips.length > 0 ? { mips } : {}) };
}

function selectLevel(container: Ktx2Container, maxEdge: number | undefined): number {
  if (maxEdge === undefined) return 0;
  if (!Number.isSafeInteger(maxEdge) || maxEdge < 1) fail('maxEdge');
  const edge = Math.max(container.width, container.height);
  for (let i = 0; i < container.levelCount; i++) if (edge >> i <= maxEdge) return i;
  throw new World3DError('WORLD3D_BUDGET', 'ktx2: no stored level fits maxEdge');
}

// A pre-7.7 game can have an exhaustive table of the six compressed formats or a byte-only pixel consumer.
// Keep the old decoder contract even for a JavaScript transcoder, which might hand us a desktop-only format.
function originalPixels(source: DesktopKtx2Result3D['source']): source is Ktx2Result3D['source'] {
  // Texture upload checks block metadata before bytes. Do not let a second representation hide a desktop format.
  if (isHalfFloatPixels3D(source)) return false;
  if (
    typeof source === 'object' &&
    source !== null &&
    'levels' in source &&
    Array.isArray(source.levels) &&
    'format' in source &&
    typeof source.format === 'string'
  )
    return isCompressedPixels3D(source);
  return isTexturePixels3D(source);
}
function desktopRequired(cube = false): never {
  const reader = cube ? 'parseKtx2DesktopCube3D' : 'parseKtx2Desktop3D';
  throw new World3DError('WORLD3D_GLTF_UNSUPPORTED', 'ktx2: use ' + reader + ' for half-float, BC5 or BC6H data');
}
function requireOriginal(result: DesktopKtx2Result3D): asserts result is Ktx2Result3D {
  if (!originalPixels(result.source)) desktopRequired();
}
function originalResult(result: DesktopKtx2Result3D): Ktx2Result3D {
  requireOriginal(result);
  return result;
}
function desktopOnly(vkFormat: number): boolean {
  return vkFormat === 97 || vkFormat === 141 || vkFormat === 143;
}

// Basis has no part in unpacking desktop blocks. Recognise only this package's own adapter, so user callbacks
// still get the first chance to decode a supercompressed file. Weak references leave their module lifetime alone.
const basisAdapters = new WeakSet<NonNullable<Ktx2Options3D['transcode']>>();
export function registerBasisAdapter3D(
  adapter: (info: Ktx2Info3D) => Ktx2Result3D
): (info: Ktx2Info3D) => Ktx2Result3D {
  basisAdapters.add(adapter);
  return adapter;
}

/** Read one KTX2 texture as RGBA8 or one of the six original block formats. */
export async function parseKtx23D(bytes: Uint8Array, options: Ktx2Options3D = {}): Promise<Ktx2Result3D> {
  return originalResult(await parseTexture(bytes, options, false));
}

/** Read one KTX2 texture, also accepting half-float pixels, BC5 normals and unsigned BC6H light. */
export function parseKtx2Desktop3D(bytes: Uint8Array, options: Ktx2Options3D = {}): Promise<DesktopKtx2Result3D> {
  return parseTexture(bytes, options, true);
}
async function parseTexture(bytes: Uint8Array, options: Ktx2Options3D, desktop: boolean): Promise<DesktopKtx2Result3D> {
  const container = readContainer(bytes, 1);
  const { vkFormat, levelCount, supercompression, levels } = container;
  const firstLevel = selectLevel(container, options.maxEdge);
  const colorSpace = options.colorSpace;
  if (colorSpace !== undefined && colorSpace !== 'srgb' && colorSpace !== 'linear') fail('colorSpace');
  const known = FORMATS[vkFormat];
  if (supercompression !== 0 || !known || (!desktop && desktopOnly(vkFormat))) {
    if (options.transcode && !(desktop && desktopOnly(vkFormat) && basisAdapters.has(options.transcode))) {
      const result = await options.transcode({
        vkFormat,
        width: container.width,
        height: container.height,
        levelCount,
        supercompression,
        levels,
        file: bytes,
        ...(options.maxEdge === undefined ? {} : { firstLevel }),
        ...(colorSpace === undefined ? {} : { colorSpace })
      });
      if (options.maxEdge !== undefined && Math.max(result.source.width, result.source.height) > options.maxEdge)
        throw new World3DError('WORLD3D_BUDGET', 'ktx2: transcoder exceeded maxEdge');
      return result;
    }
  }
  if (!desktop && desktopOnly(vkFormat)) desktopRequired();
  return readStored(container, firstLevel);
}

/**
 * The stored texture of a file in a format this reader knows, from `firstLevel`: levels wrapped in Zstandard or zlib
 * are unwrapped, and a payload that needs a transcoder is refused.
 */
function readStored(container: Ktx2Container, firstLevel: number): DesktopKtx2Result3D {
  const { vkFormat, supercompression, levels } = container;
  const width = Math.max(1, container.width >> firstLevel),
    height = Math.max(1, container.height >> firstLevel);
  const known = FORMATS[vkFormat];
  if (!known || (supercompression !== 0 && supercompression !== 2 && supercompression !== 3))
    throw new World3DError(
      'WORLD3D_GLTF_UNSUPPORTED',
      unreadable(
        vkFormat,
        'ktx2: this payload needs a transcoder (vkFormat ' + vkFormat + ', supercompression ' + supercompression + ')'
      )
    );
  if (supercompression !== 0) unpackLevels(container, known.format, firstLevel);
  // Validate skipped levels too. Only requested levels are copied out of the file.
  else validateStored(container, known.format);
  if (known.format === 'rgba8') {
    const first = levels[firstLevel]!;
    return {
      source: { width, height, data: supercompression === 0 ? new Uint8Array(first) : first },
      colorSpace: known.colorSpace
    };
  }
  if (known.format === 'rgba16f')
    return { source: halfFloats(width, height, levels.slice(firstLevel)), colorSpace: known.colorSpace };
  return {
    source: {
      width,
      height,
      format: known.format,
      levels: levels.slice(firstLevel).map(level => (supercompression === 0 ? new Uint8Array(level) : level))
    },
    colorSpace: known.colorSpace
  };
}

/**
 * Reads a file of a format this reader knows from `firstLevel`, as `parseKtx23D` does without a transcoder, for a
 * transcoder handed a file that is not a Basis Universal payload. Not part of the public entry.
 */
export function readStoredKtx23D(bytes: Uint8Array, firstLevel = 0): Ktx2Result3D {
  const container = readContainer(bytes, 1);
  if (!Number.isSafeInteger(firstLevel) || firstLevel < 0 || firstLevel >= container.levelCount) fail('firstLevel');
  if (desktopOnly(container.vkFormat)) desktopRequired();
  return originalResult(readStored(container, firstLevel));
}

/** Read six KTX2 faces as RGBA8 or one of the six original block formats. */
export async function parseKtx2Cube3D(
  bytes: Uint8Array,
  options: Pick<Ktx2Options3D, 'maxEdge'> = {}
): Promise<Ktx2CubeResult3D> {
  const { faces, colorSpace } = await parseCube(bytes, options, false);
  if (!faces.every(originalPixels)) desktopRequired(true);
  return { faces, colorSpace };
}

/**
 * Read a KTX 2.0 file holding one cube map: an RGBA8, half-float or block-compressed payload, stored as it is or in Zstandard or
 * zlib supercompression. Basis Universal cube maps are refused, as no transcoder is given faces to transcode. Each
 * level holds the six faces in turn; RGBA8 faces keep their largest level, and `CubeTexture3D` makes their mipmaps.
 */
export function parseKtx2DesktopCube3D(
  bytes: Uint8Array,
  options: Pick<Ktx2Options3D, 'maxEdge'> = {}
): Promise<DesktopKtx2CubeResult3D> {
  return parseCube(bytes, options, true);
}

async function parseCube(
  bytes: Uint8Array,
  options: Pick<Ktx2Options3D, 'maxEdge'>,
  desktop: boolean
): Promise<DesktopKtx2CubeResult3D> {
  const container = readContainer(bytes, 6);
  if (!desktop && desktopOnly(container.vkFormat)) desktopRequired(true);
  const { vkFormat, levelCount, supercompression, levels } = container;
  const first = selectLevel(container, options.maxEdge);
  const width = Math.max(1, container.width >> first);
  const known = FORMATS[vkFormat];
  if (!known || (supercompression !== 0 && supercompression !== 2 && supercompression !== 3))
    throw new World3DError(
      'WORLD3D_GLTF_UNSUPPORTED',
      unreadable(
        vkFormat,
        'ktx2: cube maps are read in RGBA8, half-float or block-compressed formats only (vkFormat ' +
          vkFormat +
          ', supercompression ' +
          supercompression +
          ')'
      )
    );
  if (supercompression !== 0) unpackLevels(container, known.format, first);
  else validateStored(container, known.format);
  const format = known.format;
  // Stored levels hold the faces one after another, with nothing between them.
  const face = (level: number, index: number): Uint8Array => {
    const size = storedLevelBytes3D(format, container.width, container.width, level),
      stored = levels[level]!;
    return new Uint8Array(stored.subarray(index * size, index * size + size));
  };
  const chain = (index: number): Uint8Array[] =>
    Array.from({ length: levelCount - first }, (_unused, level) => face(first + level, index));
  const faces = Array.from({ length: 6 }, (_, index) =>
    format === 'rgba8'
      ? { width, height: width, data: face(first, index) }
      : format === 'rgba16f'
        ? halfFloats(width, width, chain(index))
        : { width, height: width, format, levels: chain(index) }
  );
  return { faces, colorSpace: known.colorSpace };
}
