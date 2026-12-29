// SPDX-License-Identifier: Apache-2.0
// Very many still things of one kind, such as the trees of a forest: up to a million places, each drawn at the level
// of detail its distance asks for, with neighbouring levels dithered into each other. Only what a view sees is drawn,
// and shadow maps are culled one by one. See massCull3D.ts for how the instances are sorted and found.
import { World3DError, requireCount3D, requirePositive3D } from './core3D.js';
import { Geometry3D } from './Geometry3D.js';
import type { Impostor3D } from './Impostor3D.js';
import {
  MASS_MAX_LEVELS_3D,
  MASS_ROW_WORDS_3D,
  MassPicked3D,
  MassView3D,
  addMassBand3D,
  buildMassBlocks3D,
  castMassRows3D,
  collectMassView3D,
  createMassBands3D,
  growMassBlock3D,
  massBlockOf3D,
  massPlanes3D,
  packMassRow3D,
  packMassTint3D
} from './massCull3D.js';
import type { MassBlocks3D } from './massCull3D.js';
import { Material3D } from './Material3D.js';
import { mat4Identity, mat4Invert, sphereFromBox, sphereTransform } from './math3D.js';
import { MESH3D_LIMITS, Mesh3D } from './Mesh3D.js';

/** One level of detail of a mass of instances, nearest first. */
export interface MassLevel3D {
  /** The model of this level. Give `impostor` instead for a level that shows baked pictures. */
  readonly geometry?: Geometry3D;
  /** One material, or one per geometry group. */
  readonly material?: Material3D | Material3D[];
  /** Pictures baked from the nearest level. Only the last level may have them. */
  readonly impostor?: Impostor3D;
  /**
   * How far from the camera this level reaches, in the units of the node. The last may leave it out: it then has no end.
   * A level that ends where the one before it does is never in the picture; shadow maps can still show it.
   */
  readonly distance?: number;
}

/** A mass of instances to make: its levels and how many places it has. */
export interface MassInstancesOptions3D {
  readonly levels: readonly MassLevel3D[];
  /** The most instances it holds. */
  readonly capacity: number;
  /** Edge of the squares, along X and Z, that are culled as one. 64 by default. */
  readonly blockSize?: number;
  /** See `MassInstances3D.fade`. 0.1 by default. */
  readonly fade?: number;
  /** See `MassInstances3D.shadowDistance`. No limit by default. */
  readonly shadowDistance?: number;
  /** See `MassInstances3D.shadowLevelBias`. 0 by default, so that a shadow fits its caster. */
  readonly shadowLevelBias?: number;
  /** See `MassInstances3D.shadowDistances`. Those of the picture by default. */
  readonly shadowDistances?: readonly number[];
  readonly name?: string;
}

/** What the last frame drew of a mass of instances. */
export interface MassInstancesStats3D {
  /** Squares the instances lie in. */
  readonly blocks: number;
  /** Instances in the picture, one that is between two levels counted at both. */
  readonly visible: number;
  /** Runs of rows drawn for the picture; each takes one draw for every material of its level. */
  readonly ranges: number;
  /** The same for all shadow maps together. */
  readonly shadowVisible: number;
  readonly shadowRanges: number;
  /** Rows written for the picture and the shadow maps, out of those that were uploaded once. */
  readonly rowsWritten: number;
}

const IDENTITY = [0, 0, 0, 1] as const;
const WHITE = [1, 1, 1] as const;
const invalid = (what: string) => new World3DError('WORLD3D_INPUT_INVALID', what);

const EDIT_LIMIT = 64;
/** Places and sizes beyond this lose all meaning in 32-bit numbers, and their squares would run out of range. */
const FARTHEST = 1e12;
const scratchPlanes = new Float64Array(24);

