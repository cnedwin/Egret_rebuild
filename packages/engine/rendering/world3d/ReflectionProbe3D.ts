// SPDX-License-Identifier: Apache-2.0
// Reflection probes: pictures of the surroundings taken at a few places, each used inside its own box and bent to
// the box's walls, so that a floor reflects the room it is in. The numbers here are what the shader works with.
// Method: Lagarde and Zanuttini, "Local Image-based Lighting With Parallax-corrected Cubemaps", 2012.
import { Resource3D, World3DError, requireFinite3D, requirePositive3D } from './core3D.js';

/** The most reflection probes a scene uses at once. */
export const REFLECTION_PROBES3D_LIMITS = Object.freeze({ maxProbes: 16 } as const);
/** Numbers a probe takes in the table a shader reads. */
export const REFLECTION_PROBE_FLOATS_3D = 16;

/** A place to take a picture of the surroundings from, and the box it stands for. Metres, in the world. */
export interface ReflectionProbeOptions3D {
  /** Least corner of the box, on the inner faces of the room's walls, before turning. */
  readonly min: ArrayLike<number>;
  /** Greatest corner. */
  readonly max: ArrayLike<number>;
  /** Where the picture is taken; the middle of the box by default. Keep it clear of furniture. */
  readonly position?: ArrayLike<number>;
  /** Turn about the box's middle in radians. */
  readonly yaw?: number;
  /** Distance outside the box over which the picture gives way to the next one or to the sky. 0.5 by default. */
  readonly fade?: number;
  readonly intensity?: number;
  /** Where boxes overlap the higher one is used first; equal ones go smallest first. */
  readonly priority?: number;
  /** Which layers the picture shows; all by default. Leave out what moves, and stand-ins that only cast shadows. */
  readonly layerMask?: number;
  /** Nearest and farthest distance the picture shows, 0.1 and 1000 by default. */
  readonly near?: number;
  readonly far?: number;
  readonly name?: string;
}

function vector(value: ArrayLike<number> | undefined, field: string): Float32Array {
  if (!value || value.length < 3) throw new World3DError('WORLD3D_INPUT_INVALID', field + ': three numbers');
  return Float32Array.of(
    requireFinite3D(value[0], field),
    requireFinite3D(value[1], field),
    requireFinite3D(value[2], field)
  );
}

/** One reflection probe. Call `touch()` after moving walls or furniture to have its picture taken again. */
export class ReflectionProbe3D extends Resource3D {
  readonly min: Float32Array;
  readonly max: Float32Array;
  readonly position: Float32Array;
  readonly yaw: number;
  fade: number;
  intensity: number;
  readonly priority: number;
  layerMask: number;
  readonly near: number;
  readonly far: number;
  constructor(options: ReflectionProbeOptions3D) {
    super();
    if (!options) throw new World3DError('WORLD3D_INPUT_INVALID', 'reflection probe: options with min and max');
    this.min = vector(options.min, 'reflection probe min');
    this.max = vector(options.max, 'reflection probe max');
    if (!this.min.every((value, a) => value < this.max[a]!))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'reflection probe: max must lie beyond min on every axis');
    this.position = options.position
      ? vector(options.position, 'reflection probe position')
      : this.min.map((value, a) => (value + this.max[a]!) / 2);
    this.yaw = requireFinite3D(options.yaw ?? 0, 'reflection probe yaw');
    this.fade = requirePositive3D(options.fade ?? 0.5, 'reflection probe fade');
    this.intensity = requireFinite3D(options.intensity ?? 1, 'reflection probe intensity');
    this.priority = requireFinite3D(options.priority ?? 0, 'reflection probe priority');
    this.layerMask = requireFinite3D(options.layerMask ?? 0xffffffff, 'reflection probe layerMask');
    this.near = requirePositive3D(options.near ?? 0.1, 'reflection probe near');
    this.far = requirePositive3D(options.far ?? 1000, 'reflection probe far');
    if (this.far <= this.near)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'reflection probe: far must lie beyond near');
    this.name = options.name ?? '';
  }
  get volume(): number {
    return (this.max[0]! - this.min[0]!) * (this.max[1]! - this.min[1]!) * (this.max[2]! - this.min[2]!);
  }
  /**
   * The probe as a shader reads it: 16 numbers. Where the picture was taken and which picture it is; half the box's
   * size and the fade; the box's middle and how much the probe counts, 0 to 1; cosine and sine of the turn and the
   * brightness to show the picture at.
   */
  writeTable(out: Float32Array, offset: number, picture: number, weight: number, brightness: number): void {
    for (let a = 0; a < 3; a++) {
      out[offset + a] = this.position[a]!;
      out[offset + 4 + a] = (this.max[a]! - this.min[a]!) / 2;
      out[offset + 8 + a] = (this.max[a]! + this.min[a]!) / 2;
    }
    out[offset + 3] = picture;
    out[offset + 7] = Math.min(Math.max(this.fade, 1e-3) || 1e-3, 1e6);
    out[offset + 11] = weight;
    out[offset + 12] = Math.cos(this.yaw);
    out[offset + 13] = Math.sin(this.yaw);
    out[offset + 14] = (Math.max(this.intensity, 0) || 0) * brightness;
    out[offset + 15] = 0;
  }
}

