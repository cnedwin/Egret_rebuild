// SPDX-License-Identifier: Apache-2.0
// Where the parameters of a 2D shader stand in memory. Everything is packed into slots of four floats, because
// std140, WGSL and Metal lay out a row of vec4 in the same way and structures in three different ones. Only
// parameters a shader reads take room, so a row of the shared table is as short as it can be.

import { SHADER_LIMITS_2D } from './shaderDiagnostics2D.js';
import { SHADER_TYPES_2D } from './shaderTree2D.js';

/** What an author declares. `color` is written as 0xRRGGBB and read as a vec3 of the values on screen. */
export type ShaderParameterType2D = 'float' | 'vec2' | 'vec3' | 'vec4' | 'color';
/** A value to write. Egret 5 filters also hold `{ x, y, z, w }`. */
export type ShaderParameterValue2D =
  | number
  | boolean
  | ArrayLike<number>
  | { readonly x: number; readonly y: number; readonly z?: number; readonly w?: number };

export interface ShaderParameterPlace2D {
  /** The declared type, or the GLSL type of an Egret 5 uniform. */
  readonly type: string;
  /** Index of the first float in a row, or -1 when the shader does not read it. */
  readonly offset: number;
  /** Floats in one column, and columns of a matrix. */
  readonly size: number;
  readonly columns: number;
}
export interface ShaderLayout2D {
  readonly places: ReadonlyMap<string, ShaderParameterPlace2D>;
  /** Length of a row in slots of four floats. */
  readonly slots: number;
}

/** The GLSL type an author reads a parameter as. */
export function shaderParameterGlslType2D(type: string): string {
  return type === 'color' ? 'vec3' : type;
}

/** Packs the parameters that `used` names: larger ones first, each into the first slot with room for it. */
export function layoutShaderParameters2D(
  parameters: ReadonlyMap<string, string>,
  used: ReadonlySet<string>
): ShaderLayout2D {
  const free: number[] = [];
  const offsets = new Map<string, number>();
  const list = [...parameters].map(([name, type]) => {
    const [, size, columns] = SHADER_TYPES_2D[shaderParameterGlslType2D(type)]!;
    return { name, type, size, columns };
  });
  // Two columns of two fit one slot; other matrices take a slot for each column.
  const room = (one: (typeof list)[number]): number => (one.columns > 1 ? 4 : one.size);
  for (const one of [...list].sort((a, b) => room(b) - room(a))) {
    if (!used.has(one.name)) continue;
    const need = room(one);
    let slot = free.findIndex(left => left >= need);
    if (slot < 0) slot = free.push(4) - 1;
    offsets.set(one.name, slot * 4 + 4 - free[slot]!);
    free[slot]! -= need;
    if (one.columns > 2) for (let i = 1; i < one.columns; i++) free.push(0);
  }
  return {
    slots: free.length,
    places: new Map(
      list.map(({ name, type, size, columns }) => [name, { type, size, columns, offset: offsets.get(name) ?? -1 }])
    )
  };
}

/** A row holds 32-bit floats, so a larger number would arrive as infinity. */
const fitsFloat = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(Math.fround(value));
/** Whether a value fits the type, without making any object. */
export function acceptsShaderValue2D(type: string, value: unknown): value is ShaderParameterValue2D {
  if (type === 'color') return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff;
  const shape = SHADER_TYPES_2D[type];
  if (!shape) return false;
  const count = shape[1] * shape[2];
  if (count === 1) return typeof value === 'boolean' || fitsFloat(value);
  if (typeof value !== 'object' || value === null) return false;
  const list = value as Partial<ArrayLike<unknown>> & Record<string, unknown>;
  if (list.length === undefined) {
    if (shape[2] > 1) return false;
    for (let i = 0; i < count; i++)
      if (!fitsFloat(i === 0 ? list.x : i === 1 ? list.y : i === 2 ? list.z : list.w)) return false;
    return true;
  }
  if (list.length !== count) return false;
  for (let i = 0; i < count; i++) if (!fitsFloat(list[i])) return false;
  return true;
}

/**
 * Writes one accepted value into the row that starts at `row`, counted in floats. It makes no objects and may run for
 * every object of a frame. A parameter the shader does not read is left out.
 */
export function writeShaderParameter2D(
  place: ShaderParameterPlace2D,
  value: ShaderParameterValue2D,
  into: Float32Array,
  row: number
): void {
  if (place.offset < 0) return;
  const at = row + place.offset;
  if (place.type === 'color') {
    const color = value as number;
    into[at] = ((color >> 16) & 255) / 255;
    into[at + 1] = ((color >> 8) & 255) / 255;
    into[at + 2] = (color & 255) / 255;
    return;
  }
  if (typeof value !== 'object') {
    into[at] = Number(value);
    return;
  }
  const { size, columns } = place;
  if ('x' in value) {
    into[at] = value.x;
    into[at + 1] = value.y;
    if (size > 2) into[at + 2] = value.z!;
    if (size > 3) into[at + 3] = value.w!;
    return;
  }
  const stride = columns > 1 && size === 2 ? 2 : 4;
  for (let column = 0; column < columns; column++)
    for (let i = 0; i < size; i++) into[at + column * stride + i] = value[column * size + i]!;
}

/** Whether a declaration stays inside the limit of the language when the shader reads all of it. */
export function fitsShaderSlots2D(parameters: ReadonlyMap<string, string>): boolean {
  return layoutShaderParameters2D(parameters, new Set(parameters.keys())).slots <= SHADER_LIMITS_2D.slots;
}
