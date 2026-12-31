// SPDX-License-Identifier: Apache-2.0
// CPU-side texture descriptions. The pixel source is either owned RGBA bytes
// or an opaque host image (ImageBitmap, canvas, video) that only a backend
// interprets, which keeps this module DOM-free.
import { Resource3D, World3DError, requireCount3D } from './core3D.js';
import { cubeFaceDirection3D } from './cubeFace3D.js';

/** What a texture does past its edges: repeats, clamps or mirrors. */
export type TextureWrap3D = 'repeat' | 'clamp' | 'mirror';
/** How a texture is sampled: the nearest texel, or blended. */
export type TextureFilter3D = 'nearest' | 'linear';
/** Whether a texture's values are sRGB colors or linear data. */
export type TextureColorSpace3D = 'srgb' | 'linear';
/** The largest texture edge and size. */
export const TEXTURE3D_LIMITS = Object.freeze({ maxEdge: 8192, maxBytes: 268435456 } as const);

/** Tightly packed straight-alpha RGBA8 rows, top row first. */
export interface TexturePixels3D {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}
/** The six block formats returned by the original KTX2 readers. */
export type CompressedFormat3D = 'bc1' | 'bc3' | 'bc7' | 'etc2-rgb8' | 'etc2-rgba8' | 'astc-4x4';
/**
 * Block-compressed GPU formats that can be uploaded without transcoding. `bc5` stores two channels, for normal maps:
 * the shader works out the third. `bc6h` stores unsigned half-float RGB, for light above 1. Both hold linear data only.
 */
export type BlockFormat3D = CompressedFormat3D | 'bc5' | 'bc6h';
const originalBlockBytes = {
  'bc1': 8,
  'bc3': 16,
  'bc7': 16,
  'etc2-rgb8': 8,
  'etc2-rgba8': 16,
  'astc-4x4': 16
};
/** Bytes per 4x4 block for all eight formats, including BC5 and unsigned BC6H. */
export const BLOCK_BYTES_3D: Readonly<Record<BlockFormat3D, number>> = Object.freeze({
  ...originalBlockBytes,
  bc5: 16,
  bc6h: 16
});
/**
 * Bytes per 4x4 block, with six enumerable formats and optional, non-enumerable BC5 and BC6H members.
 * Use CompressedFormat3D to name the six enumerable formats. keyof includes the two optional members.
 */
export const COMPRESSED_BLOCK_BYTES_3D: Readonly<Record<CompressedFormat3D, number> & { bc5?: number; bc6h?: number }> =
  Object.freeze(
    Object.defineProperties(originalBlockBytes, {
      bc5: { value: BLOCK_BYTES_3D.bc5 },
      bc6h: { value: BLOCK_BYTES_3D.bc6h }
    })
  );
/**
 * A pre-compressed mip chain, largest level first. Each level halves the
 * previous one and stores whole 4x4 blocks, one even for a 2x2 or 1x1 level;
 * the chain may stop early but ends at 1x1 at the latest. Support depends on
 * the device: ask the renderer with supportsBlockFormat() before
 * choosing a format.
 */
export interface BlockPixels3D {
  readonly width: number;
  readonly height: number;
  readonly format: BlockFormat3D;
  readonly levels: readonly Uint8Array[];
}
/** A block-compressed mip chain in one of the six original formats. */
export interface CompressedPixels3D extends BlockPixels3D {
  readonly format: CompressedFormat3D;
}
/**
 * Half-float RGBA rows, top row first, four IEEE 754 binary16 numbers a texel: linear light that may pass 1. `mips`
 * holds the smaller levels, each half the one before; without them the texture has its largest level only.
 */
