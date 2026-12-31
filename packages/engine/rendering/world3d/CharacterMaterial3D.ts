// SPDX-License-Identifier: Apache-2.0
// Materials for people: skin, hair, eyes and silk. Each is a standard material with a shading of its own on WebGPU and
// a style from 0, lit as in life, to 1, painted. WebGL2 draws the standard material beneath, set up to come close.
import { World3DError } from './core3D.js';
import { Material3D, setColor3D, type ColorInput3D, type StandardMaterialOptions3D } from './Material3D.js';
import { createMaterialExtension3D, type MaterialExtension3D } from './MaterialExtension3D.js';
import type { Object3D } from './Object3D.js';
import { Texture3D } from './Texture3D.js';
import {
  CHARACTER_HEAD_AT_3D,
  CHARACTER_PARAMETERS_3D,
  CHARACTER_TEXTURES_3D,
  characterProgram3D,
  type CharacterKind3D,
  type CharacterParameter3D
} from './characterShader3D.js';

export type { CharacterKind3D } from './characterShader3D.js';

type Parameters3D<K extends CharacterKind3D> = (typeof CHARACTER_PARAMETERS_3D)[K];
/** The names of a kind's parameters that are numbers, or colours. */
type Named<K extends CharacterKind3D, V> = {
  [N in keyof Parameters3D<K>]: Parameters3D<K>[N] extends { readonly value: number }
    ? V extends number
      ? N
      : never
    : V extends number
      ? never
      : N;
}[keyof Parameters3D<K>];

