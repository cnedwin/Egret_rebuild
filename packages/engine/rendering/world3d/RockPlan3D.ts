// SPDX-License-Identifier: Apache-2.0
// Stable anchors come from the same integer grid as groves. Only the final seating needs floating-point terrain.
import { World3DError } from './core3D.js';
import { createGrovePlan3D, GROVE3D_LIMITS, type GrovePoint3D, type GroveSample3D } from './GrovePlan3D.js';
import { quatFromAxisAngle, quatMultiply, vec3TransformQuat } from './math3D.js';
import type { RockKind3D } from './RockGeometry3D.js';

type Triple = readonly [number, number, number];
interface Seating {
  /** Maximum inclination from vertical in radians, from zero to pi/2. Defaults to pi/6. */
  readonly maxTilt?: number;
  /** Fraction of the full local height buried on level ground, from 0 to 1. Defaults to 0.3. */
  readonly burial?: number;
}

/** Fit a centred model to a height field. All lengths, including height samples, are in metres. */
export interface RockFitOptions3D extends Seating {
  readonly x: number;
  readonly z: number;
  /** Full local width, height and depth before rotation. Twice the scale of a unit-radius model. */
  readonly size: Triple;
  /** Rotation around Y in radians before tilting. */
  readonly yaw?: number;
  /** Return undefined for ground not loaded yet. */
  readonly heightAt: (x: number, z: number) => number | undefined;
}

/** Centre in metres and unit quaternion in XYZW order, ready for a mesh or instance. */
export interface RockFit3D {
  readonly position: Triple;
  readonly rotation: readonly [number, number, number, number];
}

/** A missing neighbour or support invalidates the query. Coordinates are in metres. */
export class RockTerrainUnavailable3D extends World3DError {
  constructor(
    readonly x: number,
    readonly z: number
  ) {
    super('WORLD3D_RESOURCE_FAILED', 'Rock terrain not available at ' + x + ',' + z + ' m');
    this.name = 'RockTerrainUnavailable3D';
  }
}

const invalid = (detail: string) => new World3DError('WORLD3D_INPUT_INVALID', 'rock ' + detail);
const axes = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
] as const;

function dimensions(size: Triple): Triple {
  if (!Array.isArray(size) || size.length !== 3) throw invalid('size');
  for (const value of size) {
    if (!(Number.isFinite(value) && value >= 0.001 && value <= 1e6)) throw invalid('size in metres');
  }
  return [size[0], size[1], size[2]];
}

function seating({ maxTilt = Math.PI / 6, burial = 0.3 }: Seating) {
  if (!Number.isFinite(maxTilt) || maxTilt < 0 || maxTilt > Math.PI / 2) throw invalid('maximum tilt');
  if (!Number.isFinite(burial) || burial < 0 || burial > 1) throw invalid('burial');
  return { maxTilt, burial };
}

function seat(
  x: number,
  z: number,
  [width, height, depth]: Triple,
  yaw: number,
  { maxTilt, burial }: Required<Seating>,
  ground: (x: number, z: number) => number | null
): RockFit3D | undefined {
  // Measure along the yawed footprint. Using one radius for both axes biases long, narrow slabs.
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const a = width / 3,
    b = depth / 3;
  const east = ground(x + a * c, z - a * s),
    west = ground(x - a * c, z + a * s);
  const north = ground(x + b * s, z + b * c),
    south = ground(x - b * s, z - b * c);
  if (east === null || west === null || north === null || south === null) return;
  const u = (east - west) / (2 * a),
    v = (north - south) / (2 * b);
  const dx = c * u + s * v,
    dz = c * v - s * u;
  const tilt = Math.min(Math.atan(Math.hypot(dx, dz)), maxTilt);
  const rotation: [number, number, number, number] = [0, 0, 0, 1];
  quatFromAxisAngle(rotation, [-dz, 0, dx], tilt);
  quatMultiply(rotation, rotation, [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]);

  // Check the actual rotated seating plane. Its centre shifts sideways on a slope, especially for a tall rock.
  // Lower it to the tightest of five supports so a hollow or a tilt limit cannot leave the downhill side in air.
  const offset = [0, 0, 0];
  let y = Infinity;
  for (const [i, j] of supports) {
    offset[0] = (i * width) / 4;
    offset[1] = (burial - 0.5) * height;
    offset[2] = (j * depth) / 4;
    vec3TransformQuat(offset, offset, rotation);
    const level = ground(x + offset[0]!, z + offset[2]!);
    if (level === null) return;
    y = Math.min(y, level - offset[1]!);
  }
  return { position: [x, y, z], rotation };
}
const supports = [[0, 0], ...axes] as const;

/** Four slope samples and five seating samples. No geometry, scene or graphics device is needed. */
export function fitRock3D(options: RockFitOptions3D): RockFit3D {
  if (!options || typeof options.heightAt !== 'function') throw invalid('height field');
  const { x, z, heightAt, yaw = 0 } = options;
  if (![x, z, yaw].every(Number.isFinite) || Math.abs(x) > 1e9 || Math.abs(z) > 1e9) throw invalid('position or yaw');
  return seat(x, z, dimensions(options.size), yaw, seating(options), (u, v) => {
    const y = heightAt(u, v);
    if (y === undefined) throw new RockTerrainUnavailable3D(u, v);
    if (!Number.isFinite(y) || Math.abs(y) > 1e9) throw invalid('ground height');
    return y;
  })!;
}

