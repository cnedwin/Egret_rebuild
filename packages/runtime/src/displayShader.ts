// SPDX-License-Identifier: Apache-2.0
// What a node holds for custom 2D shaders: its material, its filters and the parameters it gives values of its own.
// The programs, their language and their layout belong to `@egret/engine/shader2d`, which registers a port for every
// material and filter it makes. A game that never loads that entry has no port, and its nodes hold nothing here.
import type { SharedShader2D } from '@egret/contracts';
import type { DisplayObject } from './DisplayObject.js';
import type { EngineContext } from './ownership.js';
import { isAssetLease, readAssetLeaseValue } from './AssetLease.js';
import { isTexture, readTextureSnapshot } from './Texture.js';
import type { TextureImage2D } from './Texture.js';
import {
  assertVisualMutable,
  invalidDisplayValue,
  recordVisualChange,
  visualOf,
  VISUAL_APPEARANCE
} from './displayVisualState.js';
import { parentOf } from './displayTreeState.js';
import { engineOf } from './engineAffinity.js';
import { EgretError } from './EgretError.js';

/** The value of a shader parameter: a number, a list of numbers, or 0xRRGGBB for a `color`. */
export type ShaderValue2D = number | readonly number[];

/** A custom shader with its values and extra pictures, made by `createShaderMaterial2D` of `@egret/engine/shader2d`. */
export interface ObjectMaterial2D {
  /**
   * The value of every parameter, by name. A write is checked and shows in the next frame, on every object that has the
   * material and has no value of its own.
   */
  readonly uniforms: Record<string, ShaderValue2D>;
  dispose(): void;
}
/** What `DisplayObject.filters` takes: a `createShaderFilter2D` or a `CustomFilter` of `@egret/engine/shader2d`. */
export interface ObjectFilter2D {
  /** Units of the object, on each side, by which the filtered picture is larger than what the object holds. */
  padding: number;
}

/** What the capture asks of a material or a filter. `@egret/engine/shader2d` alone implements it. */
export interface ShaderPort2D {
  readonly kind: 'material' | 'filter';
  /** The source is of an Egret 5 filter, which was drawn upright on one picture and upside down on a group. */
  readonly legacy: boolean;
  readonly padding: number;
  /**
   * The program to draw with now, or undefined while its source is being read, when it failed and when the owner was
   * disposed: the object is then drawn as if it had none. `upright` matters for an Egret 5 source alone.
   */
  program(drawing: 'direct' | 'offscreen', upright: boolean): SharedShader2D | undefined;
  /** Whether there is no program because its source is still being read: there may be one in a later frame. */
  readonly reading: boolean;
  /** Whether a filter of its own may colour one picture directly with the same result as on the picture of a group. */
  readonly simple: boolean;
  /** Writes `rowVectors` vectors with the values of the owner. */
  writeRow(shader: SharedShader2D, into: Float32Array, at: number): void;
  /** Writes the value of one object over the row. A name or a type the program does not have is left out. */
  writeValue(shader: SharedShader2D, name: string, value: ShaderValue2D, into: Float32Array, at: number): void;
  /** Refuses a value with an EgretError when the program declares the parameter otherwise. */
  check(name: string, value: unknown): void;
  /** The extra pictures in the order of the declaration, or undefined when one is gone. */
  images(): readonly TextureImage2D[] | undefined;
  /** An engine draws, or would draw, with it: failures are told to that engine once. */
  seen(engine: EngineContext): void;
  /** Values that change without a call, as the uniforms of a CustomFilter: whether they differ from the last row. */
  changed?(): boolean;
}
const ports = new WeakMap<object, ShaderPort2D>();
export function shaderPortOf(owner: object): ShaderPort2D | undefined {
  return ports.get(owner);
}
/**
 * The image of a texture, or of a lease of one, that a shader reads beside the picture it draws: undefined for a
 * value that is no texture and for a part of an atlas, which a shader cannot tell from its neighbours.
 */
export function readShaderPicture2D(value: unknown): TextureImage2D | undefined {
  const texture = isAssetLease(value) ? readAssetLeaseValue(value) : value;
  if (!isTexture(texture)) return undefined;
  const { image, sourceRect: r, viewRegion } = readTextureSnapshot(texture);
  return viewRegion === null && r.x === 0 && r.y === 0 && r.width === image.width && r.height === image.height
    ? image
    : undefined;
}
/** Enrols a material or a filter that `@egret/engine/shader2d` made. */
export function registerShaderPort2D(owner: object, port: ShaderPort2D): void {
  ports.set(owner, port);
}