export interface HalfFloatPixels3D {
  readonly width: number;
  readonly height: number;
  readonly data: Uint16Array;
  readonly mips?: readonly Uint16Array[];
}
/** What a texture is made from: pixels, half-float pixels, compressed pixels, or an image the browser decoded. */
// Keep the original object union for 7.x. Narrow desktop data with isHalfFloatPixels3D or isBlockPixels3D.
export type TextureSource3D = TexturePixels3D | CompressedPixels3D | object;
/** Whether a value holds half-float pixels. */
export function isHalfFloatPixels3D(source: unknown): source is HalfFloatPixels3D {
  return typeof source === 'object' && source !== null && (source as HalfFloatPixels3D).data instanceof Uint16Array;
}
/** Whether a source stores numbers no sRGB texture format holds, so that its texture is always linear. */
export function linearOnlySource3D(source: TextureSource3D): boolean {
  return isHalfFloatPixels3D(source) || (isBlockPixels3D(source) && linearOnlyFormat3D(source.format));
}
/** Whether a block format has no sRGB variant. */
export function linearOnlyFormat3D(format: BlockFormat3D): boolean {
  return format === 'bc5' || format === 'bc6h';
}
/** Every level of half-float pixels, largest first. */
export function halfFloatLevels3D(source: HalfFloatPixels3D): readonly Uint16Array[] {
  return source.mips ? [source.data, ...source.mips] : [source.data];
}
/** Whether the value holds a block chain in one of the six original formats. */
export function isCompressedPixels3D(source: unknown): source is CompressedPixels3D {
  return isBlockPixels3D(source) && !linearOnlyFormat3D(source.format);
}
/** Whether a value has the shape of a block chain, including BC5 and BC6H. */
export function isBlockPixels3D(source: unknown): source is BlockPixels3D {
  return (
    typeof source === 'object' &&
    source !== null &&
    'levels' in source &&
    Array.isArray(source.levels) &&
    'format' in source &&
    typeof source.format === 'string' &&
    Object.prototype.hasOwnProperty.call(BLOCK_BYTES_3D, source.format)
  );
}

/** A texture to make: its name, wrapping and filters, its mipmaps and color space, whether it is flipped, and its anisotropy. */
export interface TextureOptions3D {
  readonly name?: string;
  readonly wrapS?: TextureWrap3D;
  readonly wrapT?: TextureWrap3D;
  readonly magFilter?: TextureFilter3D;
  readonly minFilter?: TextureFilter3D;
  readonly mipmaps?: boolean;
  readonly colorSpace?: TextureColorSpace3D;
  readonly flipY?: boolean;
  readonly anisotropy?: number;
  /** Texture coordinate set to sample with: 0 for `uv`, 1 for `uv1`. */
  readonly channel?: 0 | 1;
}

/** Whether a value holds plain pixels. */
export function isTexturePixels3D(source: unknown): source is TexturePixels3D {
  return typeof source === 'object' && source !== null && (source as TexturePixels3D).data instanceof Uint8Array;
}
/** One level of a block-compressed chain as a renderer lays it out; sizes are in texels. */
export interface CompressedLevelLayout3D {
  /** The level's own size: the chain's base halved once per level, down to 1. */
  readonly width: number;
  readonly height: number;
  /** The level's size in the texture made for the chain. */
  readonly allocatedWidth: number;
  readonly allocatedHeight: number;
  /** The extent an upload of the level names. */
  readonly uploadWidth: number;
  readonly uploadHeight: number;
  /** The bytes the chain stores for the level: its whole 4x4 blocks, one block even for a 2x2 or 1x1 level. */
  readonly byteLength: number;
  /** Bytes in one row of those blocks. */
  readonly bytesPerRow: number;
  /** Rows of those blocks. */
  readonly rows: number;
}
/** A block-compressed chain as a renderer lays it out. */
export interface CompressedChainLayout3D {
  /** Base size of the texture made for the chain. */
  readonly width: number;
  readonly height: number;
  readonly levels: readonly CompressedLevelLayout3D[];
  /**
   * The share of the texture's base, across and down, that the chain's texels cover: 1 unless whole blocks rounded the
   * base up. A renderer that rounds samples the whole rounded texture, so a base whose edges are not multiples of 4 is
   * sampled over a slightly larger area than one that does not round.
   */
  readonly contentScale: readonly [number, number];
}

/**
 * How a renderer lays out a block-compressed chain whose size and level count are valid. With `wholeBlocks`, as WebGPU
 * requires of block formats, the texture's base is rounded up to whole blocks, its levels halve that base, and each
 * level is uploaded as the blocks the chain stores for it, counted from the level's own size; where rounding gives a
 * small level one block more than the chain stores, as for an 18-texel edge at its 5-texel level, that block is not
 * written. Without it, as WebGL2 takes them, the texture and every upload keep the chain's own sizes.
 */
