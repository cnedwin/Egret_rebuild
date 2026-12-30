// SPDX-License-Identifier: Apache-2.0
// Bind a set of planned points to borrowed models. All culling, blending,
// shadow selection and picking remain the work of MassInstances3D.
import { requireCount3D, requireFinite3D, requirePositive3D, World3DError } from './core3D.js';
import { Geometry3D } from './Geometry3D.js';
import { GROVE3D_LIMITS, type GrovePoint3D } from './GrovePlan3D.js';
import { Impostor3D } from './Impostor3D.js';
import { MASS_MAX_LEVELS_3D } from './massCull3D.js';
import { createMassInstances3D } from './MassInstances3D.js';
import type { MassInstances3D, MassLevel3D } from './MassInstances3D.js';
import { Object3D, WORLD3D_LIMITS } from './Object3D.js';

/** One reusable model. All of its materials, geometry and pictures stay with their owner. */
export interface GroveModel3D {
  /**
   * Mesh levels, nearest first, with increasing end distances. Only the last can omit its
   * distance, and only without an impostor. Up to eight levels including shadow and impostor.
   */
  readonly levels: readonly MassLevel3D[];
  /** Optional mesh for shadow maps alone. Its distance is derived from the last mesh level. */
  readonly shadow?: MassLevel3D;
  /** Pictures to draw beyond the last mesh level. Never casts a shadow. */
  readonly impostor?: Impostor3D;
}

/** Points, borrowed models and display choices for one group of plants. */
export interface GroveInstancesOptions3D {
  /** One batch of up to 262,144 points with distinct stable IDs. */
  readonly points: readonly GrovePoint3D[];
  readonly models: ReadonlyMap<string, GroveModel3D>;
  /** One mass per selected key, up to the child limit of Object3D. Defaults to the point's kind. */
  readonly modelKey?: (point: GrovePoint3D) => string;
  /** Hide a point initially without changing instance indices. */
  readonly visible?: (point: GrovePoint3D) => boolean;
  /** Linear RGB multipliers in [0, 1]. Defaults to the point's tint in thousandths on all channels. */
  readonly tint?: (point: GrovePoint3D) => ArrayLike<number>;
  /** Added to the height in metres, after converting the point from centimetres. */
  readonly offsetY?: number;
  /**
   * When a shadow mesh is supplied, cast from the nearest mesh up to this distance, then from
   * the shadow mesh. Zero always uses the shadow mesh. Omit to use the mass's usual shadow LOD.
   */
  readonly shadowFrom?: number;
  /** Maximum casting distance, in the units of the mass. Zero disables shadows. */
  readonly shadowDistance?: number;
  /** As in MassInstances3D, from zero (switch at once) to 0.5. */
  readonly fade?: number;
  readonly blockSize?: number;
  readonly name?: string;
}

/** A detachable group of plant instances with stable IDs for picking and visibility. */
export interface GroveInstances3D {
  /** Add once to publish the whole group. Remove it from its parent to retire it without disposing shared models. */
  readonly root: Object3D;
  /** One per used model key in order of first use. Instance slots follow input order within each key. */
  readonly masses: readonly MassInstances3D[];
  /** Includes hidden points. */
  readonly count: number;
  /** Pass the object and instanceId of a ray hit. A hit from another group has no ID here. */
  idAt(object: Object3D, instanceId: number | undefined): string | undefined;
  /** False for an ID outside this group. The caller keeps any edits across reloads. */
  setVisible(id: string, visible: boolean): boolean;
}

const invalid = (detail: string) => new World3DError('WORLD3D_INPUT_INVALID', 'grove ' + detail);

function meshLevel(level: MassLevel3D): void {
  if (!(level?.geometry instanceof Geometry3D) || !level.material || level.impostor !== undefined)
    throw invalid('level: expected geometry and material');
  const materials = Array.isArray(level.material) ? level.material : [level.material];
  if (level.geometry.isDisposed || materials.some(material => material?.isDisposed))
    throw new World3DError('WORLD3D_DISPOSED', 'grove model');
}

function makeMass(key: string, count: number, options: GroveInstancesOptions3D): MassInstances3D {
  const model = options.models.get(key);
  if (!model || !Array.isArray(model.levels) || !model.levels.length) throw invalid('missing model for ' + key);
  const { shadowFrom, shadowDistance, fade, blockSize } = options;
  const { shadow, impostor } = model;
  requireCount3D(model.levels.length, 'grove levels', MASS_MAX_LEVELS_3D);
  const levels: MassLevel3D[] = [];
  let end = 0;
  for (const level of model.levels) {
    meshLevel(level);
    const next = level.distance === undefined ? Infinity : level.distance;
    if (typeof next !== 'number' || !(next > end)) throw invalid('expected increasing level distances');
    end = next;
    levels.push(level);
  }
  if (impostor !== undefined) {
    if (!(impostor instanceof Impostor3D) || !Number.isFinite(end)) throw invalid('impostor or last mesh distance');
    if (impostor.isDisposed || impostor.geometry.isDisposed || impostor.material.isDisposed)
      throw new World3DError('WORLD3D_DISPOSED', 'grove impostor');
  }
  let shadowDistances: number[] | undefined;
  // The first mesh casts until the requested switch even when the casting range ends sooner.
  if (shadow && shadowFrom !== undefined && shadowDistance !== 0) {
    meshLevel(shadow);
    shadowDistances = new Array<number>(levels.length).fill(shadowFrom);
    // Equal ends leave no camera band for this mesh, even when the last mesh is unbounded.
    if (end === Infinity) levels[levels.length - 1] = { ...levels[levels.length - 1]!, distance: end };
    levels.push({ geometry: shadow.geometry!, material: shadow.material!, distance: end });
  }
  if (impostor) levels.push({ impostor });
  return createMassInstances3D({
    name: key,
    capacity: count,
    levels,
    ...(shadowDistances && { shadowDistances }),
    ...(shadowDistance !== undefined && { shadowDistance }),
    ...(fade !== undefined && { fade }),
    ...(blockSize !== undefined && { blockSize })
  });
}