/** How the painted look is drawn. All of it grows with `stylization`; at 0 none of it shows. */
export interface StylizationOptions3D {
  /** 0, the default, is lit as in life; 1 is painted: two tones, a drawn line and a light along the edge. */
  readonly stylization?: number;
  /** The tint of the shade. */
  readonly shadowColor?: ColorInput3D;
  /** How much light a spot needs to count as lit. More widens the shade. */
  readonly shadowEdge?: number;
  /** Half the width of the border between the tones, 0.005 to 0.5. */
  readonly shadowSoftness?: number;
  /** Strength and colour of the line where the surface turns away. */
  readonly contour?: number;
  readonly contourColor?: ColorInput3D;
  /** Strength, width and colour of the light along the edge on the lit side. */
  readonly rim?: number;
  readonly rimWidth?: number;
  readonly rimColor?: ColorInput3D;
}
export interface SkinMaterialOptions3D extends StandardMaterialOptions3D, StylizationOptions3D {
  /** How far each colour of light spreads under the skin, as shares of `scatterDistance`. */
  readonly scatterColor?: ColorInput3D;
  /** How far light spreads, in metres. 0.0037 suits a face; use the scene's own unit if it is not a metre. */
  readonly scatterDistance?: number;
  /** How bent the surface is: 1 over its radius in metres. The green of `thicknessMap` scales it. */
  readonly curvature?: number;
  /** How thick the part is, in metres: light behind an ear or a finger comes through. 0, the default, lets none. */
  readonly thickness?: number;
  /** Red times `thickness` is how thick a spot is, green times `curvature` how bent. */
  readonly thicknessMap?: Texture3D;
  /**
   * The painted shade of a face: (1 - cos a) / 2 for the angle a that a level light may go round the head before the
   * spot is dark, toward +X of the head in red, toward -X in green; blue is where the map holds. Needs a
   * CharacterHead3D and takes the place of the drawn shade as `stylization` grows.
   */
  readonly faceShadowMap?: Texture3D;
  readonly faceShadow?: number;
}
export interface HairMaterialOptions3D extends StandardMaterialOptions3D, StylizationOptions3D {
  /** Strength and colour of the first highlight, which light makes off the strands. */
  readonly highlight?: number;
  readonly highlightColor?: ColorInput3D;
  /** The second highlight, in the colour of the hair times `secondaryColor`: 0.3 is as in life, 0 leaves it out. */
  readonly secondary?: number;
  readonly secondaryColor?: ColorInput3D;
  readonly secondaryRoughness?: number;
  /** How far each highlight lies along the strand from where a mirror would have it: above 0 toward the root. */
  readonly highlightShift?: number;
  readonly secondaryShift?: number;
  /** How far the red of `strandMap` moves the highlights from strand to strand. */
  readonly shiftVariation?: number;
  /** 0 lights each card by itself, 1 the whole head as one ball. Needs a CharacterHead3D. */
  readonly flatten?: number;
  /** How much light goes on through the strands. */
  readonly translucency?: number;
  /** How deep, in metres, light reaches into the hair. */
  readonly depth?: number;
  /** Strands along (red, green) * 2 - 1 of the texture coordinates. Without it they run along v. */
  readonly directionMap?: Texture3D;
  /** Red moves the highlight, 0.5 leaves it; green is how open the strand lies. */
  readonly strandMap?: Texture3D;
  /**
   * Thin the edges by a fine grain in every pass. Without it the edges are cut, spread over the samples where the pass
   * has several, and the grain comes by itself with temporal anti-aliasing, which turns it into soft hair.
   */
  readonly dither?: boolean;
}
export interface EyeMaterialOptions3D extends StandardMaterialOptions3D, StylizationOptions3D {
  readonly irisColor?: ColorInput3D;
  /** Where the iris is on `map`, and how large: its middle and radius in texture coordinates. */
  readonly irisX?: number;
  readonly irisY?: number;
  readonly irisRadius?: number;
  /** How deep the iris lies under the cornea, as a share of its radius. */
  readonly irisDepth?: number;
  /** 1 leaves the pupil as it is on the map; 0.3 to 2.5. */
  readonly pupil?: number;
  readonly corneaRoughness?: number;
  /** How much rounder the cornea is than the ball. 0 for a mesh that has the bulge. */
  readonly corneaBulge?: number;
  /** Light the cornea gathers on the far side of the iris. */
  readonly caustic?: number;
  /** The dark ring round the iris. */
  readonly limbus?: number;
  /** Two small windows mirrored in the eye whatever the surroundings. */
  readonly catchlight?: number;
  /** The shade of the upper lid. */
  readonly lidShadow?: number;
}
export interface SilkMaterialOptions3D extends StandardMaterialOptions3D, StylizationOptions3D {
  /** The soft light off the fibres that stand up. */
  readonly sheen?: number;
  readonly sheenColor?: ColorInput3D;
  /** 0.2 to 1. */
  readonly sheenRoughness?: number;
  /** For cloth of two colours: the tint of the threads that show at a slant, and how much. */
  readonly secondColor?: ColorInput3D;
  readonly changeable?: number;
  /** 0 has round highlights, 1 draws them out across the threads. */
  readonly anisotropy?: number;
  /** Turns the threads, in radians. At 0 they run along u. */
  readonly threadAngle?: number;
  /** How bright and coloured the threads mirror. */
  readonly luster?: number;
  /** Light through a thin layer, as in gauze. */
  readonly translucency?: number;
  /** Threads along (red, green) * 2 - 1 of the texture coordinates; blue scales sheen and luster. */
  readonly threadMap?: Texture3D;
}

const invalid = (what: string): World3DError => new World3DError('WORLD3D_INPUT_INVALID', what);
const rgb = new Float32Array(3);
/** One of a kind's own maps, checked here because the renderer would draw a wrong one as white. */
function mapOf(kind: CharacterKind3D, name: string, value: unknown): Texture3D | undefined {
  if (value === undefined || value instanceof Texture3D) return value;
  throw invalid(kind + ' material ' + name + ' must be a Texture3D or undefined');
}

/**
 * A material of `createSkinMaterial3D`, `createHairMaterial3D`, `createEyeMaterial3D` or `createSilkMaterial3D`. The
 * fields of a standard material work as ever; `get`, `set` and `setMap` reach the parameters and maps of its kind.
 */
