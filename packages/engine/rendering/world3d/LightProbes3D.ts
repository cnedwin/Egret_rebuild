// SPDX-License-Identifier: Apache-2.0
// A grid of light probes: how much sky each place sees and how the surfaces around it pass distant light on. The two
// are kept apart from the light itself, so the time of day can change without baking again.
// Methods: Sloan et al., "Precomputed Radiance Transfer", 2002; Majercik et al., "Dynamic Diffuse Global Illumination
// with Ray-Traced Irradiance Fields", 2019 (blending probes by facing and by what lies between).
import { BakeTask3D, type BakeProgress3D } from './BakeTask3D.js';
import {
  gatherBakeGeometry3D,
  type BakeGeometry3D,
  type BakeHit3D,
  type BakeSceneOptions3D
} from './BakeGeometry3D.js';
import { Resource3D, World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import { floatToHalf3D, halfToFloat3D } from './EnvironmentMap3D.js';
import { Object3D } from './Object3D.js';
import type { SkyLight3D } from './SkyLight3D.js';

/** The most probes a volume holds, and the most volumes a scene uses at once. */
export const LIGHT_PROBES3D_LIMITS = Object.freeze({ maxProbes: 262144, maxVolumes: 8 } as const);

/**
 * Numbers a probe takes in `records`, which is also how it lies on the graphics card: 96 bytes in six groups of four.
 *
 * - 0: the share of the sky it sees, as a mean and a slope along x, y and z.
 * - 1 to 3: red, green and blue of the light that surfaces around it send back now, each as a mean and a slope.
 * - 4 and 5: how far the probe sees into each of the eight grid cells around it, one number a cell; see `packReach`.
 */
export const PROBE_FLOATS_3D = 24;
/**
 * What surfaces send back is baked once for each source of distant light: the first four terms of the sky, then each
 * sun direction. A source takes a mean and a slope along x, y and z, each in red, green and blue.
 */
const SKY_SOURCES = 4,
  SOURCE_NUMBERS = 12;
/** Stored values are whole numbers of this size. None passes 6 in size, so none is cut off. */
const TRANSFER_STEP = 1 / 5000;
/** Rays from each surface a probe sees, to find what sky reaches it. */
const SECOND_RAYS = 4;
/** The share of light that surfaces around a probe may return at most; more would grow without end in a closed room. */
const MOST_RETURNED = 0.85;
/** Rounds of smoothing over neighbouring probes that see each other. */
const SMOOTHING = 2;
/** Rounds in which light that bounced more than once is passed on, and the mark of a probe that stepped aside. */
const SPREADING = 24,
  STEPPED_ASIDE = 64;
/**
 * Surfaces whose plane is nearer than this, in shares of the probe spacing, have a say in what a probe holds, and how
 * firmly it keeps to the light from everywhere against them.
 */
const FIT_REACH = 1.25,
  FIT_HOLD = 0.05;
/** The most directions a sun is baked for. */
const MAX_SUNS = 64;
/** How far a probe inside a wall steps out of it, in shares of the closest probe spacing. */
const FARTHEST_STEP = 0.6;
/** Trust given to a probe inside something solid once it has borrowed its neighbours' light: a last resort. */
export const BORROWED_TRUST_3D = 0.002;
/**
 * Trust left to a probe that lies behind a wall. It falls steeply with how far behind: where a wall runs across the
 * grid every probe can seem hidden, and then the one on this side of the wall is hidden least.
 */
export const LEAST_TRUST_3D = 1e-4;
/** What each of the eight probes around a place loses of its share, so that the many with next to none need no reading. */
export const LEAST_SHARE_3D = 0.002;

/** Where a grid of probes lies and how close the probes are. Metres, in the world. */
export interface LightProbeVolumeOptions3D {
  /** Least corner of the box to light, before turning. Take in the walls and floors: probes are put around it too. */
  readonly min: ArrayLike<number>;
  /** Greatest corner. */
  readonly max: ArrayLike<number>;
  /** Distance between probes, for all axes or one each. 1 by default: about half the width of a doorway works well. */
  readonly spacing?: number | ArrayLike<number>;
  /** Probes along x, y and z, 2 or more each and those around the box included, instead of `spacing`. */
  readonly counts?: ArrayLike<number>;
  /** Turn about the box's middle in radians, to line the grid up with a building's walls. */
  readonly yaw?: number;
  /** Distance outside the box over which it gives way to the open sky. One probe spacing by default. */
  readonly fade?: number;
  readonly name?: string;
}

/** How probes are baked. */
export interface LightProbeBakeOptions3D extends BakeSceneOptions3D {
  /** Rays each probe looks along, 32 to 1024; 128 by default. More make the light smoother and the bake longer. */
  readonly rays?: number;
  /** How far beyond the volume surfaces still count, in metres. 40 by default. */
  readonly reach?: number;
  /**
   * Directions toward the sun to bake for, up to 64; between them the light is blended. Give the sun's own path
   * through the day, or its one direction where it never moves, for the truest light. By default 15 directions
   * cover the whole sky. Each adds 24 bytes a probe.
   */
  readonly suns?: readonly ArrayLike<number>[];
}
/** A sun or a moon that lights a volume: the unit direction toward it, and its linear colour times its intensity. */
export interface ProbeSun3D {
  readonly direction: ArrayLike<number>;
  readonly color: ArrayLike<number>;
}

/** What a bake makes for all probes of a volume: sky and cells seen; and how light is passed on. */
interface BakedProbes {
  readonly records: Float32Array;
  readonly transfer: Int16Array;
  /** Unit directions, three numbers each. */
  readonly suns: Float32Array;
}

function vector(value: ArrayLike<number> | undefined, field: string): [number, number, number] {
  if (!value || value.length < 3) throw new World3DError('WORLD3D_INPUT_INVALID', field + ': three numbers');
  return [requireFinite3D(value[0], field), requireFinite3D(value[1], field), requireFinite3D(value[2], field)];
}

/** A box of light probes, `min` to `max` with its fade. Bake it once with `startLightProbeBake3D`, or load what a bake saved. */
export class LightProbeVolume3D extends Resource3D {
  /** Place of the first probe before turning: the box's least corner, less the fade. */
  readonly min: Float32Array;
  /** Place of the last probe before turning. */
  readonly max: Float32Array;
  readonly counts: Uint32Array;
  readonly spacing: Float32Array;
  readonly yaw: number;
  readonly fade: number;
  /** 0 to 1: how much of this volume's light is used. Raise it over a few frames after a bake to avoid a jump. */
  weight = 1;
  /** See `PROBE_FLOATS_3D`. The light in it follows `relight`. @internal */
  readonly records: Float32Array;
  #transfer: Int16Array | undefined;
  #suns: Float32Array = new Float32Array(0);
  readonly #cos: number;
  readonly #sin: number;

  constructor(options: LightProbeVolumeOptions3D) {
    super();
    if (!options) throw new World3DError('WORLD3D_INPUT_INVALID', 'light probes: options with min and max');
    const min = vector(options.min, 'light probes min'),
      max = vector(options.max, 'light probes max'),
      size = max.map((value, a) => value - min[a]!);
    if (!size.every(value => value > 0))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'light probes: max must lie beyond min on every axis');
    const given = options.counts ? vector(options.counts, 'light probes counts') : undefined,
      spacing =
        typeof options.spacing === 'object'
          ? vector(options.spacing, 'light probes spacing')
          : Array.from({ length: 3 }, () => (options.spacing as number | undefined) ?? 1);
    for (const step of spacing) requirePositive3D(step, 'light probes spacing');
    this.fade = requirePositive3D(
      options.fade ?? Math.max(...(given ? size.map((value, a) => value / Math.max(given[a]! - 3, 1)) : spacing)),
      'light probes fade'
    );
    for (let a = 0; a < 3; a++) {
      min[a]! -= this.fade;
      max[a]! += this.fade;
      size[a]! += this.fade * 2;
    }
    const counts = given ?? spacing.map((step, a) => Math.max(Math.round(size[a]! / step) + 1, 2));
    let total = 1;
    for (const count of counts) {
      if (requireCount3D(count, 'light probes counts', 4096) < 2)
        throw new World3DError('WORLD3D_INPUT_INVALID', 'light probes: at least 2 probes on every axis');
      total *= count;
    }
    if (total > LIGHT_PROBES3D_LIMITS.maxProbes)
      throw new World3DError(
        'WORLD3D_BUDGET',
        `light probes: ${counts.join(' x ')} is ${total}, more than ${LIGHT_PROBES3D_LIMITS.maxProbes}; space them wider or split the volume`
      );
    this.name = options.name ?? '';
    this.min = Float32Array.from(min);
    this.max = Float32Array.from(max);
    this.counts = Uint32Array.from(counts);
    this.spacing = Float32Array.from(size, (value, a) => value / (counts[a]! - 1));
    this.yaw = requireFinite3D(options.yaw ?? 0, 'light probes yaw');
    this.#cos = Math.cos(this.yaw);
    this.#sin = Math.sin(this.yaw);
    this.records = new Float32Array(total * PROBE_FLOATS_3D);
  }
  get probeCount(): number {
    return this.records.length / PROBE_FLOATS_3D;
  }
  /** True once a bake has filled it or a saved bake was loaded. Until then nothing is lit by it. */
  get baked(): boolean {
    return this.#transfer !== undefined;
  }
  /** Bytes held in memory; the graphics card holds 96 a probe. */
  get byteLength(): number {
    return this.records.byteLength + (this.#transfer?.byteLength ?? 0);
  }
  /** World position of a probe. */
  probePosition(out: Float32Array | Float64Array | number[], index: number): void {
    const [nx, ny] = [this.counts[0]!, this.counts[1]!],
      x = (index % nx) * this.spacing[0]! + this.min[0]!,
      y = (Math.floor(index / nx) % ny) * this.spacing[1]! + this.min[1]!,
      z = Math.floor(index / (nx * ny)) * this.spacing[2]! + this.min[2]!;
    this.toWorld(out, x, y, z);
  }
  /** A point of the untouched box where the turned box puts it. */
  private toWorld(out: Float32Array | Float64Array | number[], x: number, y: number, z: number): void {
    const cx = (this.min[0]! + this.max[0]!) / 2,
      cz = (this.min[2]! + this.max[2]!) / 2,
      dx = x - cx,
      dz = z - cz;
    out[0] = cx + this.#cos * dx + this.#sin * dz;
    out[1] = y;
    out[2] = cz - this.#sin * dx + this.#cos * dz;
  }
  /**
   * The volume as a shader reads it: 16 numbers. World position of the first probe and its place in the buffer;
   * probes per metre and the fade in metres; probe counts and the weight; cosine and sine of the turn, the step off a
   * surface in metres, and the share of a cell over which a wall cuts a probe off.
   */
  writeTable(out: Float32Array, offset: number, firstProbe: number): void {
    this.toWorld(corner, this.min[0]!, this.min[1]!, this.min[2]!);
    const { spacing, counts } = this,
      tight = Math.min(spacing[0]!, spacing[1]!, spacing[2]!);
    for (let a = 0; a < 3; a++) {
      out[offset + a] = corner[a]!;
      out[offset + 4 + a] = 1 / spacing[a]!;
      out[offset + 8 + a] = counts[a]!;
    }
    out[offset + 3] = firstProbe;
    out[offset + 7] = this.fade;
    out[offset + 11] = this.#transfer ? Math.min(Math.max(this.weight, 0) || 0, 1) : 0;
    out[offset + 12] = this.#cos;
    out[offset + 13] = this.#sin;
    out[offset + 14] = tight * SURFACE_STEP;
    out[offset + 15] = WALL_EDGE;
  }
  /** The directions of the sun this volume was baked for, three numbers each. */
  get sunDirections(): Float32Array {
    return this.#suns.slice();
  }
  /**
   * Works out the light that surfaces send back under a sky and up to a few suns, for `count` probes from `first`.
   * 8,192 probes take a few milliseconds, so a turning sun needs no new bake, only a slice of this each frame.
   */
  relight(sky: SkyLight3D, suns: readonly ProbeSun3D[], first = 0, count: number = this.probeCount - first): void {
    const transfer = this.#transfer,
      records = this.records,
      sources = SKY_SOURCES + this.#suns.length / 3,
      stride = sources * SOURCE_NUMBERS;
    if (!transfer) return;
    // The light of each source, in the size that stored values are counted in.
    if (this.#light.length !== sources * 3) this.#light = new Float32Array(sources * 3);
    const light = this.#light;
    light.fill(0);
    for (let term = 0; term < SKY_SOURCES; term++)
      for (let c = 0; c < 3; c++) light[term * 3 + c] = sky.coefficients[term * 4 + c]!;
    for (let i = 0; i < suns.length; i++) blendSuns(light, this.#suns, suns[i]!);
    const end = Math.min(first + count, this.probeCount),
      sum = relightSum;
    for (let probe = first; probe < end; probe++) {
      sum.fill(0);
      for (let source = 0; source < sources; source++) {
        const r = light[source * 3]! * TRANSFER_STEP,
          g = light[source * 3 + 1]! * TRANSFER_STEP,
          b = light[source * 3 + 2]! * TRANSFER_STEP;
        if (r === 0 && g === 0 && b === 0) continue;
        const from = probe * stride + source * SOURCE_NUMBERS;
        for (let out = 0; out < 4; out++) {
          sum[out]! += transfer[from + out * 3]! * r;
          sum[4 + out]! += transfer[from + out * 3 + 1]! * g;
          sum[8 + out]! += transfer[from + out * 3 + 2]! * b;
        }
      }
      records.set(sum, probe * PROBE_FLOATS_3D + 4);
    }
  }
  #light: Float32Array = new Float32Array(0);
  /**
   * Takes over what a bake or a saved file holds. Until the next `relight` the light sent back is the old one.
   * @internal
   */
  adopt(probes: BakedProbes): void {
    this.assertLive();
    for (let probe = 0; probe < this.probeCount; probe++) {
      const from = probe * STORED_FLOATS,
        to = probe * PROBE_FLOATS_3D;
      for (let i = 0; i < 4; i++) this.records[to + i] = probes.records[from + i]!;
      for (let i = 4; i < STORED_FLOATS; i++) this.records[to + 12 + i] = probes.records[from + i]!;
    }
    this.#transfer = probes.transfer;
    this.#suns = probes.suns;
    this.touch();
  }

  /** Everything a bake made, to save as a file: 136 bytes a probe and 24 more for each sun direction. It packs well. */
  toBytes(): Uint8Array {
    const transfer = this.#transfer;
    if (!transfer) throw new World3DError('WORLD3D_INPUT_INVALID', 'light probes: bake the volume before saving it');
    const probes = this.probeCount,
      stride = transfer.length / probes,
      bytes = new Uint8Array(HEADER_BYTES + this.#suns.byteLength + probes * (SAVED_BYTES + stride * 2)),
      view = new DataView(bytes.buffer);
    view.setUint32(0, MAGIC, true);
    view.setUint32(4, FORMAT_VERSION, true);
    for (let a = 0; a < 3; a++) {
      view.setUint32(8 + a * 4, this.counts[a]!, true);
      view.setFloat32(20 + a * 4, this.min[a]!, true);
      view.setFloat32(32 + a * 4, this.max[a]!, true);
    }
    view.setFloat32(44, this.yaw, true);
    view.setFloat32(48, this.fade, true);
    view.setUint32(52, this.#suns.length / 3, true);
    let at = HEADER_BYTES;
    for (const value of this.#suns) {
      view.setFloat32(at, value, true);
      at += 4;
    }
    for (let probe = 0; probe < probes; probe++) {
      const own = probe * PROBE_FLOATS_3D;
      for (let i = 0; i < 4; i++, at += 2) view.setUint16(at, floatToHalf3D(this.records[own + i]!), true);
      for (let i = 16; i < 24; i++, at += 4) view.setFloat32(at, this.records[own + i]!, true);
      for (let i = 0; i < stride; i++, at += 2) view.setInt16(at, transfer[probe * stride + i]!, true);
    }
    return bytes;
  }
  /** A volume from what `toBytes` saved. */
  static fromBytes(bytes: Uint8Array, name = ''): LightProbeVolume3D {
    const bad = (detail: string): never => {
      throw new World3DError('WORLD3D_INPUT_INVALID', 'saved light probes: ' + detail);
    };
    if (!(bytes instanceof Uint8Array) || bytes.length < HEADER_BYTES) bad('not a file that toBytes made');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== MAGIC) bad('not a file that toBytes made');
    if (view.getUint32(4, true) !== FORMAT_VERSION) bad('made by another version of the engine: bake again');
    const fade = view.getFloat32(48, true),
      three = (offset: number, inward: number): number[] =>
        [0, 4, 8].map(step => view.getFloat32(offset + step, true) + inward);
    const volume = new LightProbeVolume3D({
      counts: [8, 12, 16].map(offset => view.getUint32(offset, true)),
      min: three(20, fade),
      max: three(32, -fade),
      yaw: view.getFloat32(44, true),
      fade,
      name
    });
    const count = volume.probeCount,
      suns = view.getUint32(52, true),
      stride = (SKY_SOURCES + suns) * SOURCE_NUMBERS;
    if (suns > MAX_SUNS || bytes.length !== HEADER_BYTES + suns * 12 + count * (SAVED_BYTES + stride * 2))
      bad('cut short');
    const probes: BakedProbes = {
      records: new Float32Array(count * STORED_FLOATS),
      transfer: new Int16Array(count * stride),
      suns: new Float32Array(suns * 3)
    };
    let at = HEADER_BYTES;
    for (let i = 0; i < suns * 3; i++, at += 4) probes.suns[i] = view.getFloat32(at, true);
    for (let probe = 0; probe < count; probe++) {
      const own = probe * STORED_FLOATS;
      for (let i = 0; i < 4; i++, at += 2) probes.records[own + i] = halfToFloat3D(view.getUint16(at, true));
      for (let i = 4; i < STORED_FLOATS; i++, at += 4) probes.records[own + i] = view.getFloat32(at, true);
      for (let i = 0; i < stride; i++, at += 2) probes.transfer[probe * stride + i] = view.getInt16(at, true);
    }
    volume.adopt(probes);
    return volume;
  }

  /**
   * The light a surface at a world position gathers, worked out as the shader does: writes red, green and blue to
   * `out` and returns how much of the volume counts there, 0 outside it to 1. `sky` must be the light last given to
   * `relight`, without the sun.
   */
  sample(
    out: Float32Array | Float64Array | number[],
    position: ArrayLike<number>,
    normal: ArrayLike<number>,
    sky: SkyLight3D
  ): number {
    const inside = this.blend(position, normal);
    out[0] = out[1] = out[2] = 0;
    if (inside > 0) lightOfRecord(out, mixed, normal, sky.coefficients);
    return inside;
  }
  /**
   * What a rough surface at a place would reflect from a direction: writes the light that surfaces send from there and
   * returns the share of the sky seen there, 0 to 1. Outside the volume nothing comes back and the sky is whole.
   */
  reflection(
    out: Float32Array | Float64Array | number[],
    position: ArrayLike<number>,
    normal: ArrayLike<number>,
    direction: ArrayLike<number>
  ): number {
    const inside = this.blend(position, normal);
    out[0] = out[1] = out[2] = 0;
    if (inside <= 0) return 1;
    const along = (at: number): number =>
      mixed[at]! + mixed[at + 1]! * direction[0]! + mixed[at + 2]! * direction[1]! + mixed[at + 3]! * direction[2]!;
    for (let c = 0; c < 3; c++) out[c] = Math.max(along(4 + c * 4), mixed[4 + c * 4]! * LEAST_BOUNCE_3D, 0) * inside;
    return 1 - inside + inside * Math.min(Math.max(along(0), 0), 1);
  }
  /** The mean light from all sides at a place in the air: writes red, green and blue, returns how much counts there. */
  sampleMean(out: Float32Array | Float64Array | number[], position: ArrayLike<number>, sky: SkyLight3D): number {
    const inside = this.blend(position, NO_NORMAL);
    out[0] = out[1] = out[2] = 0;
    if (inside > 0) lightOfRecord(out, mixed, NO_NORMAL, sky.coefficients);
    return inside;
  }
  /** Blends the eight probes around a place into `mixed`. */
  private blend(position: ArrayLike<number>, normal: ArrayLike<number>): number {
    if (!this.#transfer) return 0;
    const table = scratchTable,
      { records, counts, spacing } = this;
    this.writeTable(table, 0, 0);
    const cos = table[12]!,
      sin = table[13]!,
      step = table[14]!,
      edge = table[15]!;
    const dx = position[0]! - table[0]!,
      dz = position[2]! - table[2]!;
    local[0] = cos * dx - sin * dz;
    local[1] = position[1]! - table[1]!;
    local[2] = sin * dx + cos * dz;
    turned[0] = cos * normal[0]! - sin * normal[2]!;
    turned[1] = normal[1]!;
    turned[2] = sin * normal[0]! + cos * normal[2]!;
    let deep = Infinity;
    for (let a = 0; a < 3; a++) deep = Math.min(deep, local[a]!, this.max[a]! - this.min[a]! - local[a]!);
    const inside = Math.min(Math.max(deep / table[7]!, 0), 1) * table[11]!;
    if (inside <= 0) return 0;
    for (let a = 0; a < 3; a++) {
      // The probes are looked for a step off the surface, so that a wall does not cut off the ones in front of it.
      stepped[a] = local[a]! + turned[a]! * step;
      const cell = Math.min(Math.max(stepped[a]! * table[4 + a]!, 0), counts[a]! - 1);
      base[a] = Math.min(Math.floor(cell), counts[a]! - 2);
      part[a] = cell - base[a]!;
    }
    let total = 0;
    for (let near = 0; near < 8; near++) {
      let weight = 1,
        open = 1,
        past = 0,
        toward = 0,
        length = 0;
      const o =
          (((base[2]! + (near >> 2)) * counts[1]! + base[1]! + ((near >> 1) & 1)) * counts[0]! +
            base[0]! +
            (near & 1)) *
          PROBE_FLOATS_3D,
        // Seen from the probe, the place lies in the cell across from the probe's own corner.
        reach = records[o + 16 + 7 - near]!;
      for (let a = 0; a < 3; a++) {
        const far = (near >> a) & 1,
          share = far ? part[a]! : 1 - part[a]!,
          back = (base[a]! + far) * spacing[a]! - local[a]!,
          seen = ((reach >> (a * 8)) & 255) / REACH_STEPS - REACH_BELOW;
        weight *= share;
        const over = Math.max((1 - share - seen) / edge, 0);
        open *= 1 - smooth(over);
        past += over * over;
        toward += back * turned[a]!;
        length += back * back;
      }
      // Right at a probe every way leads past it: there it counts as one that lies to the side.
      const facing = (toward / Math.max(Math.sqrt(length), step)) * 0.5 + 0.5;
      const hidden = 1 / (1 + past) ** 2;
      weight *=
        reach < 0
          ? BORROWED_TRUST_3D
          : Math.max(open * open * open * (facing * facing + 0.05), LEAST_TRUST_3D * hidden * hidden);
      total += weight;
      places[near] = o;
      weights[near] = weight;
    }
    if (!(total > 0)) return 0;
    mixed.fill(0);
    let kept = 0;
    for (let near = 0; near < 8; near++) {
      const weight = weights[near]! - total * LEAST_SHARE_3D,
        o = places[near]!;
      if (weight <= 0) continue;
      kept += weight;
      for (let i = 0; i < 16; i++) mixed[i]! += records[o + i]! * weight;
    }
    for (let i = 0; i < 16; i++) mixed[i]! /= kept;
    return inside;
  }
}

/** The step off a surface before looking for probes, as a share of the closest probe spacing. */
const SURFACE_STEP = 0.3;
/** The share of a cell over which a probe behind a wall fades out. A wall much thinner than it lets light through. */
const WALL_EDGE = 0.12;
/**
 * How far a probe sees into a cell is kept as a box from the probe's corner of the cell: its three sides, as shares of
 * the cell, take 8 bits each of a whole number that a 32-bit float holds exactly. Sides begin a little below 0, for a
 * probe that stepped out of a wall and sees nothing on its other side.
 */
export const REACH_STEPS = 200,
  REACH_BELOW = 0.2;
function packReach(x: number, y: number, z: number): number {
  const byte = (side: number): number => Math.min(Math.max(Math.round((side + REACH_BELOW) * REACH_STEPS), 0), 255);
  return byte(x) + byte(y) * 256 + byte(z) * 65536;
}
/** Numbers of a record that a bake makes; the other twelve follow the light. */
const STORED_FLOATS = 12;
/**
 * A slope steeper than two terms can hold, as next to a bright wall, would leave the far side without any light. This
 * share of the mean comes closest to what a surface there truly gathers.
 */
export const LEAST_BOUNCE_3D = 0.15;
/** Bytes a probe takes in a saved file, besides how it passes light on. */
const SAVED_BYTES = 40;
const MAGIC = 0x33505045,
  FORMAT_VERSION = 1,
  HEADER_BYTES = 56;
const mixed = new Float64Array(16),
  places = new Uint32Array(8),
  weights = new Float64Array(8),
  scratchTable = new Float32Array(16),
  corner = new Float64Array(3),
  local = new Float64Array(3),
  turned = new Float64Array(3),
  stepped = new Float64Array(3),
  base = new Float64Array(3),
  part = new Float64Array(3),
  NO_NORMAL = Object.freeze([0, 0, 0]),
  relightSum = new Float32Array(12);

/** Fifteen directions over the upper half of the sky: straight up, six at 50 degrees and eight at 15. */
function defaultSuns(): Float32Array {
  const suns = [0, 1, 0];
  for (const [count, degrees] of [
    [6, 50],
    [8, 15]
  ] as const)
    for (let i = 0; i < count; i++) {
      const up = (degrees * Math.PI) / 180,
        around = ((i + 0.5) / count) * Math.PI * 2;
      suns.push(Math.cos(up) * Math.cos(around), Math.sin(up), Math.cos(up) * Math.sin(around));
    }
  return Float32Array.from(suns);
}
function readSuns(given: LightProbeBakeOptions3D['suns']): Float32Array {
  if (given === undefined) return defaultSuns();
  if (!Array.isArray(given) || given.length > MAX_SUNS)
    throw new World3DError('WORLD3D_INPUT_INVALID', `light probe suns: an array of at most ${MAX_SUNS} directions`);
  const suns = new Float32Array(given.length * 3);
  given.forEach((entry, i) => {
    const [x, y, z] = vector(entry, 'light probe suns'),
      length = Math.hypot(x, y, z);
    if (!(length > 0)) throw new World3DError('WORLD3D_INPUT_INVALID', 'light probe suns: a direction toward the sun');
    suns.set([x / length, y / length, z / length], i * 3);
  });
  return suns;
}
/**
 * Shares a sun out among the directions baked for: all of it to a direction it stands in, and smoothly between them.
 * Shepard's method with Franke and Little's weights. Far from every direction nothing is left, nor soon below the
 * horizon, unless a direction down there was baked for: the earth itself is seldom in the scene to stand in the way.
 */
function blendSuns(light: Float32Array, suns: Float32Array, sun: ProbeSun3D): void {
  let nearest = Infinity,
    total = 0,
    lowest = 0;
  for (let i = 0; i < suns.length; i += 3) {
    const angle = angleTo(suns, i, sun.direction);
    nearest = Math.min(nearest, angle);
    total += sunShare(angle);
    lowest = Math.min(lowest, suns[i + 1]!);
  }
  if (!(total > 0)) return;
  const [x, y, z] = sun.direction as unknown as [number, number, number],
    below = lowest - y / (Math.hypot(x, y, z) || 1),
    left = ((1 - smooth((nearest / SUN_REACH - 0.5) / 0.5)) * (1 - smooth(below / SUNSET))) / total;
  for (let i = 0; i < suns.length; i += 3) {
    const share = sunShare(angleTo(suns, i, sun.direction)) * left;
    for (let c = 0; c < 3; c++) light[SKY_SOURCES * 3 + i + c]! += sun.color[c]! * share;
  }
}
function angleTo(suns: Float32Array, at: number, d: ArrayLike<number>): number {
  const cosine =
    (suns[at]! * d[0]! + suns[at + 1]! * d[1]! + suns[at + 2]! * d[2]!) / (Math.hypot(d[0]!, d[1]!, d[2]!) || 1);
  return Math.acos(Math.min(Math.max(cosine, -1), 1));
}
function sunShare(angle: number): number {
  const share = Math.max(1 - angle / SUN_REACH, 0) / Math.max(angle, 1e-3);
  return share * share;
}
/** How far from a direction baked for its light still counts, in radians. */
const SUN_REACH = Math.PI / 3;
/** How far below the horizon a sun sinks until nothing of its light comes back, as the height of its direction. */
const SUNSET = 0.1;

function smooth(value: number): number {
  const t = Math.min(Math.max(value, 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * Light on a surface from one probe's record under a sky: the part of the sky it sees, and what surfaces send back.
 * The product of what is seen and the sky's light is taken term by term up to the second order.
 */
export function lightOfRecord(
  out: Float32Array | Float64Array | number[],
  record: ArrayLike<number>,
  normal: ArrayLike<number>,
  sky: ArrayLike<number>
): void {
  const v0 = record[0]!,
    vx = record[1]!,
    vy = record[2]!,
    vz = record[3]!,
    nx = normal[0]!,
    ny = normal[1]!,
    nz = normal[2]!,
    vn = vx * nx + vy * ny + vz * nz;
  for (let c = 0; c < 3; c++) {
    const l0 = sky[c]!,
      lx = sky[4 + c]!,
      ly = sky[8 + c]!,
      lz = sky[12 + c]!,
      qxx = sky[16 + c]!,
      qyy = sky[20 + c]!,
      qzz = -qxx - qyy,
      qxy = sky[24 + c]!,
      qxz = sky[28 + c]!,
      qyz = sky[32 + c]!;
    const ln = lx * nx + ly * ny + lz * nz,
      vl = vx * lx + vy * ly + vz * lz;
    const qnx = qxx * nx + qxy * ny + qxz * nz,
      qny = qxy * nx + qyy * ny + qyz * nz,
      qnz = qxz * nx + qyz * ny + qzz * nz;
    const mean = v0 * l0 + vl / 3,
      slope = v0 * ln + l0 * vn + 0.4 * (vx * qnx + vy * qny + vz * qnz),
      second = v0 * (nx * qnx + ny * qny + nz * qnz) + vn * ln - vl / 3;
    const back = 4 + c * 4,
      bounce = record[back]! + (2 / 3) * (record[back + 1]! * nx + record[back + 2]! * ny + record[back + 3]! * nz);
    out[c] = Math.max(mean + (2 / 3) * slope + 0.25 * second, 0) + Math.max(bounce, record[back]! * LEAST_BOUNCE_3D, 0);
  }
}

/**
 * Start baking a volume against the still meshes under `root`. Step the task between frames. The volume lights
 * nothing until the bake is done; one that is baked again keeps its old light until then.
 */
export function startLightProbeBake3D(
  volume: LightProbeVolume3D,
  root: Object3D,
  options: LightProbeBakeOptions3D = {}
): BakeTask3D<LightProbeVolume3D> {
  if (!(volume instanceof LightProbeVolume3D) || volume.isDisposed)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'light probe bake: a live LightProbeVolume3D');
  if (!(root instanceof Object3D))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'light probe bake: the scene or a part of it');
  const rays = requireCount3D(options.rays ?? 128, 'light probe rays: at most 1024', 1024);
  if (rays < 32) throw new World3DError('WORLD3D_INPUT_INVALID', 'light probe rays: at least 32');
  const reach = requirePositive3D(options.reach ?? 40, 'light probe reach');
  const progress: BakeProgress3D = { done: 0, total: volume.probeCount };
  return new BakeTask3D(bakeVolume(volume, root, rays, reach, readSuns(options.suns), options, progress), progress);
}

function* bakeVolume(
  volume: LightProbeVolume3D,
  root: Object3D,
  rays: number,
  reach: number,
  suns: Float32Array,
  options: LightProbeBakeOptions3D,
  progress: BakeProgress3D
): Generator<void, LightProbeVolume3D, void> {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity],
    [nx, ny] = [volume.counts[0]!, volume.counts[1]!];
  for (let i = 0; i < 8; i++) {
    volume.probePosition(
      corner,
      (i & 1 ? nx - 1 : 0) + (i & 2 ? (ny - 1) * nx : 0) + (i & 4 ? (volume.counts[2]! - 1) * nx * ny : 0)
    );
    for (let a = 0; a < 3; a++) {
      box[a] = Math.min(box[a]!, corner[a]! - reach);
      box[a + 3] = Math.max(box[a + 3]!, corner[a]! + reach);
    }
  }
  const geometry = yield* gatherBakeGeometry3D(root, box, options);
  const tracer = new ProbeTracer(
    geometry,
    rays,
    suns,
    volume.yaw,
    reach + Math.hypot(...[0, 1, 2].map(a => volume.max[a]! - volume.min[a]!)),
    volume.spacing
  );
  const stride = tracer.transfer.length;
  const probes: BakedProbes = {
    records: new Float32Array(volume.probeCount * STORED_FLOATS),
    transfer: new Int16Array(volume.probeCount * stride),
    suns
  };
  /** For each probe, a bit for every side of the grid on which nothing stands before the next probe. */
  const open = new Uint8Array(volume.probeCount),
    bounces = new Float32Array((volume.probeCount * stride) / 4),
    position = [0, 0, 0];
  for (let probe = 0; probe < volume.probeCount; probe++) {
    volume.probePosition(position, probe);
    yield* tracer.probe(position);
    probes.records.set(tracer.record, probe * STORED_FLOATS);
    open[probe] = tracer.open;
    bounces.set(tracer.bounces, (probe * stride) / 4);
    for (let i = 0; i < stride; i++)
      probes.transfer[probe * stride + i] = Math.min(
        Math.max(Math.round(tracer.transfer[i]! / TRANSFER_STEP), -32767),
        32767
      );
    progress.done = probe + 1;
    yield;
  }
  yield* spreadBounces(probes, volume, open, bounces);
  for (let round = 0; round < SMOOTHING; round++) yield* smoothLight(probes, volume, open);
  yield* borrowLight(probes, volume.counts);
  volume.adopt(probes);
  return volume;
}

/**
 * Adds the light that bounced more than once. Each probe knows how much there is of it where it stands, but not where
 * it goes: it fills the room. So it is passed on from probe to probe a few times, as far as nothing stands between
 * them. Left where it arose, it would draw a glow on the wall around every spot of sunlight.
 */
function* spreadBounces(
  probes: BakedProbes,
  volume: LightProbeVolume3D,
  open: Uint8Array,
  bounces: Float32Array
): Generator<void, void, void> {
  const { transfer } = probes,
    { counts, probeCount } = volume,
    steps = [1, counts[0]!, counts[0]! * counts[1]!],
    numbers = bounces.length / probeCount,
    stride = transfer.length / probeCount,
    sum = new Float64Array(numbers),
    place = [0, 0, 0];
  let here: Float32Array = bounces,
    next: Float32Array = new Float32Array(bounces.length);
  for (let round = 0; round < SPREADING; round++) {
    for (let probe = 0; probe < probeCount; probe++) {
      if ((probe & 255) === 255) yield;
      place[0] = probe % steps[1]!;
      place[1] = Math.floor(probe / steps[1]!) % counts[1]!;
      place[2] = Math.floor(probe / steps[2]!);
      // One that stepped out of a wall takes what comes past it, and gives nothing back.
      const aside = (open[probe]! & STEPPED_ASIDE) !== 0;
      let total = aside ? 0 : 1;
      for (let k = 0; k < numbers; k++) sum[k] = aside ? 0 : here[probe * numbers + k]!;
      for (let side = 0; side < 6; side++) {
        const a = side % 3,
          far = side >= 3;
        if (!((open[probe]! >> side) & 1) || (far ? place[a]! + 1 >= counts[a]! : place[a] === 0)) continue;
        const near = probe + (far ? steps[a]! : -steps[a]!);
        if (open[near]! & STEPPED_ASIDE || (!aside && !((open[near]! >> ((side + 3) % 6)) & 1))) continue;
        total++;
        for (let k = 0; k < numbers; k++) sum[k]! += here[near * numbers + k]!;
      }
      for (let k = 0; k < numbers; k++)
        next[probe * numbers + k] = total > 0 ? sum[k]! / total : here[probe * numbers + k]!;
    }
    [here, next] = [next, here];
  }
  for (let probe = 0; probe < probeCount; probe++)
    for (let k = 0; k < numbers; k++) {
      // Three of the twelve numbers of a source are its mean.
      const o = probe * stride + Math.floor(k / 3) * SOURCE_NUMBERS + (k % 3);
      transfer[o] = Math.min(transfer[o]! + Math.round(here[probe * numbers + k]! / TRANSFER_STEP), 32767);
    }
}

/**
 * Averages over the six neighbours that nothing stands between. A spot of sunlight or a window that one probe's rays
 * happened to meet and the next one's missed would otherwise show as a blotch.
 */
function* smoothLight(probes: BakedProbes, volume: LightProbeVolume3D, open: Uint8Array): Generator<void, void, void> {
  const { records, transfer } = probes,
    { counts } = volume,
    steps = [1, counts[0]!, counts[0]! * counts[1]!],
    stride = transfer.length / volume.probeCount,
    source = transfer.slice(),
    seen = records.slice(),
    sum = new Float64Array(stride),
    sky = new Float64Array(4),
    place = [0, 0, 0];
  for (let probe = 0; probe < volume.probeCount; probe++) {
    if ((probe & 63) === 63) yield;
    if (records[probe * STORED_FLOATS + 4]! < 0 || (open[probe]! & STEPPED_ASIDE) !== 0) continue;
    place[0] = probe % steps[1]!;
    place[1] = Math.floor(probe / steps[1]!) % counts[1]!;
    place[2] = Math.floor(probe / steps[2]!);
    let total = 1;
    for (let k = 0; k < stride; k++) sum[k] = source[probe * stride + k]!;
    for (let k = 0; k < 4; k++) sky[k] = seen[probe * STORED_FLOATS + k]!;
    for (let side = 0; side < 6; side++) {
      const a = side % 3,
        far = side >= 3;
      if (far ? place[a]! + 1 >= counts[a]! : place[a] === 0) continue;
      const near = probe + (far ? steps[a]! : -steps[a]!);
      if (!((open[probe]! >> side) & 1) || !((open[near]! >> ((side + 3) % 6)) & 1)) continue;
      if ((open[near]! & STEPPED_ASIDE) !== 0) continue;
      total++;
      for (let k = 0; k < stride; k++) sum[k]! += source[near * stride + k]!;
      for (let k = 0; k < 4; k++) sky[k]! += seen[near * STORED_FLOATS + k]!;
    }
    for (let k = 0; k < stride; k++) transfer[probe * stride + k] = Math.round(sum[k]! / total);
    for (let k = 0; k < 4; k++) records[probe * STORED_FLOATS + k] = sky[k]! / total;
  }
}

/** Gives probes inside solid things the mean of their neighbours' light, for the rare place that has no other probe. */
function* borrowLight(probes: BakedProbes, counts: ArrayLike<number>): Generator<void, void, void> {
  const [nx, ny, nz] = [counts[0]!, counts[1]!, counts[2]!],
    { records, transfer } = probes,
    stride = transfer.length / (nx * ny * nz),
    sky = [0, 0, 0, 0],
    sum = new Float64Array(stride);
  for (let probe = 0; probe < nx * ny * nz; probe++) {
    if ((probe & 1023) === 1023) yield;
    if (records[probe * STORED_FLOATS + 4]! >= 0) continue;
    const x = probe % nx,
      y = Math.floor(probe / nx) % ny,
      z = Math.floor(probe / (nx * ny));
    sky.fill(0);
    sum.fill(0);
    let count = 0;
    for (let i = 0; i < 27; i++) {
      const px = x + (i % 3) - 1,
        py = y + (Math.floor(i / 3) % 3) - 1,
        pz = z + Math.floor(i / 9) - 1;
      if (px < 0 || py < 0 || pz < 0 || px >= nx || py >= ny || pz >= nz) continue;
      const near = (pz * ny + py) * nx + px;
      if (records[near * STORED_FLOATS + 4]! < 0) continue;
      count++;
      for (let k = 0; k < 4; k++) sky[k]! += records[near * STORED_FLOATS + k]!;
      for (let k = 0; k < stride; k++) sum[k]! += transfer[near * stride + k]!;
    }
    if (count === 0) continue;
    for (let k = 0; k < 4; k++) records[probe * STORED_FLOATS + k] = sky[k]! / count;
    for (let k = 0; k < stride; k++) transfer[probe * stride + k] = Math.round(sum[k]! / count);
    yield;
  }
}

/** Two hits whose places along an axis differ by less than this factor lie on one wall. */
const SAME = 1.004;
/** Where rays into a cell aim, as shares of the cell: points on the three faces across from the probe. */
const CELL_RAYS: readonly number[] = (() => {
  const rays: number[] = [];
  for (const x of [0.04, 0.35, 0.7, 1])
    for (const y of [0.04, 0.35, 0.7, 1])
      for (const z of [0.04, 0.35, 0.7, 1]) if (Math.max(x, y, z) === 1) rays.push(x, y, z);
  return rays;
})();

class ProbeTracer {
  /** Sky and cells seen, as a bake stores them. */
  readonly record = new Float64Array(12);
  readonly transfer: Float64Array;
  /**
   * A bit for every side of the grid, -x -y -z +x +y +z, on which nothing stands before the next probe. One that
   * stepped aside has them for the way it went only, and says so.
   */
  open = 0;
  /** What light that bounces on adds to the mean of each source, by colour. */
  readonly bounces: Float64Array;
  readonly #geometry: BakeGeometry3D;
  readonly #directions: Float64Array;
  /** A direction about +Z for each ray, denser toward it, where the light on what the ray met is looked up. */
  readonly #second: Float64Array;
  readonly #axes: Float64Array;
  readonly #suns: Float32Array;
  readonly #far: number;
  readonly #spacing: ArrayLike<number>;
  readonly #tight: number;
  /** Where the probe looks from, and how far that is from its place along each axis of the grid. */
  readonly #place = new Float64Array(3);
  readonly #moved = new Float64Array(3);
  readonly #hit: BakeHit3D = { distance: 0, triangle: -1, back: false };
  readonly #normal = new Float64Array(3);
  readonly #returned = new Float64Array(3);
  /** What each ray met: how far away, -1 for nothing, and the triangle, -1 for the back of one. */
  readonly #distances: Float64Array;
  readonly #triangles: Int32Array;
  /** For each ray, how its light counts in the mean and the three slopes. */
  readonly #shares: Float64Array;
  readonly #seen = new Float64Array(SKY_SOURCES);
  readonly #shut = new Float64Array(SKY_SOURCES);

  constructor(
    geometry: BakeGeometry3D,
    rays: number,
    suns: Float32Array,
    yaw: number,
    far: number,
    spacing: ArrayLike<number>
  ) {
    this.transfer = new Float64Array((SKY_SOURCES + suns.length / 3) * SOURCE_NUMBERS);
    this.bounces = new Float64Array(this.transfer.length / 4);
    this.#suns = suns;
    this.#geometry = geometry;
    this.#far = far;
    this.#spacing = spacing;
    this.#tight = Math.min(spacing[0]!, spacing[1]!, spacing[2]!);
    // All probes look along the same directions: what error is left then changes slowly from probe to probe.
    this.#directions = new Float64Array(rays * 3);
    this.#distances = new Float64Array(rays);
    this.#triangles = new Int32Array(rays);
    this.#shares = new Float64Array(rays * 4);
    this.#second = new Float64Array(rays * SECOND_RAYS * 3);
    for (let i = 0; i < rays; i++) {
      const y = 1 - (2 * i + 1) / rays,
        ring = Math.sqrt(1 - y * y),
        around = i * 2.399963229728653;
      this.#directions.set([Math.cos(around) * ring, y, Math.sin(around) * ring], i * 3);
    }
    for (let i = 0; i < rays * SECOND_RAYS; i++) {
      // Roberts, "The Unreasonable Effectiveness of Quasirandom Sequences", 2018.
      const u = (0.5 + i * 0.7548776662466927) % 1,
        turn = ((0.5 + i * 0.5698402909980532) % 1) * Math.PI * 2;
      this.#second.set([Math.sqrt(u) * Math.cos(turn), Math.sqrt(u) * Math.sin(turn), Math.sqrt(1 - u)], i * 3);
    }
    // The grid's own axes, -x -y -z +x +y +z.
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    this.#axes = Float64Array.of(-cos, 0, sin, 0, -1, 0, -sin, 0, -cos, cos, 0, -sin, 0, 1, 0, sin, 0, cos);
  }

  /** The share of `count` rays from a place that come out through the back of a surface: high inside a solid. */
  private behind(x: number, y: number, z: number, count: number): number {
    const directions = this.#directions,
      stride = Math.floor(directions.length / 3 / count);
    let behind = 0;
    for (let i = 0; i < count; i++) {
      const o = i * stride * 3;
      if (
        this.#geometry.trace(
          this.#hit,
          x,
          y,
          z,
          directions[o]!,
          directions[o + 1]!,
          directions[o + 2]!,
          this.#far,
          false
        ) &&
        this.#hit.back
      )
        behind++;
    }
    return behind / count;
  }
  /**
   * A probe that fell into a wall, or right onto its face, looks from the nearest open spot instead: otherwise the
   * strip of floor along that wall would have no probe of its own side.
   */
  private step(position: ArrayLike<number>): void {
    const place = this.#place,
      moved = this.#moved.fill(0),
      axes = this.#axes,
      hit = this.#hit,
      margin = this.#tight * 0.02;
    for (let a = 0; a < 3; a++) place[a] = position[a]!;
    if (this.behind(place[0]!, place[1]!, place[2]!, 16) < 0.1) return;
    // Straight through the wall it is in, or just off a face, an edge or a corner that it lies on.
    const ways: { length: number; step: readonly number[] }[] = [];
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          const sides = Math.abs(x) + Math.abs(y) + Math.abs(z);
          if (sides === 0) continue;
          let length = margin;
          if (sides === 1) {
            const o = (x + y + z < 0 ? 0 : 9) + (x ? 0 : y ? 3 : 6);
            if (
              this.#geometry.trace(
                hit,
                place[0]!,
                place[1]!,
                place[2]!,
                axes[o]!,
                axes[o + 1]!,
                axes[o + 2]!,
                this.#far,
                false
              ) &&
              hit.back
            )
              length += hit.distance;
          }
          ways.push({ length: length * Math.sqrt(sides), step: [x * length, y * length, z * length] });
        }
    ways.sort((one, two) => one.length - two.length);
    for (const { length, step } of ways) {
      if (length > this.#tight * FARTHEST_STEP) return;
      for (let a = 0; a < 3; a++)
        place[a] = position[a]! + axes[9 + a]! * step[0]! + axes[12 + a]! * step[1]! + axes[15 + a]! * step[2]!;
      if (this.behind(place[0]!, place[1]!, place[2]!, 16) < 0.1) {
        moved.set(step);
        return;
      }
    }
    for (let a = 0; a < 3; a++) place[a] = position[a]!;
  }
  /**
   * The box from the probe's corner of a cell that it sees all of: as large as can be without a surface that rays into
   * the cell met lying inside it. `cell` has a bit for each axis on whose + side the cell lies.
   */
  private reach(cell: number): number {
    const axes = this.#axes,
      place = this.#place,
      moved = this.#moved,
      hit = this.#hit,
      met: number[][] = [[], [], []];
    for (let i = 0; i < CELL_RAYS.length; i += 3) {
      let x = 0,
        y = 0,
        z = 0,
        length = 0;
      for (let a = 0; a < 3; a++) {
        const way = CELL_RAYS[i + a]! * this.#spacing[a]!,
          o = a * 3 + ((cell >> a) & 1 ? 9 : 0);
        x += axes[o]! * way;
        y += axes[o + 1]! * way;
        z += axes[o + 2]! * way;
        length += way * way;
      }
      length = Math.sqrt(length);
      if (
        !this.#geometry.trace(hit, place[0]!, place[1]!, place[2]!, x / length, y / length, z / length, length, false)
      )
        continue;
      for (let a = 0; a < 3; a++) met[a]!.push((CELL_RAYS[i + a]! * hit.distance) / length);
    }
    // Hits on one flat wall differ by rounding only. What counts as the same goes by the size of the numbers: a wall
    // right beside the probe is met close to it along every axis, and yet has to cut the box along its own.
    const [mx, my, mz] = [met[0]!, met[1]!, met[2]!],
      sides = (all: readonly number[]): number[] => {
        const kept = [1.05];
        for (const value of Float64Array.from(all).sort())
          if (value > kept.at(-1)! * SAME || kept.length === 1) kept.push(value);
        return kept;
      },
      best = [1.05, 1.05, 1.05];
    let most = mx.length === 0 ? Infinity : 0;
    if (most === 0) {
      const wide = sides(mx),
        tall = sides(my);
      for (const x of wide)
        for (const y of tall) {
          if (x * y * 1.05 <= most) continue;
          let z = 1.05;
          for (let i = 0; i < mx.length; i++) if (mx[i]! * SAME < x && my[i]! * SAME < y) z = Math.min(z, mz[i]!);
          if (x * y * z <= most) continue;
          most = x * y * z;
          best[0] = x;
          best[1] = y;
          best[2] = z;
        }
    }
    for (let a = 0; a < 3; a++) best[a]! += (((cell >> a) & 1 ? 1 : -1) * moved[a]!) / this.#spacing[a]!;
    return packReach(best[0]!, best[1]!, best[2]!);
  }

  /**
   * How much each ray counts in the probe's mean and slopes. Four numbers cannot hold light from everywhere: taken as
   * they come, a spot of sunlight on a wall takes light away from the very wall it lies on, and gives some to those
   * beside it. Only a few directions matter though, the ones that the surfaces around the probe face. So the numbers
   * are fitted, by least squares, to what a surface with each of those normals gathers, and only as far as there are
   * such surfaces: in the open the light stays as it comes.
   */
  private fit(): void {
    const directions = this.#directions,
      shares = this.#shares,
      rays = directions.length / 3,
      normal = this.#normal,
      near = Math.max(this.#spacing[0]!, this.#spacing[1]!, this.#spacing[2]!) * FIT_REACH,
      facing: number[][] = [];
    for (let ray = 0; ray < rays; ray++) {
      const x = directions[ray * 3]!,
        y = directions[ray * 3 + 1]!,
        z = directions[ray * 3 + 2]!;
      shares[ray * 4] = 1;
      shares[ray * 4 + 1] = 3 * x;
      shares[ray * 4 + 2] = 3 * y;
      shares[ray * 4 + 3] = 3 * z;
      if (this.#triangles[ray]! < 0) continue;
      this.#geometry.normal(normal, this.#triangles[ray]!);
      const along = normal[0]! * x + normal[1]! * y + normal[2]! * z,
        weight = (1 - (Math.abs(along) * this.#distances[ray]!) / near) / rays;
      if (weight <= 0) continue;
      const way = along > 0 ? -1 : 1,
        [nx, ny, nz] = [normal[0]! * way, normal[1]! * way, normal[2]! * way];
      const like = facing.find(f => f[0]! * nx + f[1]! * ny + f[2]! * nz > 0.9);
      if (like) like[3]! += weight;
      else if (facing.length < 16) facing.push([nx, ny, nz, weight]);
    }
    if (facing.length === 0) return;
    // Left side: how far the four numbers may leave what comes from everywhere, then each surface's own error.
    const rows = facing.length + 4,
      table = Array.from({ length: 4 }, () => new Float64Array(rows));
    for (let i = 0; i < 4; i++) table[i]![i] = FIT_HOLD * (i === 0 ? 1 : 4 / 27);
    facing.forEach(([nx, ny, nz, weight], j) => {
      const terms = [1, (2 / 3) * nx!, (2 / 3) * ny!, (2 / 3) * nz!];
      for (let i = 0; i < 4; i++) {
        for (let k = 0; k < 4; k++) table[i]![k]! += weight! * terms[i]! * terms[k]!;
        table[i]![4 + j] = weight! * terms[i]!;
      }
    });
    // Gauss and Jordan; the left side is symmetric and positive, so no row needs to change places.
    for (let i = 0; i < 4; i++) {
      const lead = table[i]!,
        scale = 1 / lead[i]!;
      for (let k = i; k < rows; k++) lead[k]! *= scale;
      for (let other = 0; other < 4; other++) {
        if (other === i) continue;
        const row = table[other]!,
          share = row[i]!;
        for (let k = i; k < rows; k++) row[k]! -= share * lead[k]!;
      }
    }
    for (let ray = 0; ray < rays; ray++)
      for (let j = 0; j < facing.length; j++) {
        const [nx, ny, nz] = facing[j]!,
          along = nx! * directions[ray * 3]! + ny! * directions[ray * 3 + 1]! + nz! * directions[ray * 3 + 2]!,
          missed = 4 * Math.max(along, 0) - 1 - 2 * along;
        for (let out = 0; out < 4; out++) shares[ray * 4 + out]! += table[out]![4 + j]! * missed;
      }
  }

  *probe(position: ArrayLike<number>): Generator<void, void, void> {
    const { record, transfer } = this,
      geometry = this.#geometry,
      hit = this.#hit,
      normal = this.#normal,
      suns = this.#suns,
      seen = this.#seen,
      shut = this.#shut,
      shares = this.#shares,
      rays = this.#directions.length / 3,
      place = this.#place;
    this.step(position);
    const px = place[0]!,
      py = place[1]!,
      pz = place[2]!;
    yield;
    record.fill(0);
    transfer.fill(0);
    let behind = 0;
    const returned = this.#returned.fill(0);
    for (let ray = 0; ray < rays; ray++) {
      if ((ray & 63) === 63) yield;
      const d = this.#directions,
        o = ray * 3,
        met = geometry.trace(hit, px, py, pz, d[o]!, d[o + 1]!, d[o + 2]!, this.#far, false);
      this.#distances[ray] = met ? hit.distance : -1;
      this.#triangles[ray] = met && !hit.back ? hit.triangle : -1;
    }
    this.fit();
    for (let ray = 0; ray < rays; ray++) {
      if ((ray & 7) === 7) yield;
      const dx = this.#directions[ray * 3]!,
        dy = this.#directions[ray * 3 + 1]!,
        dz = this.#directions[ray * 3 + 2]!,
        distance = this.#distances[ray]!,
        triangle = this.#triangles[ray]!;
      if (distance < 0) {
        for (let out = 0; out < 4; out++) record[out]! += shares[ray * 4 + out]! / rays;
        continue;
      }
      if (triangle < 0) {
        behind++;
        continue;
      }
      for (let c = 0; c < 3; c++) returned[c]! += geometry.albedo(triangle, c);
      geometry.normal(normal, triangle);
      let [nx, ny, nz] = [normal[0]!, normal[1]!, normal[2]!];
      // A sheet seen from both sides is lit on the side the ray came to.
      if (nx * dx + ny * dy + nz * dz > 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const sign = nz >= 0 ? 1 : -1,
        a = -1 / (sign + nz),
        b = nx * ny * a;
      const lift = 1e-3 + distance * 1e-4,
        qx = px + dx * distance + nx * lift,
        qy = py + dy * distance + ny * lift,
        qz = pz + dz * distance + nz * lift;
      let clear = 0;
      seen.fill(0);
      shut.fill(0);
      for (let i = 0; i < SECOND_RAYS; i++) {
        const o = ((ray * SECOND_RAYS + i) % (this.#second.length / 3)) * 3,
          sx = this.#second[o]!,
          sy = this.#second[o + 1]!,
          sz = this.#second[o + 2]!;
        const wx = (1 + sign * nx * nx * a) * sx + b * sy + nx * sz,
          wy = sign * b * sx + (sign + ny * ny * a) * sy + ny * sz,
          wz = -sign * nx * sx - ny * sy + nz * sz;
        const blocked = geometry.trace(hit, qx, qy, qz, wx, wy, wz, this.#far, true);
        if (!blocked) clear++;
        const into = blocked ? shut : seen;
        into[0]! += 1 / SECOND_RAYS;
        into[1]! += wx / SECOND_RAYS;
        into[2]! += wy / SECOND_RAYS;
        into[3]! += wz / SECOND_RAYS;
      }
      if (clear * 2 >= SECOND_RAYS) {
        // What an open surface gathers is known exactly, so where most rays pass only the blocked ones are estimated.
        seen[0] = 1 - shut[0]!;
        seen[1] = (2 / 3) * nx - shut[1]!;
        seen[2] = (2 / 3) * ny - shut[2]!;
        seen[3] = (2 / 3) * nz - shut[3]!;
      }
      const r = geometry.albedo(triangle, 0) / rays,
        g = geometry.albedo(triangle, 1) / rays,
        blue = geometry.albedo(triangle, 2) / rays;
      const add = (source: number, light: number): void => {
        for (let out = 0; out < 4; out++) {
          const share = light * shares[ray * 4 + out]!,
            o = source * SOURCE_NUMBERS + out * 3;
          transfer[o]! += share * r;
          transfer[o + 1]! += share * g;
          transfer[o + 2]! += share * blue;
        }
      };
      if (clear > 0) for (let term = 0; term < SKY_SOURCES; term++) add(term, seen[term]!);
      for (let i = 0; i < suns.length; i += 3) {
        const facing = nx * suns[i]! + ny * suns[i + 1]! + nz * suns[i + 2]!;
        if (facing > 0 && !geometry.trace(hit, qx, qy, qz, suns[i]!, suns[i + 1]!, suns[i + 2]!, this.#far, true))
          add(SKY_SOURCES + i / 3, facing);
      }
    }
    // Light goes on bouncing between the surfaces around a probe, each time losing what they swallow and what leaves
    // by the openings. The sum of that series is for the mean alone, as light that bounced often comes from all sides.
    for (let c = 0; c < 3; c++) {
      const again = 1 / (1 - Math.min(returned[c]! / rays, MOST_RETURNED)) - 1;
      for (let o = c; o < transfer.length; o += SOURCE_NUMBERS)
        this.bounces[(o - c) / (SOURCE_NUMBERS / 3) + c] = transfer[o]! * again;
    }
    this.open = 0;
    // What a probe that stepped aside sees is not what lies between its own place and its neighbours.
    const still = this.#moved.every(value => value === 0);
    for (let cell = 0; cell < 8; cell++) {
      record[4 + cell] = behind / rays < 0.1 ? this.reach(cell) : -1;
      yield;
    }
    if (!still) this.open = STEPPED_ASIDE;
    for (let side = 0; side < 6; side++) {
      const o = side * 3,
        a = side % 3,
        moved = this.#moved[a]! * (side >= 3 ? 1 : -1);
      if (!still && moved <= 0) continue;
      const step = this.#spacing[a]! - moved;
      if (!geometry.trace(hit, px, py, pz, this.#axes[o]!, this.#axes[o + 1]!, this.#axes[o + 2]!, step, false))
        this.open |= 1 << side;
    }
  }
}