/** Integer centimetres and density per thousand, with optional integer surface channels. */
export type RockSample3D = GroveSample3D;

/** One rock family. Supply its full reference dimensions in metres and its spacing in centimetres. */
export interface RockRule3D {
  readonly kind: RockKind3D;
  readonly size: Triple;
  readonly weight: number;
  readonly spacingCm: number;
  /** Integer suitability bands [low, peak, high] for named sample channels. */
  readonly habitat?: Readonly<Record<string, Triple>>;
}

/** The sampler must be deterministic throughout the neighbour ring and the footprints beyond the query. */
export interface RockPlanOptions3D extends Seating {
  readonly seed: number;
  readonly version: string;
  readonly layer: string;
  readonly cellCm: number;
  readonly rocks: readonly RockRule3D[];
  /** Integer centimetres in and out. Return null to exclude ground and undefined to defer the query. */
  readonly sample: (xCm: number, zCm: number) => RockSample3D | null | undefined;
}

/** One accepted anchor. Apply position, rotation, scale and tint to a mass of reference-sized rocks of its kind. */
export interface RockPoint3D extends RockFit3D {
  readonly id: string;
  readonly i: number;
  readonly j: number;
  readonly kind: RockKind3D;
  readonly variant: number;
  /** Uniform multiplier of the model's reference dimensions. */
  readonly scale: number;
  readonly tint: Triple;
}

/** Query in metres. Rectangles are half open and circle queries include their edge. */
export interface RockPlan3D {
  readonly prefix: string;
  region(x: number, z: number, width: number, depth: number): readonly RockPoint3D[];
  tile(i: number, j: number, size?: number): readonly RockPoint3D[];
  query(x: number, z: number, radius: number): readonly RockPoint3D[];
  at(id: string): RockPoint3D | undefined;
}

/** Scatter independently of residency. A rejected footprint leaves a gap without rerolling neighbouring anchors. */
export function createRockPlan3D(options: RockPlanOptions3D): RockPlan3D {
  if (!options || typeof options.sample !== 'function') throw invalid('surface sampler');
  const { rocks, sample } = options;
  if (!Array.isArray(rocks) || !rocks.length || rocks.length > 4) throw invalid('rule count');
  const fit = seating(options);
  const sizes = new Map<RockKind3D, Triple>();
  const species = Array.from(rocks, (rule: RockRule3D) => {
    if (!rule || !['basalt', 'sandstone', 'cobble', 'granite'].includes(rule.kind)) throw invalid('kind');
    sizes.set(rule.kind, dimensions(rule.size));
    // A single fixed age keeps every grid channel (including the model variation) at its original index.
    return { ...rule, ages: [{ age: 1, weight: 1 }] };
  });
  function field(x: number, z: number) {
    const value = sample(x, z);
    if (value === undefined) throw new RockTerrainUnavailable3D(x / 100, z / 100);
    return value;
  }
  function ground(x: number, z: number) {
    const u = Math.round(x * 100),
      v = Math.round(z * 100);
    const edge = GROVE3D_LIMITS.maxCoordinateCm;
    if (Math.abs(u) > edge || Math.abs(v) > edge) return null;
    const value = field(u, v);
    if (value === null) return null;
    if (!Number.isSafeInteger(value.heightCm) || Math.abs(value.heightCm) > edge)
      throw invalid('height in centimetres');
    return value.heightCm / 100;
  }
  const grid = createGrovePlan3D({ ...options, species, sample: field });
  const prefix = 'rock:' + grid.prefix;

  function place(p: GrovePoint3D): RockPoint3D | undefined {
    const kind = p.kind as RockKind3D;
    const [w, h, d] = sizes.get(kind)!;
    const scale = p.scale / 1000,
      t = p.tint / 1000;
    const size: Triple = [w * scale, h * scale, d * scale];
    const pose = seat(p.x / 100, p.z / 100, size, (p.heading * Math.PI) / 1800, fit, ground);
    if (!pose) return;
    return {
      ...pose,
      id: 'rock:' + p.id,
      i: p.i,
      j: p.j,
      kind,
      variant: p.variant,
      scale,
      tint: [t, t, t]
    };
  }
  function placeAll(points: readonly GrovePoint3D[]) {
    const result: RockPoint3D[] = [];
    for (const p of points) {
      const rock = place(p);
      if (rock) result.push(rock);
    }
    return result;
  }
  const plan: RockPlan3D = {
    prefix,
    region: (x, z, width, depth) => placeAll(grid.region(x, z, width, depth)),
    tile: (i, j, size) => placeAll(grid.tile(i, j, size)),
    query: (x, z, radius) => placeAll(grid.query(x, z, radius)),
    at(id) {
      if (typeof id !== 'string' || !id.startsWith(prefix)) return;
      const p = grid.at(id.slice(5));
      return p && place(p);
    }
  };
  return Object.freeze(plan);
}