/** What a renderer asks of a mass of instances. Kept out of the public class. */
export interface MassSource3D {
  /** What each level is drawn with: its model, or the quad and the material of its impostor. */
  readonly parts: readonly MassPart3D[];
  readonly picked: MassPicked3D;
  /** Rows that are uploaded once; read it after collecting, as sorting replaces it. */
  readonly rows: Uint32Array;
  /** Increases with every change to `rows`. */
  readonly rowsVersion: number;
  /**
   * Starts the views of one picture and of its shadow maps. `detail` above 1 brings the coarser levels nearer, as a
   * lower quality tier does; `solid` puts the coarsest model where the impostor would be. `camera` is the matrix that
   * places it. False when the node is scaled to nothing, and nothing of it can be drawn.
   */
  begin(camera: ArrayLike<number>, detail: number, solid: boolean): boolean;
  /**
   * What one view draws. Slot 0 is the picture, the slots after it are its shadow maps. The matrix has OpenGL clip
   * conventions. The view belongs to the slot and is filled anew by the next call for it.
   */
  collect(slot: number, viewProjection: ArrayLike<number>): MassView3D;
  /** The view a slot was filled with last. */
  view(slot: number): MassView3D;
  /** Name the instances whose sphere a ray in the space of the node meets, and the matrix that places each in it. */
  cast(
    origin: ArrayLike<number>,
    direction: ArrayLike<number>,
    visit: (index: number, place: ArrayLike<number>) => void
  ): void;
  /** The size of the largest instance placed so far. */
  readonly largest: number;
  /** Rows changed since `version`, written to `out`; -1 when all of them must be uploaded. */
  edits(version: number, out: Uint32Array): number;
}
export let massSource3D: (mesh: MassInstances3D) => MassSource3D;
/** One level of detail as a renderer draws it. */
export interface MassPart3D {
  readonly geometry: Geometry3D;
  readonly material: Material3D | Material3D[];
  readonly impostor: boolean;
  /** False for a level that ends where the one before it does: shadow maps alone show it. */
  readonly pictured: boolean;
}
/** Name every draw of a view: each level with instances in it, once whole and once fading, for each of its materials. */
export function eachMassDraw3D(
  mesh: MassInstances3D,
  view: MassView3D,
  visit: (geometry: Geometry3D, material: Material3D, start: number, count: number, part: number) => void
): void {
  const { parts } = massSource3D(mesh),
    { starts } = view;
  for (let part = 0; part < parts.length * 2; part++) {
    if (starts[part] === starts[part + 1]) continue;
    const { geometry, material } = parts[part >> 1]!,
      { groups } = geometry;
    if (geometry.isDisposed || geometry.drawCount === 0) continue;
    if (!Array.isArray(material) || groups.length === 0)
      visit(geometry, Array.isArray(material) ? material[0]! : material, 0, geometry.drawCount, part);
    else
      for (let i = 0; i < groups.length; i++) {
        const { materialIndex, start, count } = groups[i]!;
        visit(geometry, material[materialIndex] ?? material[0]!, start, count, part);
      }
  }
}
/** The most draws one view of a mass takes. */
export function mostMassDraws3D(mesh: MassInstances3D): number {
  let most = 0;
  for (const { geometry, material } of massSource3D(mesh).parts)
    most += 2 * (Array.isArray(material) ? Math.max(geometry.groups.length, 1) : 1);
  return most;
}

/** Very many still copies of one model, drawn by distance: near ones in full, far ones coarser, then as pictures. */
export class MassInstances3D extends Mesh3D {
  readonly levels: readonly MassLevel3D[];
  readonly capacity: number;
  readonly blockSize: number;
  #fade = 0;
  readonly #reach = new Float32Array(4);
  #distanceScale = 1;
  #shadowDistance = Infinity;
  #shadowLevelBias = 0;
  #shadowDistances: readonly number[] | undefined;
  /** How many levels have a model rather than pictures. */
  readonly #solid: number;
  readonly #pictureBands = createMassBands3D();
  readonly #shadowBands = createMassBands3D();
  #bandsDetail = 0;
  #bandsSolid = false;
  #data: MassBlocks3D;
  readonly #rowOf: Uint32Array;
  // 0: never placed, 1: placed, 2: placed and hidden.
  readonly #state: Uint8Array;
  #unsorted = true;
  #largest = 0;
  #revision = 1;
  #rowsVersion = 1;
  #bulk = 1;
  readonly #edits = new Uint32Array(EDIT_LIMIT);
  readonly #picked = new MassPicked3D();
  readonly #views: MassView3D[] = [new MassView3D()];
  readonly #eye = new Float64Array(3);
  readonly #inverse = mat4Identity(new Float32Array(16)) as Float32Array;
  #inverseWorld = -1;
  readonly #localSphere = new Float32Array(4);
  readonly #massSphere = new Float32Array(4);
  #sphereRevision = -1;
  readonly #stats = { blocks: 0, visible: 0, ranges: 0, shadowVisible: 0, shadowRanges: 0, rowsWritten: 0 };
  readonly #source: MassSource3D;

  static {
    massSource3D = mesh => mesh.#source;
  }

