// SPDX-License-Identifier: Apache-2.0
// The materials, textures and pictures of a model written as a .glb: every factor and map that both glTF and the
// engine's loader know, each picture once. The file is written to look as the engine draws the model, so what the
// renderer does with a texture decides: its rows as flipY uploads them, its values in the colour space it is read in,
// and the transform of a material's colour map for every map on the first set of coordinates.
import { encodedImage3D } from './EncodedImages3D.js';
import { glbInvalid } from './GlbWriter3D.js';
import type { GlbEntry3D, GlbWriter3D } from './GlbWriter3D.js';
import type { Material3D } from './Material3D.js';
import { linearToSrgb, srgbToLinear } from './math3D.js';
import { crc32Of3D, encodePng3D } from './Png3D.js';
import { RenderTarget3D, TEXTURE3D_LIMITS, isCompressedPixels3D, isTexturePixels3D } from './Texture3D.js';
import type { Texture3D, TextureColorSpace3D, TextureFilter3D, TextureWrap3D } from './Texture3D.js';

/** Something of a model that its .glb does not hold, or holds in another form. */
export interface GlbLoss3D {
  /** What it belongs to. */
  readonly kind: 'node' | 'mesh' | 'attribute' | 'morph' | 'skin' | 'material' | 'texture' | 'animation';
  /** The name of that node, geometry, morph target, material, texture or clip; empty when it has none. */
  readonly name: string;
  /** What was left out or changed, and why, as whole sentences. */
  readonly message: string;
}
/** Tells a loss. The same sentence is passed on once, however many uses meet it. */
export type LoseGlb3D = (kind: GlbLoss3D['kind'], name: string, message: string) => void;

/** RGBA rows, top row first: what `getImageData` of a canvas returns, or a texture's own pixels. */
export interface GlbPixels3D {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}
/** Asks the caller for the picture of a texture: the bytes of its file, or its pixels. */
export type GlbImageSource3D = (texture: Texture3D) => Uint8Array | GlbPixels3D | undefined;

/** How a loss names the thing it is about, at the start of a sentence or `inside` one. */
export function glbCalled(what: string, name: string, inside = false): string {
  return name === ''
    ? (inside ? 'a ' : 'A ') + what + ' without a name'
    : (inside ? 'the ' : 'The ') + what + ' "' + name + '"';
}
/** Words as a sentence lists them: a, b and c. */
export function glbListed(words: readonly string[]): string {
  return words.length < 2 ? (words[0] ?? '') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1]!;
}

const WRAP: Readonly<Record<TextureWrap3D, number>> = { repeat: 10497, clamp: 33071, mirror: 33648 };
const FILTER: Readonly<Record<TextureFilter3D, number>> = { nearest: 9728, linear: 9729 };
// Between two levels both filters blend: a texture with mipmaps is sampled trilinearly.
const MIPMAP_FILTER: Readonly<Record<TextureFilter3D, number>> = { nearest: 9986, linear: 9987 };

/** The media type of an encoded picture a glTF can hold, by its first bytes. */
function mediaType(bytes: Uint8Array): string | undefined {
  const starts = (...magic: number[]): boolean => magic.every((byte, i) => bytes[i] === byte);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb) && bytes.length >= 80) return 'image/ktx2';
  return undefined;
}

/**
 * `pixels` with its rows turned over, its values taken from one colour space to the other, the green of a normal map
 * pointing the other way, or any of these.
 */
function redrawn(pixels: GlbPixels3D, flip: boolean, to: TextureColorSpace3D | undefined, turn: boolean): Uint8Array {
  const { width, height, data } = pixels,
    out = new Uint8Array(data.length),
    stride = width * 4;
  for (let y = 0; y < height; y++) {
    const from = (flip ? height - 1 - y : y) * stride;
    out.set(data.subarray(from, from + stride), y * stride);
  }
  if (to !== undefined) {
    const table = Uint8Array.from({ length: 256 }, (_, i) =>
      Math.round((to === 'srgb' ? linearToSrgb(i / 255) : srgbToLinear(i / 255)) * 255)
    );
    for (let i = 0; i < out.length; i++) if (i % 4 !== 3) out[i] = table[out[i]!]!;
  }
  if (turn) for (let i = 1; i < out.length; i += 4) out[i] = 255 - out[i]!;
  return out;
}

