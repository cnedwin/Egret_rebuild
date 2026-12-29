// SPDX-License-Identifier: Apache-2.0
// Pictures of one size in the layers of one texture, for shaders that choose among many without a binding for each,
// such as ground with sixteen kinds of soil.
import { World3DError, requireCount3D } from './core3D.js';
import { TextureBase3D, checkSource, compressedChainLayout3D, isCompressedPixels3D } from './Texture3D.js';
import type { TextureOptions3D, TextureSource3D } from './Texture3D.js';

/** The most layers and bytes a texture array takes. */
export const TEXTURE_ARRAY3D_LIMITS = Object.freeze({ maxLayers: 256, maxBytes: 536870912 } as const);
/** A texture array to make: its name, wrapping, filters, mipmaps, color space, flipping and anisotropy. */
export type TextureArrayOptions3D = Omit<TextureOptions3D, 'channel'>;

function sizeOf(source: TextureSource3D): readonly [number, number] {
  const image = source as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number };
  return [image.naturalWidth ?? image.width ?? 0, image.naturalHeight ?? image.height ?? 0];
}

/** Layers of one size and format. `setLayer` replaces one and uploads only that one. */
export class TextureArray3D extends TextureBase3D {
  readonly width: number;
  readonly height: number;
  readonly #layers: TextureSource3D[];
  readonly #versions: number[];
  #revision = 0;
  constructor(layers: readonly TextureSource3D[], options: TextureArrayOptions3D = {}) {
    super(options);
    if (!Array.isArray(layers) || layers.length === 0)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'a texture array needs an array of one or more layers');
    requireCount3D(layers.length, 'texture array layers', TEXTURE_ARRAY3D_LIMITS.maxLayers);
    checkSource(layers[0]!);
    [this.width, this.height] = sizeOf(layers[0]!);
    this.#layers = [layers[0]!];
    if (!(this.width > 0 && this.height > 0))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'texture array layer 0 has no width or height yet');
    for (let index = 1; index < layers.length; index++) this.#layers.push(this.#fitting(layers[index]!, index));
    this.#versions = layers.map(() => 1);
    if (this.byteLength > TEXTURE_ARRAY3D_LIMITS.maxBytes)
      throw new World3DError(
        'WORLD3D_BUDGET',
        'a texture array holds at most ' + TEXTURE_ARRAY3D_LIMITS.maxBytes + ' bytes, not ' + this.byteLength
      );
  }
  #fitting(source: TextureSource3D, index: number): TextureSource3D {
    checkSource(source);
    const first = this.#layers[0]!,
      [width, height] = sizeOf(source),
      described = 'texture array layer ' + index;
    if (width !== this.width || height !== this.height)
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        described + ' is ' + width + 'x' + height + ', but every layer must be ' + this.width + 'x' + this.height
      );
    if (isCompressedPixels3D(first) !== isCompressedPixels3D(source))
      throw new World3DError('WORLD3D_INPUT_INVALID', described + ': compressed and plain layers cannot be mixed');
    if (
      isCompressedPixels3D(first) &&
      isCompressedPixels3D(source) &&
      (first.format !== source.format || first.levels.length !== source.levels.length)
    )
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        described + ' must have the format and level count of layer 0: ' + first.format + ', ' + first.levels.length
      );
    return source;
  }
  /** How many layers there are. */
  get layerCount(): number {
    return this.#layers.length;
  }
  /** The picture of each layer. */
  get layers(): readonly TextureSource3D[] {
    return this.#layers;
  }
  /** What the layers take on the GPU, mip levels included. */
  get byteLength(): number {
    const first = this.#layers[0]!;
    let bytes = 0;
    if (isCompressedPixels3D(first))
      for (const level of compressedChainLayout3D(first, true).levels) bytes += level.byteLength;
    else {
      let width = this.width,
        height = this.height;
      bytes = width * height * 4;
      while (this.mipmaps && (width > 1 || height > 1)) {
        width = Math.max(1, width >> 1);
        height = Math.max(1, height >> 1);
        bytes += width * height * 4;
      }
    }
    return bytes * this.#layers.length;
  }
  /** Increases with every `setLayer`. */
  get revision(): number {
    return this.#revision;
  }
  /** Increases with every `setLayer` of this layer. */
  layerVersion(index: number): number {
    return this.#versions[index] ?? 0;
  }
  /** Replace one layer with a picture of the same size and format. Pixels edited in place need this call too. */
  setLayer(index: number, source: TextureSource3D): void {
    this.assertLive();
    if (!Number.isInteger(index) || index < 0 || index >= this.#layers.length)
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        'texture array layer ' + index + ': layers are 0 to ' + (this.#layers.length - 1)
      );
    this.#layers[index] = this.#fitting(source, index);
    this.#versions[index]!++;
    this.#revision++;
  }
}

/** Makes a texture whose layers are pictures of one size: plain RGBA pixels, one compressed format, or decoded images. */
export function createTextureArray3D(
  layers: readonly TextureSource3D[],
  options: TextureArrayOptions3D = {}
): TextureArray3D {
  return new TextureArray3D(layers, options);
}