function checkPoint(point: GrovePoint3D): void {
  if (typeof point?.id !== 'string' || !point.id.length) throw invalid('point ID');
  const cm = GROVE3D_LIMITS.maxCoordinateCm;
  if (
    !Number.isSafeInteger(point.x) ||
    Math.abs(point.x) > cm ||
    !Number.isSafeInteger(point.y) ||
    Math.abs(point.y) > cm ||
    !Number.isSafeInteger(point.z) ||
    Math.abs(point.z) > cm
  )
    throw invalid('position in centimetres');
  if (
    !Number.isSafeInteger(point.heading) ||
    point.heading < 0 ||
    point.heading >= 3600 ||
    !Number.isSafeInteger(point.scale) ||
    point.scale <= 0 ||
    !Number.isSafeInteger(point.tint) ||
    point.tint < 0 ||
    point.tint > 1000
  )
    throw invalid('heading, scale or tint');
}

/** Build a detached group synchronously. Only publish the root once all models have been resolved and built. */
export function createGroveInstances3D(options: GroveInstancesOptions3D): GroveInstances3D {
  if (!Array.isArray(options?.points) || typeof options.models?.get !== 'function') throw invalid('points or models');
  const count = requireCount3D(options.points.length, 'grove points', GROVE3D_LIMITS.maxCells);
  const offset = requireFinite3D(options.offsetY ?? 0, 'offsetY');
  for (const callback of [options.modelKey, options.visible, options.tint])
    if (callback !== undefined && typeof callback !== 'function') throw invalid('callback');
  if (options.name !== undefined && typeof options.name !== 'string') throw invalid('name');
  if (options.blockSize !== undefined) requirePositive3D(options.blockSize, 'blockSize');
  if (options.shadowFrom !== undefined && requireFinite3D(options.shadowFrom, 'shadowFrom') < 0)
    throw invalid('shadowFrom');
  if (
    options.shadowDistance !== undefined &&
    !(typeof options.shadowDistance === 'number' && options.shadowDistance >= 0)
  )
    throw invalid('shadowDistance');
  if (options.fade !== undefined && !(typeof options.fade === 'number' && options.fade >= 0 && options.fade <= 0.5))
    throw invalid('fade');

  const groups = new Map<string, GrovePoint3D[]>();
  for (let i = 0; i < count; i++) {
    const point = options.points[i]!;
    checkPoint(point);
    const key = options.modelKey ? options.modelKey(point) : point.kind;
    if (typeof key !== 'string' || !key.length) throw invalid('model key');
    let group = groups.get(key);
    if (!group) {
      requireCount3D(groups.size + 1, 'grove models', WORLD3D_LIMITS.maxChildren);
      group = [];
      groups.set(key, group);
    }
    group.push(point);
  }

  const root = new Object3D();
  root.name = options.name ?? '';
  const masses: MassInstances3D[] = [];
  const slots = new Map<string, { mass: MassInstances3D; index: number }>();
  const ids = new Map<Object3D, string[]>();
  const position = [0, 0, 0],
    rotation = [0, 0, 0, 1],
    grey = [1, 1, 1];
  for (const [key, points] of groups) {
    const mass = makeMass(key, points.length, options);
    const names: string[] = [];
    for (let index = 0; index < points.length; index++) {
      const point = points[index]!,
        id = point.id;
      if (slots.has(id)) throw invalid('duplicate point ID');
      position[0] = point.x * 0.01;
      position[1] = point.y * 0.01 + offset;
      position[2] = point.z * 0.01;
      const angle = (point.heading * Math.PI) / 3600;
      rotation[1] = Math.sin(angle);
      rotation[3] = Math.cos(angle);
      grey.fill(point.tint * 0.001);
      const tint = options.tint ? options.tint(point) : grey;
      if (!tint || tint.length !== 3) throw invalid('tint');
      for (let channel = 0; channel < 3; channel++) {
        const component = tint[channel]!;
        if (!(typeof component === 'number' && component >= 0 && component <= 1)) throw invalid('tint');
      }
      mass.setInstance(index, position, rotation, point.scale * 0.001, tint);
      if (options.visible) {
        const visible = options.visible(point);
        if (typeof visible !== 'boolean') throw invalid('visibility');
        if (!visible) mass.setVisible(index, false);
      }
      names.push(id);
      slots.set(id, { mass, index });
    }
    mass.build();
    root.addChild(mass);
    masses.push(mass);
    ids.set(mass, names);
  }
  return {
    root,
    masses: Object.freeze(masses),
    count,
    idAt(object, instanceId) {
      if (instanceId === undefined || !Number.isSafeInteger(instanceId) || instanceId < 0) return undefined;
      return ids.get(object)?.[instanceId];
    },
    setVisible(id, visible) {
      if (typeof visible !== 'boolean') throw invalid('visibility');
      const slot = slots.get(id);
      if (!slot) return false;
      slot.mass.setVisible(slot.index, visible);
      return true;
    }
  };
}