/** The order probes are used in: by priority, then the smallest box, then the first made. It never changes with the view. */
export function compareReflectionProbes3D(a: ReflectionProbe3D, b: ReflectionProbe3D): number {
  return b.priority - a.priority || a.volume - b.volume || a.id - b.id;
}

/** A vector of the world as the turned box of a table's row sees it. */
function turned(out: Float64Array, table: ArrayLike<number>, row: number, x: number, y: number, z: number): void {
  const cos = table[row + 12]!,
    sin = table[row + 13]!;
  out[0] = cos * x - sin * z;
  out[1] = y;
  out[2] = sin * x + cos * z;
}
const at = new Float64Array(3),
  along = new Float64Array(3);

/**
 * How much of each probe's picture a surface uses, as the shader works it out: 1 in the box, falling to 0 over the
 * fade outside it, and nothing on the far side of the box's own walls. Rows are taken in order and each leaves the
 * rest to the next, so every weight changes smoothly with the place. Returns what is left for the sky.
 */
export function weighReflectionProbes3D(
  out: Float32Array | Float64Array | number[],
  table: ArrayLike<number>,
  count: number,
  position: ArrayLike<number>,
  normal: ArrayLike<number>
): number {
  let left = 1;
  for (let i = 0; i < count; i++) {
    const row = i * REFLECTION_PROBE_FLOATS_3D,
      fade = table[row + 7]!;
    turned(
      at,
      table,
      row,
      position[0]! - table[row + 8]!,
      position[1]! - table[row + 9]!,
      position[2]! - table[row + 10]!
    );
    turned(along, table, row, normal[0]!, normal[1]!, normal[2]!);
    let deep = 0;
    for (let a = 0; a < 3; a++) {
      const outward = Math.max(along[a]! * Math.sign(at[a]!), 0),
        past = table[row + 4 + a]! - Math.abs(at[a]!);
      // Only a surface past the box can be the outside of its wall.
      deep = Math.min(deep, past < 0 ? past - outward * fade * Math.min(-past / (fade * 0.2), 1) : 0);
    }
    const t = Math.min(Math.max(1 + deep / fade, 0), 1),
      weight = t * t * (3 - 2 * t) * table[row + 11]! * left;
    out[i] = weight;
    left -= weight;
  }
  return left;
}

/** Where to look in a probe's picture to see what a ray from a surface meets: the ray is followed to the box's walls. */
export function bendReflection3D(
  out: Float32Array | Float64Array | number[],
  table: ArrayLike<number>,
  index: number,
  position: ArrayLike<number>,
  direction: ArrayLike<number>
): void {
  const row = index * REFLECTION_PROBE_FLOATS_3D;
  turned(
    at,
    table,
    row,
    position[0]! - table[row + 8]!,
    position[1]! - table[row + 9]!,
    position[2]! - table[row + 10]!
  );
  turned(along, table, row, direction[0]!, direction[1]!, direction[2]!);
  let distance = Infinity;
  for (let a = 0; a < 3; a++) {
    const half = table[row + 4 + a]!,
      // A surface just outside the box, as in a doorway, is taken to stand on its side.
      from = Math.min(Math.max(at[a]!, -half), half),
      step = Math.abs(along[a]!) < 1e-6 ? 1e-6 : along[a]!;
    distance = Math.min(distance, (step > 0 ? half - from : -half - from) / step);
  }
  for (let a = 0; a < 3; a++) out[a] = position[a]! + direction[a]! * distance - table[row + a]!;
}