  constructor(options: MassInstancesOptions3D) {
    if (!options || typeof options !== 'object') throw invalid('mass instances options');
    const { levels } = options;
    if (!Array.isArray(levels) || levels.length === 0) throw invalid('levels: give at least one');
    if (levels.length > MASS_MAX_LEVELS_3D)
      throw new World3DError('WORLD3D_BUDGET', `levels: at most ${MASS_MAX_LEVELS_3D}`);
    const first = levels[0]!;
    super(first.geometry ?? first.impostor?.geometry, first.material);
    this.name = options.name ?? '';
    let before = 0;
    levels.forEach((level, index) => {
      const what = `levels[${index}]`;
      if (!level || typeof level !== 'object') throw invalid(what);
      if (level.impostor ? level.geometry || level.material : !(level.geometry instanceof Geometry3D))
        throw invalid(`${what}: give a geometry and a material, or an impostor`);
      if (level.impostor && index < levels.length - 1) throw invalid(`${what}.impostor: only the last level has one`);
      if (!level.impostor) {
        const materials: readonly (Material3D | undefined)[] = Array.isArray(level.material)
          ? level.material
          : [level.material];
        if (
          materials.length === 0 ||
          materials.length > MESH3D_LIMITS.maxMaterials ||
          !materials.every(material => material instanceof Material3D)
        )
          throw invalid(`${what}.material`);
        if (materials.some(material => material!.isTransparent))
          throw invalid(`${what}.material: a blended material cannot fade between levels, use alphaMode 'mask'`);
        if (level.geometry!.morphTargets.length > 0) throw invalid(`${what}.geometry: morph targets`);
      }
      const end = level.distance ?? (index === levels.length - 1 ? Infinity : Number.NaN);
      if (typeof end !== 'number' || !(index > 0 ? end >= before : end > 0))
        throw invalid(`${what}.distance: above 0, and no level may end before the one before it`);
      before = end;
    });
    this.levels = Object.freeze(levels.map(level => Object.freeze({ ...level })));
    this.capacity = requireCount3D(options.capacity, 'capacity', MESH3D_LIMITS.maxInstances);
    this.blockSize = requirePositive3D(options.blockSize ?? 64, 'blockSize');
    this.fade = options.fade ?? 0.1;
    this.#solid = levels[levels.length - 1]!.impostor ? levels.length - 1 : levels.length;
    this.shadowDistance = options.shadowDistance ?? Infinity;
    this.shadowLevelBias = options.shadowLevelBias ?? 0;
    this.shadowDistances = options.shadowDistances;
    for (const level of this.levels) {
      const sphere = level.impostor ? level.impostor.sphere : level.geometry!.boundingSphere;
      // One sphere holds the model at every level; levels are nearly the same size, so little is lost.
      if (this.#reach[3] === 0) this.#reach.set(sphere);
      else {
        const [x, y, z, radius] = this.#reach as unknown as [number, number, number, number];
        this.#reach[3] = Math.max(
          radius,
          Math.hypot(sphere[0]! - x, sphere[1]! - y, sphere[2]! - z) + Math.max(sphere[3]!, 0)
        );
      }
    }
    const rowOf = (this.#rowOf = new Uint32Array(this.capacity));
    for (let i = 0; i < rowOf.length; i++) rowOf[i] = i;
    this.#state = new Uint8Array(this.capacity);
    const none = new Float32Array(0);
    this.#data = {
      rows: new Uint32Array(this.capacity * MASS_ROW_WORDS_3D),
      spheres: new Float32Array(this.capacity * 4).fill(-1),
      placed: 0,
      blocks: 0,
      starts: new Uint32Array(1),
      centers: none,
      bounds: none
    };
    const self = this;
    this.#source = {
      parts: this.levels.map(({ geometry, material, impostor, distance }, index) => ({
        geometry: impostor?.geometry ?? geometry!,
        material: impostor?.material ?? material!,
        impostor: impostor !== undefined,
        pictured: index === 0 || distance !== this.levels[index - 1]!.distance
      })),
      picked: this.#picked,
      get rows() {
        return self.#data.rows;
      },
      get rowsVersion() {
        return self.#rowsVersion;
      },
      begin: (camera, detail, solid) => self.#begin(camera, detail, solid),
      collect: (slot, matrix) => self.#collect(slot, matrix),
      view: slot => self.#views[slot]!,
      cast: (origin, direction, visit) => self.#cast(origin, direction, visit),
      get largest() {
        return self.#largest;
      },
      edits: (version, out) => self.#editsSince(version, out)
    };
  }

  /** Share of each level's distance over which it dithers into the next, 0 to 0.5; 0 switches at once. */
  get fade(): number {
    return this.#fade;
  }
  set fade(value: number) {
    if (typeof value !== 'number' || !(value >= 0 && value <= 0.5)) throw invalid('fade: a share from 0 to 0.5');
    this.#fade = value;
    this.#bandsDetail = 0;
  }
  /** Multiplies the distance of every level: 2 keeps each level twice as far, 0.5 half as far. */
  get distanceScale(): number {
    return this.#distanceScale;
  }
  set distanceScale(value: number) {
    this.#distanceScale = requirePositive3D(value, 'distanceScale');
    this.#bandsDetail = 0;
  }
  /** Beyond this distance from the camera an instance casts no shadow; its shadow dithers out before. */
  get shadowDistance(): number {
    return this.#shadowDistance;
  }
  set shadowDistance(value: number) {
    if (typeof value !== 'number' || !(value >= 0)) throw invalid('shadowDistance: 0 or more');
    this.#shadowDistance = value;
    this.#bandsDetail = 0;
  }
  /** Shadow maps draw this many levels coarser than they otherwise would, down to the coarsest model. */
  get shadowLevelBias(): number {
    return this.#shadowLevelBias;
  }
  set shadowLevelBias(value: number) {
    this.#shadowLevelBias = requireCount3D(value, 'shadowLevelBias', MASS_MAX_LEVELS_3D);
    this.#bandsDetail = 0;
  }
  /**
   * How far each level reaches in the shadow maps, where that is not how far it reaches in the picture: a number for
   * every level with a model but the last, which takes over from there. `[25, 25]` casts from the first of three levels
   * within 25 units and from the third beyond. They are multiplied by `distanceScale` too. Assign another array to
   * change them, undefined to go by the picture again. An impostor never casts: the coarsest model does in its place.
   */
  get shadowDistances(): readonly number[] | undefined {
    return this.#shadowDistances;
  }
  set shadowDistances(value: readonly number[] | undefined) {
    if (value !== undefined) {
      const count = Math.max(this.#solid - 1, 0);
      if (!Array.isArray(value) || value.length !== count)
        throw invalid(`shadowDistances: ${count} numbers, one for each level with a geometry but the last`);
      value.forEach((distance, index) => {
        if (typeof distance !== 'number' || !(distance >= (index > 0 ? value[index - 1]! : 0)))
          throw invalid(`shadowDistances[${index}]: not below 0 or the one before`);
      });
    }
    this.#shadowDistances = value && Object.freeze([...value]);
    this.#bandsDetail = 0;
  }

  /**
   * Place one instance, in the space of this node. `rotation` is a quaternion; `scale` one number above 0; `tint` three
   * linear shares from 0 to 1 that the colour of the materials is multiplied by. Placing one that is already there
   * moves it at once; placing new ones after the first frame sorts all of them again.
   */
  setInstance(
    index: number,
    position: ArrayLike<number>,
    rotation: ArrayLike<number> = IDENTITY,
    scale = 1,
    tint: ArrayLike<number> = WHITE
  ): void {
    this.#requireIndex(index);
    const x = position[0]!,
      y = position[1]!,
      z = position[2]!;
    let qx = rotation[0]!,
      qy = rotation[1]!,
      qz = rotation[2]!,
      qw = rotation[3]!;
    const length = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
    if (!(Math.abs(x) <= FARTHEST && Math.abs(y) <= FARTHEST && Math.abs(z) <= FARTHEST))
      throw invalid('instance position: three numbers, none beyond 1e12');
    if (!(length > 0 && length < Infinity)) throw invalid('instance rotation: a quaternion of four numbers');
    if (typeof scale !== 'number' || !(Math.fround(scale) > 0 && scale <= FARTHEST))
      throw invalid('instance scale: one number above 0 and at most 1e12; use setVisible to hide');
    if (tint !== WHITE && !Number.isFinite(tint[0]! + tint[1]! + tint[2]!))
      throw invalid('instance tint: three numbers from 0 to 1');
    qx /= length;
    qy /= length;
    qz /= length;
    qw /= length;
    const row = this.#rowOf[index]!,
      data = this.#data,
      hidden = this.#state[index] === 2;
    if (scale > this.#largest) this.#largest = scale;
    const color = tint === WHITE ? 0xffffffff : packMassTint3D(tint[0]!, tint[1]!, tint[2]!);
    // A golden-ratio sequence: neighbours in the caller's order get numbers far apart.
    packMassRow3D(data.rows, row, x, y, z, hidden ? 0 : scale, qx, qy, qz, qw, color, (index * 0.6180339887498949) % 1);
    // The centre of the model, turned and scaled with the instance.
    const reach = this.#reach,
      cx = reach[0]! * scale,
      cy = reach[1]! * scale,
      cz = reach[2]! * scale,
      tx = 2 * (qy * cz - qz * cy),
      ty = 2 * (qz * cx - qx * cz),
      tz = 2 * (qx * cy - qy * cx),
      s = row * 4,
      radius = Math.max(reach[3]!, 0) * scale;
    data.spheres[s] = x + cx + qw * tx + qy * tz - qz * ty;
    data.spheres[s + 1] = y + cy + qw * ty + qz * tx - qx * tz;
    data.spheres[s + 2] = z + cz + qw * tz + qx * ty - qy * tx;
    data.spheres[s + 3] = hidden ? -1 - radius : radius;
    if (this.#state[index] === 0) {
      this.#state[index] = 1;
      this.#unsorted = true;
    } else if (!this.#unsorted) this.#rowChanged(row);
    this.#revision++;
  }

  /** Hide one placed instance, or show it again. Its place is kept. */
  setVisible(index: number, visible: boolean): void {
    this.#requireIndex(index);
    const state = this.#state[index]!;
    if (state === 0) throw invalid('instance index: place it with setInstance first');
    if ((state === 1) === visible) return;
    this.#state[index] = visible ? 1 : 2;
    const row = this.#rowOf[index]!,
      data = this.#data,
      radius = data.spheres[row * 4 + 3]!;
    data.spheres[row * 4 + 3] = -1 - radius;
    // A scale of 0 hides it where its whole block is drawn without looking at each instance.
    const words = new Float32Array(data.rows.buffer, row * MASS_ROW_WORDS_3D * 4, 4);
    const own = Math.max(this.#reach[3]!, 0);
    words[3] = visible ? (own > 0 ? (-1 - radius) / own : 1) : 0;
    if (!this.#unsorted) this.#rowChanged(row);
    this.#revision++;
  }

  /**
   * Sort the instances into blocks now instead of before the next frame: worth doing while a level loads, and after
   * moving many of them far. 200,000 take some tens of milliseconds.
   */
  build(): void {
    this.#data = buildMassBlocks3D(this.#data.rows, this.#data.spheres, this.#rowOf, this.#state, this.blockSize);
    this.#unsorted = false;
    this.#bulk = ++this.#rowsVersion;
    this.#revision++;
    this.#stats.blocks = this.#data.blocks;
  }

  /** What the last frame drew that had this node in it. The object is kept and filled anew. */
  get stats(): MassInstancesStats3D {
    const stats = this.#stats,
      views = this.#views;
    stats.visible = stats.ranges = stats.shadowVisible = stats.shadowRanges = 0;
    for (let i = 0; i < views.length; i++) {
      const { frame, instances, rangeCount } = views[i]!;
      // The picture or a shadow map that all of the mass lies outside of was not collected.
      if (frame !== this.#picked.frame) continue;
      if (i === 0) {
        stats.visible = instances;
        stats.ranges = rangeCount;
      } else {
        stats.shadowVisible += instances;
        stats.shadowRanges += rangeCount;
      }
    }
    stats.rowsWritten = this.#picked.used;
    return stats;
  }

  override get worldBoundingSphere(): Float32Array {
    if (this.#unsorted) this.build();
    if (this.#sphereRevision !== this.#revision) {
      const { bounds, blocks } = this.#data,
        box = new Float32Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
      for (let i = 0; i < blocks * 6; i++) {
        const axis = i % 6;
        box[axis] = axis < 3 ? Math.min(box[axis]!, bounds[i]!) : Math.max(box[axis]!, bounds[i]!);
      }
      sphereFromBox(this.#localSphere, box);
      this.#sphereRevision = this.#revision;
    }
    return sphereTransform(this.#massSphere, this.#localSphere, this.matrixWorld) as Float32Array;
  }

  override clone(): this {
    const copy = new MassInstances3D({
      levels: this.levels,
      capacity: this.capacity,
      blockSize: this.blockSize,
      fade: this.#fade,
      shadowDistance: this.#shadowDistance,
      shadowLevelBias: this.#shadowLevelBias,
      ...(this.#shadowDistances ? { shadowDistances: this.#shadowDistances } : {})
    });
    copy.copyFrom(this);
    copy.distanceScale = this.#distanceScale;
    copy.#largest = this.#largest;
    copy.#rowOf.set(this.#rowOf);
    copy.#state.set(this.#state);
    copy.#data.rows.set(this.#data.rows);
    copy.#data.spheres.set(this.#data.spheres);
    return copy as this;
  }

  #requireIndex(index: number): void {
    if (!Number.isSafeInteger(index) || index < 0 || index >= this.capacity)
      throw invalid(`instance index: from 0 to ${this.capacity - 1}`);
  }
  #rowChanged(row: number): void {
    growMassBlock3D(this.#data, massBlockOf3D(this.#data, row), row);
    this.#edits[++this.#rowsVersion % EDIT_LIMIT] = row;
  }
  #editsSince(version: number, out: Uint32Array): number {
    const count = this.#rowsVersion - version;
    if (version < this.#bulk || count > EDIT_LIMIT || count > out.length) return -1;
    for (let i = 0; i < count; i++) out[i] = this.#edits[(version + 1 + i) % EDIT_LIMIT]!;
    return count;
  }
  #cast(
    origin: ArrayLike<number>,
    direction: ArrayLike<number>,
    visit: (index: number, place: ArrayLike<number>) => void
  ): void {
    if (this.#source.parts[0]!.impostor) return;
    if (this.#unsorted) this.build();
    castMassRows3D(this.#data, origin, direction, (row, place) => visit(this.#rowOf.indexOf(row), place));
  }
  /** Lay out how far each level reaches, in the picture and in the shadow maps. */
  #layBands(detail: number, solid: boolean): void {
    this.#bandsDetail = detail;
    this.#bandsSolid = solid;
    const { levels } = this,
      picture = this.#pictureBands,
      shadow = this.#shadowBands,
      scale = this.#distanceScale / detail,
      last = levels.length - 1,
      coarsest = this.#solid - 1;
    // The coarsest model the picture has a ring for.
    let pictured = coarsest;
    while (pictured > 0 && !this.#source.parts[pictured]!.pictured) pictured--;
    // Where the last level ends the mass itself does, whatever the tier.
    const end = (levels[last]!.distance ?? Infinity) * this.#distanceScale,
      own = this.#shadowDistances;
    picture.count = shadow.count = 0;
    // An impostor costs a few triangles, less than finding out which of them the edge of the view leaves out.
    picture.loose = coarsest < last && !solid ? last : MASS_MAX_LEVELS_3D;
    for (let i = 0; i <= last; i++) {
      const level = solid ? Math.min(i, pictured) : i;
      if (level >= 0) addMassBand3D(picture, level, i === last ? end : levels[i]!.distance! * scale, this.#fade);
    }
    for (let i = 0; i <= (own ? coarsest : last); i++) {
      const level = Math.min(i + this.#shadowLevelBias, coarsest),
        reach = own ? (i < own.length ? own[i]! * scale : end) : i === last ? end : levels[i]!.distance! * scale;
      if (level >= 0) addMassBand3D(shadow, level, Math.min(reach, end, this.#shadowDistance), this.#fade);
    }
    this.#revision++;
  }
  #begin(camera: ArrayLike<number>, detail: number, solid: boolean): boolean {
    if (this.#unsorted) this.build();
    if (this.#bandsDetail !== detail || this.#bandsSolid !== solid) this.#layBands(detail, solid);
    this.#picked.begin();
    if (this.#inverseWorld !== this.worldVersion) {
      if (!mat4Invert(this.#inverse, this.matrixWorld)) return false;
      this.#inverseWorld = this.worldVersion;
    }
    const m = this.#inverse,
      x = camera[12]!,
      y = camera[13]!,
      z = camera[14]!;
    this.#eye[0] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
    this.#eye[1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
    this.#eye[2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
    return true;
  }
  #collect(slot: number, viewProjection: ArrayLike<number>): MassView3D {
    while (this.#views.length <= slot) this.#views.push(new MassView3D());
    const view = this.#views[slot]!;
    massPlanes3D(scratchPlanes, viewProjection, this.matrixWorld);
    collectMassView3D(
      this.#data,
      slot > 0 ? this.#shadowBands : this.#pictureBands,
      this.#revision,
      scratchPlanes,
      this.#eye,
      view,
      this.#picked
    );
    return view;
  }
}

/**
 * Makes a mass of still instances, such as a forest: place each with `setInstance`, and only what the camera sees is
 * drawn, near ones in full and far ones coarser.
 */
export function createMassInstances3D(options: MassInstancesOptions3D): MassInstances3D {
  return new MassInstances3D(options);
}