interface Picture {
  /** The file of the picture, where one is known. */
  readonly file: Uint8Array | undefined;
  /** Its pixels, where the core can read them. */
  readonly pixels: GlbPixels3D | undefined;
}

export class GlbMaterials3D {
  readonly #out: GlbWriter3D;
  readonly #lose: LoseGlb3D;
  readonly #ask: GlbImageSource3D | undefined;
  readonly #materials = new Map<Material3D | null, Map<string, number>>();
  readonly #pictures = new Map<object, Picture>();
  readonly #textures = new Map<Texture3D, Map<string, number | undefined>>();
  readonly #textureKeys = new Map<string, number>();
  readonly #images = new Map<string, number | undefined>();
  readonly #files = new Map<string, { readonly bytes: Uint8Array; readonly index: number }[]>();
  readonly #samplers = new Map<string, number>();
  readonly #ids = new Map<object, number>();

  constructor(out: GlbWriter3D, lose: LoseGlb3D, ask: GlbImageSource3D | undefined) {
    this.#out = out;
    this.#lose = lose;
    this.#ask = ask;
  }

  #id(object: object): number {
    let id = this.#ids.get(object);
    if (id === undefined) this.#ids.set(object, (id = this.#ids.size));
    return id;
  }

  // ---- pictures ------------------------------------------------------------------
  /** What is known of a texture's picture: what the caller gives comes before what the engine holds. */
  #picture(texture: Texture3D): Picture {
    const source = texture.source,
      known = this.#pictures.get(source);
    if (known !== undefined) return known;
    const given = this.#ask?.(texture);
    let picture: Picture;
    if (given === undefined)
      picture = { file: encodedImage3D(source), pixels: isTexturePixels3D(source) ? source : undefined };
    else if (given instanceof Uint8Array) picture = { file: given.slice(), pixels: undefined };
    else {
      // A promise, a canvas or an image is a likely mistake; it has no rows of bytes and is refused here.
      const { width, height, data } = (given ?? {}) as GlbPixels3D;
      if (
        !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        !(width > 0 && width <= TEXTURE3D_LIMITS.maxEdge && height > 0 && height <= TEXTURE3D_LIMITS.maxEdge) ||
        data.length !== width * height * 4
      )
        throw glbInvalid('image: neither the bytes of a file nor pixels with their width, height and data');
      picture = { file: undefined, pixels: { width, height, data } };
    }
    this.#pictures.set(source, picture);
    return picture;
  }
  /** Writes a file of a picture, unless the same bytes are in the model already. */
  #file(bytes: Uint8Array, mimeType: string): number {
    const key = bytes.length + ':' + crc32Of3D(bytes);
    let same = this.#files.get(key);
    if (same === undefined) this.#files.set(key, (same = []));
    const found = same.find(entry => entry.bytes.every((byte, i) => byte === bytes[i]));
    if (found !== undefined) return found.index;
    const index = this.#out.images.push({ mimeType, bufferView: this.#out.view(bytes) }) - 1;
    same.push({ bytes, index });
    return index;
  }
  /**
   * The number of a texture's picture as a slot in `colorSpace` reads it, with its green the other way round when
   * `turn` is true, or undefined when it cannot be written.
   */
  #image(texture: Texture3D, colorSpace: TextureColorSpace3D, turn: boolean): number | undefined {
    const source = texture.source,
      other = texture.colorSpace !== colorSpace,
      key = this.#id(source) + ':' + texture.flipY + ':' + (other ? colorSpace : '') + ':' + turn;
    if (this.#images.has(key)) return this.#images.get(key);
    const { file, pixels } = this.#picture(texture),
      called = glbCalled('texture', texture.name),
      lose = (message: string): void => this.#lose('texture', texture.name, called + message);
    let index: number | undefined;
    const type = file && mediaType(file);
    if (type !== undefined && ((!texture.flipY && !other && !turn) || pixels === undefined)) {
      if (texture.flipY)
        lose(
          ' was left out: flipY turns its rows over, which cannot be done to the bytes of a file. Give its pixels ' +
            'through the image option.'
        );
      else {
        index = this.#file(file!, type);
        if (other)
          lose(
            ' was written as its file has it, though the engine reads its values as ' +
              texture.colorSpace +
              ' and a .glb as ' +
              colorSpace +
              ', so its colours differ.'
          );
        if (turn)
          lose(
            ' was written as its file has it, though the green of its normals points the other way in a .glb, so its ' +
              'relief is upside down. Give its pixels through the image option.'
          );
        if (type === 'image/ktx2' && new DataView(file!.buffer, file!.byteOffset).getUint32(12, true) !== 0)
          lose(' was written as a KTX2 file without Basis Universal data, which few other programs read.');
      }
    } else if (pixels !== undefined) {
      const data =
        texture.flipY || other || turn
          ? redrawn(pixels, texture.flipY, other ? colorSpace : undefined, turn)
          : pixels.data;
      index = this.#file(encodePng3D(pixels.width, pixels.height, data), 'image/png');
    } else
      lose(
        ' was left out: ' +
          (file !== undefined
            ? 'the bytes given for its picture are not a PNG, JPEG or KTX2 file.'
            : (source instanceof RenderTarget3D
                ? 'its picture is drawn by the renderer'
                : isCompressedPixels3D(source)
                  ? 'its picture is held as ' + source.format + ' blocks for a graphics card'
                  : 'its picture is an image that only the browser can read') +
              '. Give its bytes or pixels through the image option.')
      );
    this.#images.set(key, index);
    return index;
  }

  // ---- textures ------------------------------------------------------------------
  #sampler(texture: Texture3D): number {
    const entry = {
        magFilter: FILTER[texture.magFilter],
        minFilter: (texture.mipmaps ? MIPMAP_FILTER : FILTER)[texture.minFilter],
        wrapS: WRAP[texture.wrapS],
        wrapT: WRAP[texture.wrapT]
      },
      key = Object.values(entry).join();
    let index = this.#samplers.get(key);
    if (index === undefined) this.#samplers.set(key, (index = this.#out.samplers.push(entry) - 1));
    return index;
  }
  #texture(texture: Texture3D, colorSpace: TextureColorSpace3D, turn: boolean): number | undefined {
    const use = colorSpace + ':' + turn;
    let known = this.#textures.get(texture);
    if (known === undefined) this.#textures.set(texture, (known = new Map()));
    if (known.has(use)) return known.get(use);
    const image = this.#image(texture, colorSpace, turn);
    let index: number | undefined;
    if (image !== undefined) {
      const sampler = this.#sampler(texture),
        key = image + ':' + sampler + ':' + texture.name;
      index = this.#textureKeys.get(key);
      if (index === undefined) {
        const basis = this.#out.images[image]!.mimeType === 'image/ktx2';
        if (basis) this.#out.use('KHR_texture_basisu', true);
        index =
          this.#out.textures.push({
            name: texture.name || undefined,
            sampler,
            ...(basis ? { extensions: { KHR_texture_basisu: { source: image } } } : { source: image })
          }) - 1;
        this.#textureKeys.set(key, index);
      }
      if (texture.anisotropy > 1)
        this.#lose(
          'texture',
          texture.name,
          glbCalled('texture', texture.name) + ' was written without its anisotropic filtering.'
        );
    }
    known.set(use, index);
    return index;
  }

  // ---- materials -----------------------------------------------------------------
  /**
   * The number of a material as a mesh with (`uv`, `uv1`) or without its two sets of texture coordinates draws it, with
   * the green of its normal map the other way round when `turn` is true; null is the plain material of a geometry
   * written alone.
   */
  index(material: Material3D | null, uv: boolean, uv1: boolean, turn: boolean): number {
    let known = this.#materials.get(material);
    if (known === undefined) this.#materials.set(material, (known = new Map()));
    const key = uv + ':' + uv1 + ':' + turn;
    let index = known.get(key);
    if (index !== undefined) return index;
    const entry =
      material === null
        ? {
            name: 'vertex colours',
            pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.8 }
          }
        : this.#material(material, uv, uv1, turn);
    // Meshes with other vertex data share the material unless a map makes the difference.
    const text = JSON.stringify(entry),
      same = [...known.values()].find(other => JSON.stringify(this.#out.materials[other]) === text);
    index = same ?? this.#out.materials.push(entry) - 1;
    known.set(key, index);
    return index;
  }
  #material(m: Material3D, uv: boolean, uv1: boolean, turnGreen: boolean): GlbEntry3D {
    const called = glbCalled('material', m.name),
      standard = m.shading === 'standard',
      extensions: Record<string, GlbEntry3D> = {},
      missing: string[] = [];
    let clamped = false,
      unmapped = false;
    const extend = (name: string, value: GlbEntry3D): void => {
      this.#out.use(name);
      extensions[name] = value;
    };
    const finite = (value: number): number => {
      if (!Number.isFinite(value)) throw glbInvalid('material values: ' + (m.name || 'without a name'));
      return value;
    };
    /** A factor glTF allows from 0 to 1 only. */
    const factor = (value: number): number => {
      const inside = Math.min(1, Math.max(0, finite(value)));
      if (Math.abs(inside - value) > 1e-6) clamped = true;
      return inside;
    };
    const color = (values: ArrayLike<number>, scale = 1): number[] =>
      Array.from({ length: 3 }, (_, i) => factor(values[i]! * scale));

    // The renderer moves every map on the first set by the transform of the colour map, and none on the second.
    let transform: GlbEntry3D | undefined;
    if (m.map?.hasTransform) {
      transform = {
        offset: [finite(m.map.offset[0]!), finite(m.map.offset[1]!)],
        scale: [finite(m.map.repeat[0]!), finite(m.map.repeat[1]!)],
        // A file turns the other way round, as `loadGltf3D` says.
        rotation: -finite(m.map.rotation)
      };
    }
    const slot = (
      texture: Texture3D | undefined,
      colorSpace: TextureColorSpace3D,
      second = false,
      turn = false
    ): GlbEntry3D | undefined => {
      if (texture === undefined) return undefined;
      const onSecond = second && uv1 && texture.channel === 1;
      if (!onSecond && !uv) {
        unmapped = true;
        return undefined;
      }
      const index = this.#texture(texture, colorSpace, turn);
      if (index === undefined) return undefined;
      if (onSecond) return { index, texCoord: 1 };
      if (transform === undefined) return { index };
      this.#out.use('KHR_texture_transform');
      return { index, extensions: { KHR_texture_transform: transform } };
    };

    const roughness = standard
      ? factor(m.roughness)
      : m.shading === 'phong'
        ? // The width of the highlight of a Blinn-Phong exponent, as the roughness of the same width.
          factor(Math.pow(2 / (Math.max(0, finite(m.shininess)) + 2), 0.25))
        : 1;
    // Light given off: glTF holds a colour up to 1 and, beside it, a strength.
    const glow = Array.from(m.emissive, finite),
      strongest = Math.max(1, ...glow),
      strength = Math.max(0, finite(m.emissiveIntensity)) * strongest,
      glows = m.shading !== 'matcap' && strength > 0 && glow.some(value => value > 0);
    if (glows && strength !== 1) extend('KHR_materials_emissive_strength', { emissiveStrength: strength });
    const normal = slot(m.normalMap, 'linear', false, turnGreen),
      occlusion = slot(m.occlusionMap, 'linear', true),
      entry: GlbEntry3D = {
        name: m.name || undefined,
        pbrMetallicRoughness: {
          baseColorFactor: [...color(m.color), factor(m.opacity)],
          baseColorTexture: slot(m.map, 'srgb'),
          metallicFactor: standard ? factor(m.metallic) : 0,
          roughnessFactor: roughness,
          metallicRoughnessTexture: standard ? slot(m.metallicRoughnessMap, 'linear') : undefined
        },
        normalTexture: normal && (finite(m.normalScale) === 1 ? normal : { ...normal, scale: m.normalScale }),
        occlusionTexture:
          occlusion &&
          (m.occlusionStrength === 1 ? occlusion : { ...occlusion, strength: factor(m.occlusionStrength) }),
        emissiveTexture: m.shading === 'matcap' ? undefined : slot(m.emissiveMap, 'srgb', true),
        emissiveFactor: glows ? color(glow, 1 / strongest) : undefined,
        alphaMode: m.alphaMode === 'opaque' ? undefined : m.alphaMode === 'mask' ? 'MASK' : 'BLEND',
        alphaCutoff: m.alphaMode === 'mask' && m.alphaCutoff !== 0.5 ? Math.max(0, finite(m.alphaCutoff)) : undefined,
        doubleSided: m.side === 'front' ? undefined : true
      };
    if (m.shading === 'unlit') extend('KHR_materials_unlit', {});
    if (standard) {
      if (m.ior !== 1.5) extend('KHR_materials_ior', { ior: Math.max(1, finite(m.ior)) });
      if (m.transmission > 0) {
        extend('KHR_materials_transmission', { transmissionFactor: factor(m.transmission) });
        // An endless distance is what a glTF means by leaving the distance out.
        const far = m.attenuationDistance;
        if (m.thickness > 0 || far !== Infinity)
          extend('KHR_materials_volume', {
            thicknessFactor: Math.max(0, finite(m.thickness)),
            attenuationColor: color(m.attenuationColor),
            attenuationDistance: far > 0 && far !== Infinity ? far : undefined
          });
      }
      if (m.clearcoat > 0)
        extend('KHR_materials_clearcoat', {
          clearcoatFactor: factor(m.clearcoat),
          clearcoatRoughnessFactor: factor(m.clearcoatRoughness)
        });
      if (m.sheen > 0)
        extend('KHR_materials_sheen', {
          sheenColorFactor: color(m.sheenColor, m.sheen),
          sheenRoughnessFactor: factor(m.sheenRoughness)
        });
    }
    if (Object.keys(extensions).length > 0) entry.extensions = extensions;

    // ---- what a .glb does not hold
    const lose = (message: string): void => this.#lose('material', m.name, called + ' ' + message);
    if (m.shader !== undefined)
      lose(
        'draws with a shader of its own (' +
          m.shader.key +
          '), which a .glb cannot hold. Its colour, factors and maps were written without it.'
      );
    if (m.extension !== undefined)
      lose(
        'has shading of its own kind (' +
          m.extension.program.key +
          '), which a .glb cannot hold. Its colour, factors and maps were written without it.'
      );
    if (!standard && m.shading !== 'unlit')
      lose(
        'has ' +
          m.shading +
          ' lighting. It was written as a surface without metal of roughness ' +
          Number(roughness.toFixed(2)) +
          ', the nearest a .glb has' +
          (m.shading === 'matcap' ? ', without the picture its light was baked into.' : '.')
      );
    if (m.side === 'back') lose('draws the back of its triangles only. It was written to draw both sides.');
    if (clamped) lose('has values outside 0 to 1, which were brought inside.');
    if (unmapped)
      lose('has maps that were left out for a mesh without texture coordinates, on which the engine draws none.');
    if (!m.visible) lose('is hidden in the engine. A .glb has no hidden materials, so it shows.');
    const tell = (when: boolean, what: string): void => {
      if (when) missing.push(what);
    };
    tell(m.splat !== undefined, 'the ground layers blended by a weight map');
    tell(m.lightMap !== undefined, 'the light map');
    tell(m.reflectionMap !== undefined, 'the mirror image');
    tell(standard && m.environmentIntensity !== 1, 'the strength of the environment');
    tell(m.wireframe, 'drawing as a wireframe');
    tell(m.billboard, 'turning to face the camera');
    tell(m.screenSpace, 'drawing in screen coordinates');
    tell(m.alphaMode === 'blend' && m.blending !== 'normal', m.blending + ' blending');
    tell(m.softness > 0, 'fading where it nears other surfaces');
    tell(!m.depthTest, 'drawing without a depth test');
    tell(m.depthTest && m.depthWrite !== (m.alphaMode !== 'blend'), 'whether it writes depth');
    tell(m.polygonOffset !== undefined, 'the depth offset');
    tell(!m.fog, 'keeping clear of fog');
    tell(!m.toneMapped, 'keeping clear of tone mapping');
    if (missing.length > 0) lose('was written without what a .glb has no field for: ' + glbListed(missing) + '.');
    return entry;
  }
}