export function compressedChainLayout3D(
  source: Pick<BlockPixels3D, 'width' | 'height' | 'format'> & { readonly levels: { readonly length: number } },
  wholeBlocks: boolean
): CompressedChainLayout3D {
  const block = BLOCK_BYTES_3D[source.format];
  const width = wholeBlocks ? Math.ceil(source.width / 4) * 4 : source.width,
    height = wholeBlocks ? Math.ceil(source.height / 4) * 4 : source.height;
  const levels: CompressedLevelLayout3D[] = [];
  for (let level = 0; level < source.levels.length; level++) {
    const own = [Math.max(1, source.width >> level), Math.max(1, source.height >> level)] as const;
    const columns = Math.ceil(own[0] / 4),
      rows = Math.ceil(own[1] / 4);
    levels.push({
      width: own[0],
      height: own[1],
      allocatedWidth: Math.max(1, width >> level),
      allocatedHeight: Math.max(1, height >> level),
      uploadWidth: wholeBlocks ? columns * 4 : own[0],
      uploadHeight: wholeBlocks ? rows * 4 : own[1],
      byteLength: columns * rows * block,
      bytesPerRow: columns * block,
      rows
    });
  }
  return { width, height, levels, contentScale: [source.width / width, source.height / height] };
}

/** Refuse a source no renderer could upload. */
export function checkSource(source: TextureSource3D): void {
  if (typeof source !== 'object' || source === null) throw new World3DError('WORLD3D_INPUT_INVALID', 'texture source');
  if ('levels' in source && Array.isArray(source.levels) && 'format' in source && typeof source.format === 'string') {
    if (!isBlockPixels3D(source)) throw new World3DError('WORLD3D_INPUT_INVALID', 'compressed format');
    const width = requireCount3D(source.width, 'texture width', TEXTURE3D_LIMITS.maxEdge),
      height = requireCount3D(source.height, 'texture height', TEXTURE3D_LIMITS.maxEdge);
    // A chain ends at its 1x1 level: a texture has no level past it on any device.
    if (
      width === 0 ||
      height === 0 ||
      source.levels.length === 0 ||
      source.levels.length > 1 + Math.floor(Math.log2(Math.max(width, height)))
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'compressed levels');
    // Every level stores whole 4x4 blocks, so a level of 2x2 or 1x1 texels still holds one block.
    const layout = compressedChainLayout3D(source, false);
    source.levels.forEach((level, index) => {
      if (!(level instanceof Uint8Array) || level.byteLength !== layout.levels[index]!.byteLength)
        throw new World3DError('WORLD3D_INPUT_INVALID', 'compressed level size');
    });
    return;
  }
  if (isHalfFloatPixels3D(source)) {
    const width = requireCount3D(source.width, 'texture width', TEXTURE3D_LIMITS.maxEdge),
      height = requireCount3D(source.height, 'texture height', TEXTURE3D_LIMITS.maxEdge);
    const levels = halfFloatLevels3D(source);
    if (
      width === 0 ||
      height === 0 ||
      levels.length > 1 + Math.floor(Math.log2(Math.max(width, height))) ||
      levels.some(
        (level, i) =>
          !(level instanceof Uint16Array) || level.length !== Math.max(1, width >> i) * Math.max(1, height >> i) * 4
      )
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'half-float texture pixels');
    return;
  }
  if (!isTexturePixels3D(source)) return;
  const width = requireCount3D(source.width, 'texture width', TEXTURE3D_LIMITS.maxEdge);
  const height = requireCount3D(source.height, 'texture height', TEXTURE3D_LIMITS.maxEdge);
  if (width === 0 || height === 0 || source.data.byteLength !== width * height * 4)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'texture pixels');
}

/** The colour space of a texture made from `source`: linear for a source that holds nothing else. */
function sourceColorSpace(
  source: TextureSource3D,
  asked: TextureColorSpace3D | undefined
): TextureColorSpace3D | undefined {
  if (!linearOnlySource3D(source)) return asked;
  if (asked === 'srgb')
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      'a ' +
        (isBlockPixels3D(source) ? source.format : 'half-float') +
        " texture holds linear data only: leave colorSpace out or give 'linear'"
    );
  return 'linear';
}