export class CharacterMaterial3D<K extends CharacterKind3D = CharacterKind3D> extends Material3D {
  readonly kind: K;
  /** The maps of its kind, by name. `setMap` changes them. */
  readonly maps: Readonly<Record<string, Texture3D | undefined>>;
  #own: MaterialExtension3D;
  constructor(kind: K, options: StandardMaterialOptions3D = {}) {
    super('standard', options);
    this.kind = kind;
    this.metallic = options.metallic ?? 0;
    this.roughness = options.roughness ?? 0.5;
    this.metallicRoughnessMap = options.metallicRoughnessMap;
    this.environmentIntensity = options.environmentIntensity ?? 1;
    const all: Readonly<Record<string, CharacterParameter3D>> = CHARACTER_PARAMETERS_3D[kind],
      given = options as Readonly<Record<string, unknown>>,
      maps = CHARACTER_TEXTURES_3D[kind] as readonly string[],
      textures: Record<string, Texture3D | undefined> = {};
    for (const name of maps) {
      const map = mapOf(kind, name, given[name]);
      if (map) textures[name] = map;
    }
    this.#own = {
      ...createMaterialExtension3D(characterProgram3D(kind, Object.keys(textures))),
      textures
    };
    this.maps = textures;
    this.extension = this.#own;
    for (const [name, parameter] of Object.entries(all)) {
      const value = given[name] ?? parameter.value;
      this.#write(name, typeof value === 'boolean' ? Number(value) : (value as ColorInput3D));
    }
  }
  /**
   * Whether the shading of its kind is drawn. false draws the standard material beneath, as WebGL2 does; what was set
   * is kept. Both can be made ready by `preparePipelines`, called once with each.
   * `renderer.info.features` tells what was drawn: characterSkin, characterHair, characterEye or characterSilk is
   * `active` or, on WebGL2, `unavailable`.
   */
  get enabled(): boolean {
    return this.extension !== undefined;
  }
  set enabled(value: boolean) {
    if (value === this.enabled) return;
    this.extension = value ? this.#own : undefined;
    this.touch();
  }
  /** From 0, lit as in life, to 1, painted. */
  get stylization(): number {
    return this.#own.uniforms[CHARACTER_PARAMETERS_3D[this.kind].stylization.at]!;
  }
  set stylization(value: number) {
    this.#write('stylization', value);
  }
  #write(name: string, value: ColorInput3D): void {
    const parameter = (CHARACTER_PARAMETERS_3D[this.kind] as Readonly<Record<string, CharacterParameter3D>>)[name];
    if (!parameter)
      throw invalid(
        this.kind +
          ' material has no "' +
          name +
          '"; it has ' +
          Object.keys(CHARACTER_PARAMETERS_3D[this.kind]).join(', ')
      );
    const uniforms = this.#own.uniforms,
      { at, min, max } = parameter;
    if (typeof parameter.value === 'number') {
      if (typeof value !== 'number' || !(value >= min && value <= max))
        throw invalid(this.kind + ' material ' + name + ' goes from ' + min + ' to ' + max + ', not ' + String(value));
      uniforms[at] = value;
      // The standard material beneath has a sheen as well, and follows this one.
      if (this.kind === 'silk' && (name === 'sheen' || name === 'sheenRoughness')) this[name] = value;
      return;
    }
    // The bits of a number that is no hex colour would make some other colour, black for NaN.
    if (typeof value === 'number' && !(Number.isInteger(value) && value >= 0 && value <= 0xffffff))
      throw invalid(this.kind + ' material ' + name + ' goes from 0x000000 to 0xffffff, not ' + String(value));
    setColor3D(rgb, value);
    for (let i = 0; i < 3; i++)
      if (!(rgb[i]! >= min && rgb[i]! <= max))
        throw invalid(this.kind + ' material ' + name + ' takes components from ' + min + ' to ' + max);
    uniforms.set(rgb, at);
    if (this.kind === 'silk' && name === 'sheenColor') this.sheenColor.set(rgb);
  }
  /** Changes a parameter from the next draw on. Makes no garbage, so it may run every frame. */
  set(name: Named<K, number>, value: number): this;
  set(name: Named<K, string>, value: ColorInput3D): this;
  set(name: PropertyKey, value: ColorInput3D): this {
    this.#write(String(name), value);
    return this;
  }
  get(name: Named<K, number>): number;
  /** Reads a colour into `out`. */
  get(name: Named<K, string>, out: Float32Array): Float32Array;
  get(name: PropertyKey, out?: Float32Array): number | Float32Array {
    const parameter = (CHARACTER_PARAMETERS_3D[this.kind] as Readonly<Record<string, CharacterParameter3D>>)[
      String(name)
    ];
    if (!parameter) throw invalid(this.kind + ' material has no "' + String(name) + '"');
    const uniforms = this.#own.uniforms;
    if (typeof parameter.value === 'number') return uniforms[parameter.at]!;
    const color = out ?? new Float32Array(3);
    for (let i = 0; i < 3; i++) color[i] = uniforms[parameter.at + i]!;
    return color;
  }
  /** Gives, swaps or takes away one of the kind's own maps. Adding or removing one changes the shader. */
  setMap(name: (typeof CHARACTER_TEXTURES_3D)[K][number], texture: Texture3D | undefined): this {
    if (!(CHARACTER_TEXTURES_3D[this.kind] as readonly string[]).includes(name))
      throw invalid(this.kind + ' material has no map "' + String(name) + '"');
    const { program, uniforms, textures } = this.#own;
    textures[name] = mapOf(this.kind, name, texture);
    const now = characterProgram3D(
      this.kind,
      Object.keys(textures).filter(key => textures[key] !== undefined)
    );
    if (now === program) return this;
    const { enabled } = this;
    this.#own = { program: now, uniforms, textures };
    if (enabled) this.extension = this.#own;
    this.touch();
    return this;
  }
  override clone(): CharacterMaterial3D<K> {
    const copy = new CharacterMaterial3D(this.kind),
      plain = super.clone(),
      { program, uniforms } = this.#own;
    for (const key of Object.keys(plain) as (keyof Material3D)[]) {
      const value = plain[key];
      // Its own number, shading and maps it has from the constructor.
      if (['id', 'shading', 'extension', 'maps'].includes(key)) continue;
      // The constructor made the arrays of numbers; they are filled, not swapped.
      if (value instanceof Float32Array) (copy[key] as Float32Array).set(value);
      else (copy as unknown as Record<string, unknown>)[key] = value;
    }
    copy.#own = { program, uniforms: uniforms.slice(), textures: Object.assign(copy.maps, this.maps) };
    copy.extension = this.enabled ? copy.#own : undefined;
    return copy;
  }
  /** @internal Twelve floats of a CharacterHead3D. */
  setHead(place: Float32Array): void {
    this.#own.uniforms.set(place, CHARACTER_HEAD_AT_3D);
  }
}

