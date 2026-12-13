// SPDX-License-Identifier: Apache-2.0
// KTX 2.0 container reader for 2D textures and cube maps. Block-compressed and
// RGBA8 payloads are read directly, including levels wrapped in Zstandard or
// zlib supercompression. Basis Universal payloads of 2D textures need a
// transcoder, which the caller injects so this module stays dependency-free
// and DOM-free.
import { decompressZstd3D, inflate3D } from './Compression3D.js';
import { World3DError } from './core3D.js';
import { COMPRESSED_BLOCK_BYTES_3D } from './Texture3D.js';
import type { CompressedFormat3D, CompressedPixels3D, TextureColorSpace3D, TexturePixels3D } from './Texture3D.js';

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
}
/** A transcoded KTX2 texture: its pixels and color space. */
export interface Ktx2Result3D {
  readonly source: TexturePixels3D | CompressedPixels3D;
  readonly colorSpace: TextureColorSpace3D;
}
/** How a KTX2 file is transcoded for the GPU in use. */
export interface Ktx2Options3D {
  /** Largest allowed edge in pixels. Use the largest stored mip that fits, or fail with WORLD3D_BUDGET. */
  readonly maxEdge?: number;
  /** Convert supercompressed or unknown-format payloads, overriding built-in decompression when provided. */
  readonly transcode?: (info: Ktx2Info3D) => Promise<Ktx2Result3D> | Ktx2Result3D;
}
/** A KTX2 cube map: its six faces in +X, -X, +Y, -Y, +Z, -Z order, as `CubeTexture3D` takes them, and their color space. */
export interface Ktx2CubeResult3D {
  /** RGBA8 faces hold their largest level; block-compressed faces hold every stored level. */
  readonly faces: readonly (TexturePixels3D | CompressedPixels3D)[];
  readonly colorSpace: TextureColorSpace3D;
}

const IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
const FORMATS: Readonly<Record<number, { format: CompressedFormat3D | 'rgba8'; colorSpace: TextureColorSpace3D }>> =
  Object.freeze({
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
const KTX2_LIMITS = Object.freeze({ maxEdge: 8192, maxLevels: 14 } as const);

/** True when `bytes` starts with the KTX 2.0 file identifier. */
export function isKtx23D(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) return false;
  for (let i = 0; i < 12; i++) if (bytes[i] !== IDENTIFIER[i]) return false;
  return true;
}
function fail(detail: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', 'ktx2: ' + detail);
}

/** A KTX2 file's header and the stored byte ranges of its levels, largest first. */
interface Ktx2Container3D {
  readonly vkFormat: number;
  readonly width: number;
  readonly height: number;
  readonly faces: number;
  readonly levelCount: number;
  readonly supercompression: number;
  readonly levels: Uint8Array[];
  readonly unpackedSizes: readonly number[];
}
function readContainer(bytes: Uint8Array, faces: 1 | 6): Ktx2Container3D {
  if (!isKtx23D(bytes)) fail('identifier');
  if (bytes.byteLength < 80) fail('header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vkFormat = view.getUint32(12, true),
    width = view.getUint32(20, true),
    height = view.getUint32(24, true);
  const depth = view.getUint32(28, true),
    layers = view.getUint32(32, true),
    faceCount = view.getUint32(36, true);
  const levelCount = Math.max(1, view.getUint32(40, true)),
    supercompression = view.getUint32(44, true);
  if (width === 0 || height === 0 || width > KTX2_LIMITS.maxEdge || height > KTX2_LIMITS.maxEdge) fail('size');
  if (depth !== 0 || layers !== 0 || faceCount !== faces)
    throw new World3DError(
      'WORLD3D_GLTF_UNSUPPORTED',
      faces === 1
        ? faceCount === 6 && depth === 0 && layers === 0
          ? 'ktx2: a cube map; read it with parseKtx2Cube3D'
          : 'ktx2: only single 2D textures are supported'
        : 'ktx2: not a single cube map'
    );
  if (faces === 6 && width !== height) fail('cube faces are not square');
  if (levelCount > KTX2_LIMITS.maxLevels || 80 + levelCount * 24 > bytes.byteLength) fail('level index');
  if (levelCount > 1 + Math.floor(Math.log2(Math.max(width, height)))) fail('level count exceeds mip chain');
  const levels: Uint8Array[] = [],
    unpackedSizes: number[] = [];
  for (let level = 0; level < levelCount; level++) {
    const base = 80 + level * 24;
    // Offsets are 64-bit; files this reader accepts fit comfortably in the low 53 bits.
    const offset = Number(view.getBigUint64(base, true)),
      length = Number(view.getBigUint64(base + 8, true));
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || length > bytes.byteLength - offset)
      fail('level range');
    levels.push(bytes.subarray(offset, offset + length));
    unpackedSizes.push(Number(view.getBigUint64(base + 16, true)));
  }
  return { vkFormat, width, height, faces, levelCount, supercompression, levels, unpackedSizes };
}
/** Bytes of one face image of `level` in a known format. */
function faceBytes(format: CompressedFormat3D | 'rgba8', width: number, height: number, level: number): number {
  const w = Math.max(1, width >> level),
    h = Math.max(1, height >> level);
  return format === 'rgba8' ? w * h * 4 : Math.ceil(w / 4) * Math.ceil(h / 4) * COMPRESSED_BLOCK_BYTES_3D[format];
}
/** Unpack Zstandard or zlib levels in place, after checking each stated size against the format. */
function unpackLevels(container: Ktx2Container3D, format: CompressedFormat3D | 'rgba8', first: number): void {
  const { width, height, faces, levelCount, supercompression, levels, unpackedSizes } = container;
  // Validate the whole chain before a decoder can allocate from a declared size.
  for (let level = 0; level < levelCount; level++)
    if (unpackedSizes[level] !== faces * faceBytes(format, width, height, level)) fail('level size');
  const decompress = supercompression === 2 ? decompressZstd3D : inflate3D;
  const end = format === 'rgba8' ? first + 1 : levelCount;
  for (let level = first; level < end; level++) {
    const size = unpackedSizes[level]!;
    const unpacked = decompress(levels[level]!, { sizeHint: size, maxBytes: size });
    if (unpacked.byteLength !== size) fail('level does not unpack to its stated size');
    levels[level] = unpacked;
  }
}

function validateStored(container: Ktx2Container3D, format: CompressedFormat3D | 'rgba8'): void {
  const { width, height, levels, faces } = container;
  for (let i = 0; i < levels.length; i++)
    if (
      levels[i]!.byteLength !== faces * faceBytes(format, width, height, i) ||
      container.unpackedSizes[i] !== levels[i]!.byteLength
    )
      fail(format === 'rgba8' ? 'rgba8 level size' : 'compressed level size');
}

function selectLevel(container: Ktx2Container3D, maxEdge: number | undefined): number {
  if (maxEdge === undefined) return 0;
  if (!Number.isSafeInteger(maxEdge) || maxEdge < 1) fail('maxEdge');
  const edge = Math.max(container.width, container.height);
  for (let i = 0; i < container.levelCount; i++) if (edge >> i <= maxEdge) return i;
  throw new World3DError('WORLD3D_BUDGET', 'ktx2: no stored level fits maxEdge');
}

/** Read a KTX 2.0 file holding one 2D texture and its mip chain. */
export async function parseKtx23D(bytes: Uint8Array, options: Ktx2Options3D = {}): Promise<Ktx2Result3D> {
  const container = readContainer(bytes, 1);
  const { vkFormat, levelCount, supercompression, levels } = container;
  const firstLevel = selectLevel(container, options.maxEdge);
  const width = Math.max(1, container.width >> firstLevel),
    height = Math.max(1, container.height >> firstLevel);
  const known = FORMATS[vkFormat];
  if (supercompression !== 0 || !known) {
    if (options.transcode) {
      const result = await options.transcode({
        vkFormat,
        width: container.width,
        height: container.height,
        levelCount,
        supercompression,
        levels,
        file: bytes,
        ...(options.maxEdge === undefined ? {} : { firstLevel })
      });
      if (options.maxEdge !== undefined && Math.max(result.source.width, result.source.height) > options.maxEdge)
        throw new World3DError('WORLD3D_BUDGET', 'ktx2: transcoder exceeded maxEdge');
      return result;
    }
    if (!known || (supercompression !== 2 && supercompression !== 3)) {
      throw new World3DError(
        'WORLD3D_GLTF_UNSUPPORTED',
        'ktx2: this payload needs a transcoder (vkFormat ' + vkFormat + ', supercompression ' + supercompression + ')'
      );
    }
    unpackLevels(container, known.format, firstLevel);
  }
  // Validate skipped levels too. Only requested levels are copied out of the file.
  if (supercompression === 0) validateStored(container, known.format);
  if (known.format === 'rgba8') {
    const first = levels[firstLevel]!;
    return {
      source: { width, height, data: supercompression === 0 ? new Uint8Array(first) : first },
      colorSpace: known.colorSpace
    };
  }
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
 * Read a KTX 2.0 file holding one cube map: an RGBA8 or block-compressed payload, stored as it is or in Zstandard or
 * zlib supercompression. Basis Universal cube maps are refused, as no transcoder is given faces to transcode. Each
 * level holds the six faces in turn; RGBA8 faces keep their largest level, and `CubeTexture3D` makes their mipmaps.
 */
export async function parseKtx2Cube3D(
  bytes: Uint8Array,
  options: Pick<Ktx2Options3D, 'maxEdge'> = {}
): Promise<Ktx2CubeResult3D> {
  const container = readContainer(bytes, 6);
  const { vkFormat, levelCount, supercompression, levels } = container;
  const first = selectLevel(container, options.maxEdge);
  const width = Math.max(1, container.width >> first);
  const known = FORMATS[vkFormat];
  if (!known || (supercompression !== 0 && supercompression !== 2 && supercompression !== 3))
    throw new World3DError(
      'WORLD3D_GLTF_UNSUPPORTED',
      'ktx2: cube maps are read in RGBA8 or block-compressed formats only (vkFormat ' +
        vkFormat +
        ', supercompression ' +
        supercompression +
        ')'
    );
  if (supercompression !== 0) unpackLevels(container, known.format, first);
  else validateStored(container, known.format);
  const format = known.format;
  // Stored levels hold the faces one after another, with nothing between them.
  const face = (level: number, index: number): Uint8Array => {
    const size = faceBytes(format, container.width, container.width, level),
      stored = levels[level]!;
    return new Uint8Array(stored.subarray(index * size, index * size + size));
  };
  const faces = Array.from({ length: 6 }, (_, index) =>
    format === 'rgba8'
      ? { width, height: width, data: face(first, index) }
      : {
          width,
          height: width,
          format,
          levels: Array.from({ length: levelCount - first }, (_unused, level) => face(first + level, index))
        }
  );
  return { faces, colorSpace: known.colorSpace };
}