/** What a node holds. It is replaced, never changed, except the map of values. */
export interface NodeShading {
  readonly material: ObjectMaterial2D | null;
  readonly filters: readonly ObjectFilter2D[] | null;
  readonly values: Map<string, ShaderValue2D> | undefined;
}
const NONE: NodeShading = Object.freeze({ material: null, filters: null, values: undefined });
/** At most this many filters run on one object. */
const FILTERS = 4;

export function readShading(node: DisplayObject): NodeShading {
  return visualOf(node).shading ?? NONE;
}
function write(node: DisplayObject, next: NodeShading): void {
  visualOf(node).shading =
    next.material === null && next.filters === null && next.values === undefined ? undefined : next;
  recordVisualChange(node, VISUAL_APPEARANCE);
}
function admit(node: DisplayObject, owner: object): void {
  const engine = engineOf(owner),
    own = engineOf(node);
  if (engine !== undefined && own !== undefined && engine !== own) throw new EgretError('ENGINE_MISMATCH');
}
export function writeShaderMaterial(node: DisplayObject, value: ObjectMaterial2D | null): void {
  assertVisualMutable(node);
  if (value !== null) {
    if (typeof value !== 'object' || shaderPortOf(value)?.kind !== 'material')
      throw invalidDisplayValue('material', value);
    admit(node, value);
  }
  const state = readShading(node);
  if (state.material !== value) write(node, { ...state, material: value });
}
export function writeShaderFilters(node: DisplayObject, value: readonly ObjectFilter2D[] | null): void {
  assertVisualMutable(node);
  let next: ObjectFilter2D[] | null = null;
  if (value !== null && value !== undefined) {
    if (!Array.isArray(value) || value.length > FILTERS) throw invalidDisplayValue('filters', value);
    next = [];
    for (let i = 0; i < value.length; i++) {
      const filter: unknown = value[i];
      if (typeof filter !== 'object' || filter === null || shaderPortOf(filter)?.kind !== 'filter')
        throw invalidDisplayValue('filters', filter);
      admit(node, filter);
      next.push(filter as ObjectFilter2D);
    }
  }
  assertVisualMutable(node);
  const state = readShading(node),
    filters = next === null || next.length === 0 ? null : Object.freeze(next);
  if (state.filters !== filters) write(node, { ...state, filters });
}

/** The material a node draws with: its own, or that of the nearest node above it that has one. */
function materialAbove(node: DisplayObject): ObjectMaterial2D | null {
  for (let at: DisplayObject | undefined = node; at !== undefined; at = parentOf(at)) {
    const material = readShading(at).material;
    if (material !== null) return material;
  }
  return null;
}
const plain = (value: unknown): value is ShaderValue2D => {
  const number = (one: unknown): boolean => typeof one === 'number' && Number.isFinite(Math.fround(one));
  return number(value) || (Array.isArray(value) && value.length >= 2 && value.length <= 4 && value.every(number));
};
export function writeShaderParameter(node: DisplayObject, name: string, value: ShaderValue2D | undefined): void {
  assertVisualMutable(node);
  if (typeof name !== 'string') throw new EgretError('SHADER2D_PARAMETER_INVALID');
  const state = readShading(node);
  if (value === undefined) {
    if (state.values?.has(name) !== true) return;
    const values = new Map(state.values);
    values.delete(name);
    write(node, { ...state, values: values.size === 0 ? undefined : values });
    return;
  }
  // A material met now knows its parameters. One that is set later leaves out what it does not declare.
  const material = materialAbove(node),
    port = material === null ? undefined : shaderPortOf(material);
  if (port !== undefined) port.check(name, value);
  if (!plain(value))
    throw new EgretError('SHADER2D_PARAMETER_INVALID', {
      cause: new TypeError(`${name}: must be a finite number or a list of 2 to 4 finite numbers`)
    });
  const kept = state.values?.get(name);
  if (
    typeof value === 'number'
      ? Object.is(kept, value)
      : Array.isArray(kept) && kept.length === value.length && kept.every((one, i) => Object.is(one, value[i]))
  )
    return;
  const copy = typeof value === 'number' ? value : Object.freeze([...value]);
  if (state.values === undefined) write(node, { ...state, values: new Map([[name, copy]]) });
  else {
    state.values.set(name, copy);
    recordVisualChange(node, VISUAL_APPEARANCE);
  }
}