/** Skin that light goes into: a soft red border of the shade, and light through ears and fingers. */
export function createSkinMaterial3D(options: SkinMaterialOptions3D = {}): CharacterMaterial3D<'skin'> {
  return new CharacterMaterial3D('skin', { roughness: 0.5, ...options });
}
/**
 * Hair of cards with strands on them: two highlights along the strands and light through them. Strands run along v, or
 * as `directionMap` says; give the geometry tangents, or every triangle shows in the highlights.
 */
export function createHairMaterial3D(options: HairMaterialOptions3D = {}): CharacterMaterial3D<'hair'> {
  const material = new CharacterMaterial3D('hair', {
    roughness: 0.33,
    side: 'double',
    alphaMode: 'mask',
    alphaCutoff: 0.35,
    ...options
  });
  // For WebGL2, which has the standard lobes alone.
  material.sheen = 0.06;
  material.sheenRoughness = 0.28;
  return material;
}
/** An eyeball with the iris on `map`: a cornea that bends the view, a lit bowl under it, and highlights. */
export function createEyeMaterial3D(options: EyeMaterialOptions3D = {}): CharacterMaterial3D<'eye'> {
  return new CharacterMaterial3D('eye', { roughness: 0.2, ...options });
}
/** Silk: highlights drawn out across the threads, a soft sheen, and cloth of two colours. */
export function createSilkMaterial3D(options: SilkMaterialOptions3D = {}): CharacterMaterial3D<'silk'> {
  return new CharacterMaterial3D('silk', { roughness: 0.42, ...options });
}