/** What every kind of texture has. */
export abstract class TextureBase3D extends Resource3D {
  wrapS: TextureWrap3D;
  wrapT: TextureWrap3D;
  magFilter: TextureFilter3D;
  minFilter: TextureFilter3D;
  /** Generate a full mip chain and sample it trilinearly. */
  mipmaps: boolean;
  /** Color textures are 'srgb'; data textures (normal, roughness, occlusion) are 'linear'. */
  colorSpace: TextureColorSpace3D;
  /**
   * Flip rows at upload so V = 0 addresses the bottom row. glTF textures keep this false.
   * WebGL ignores the flag for ImageBitmap sources: decode those with `imageOrientation: 'flipY'`
   * instead, as loadTexture3D does.
   */
  flipY: boolean;
  anisotropy: number;
  /**
   * Texture coordinate set used when this texture is a material's occlusion
   * or emissive map: 0 reads `uv`, 1 reads `uv1`, the usual home of baked
   * lighting. Other map slots always use `uv`.
   */
  channel: 0 | 1;
  protected constructor(options: TextureOptions3D) {
    super();
    if (options.channel !== undefined && options.channel !== 0 && options.channel !== 1)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'texture channel');
    this.channel = options.channel ?? 0;
    this.name = options.name ?? '';
    this.wrapS = options.wrapS ?? 'repeat';
    this.wrapT = options.wrapT ?? 'repeat';
    this.magFilter = options.magFilter ?? 'linear';
    this.minFilter = options.minFilter ?? 'linear';
    this.mipmaps = options.mipmaps ?? true;
    this.colorSpace = options.colorSpace ?? 'srgb';
    this.flipY = options.flipY ?? false;
    this.anisotropy = options.anisotropy ?? 1;
  }
}

/** A texture for 3D materials; set its source to change its picture. */
export class Texture3D extends TextureBase3D {
  #source: TextureSource3D;
  /** UV transform applied as: uv' = rotate(uv * repeat) + offset. */
  readonly offset = new Float32Array([0, 0]);
  readonly repeat = new Float32Array([1, 1]);
  rotation = 0;
  constructor(source: TextureSource3D, options: TextureOptions3D = {}) {
    super(options);
    checkSource(source);
    this.colorSpace = sourceColorSpace(source, options.colorSpace) ?? this.colorSpace;
    this.#source = source;
  }
  get source(): TextureSource3D {
    return this.#source;
  }
  /** Replace the pixel source and schedule a backend upload. */
  setSource(source: TextureSource3D): void {
    this.assertLive();
    checkSource(source);
    if (linearOnlySource3D(source)) sourceColorSpace(source, this.colorSpace);
    this.#source = source;
    this.touch();
  }
  /** True when offset, repeat or rotation differ from the identity transform. */
  get hasTransform(): boolean {
    return (
      this.offset[0] !== 0 ||
      this.offset[1] !== 0 ||
      this.repeat[0] !== 1 ||
      this.repeat[1] !== 1 ||
      this.rotation !== 0
    );
  }
}

/** Six square faces in +X, -X, +Y, -Y, +Z, -Z order. */
export class CubeTexture3D extends TextureBase3D {
  readonly faces: readonly TextureSource3D[];
  constructor(faces: readonly TextureSource3D[], options: TextureOptions3D = {}) {
    super({ wrapS: 'clamp', wrapT: 'clamp', ...options });
    if (!Array.isArray(faces) || faces.length !== 6) throw new World3DError('WORLD3D_INPUT_INVALID', 'cube faces');
    for (const face of faces) {
      checkSource(face);
      this.colorSpace = sourceColorSpace(face, options.colorSpace) ?? this.colorSpace;
    }
    this.faces = Object.freeze([...faces]);
  }
}

/** Single-color 1x1 texture, useful as a placeholder or constant map. */
export function createSolidTexture3D(
  r: number,
  g: number,
  b: number,
  a = 255,
  options: TextureOptions3D = {}
): Texture3D {
  return new Texture3D({ width: 1, height: 1, data: new Uint8Array([r, g, b, a]) }, { mipmaps: false, ...options });
}

/** Color storage of a render target: 8-bit sRGB, or half-float linear for values above 1. */
export type RenderTargetFormat3D = 'rgba8' | 'rgba16f';
/** A render target to make: its format, its depth, and its filters and wrapping. */
export interface RenderTargetOptions3D {
  readonly name?: string;
  /**
   * 'rgba16f' keeps unclamped linear light and skips tone mapping, for
   * post-processing. Backends without float targets fall back to 'rgba8'.
   */
  readonly format?: RenderTargetFormat3D;
  /** Keep depth in a texture the post-processing chain can read, instead of a write-only buffer. */
  readonly depthTexture?: boolean;
  /** Attach a depth buffer so the target can be rendered with depth testing. */
  readonly depth?: boolean;
  readonly magFilter?: TextureFilter3D;
  readonly minFilter?: TextureFilter3D;
  readonly wrapS?: TextureWrap3D;
  readonly wrapT?: TextureWrap3D;
}
/**
 * Off-screen color target. Render a scene into it, then use `texture` as any
 * material map. A backend owns the pixels; the CPU side only carries the size.
 */