/** A material of any kind. One of a known kind is not a `CharacterMaterial3D` of all kinds: it takes fewer names. */
type SomeCharacterMaterial3D =
  | CharacterMaterial3D
  | { [K in CharacterKind3D]: CharacterMaterial3D<K> }[CharacterKind3D];
export interface CharacterHeadOptions3D {
  /** Those of the head: its skin, hair and eyes. Clothes need none of it. */
  readonly materials: readonly SomeCharacterMaterial3D[];
  /** The middle of the head in the object's own space, the origin unless given. */
  readonly center?: readonly [number, number, number];
  /** The way the face looks, in the object's own space: [0, 0, 1] unless given. */
  readonly forward?: readonly [number, number, number];
  readonly up?: readonly [number, number, number];
}
/**
 * Where a head is and faces. Skin with a `faceShadowMap` and hair with `flatten` need it. Call `update` each frame
 * after the head has moved, before the scene is drawn. A material belongs to one head: clone it for another person.
 */
export class CharacterHead3D {
  readonly object: Object3D;
  /** The middle of the head in the object's own space, as [x, y, z]. */
  readonly center: Float32Array;
  readonly forward: Float32Array;
  readonly up: Float32Array;
  readonly materials: SomeCharacterMaterial3D[];
  constructor(
    /** The head's bone or mesh. */
    object: Object3D,
    options: CharacterHeadOptions3D
  ) {
    this.object = object;
    this.materials = [...options.materials];
    if (!this.materials.every(material => material instanceof CharacterMaterial3D))
      throw invalid('character head takes materials for skin, hair, eyes and silk only');
    this.center = new Float32Array(options.center ?? [0, 0, 0]);
    this.forward = new Float32Array(options.forward ?? [0, 0, 1]);
    this.up = new Float32Array(options.up ?? [0, 1, 0]);
    for (const list of [this.center, this.forward, this.up])
      if (list.length !== 3 || !list.every(Number.isFinite))
        throw invalid('character head takes [x, y, z] of finite numbers');
    const u = this.up,
      f = this.forward,
      across = Math.hypot(u[1]! * f[2]! - u[2]! * f[1]!, u[2]! * f[0]! - u[0]! * f[2]!, u[0]! * f[1]! - u[1]! * f[0]!);
    if (!(across > 1e-4 * Math.hypot(...u) * Math.hypot(...f)))
      throw invalid('character head takes a forward and an up that point different ways');
    this.update();
  }
  update(): this {
    this.object.updateWorldMatrix();
    const m = this.object.matrixWorld,
      c = this.center,
      f = this.forward,
      u = this.up,
      p = place;
    for (let i = 0; i < 3; i++) {
      p[4 + i] = m[i]! * u[0]! + m[4 + i]! * u[1]! + m[8 + i]! * u[2]!;
      p[8 + i] = m[i]! * f[0]! + m[4 + i]! * f[1]! + m[8 + i]! * f[2]!;
      p[3 + i * 4] = m[i]! * c[0]! + m[4 + i]! * c[1]! + m[8 + i]! * c[2]! + m[12 + i]!;
    }
    // Up stays; forward is made level with it, and right follows from both.
    unit(4);
    const lean = p[4]! * p[8]! + p[5]! * p[9]! + p[6]! * p[10]!;
    for (let i = 0; i < 3; i++) p[8 + i] = p[8 + i]! - p[4 + i]! * lean;
    unit(8);
    p[0] = p[5]! * p[10]! - p[6]! * p[9]!;
    p[1] = p[6]! * p[8]! - p[4]! * p[10]!;
    p[2] = p[4]! * p[9]! - p[5]! * p[8]!;
    for (let i = 0; i < this.materials.length; i++) this.materials[i]!.setHead(p);
    return this;
  }
}
export function createCharacterHead3D(object: Object3D, options: CharacterHeadOptions3D): CharacterHead3D {
  return new CharacterHead3D(object, options);
}
const place = new Float32Array(12);
function unit(at: number): void {
  const x = place[at]!,
    y = place[at + 1]!,
    z = place[at + 2]!,
    size = Math.sqrt(x * x + y * y + z * z) || 1;
  for (let i = 0; i < 3; i++) place[at + i] = place[at + i]! / size;
}