export class RenderTarget3D extends Resource3D {
  #width: number;
  #height: number;
  readonly depth: boolean;
  readonly format: RenderTargetFormat3D;
  readonly depthTexture: boolean;
  /** Sampled view of the color attachment; its source is this target. */
  readonly texture: Texture3D;
  constructor(width: number, height: number, options: RenderTargetOptions3D = {}) {
    super();
    this.name = options.name ?? '';
    this.#width = requireCount3D(width, 'target width', TEXTURE3D_LIMITS.maxEdge);
    this.#height = requireCount3D(height, 'target height', TEXTURE3D_LIMITS.maxEdge);
    if (this.#width === 0 || this.#height === 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'target size');
    this.depth = options.depth ?? true;
    if (options.format !== undefined && options.format !== 'rgba8' && options.format !== 'rgba16f')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'target format');
    this.format = options.format ?? 'rgba8';
    this.depthTexture = this.depth && (options.depthTexture ?? false);
    this.texture = new Texture3D(this, {
      mipmaps: false,
      wrapS: options.wrapS ?? 'clamp',
      wrapT: options.wrapT ?? 'clamp',
      magFilter: options.magFilter ?? 'linear',
      minFilter: options.minFilter ?? 'linear',
      colorSpace: this.format === 'rgba16f' ? 'linear' : 'srgb'
    });
  }
  get width(): number {
    return this.#width;
  }
  get height(): number {
    return this.#height;
  }
  /** Reallocate the attachments at a new size; previous contents are discarded. */
  setSize(width: number, height: number): void {
    this.assertLive();
    const w = requireCount3D(width, 'target width', TEXTURE3D_LIMITS.maxEdge),
      h = requireCount3D(height, 'target height', TEXTURE3D_LIMITS.maxEdge);
    if (w === 0 || h === 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'target size');
    if (w === this.#width && h === this.#height) return;
    this.#width = w;
    this.#height = h;
    this.touch();
  }
  override dispose(): void {
    try {
      this.texture.dispose();
    } finally {
      super.dispose();
    }
  }
}

/**
 * Procedural sky cube: a vertical gradient from `ground` through `horizon` to
 * `zenith`, in sRGB. Useful as a background and a soft light probe.
 *
 * Colours are bytes, 0 to 255. Colours whose nine numbers are all from 0 to 1,
 * as the other colours of the 3D world are written, are read as fractions of
 * 255: `[0.4, 0.6, 1]` is the same sky as `[102, 153, 255]`. (Given as
 * fractions before this, a sky was nearly black.)
 */
export function createGradientCubeTexture3D(
  zenith: readonly [number, number, number],
  horizon: readonly [number, number, number],
  ground: readonly [number, number, number],
  size = 32
): CubeTexture3D {
  const edge = requireCount3D(size, 'cube size', 1024);
  if (edge < 2) throw new World3DError('WORLD3D_INPUT_INVALID', 'cube size');
  const all = [...zenith, ...horizon, ...ground];
  if (all.length !== 9 || !all.every(v => typeof v === 'number' && v >= 0 && v <= 255))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'sky colour');
  if (all.every(v => v <= 1)) {
    const bytes = (c: readonly [number, number, number]) => c.map(v => v * 255) as unknown as [number, number, number];
    zenith = bytes(zenith);
    horizon = bytes(horizon);
    ground = bytes(ground);
  }
  const direction: [number, number, number] = [0, 0, 0];
  const faces: TexturePixels3D[] = [];
  for (let face = 0; face < 6; face++) {
    const data = new Uint8Array(edge * edge * 4);
    for (let y = 0; y < edge; y++) {
      for (let x = 0; x < edge; x++) {
        // Texel center on the cube surface, following the OpenGL cube-map face layout.
        const s = ((x + 0.5) / edge) * 2 - 1,
          t = ((y + 0.5) / edge) * 2 - 1;
        cubeFaceDirection3D(face, s, t, direction);
        const [dx, dy, dz] = direction;
        const up = dy / Math.hypot(dx, dy, dz),
          from = up >= 0 ? horizon : ground,
          to = up >= 0 ? zenith : ground;
        const k = up >= 0 ? Math.pow(up, 0.6) : Math.min(1, -up * 4),
          o = (y * edge + x) * 4;
        const base = up >= 0 ? from : horizon;
        for (let c = 0; c < 3; c++) data[o + c] = Math.round(base[c]! + (to[c]! - base[c]!) * k);
        data[o + 3] = 255;
      }
    }
    faces.push({ width: edge, height: edge, data });
  }
  return new CubeTexture3D(faces, { mipmaps: true });
}
