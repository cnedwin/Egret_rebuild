// SPDX-License-Identifier: Apache-2.0
// Adds one movement on top of another: breathing over a run, a flinch over a swing, an aim offset over a walk. A clip
// is first turned into its difference from a reference pose. The difference is an ordinary clip, so it plays, loops
// and fades like one; what it holds is laid onto whatever pose the joint has, in the joint's own axes.
import {
  AnimationAction3D,
  AnimationClip3D,
  ANIMATION3D_LIMITS,
  sampleAnimationTrack3D,
  type AnimationPath3D,
  type AnimationTrackInput3D
} from './Animation3D.js';
import { requireCount3D, requireFinite3D } from './core3D.js';
import { quatMultiply } from './math3D.js';
import { Mesh3D } from './Mesh3D.js';
import { Object3D } from './Object3D.js';
import type { PoseStep3D } from './PoseStack3D.js';
import { invalidPose3D, quatConjugate, normalizeTurn3D } from './poseMath3D.js';

const additive = new WeakSet<AnimationClip3D>();

/** The pose a clip's difference is taken from. */
export interface AdditiveClipOptions3D {
  /** The clip that holds the reference pose, such as an aim straight ahead. Defaults to the clip itself. */
  readonly reference?: AnimationClip3D;
  /** The time of the reference pose, in seconds. Defaults to 0: the first frame. */
  readonly time?: number;
  readonly name?: string;
}

/**
 * The difference of a clip from a reference pose, for `AdditiveLayer3D`. Joints that never leave the reference are
 * left out. Share the result between the characters of one rig: making it reads every key.
 */
export function createAdditiveClip3D(clip: AnimationClip3D, options: AdditiveClipOptions3D = {}): AnimationClip3D {
  if (!(clip instanceof AnimationClip3D)) invalidPose3D('additive clip');
  if (additive.has(clip)) invalidPose3D('the clip already holds a difference');
  const reference = options.reference ?? clip,
    time = requireFinite3D(options.time ?? 0, 'additive reference time');
  if (!(reference instanceof AnimationClip3D) || additive.has(reference)) invalidPose3D('additive reference clip');
  const tracks: AnimationTrackInput3D[] = [],
    inverse = new Float64Array(4),
    turn = new Float64Array(4);
  for (const track of clip.tracks) {
    const base = reference.tracks.find(other => other.targetName === track.targetName && other.path === track.path);
    if (!base || base.size !== track.size)
      invalidPose3D('the additive reference has no ' + track.path + ' track for ' + track.targetName);
    const { size, path } = track,
      from = new Float32Array(size),
      values = Float32Array.from(track.values);
    sampleAnimationTrack3D(base, time, from, { index: 0 });
    // Tangents turn and scale with their keys but have no reference to be taken from.
    const stride = track.interpolation === 'cubic' ? 3 : 1;
    let still = true;
    quatConjugate(inverse, from);
    if (path === 'quaternion') normalizeTurn3D(inverse, inverse);
    for (let at = 0; at < values.length; at += size) {
      const tangent = stride === 3 && (at / size) % 3 !== 1;
      if (path === 'quaternion') {
        for (let i = 0; i < 4; i++) turn[i] = values[at + i]!;
        quatMultiply(turn, inverse, turn);
        for (let i = 0; i < 4; i++) values[at + i] = turn[i]!;
        const away = Math.hypot(turn[0]!, turn[1]!, turn[2]!);
        if (away > 1e-6) still = false;
      } else
        for (let i = 0; i < size; i++) {
          if (path === 'scale') {
            if (Math.abs(from[i]!) < 1e-8) invalidPose3D('the additive reference scales ' + track.targetName + ' to 0');
            values[at + i]! /= from[i]!;
          } else if (!tangent) values[at + i]! -= from[i]!;
          if (Math.abs(values[at + i]! - (path === 'scale' && !tangent ? 1 : 0)) > 1e-6) still = false;
        }
    }
    if (!still)
      tracks.push({
        targetName: track.targetName,
        path,
        times: track.times,
        values,
        interpolation: track.interpolation
      });
  }
  const made = new AnimationClip3D(options.name ?? clip.name, tracks, clip.duration);
  additive.add(made);
  return made;
}

/** What the last update changed, in order. The array keeps its length: emptying it would free it every frame. */
interface Touched {
  readonly items: Laid[];
  count: number;
}
/** One property of one joint: lays differences onto it and remembers what was there. */
class Laid {
  touched = false;
  readonly #before: Float32Array;
  constructor(
    readonly target: Object3D,
    readonly path: AnimationPath3D,
    readonly size: number,
    readonly list: Touched
  ) {
    this.#before = new Float32Array(size);
  }
  /** A masked additive clip adds to the same property as an unmasked one. */
  overlay(): this {
    return this;
  }
  #storage(): Float32Array {
    const target = this.target;
    if (this.path === 'position') return target.position;
    if (this.path === 'quaternion') return target.quaternion;
    if (this.path === 'scale') return target.scale;
    return (target as Mesh3D).morphWeights;
  }
  add(difference: Float32Array, clock: Float64Array): void {
    const weight = clock[1]!,
      storage = this.#storage(),
      size = Math.min(this.size, storage.length);
    if (!this.touched) {
      this.touched = true;
      this.list.items[this.list.count++] = this;
      for (let i = 0; i < size; i++) this.#before[i] = storage[i]!;
    }
    if (this.path === 'quaternion') {
      // Written out: this runs for every joint of every playing clip.
      const sign = difference[3]! < 0 ? -1 : 1,
        dx = difference[0]! * sign,
        dy = difference[1]! * sign,
        dz = difference[2]! * sign,
        sine = Math.sqrt(dx * dx + dy * dy + dz * dz);
      let k = weight,
        dw = 1;
      if (sine > 1e-6) {
        const half = Math.atan2(sine, difference[3]! * sign) * weight;
        k = Math.sin(half) / sine;
        dw = Math.cos(half);
      }
      const bx = dx * k,
        by = dy * k,
        bz = dz * k,
        ax = storage[0]!,
        ay = storage[1]!,
        az = storage[2]!,
        aw = storage[3]!,
        x = ax * dw + aw * bx + ay * bz - az * by,
        y = ay * dw + aw * by + az * bx - ax * bz,
        z = az * dw + aw * bz + ax * by - ay * bx,
        w = aw * dw - ax * bx - ay * by - az * bz,
        inverse = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
      storage[0] = x * inverse;
      storage[1] = y * inverse;
      storage[2] = z * inverse;
      storage[3] = w * inverse;
    } else if (this.path === 'scale') for (let i = 0; i < size; i++) storage[i]! *= 1 + (difference[i]! - 1) * weight;
    else for (let i = 0; i < size; i++) storage[i]! += difference[i]! * weight;
    if (this.path !== 'weights') this.target.markTransformDirty();
  }
  restore(): void {
    const storage = this.#storage(),
      size = Math.min(this.size, storage.length);
    this.touched = false;
    for (let i = 0; i < size; i++) storage[i] = this.#before[i]!;
    if (this.path !== 'weights') this.target.markTransformDirty();
  }
}

/** Plays differences on top of the pose a mixer has written. Update it after the mixer, before anything that aims. */
export class AdditiveLayer3D implements PoseStep3D {
  readonly root: Object3D;
  readonly #laid = new Map<string, Laid>();
  readonly #touched: Touched = { items: [], count: 0 };
  readonly #actions = new Map<AnimationClip3D, AnimationAction3D>();
  #sample = new Float32Array(16);

  constructor(root: Object3D) {
    if (!(root instanceof Object3D)) invalidPose3D('additive layer root');
    this.root = root;
  }
  /**
   * The action of a clip made by `createAdditiveClip3D`: play it, weigh it, fade it and loop it as a mixer's. A mask
   * names joints; the clip then moves only them and what hangs below them. Without one it moves everything it keys.
   */
  clipAction(clip: AnimationClip3D, mask?: readonly string[]): AnimationAction3D {
    if (!additive.has(clip)) invalidPose3D('an additive layer plays clips made by createAdditiveClip3D');
    let action = this.#actions.get(clip);
    if (!action) {
      requireCount3D(this.#actions.size + 1, 'additive actions', ANIMATION3D_LIMITS.maxActions);
      const names = new Map<string, Object3D>(),
        bound: unknown[] = [];
      this.root.traverse(node => {
        if (node.name && !names.has(node.name)) names.set(node.name, node);
      });
      for (const track of clip.tracks) {
        const target = names.get(track.targetName);
        if (!target) continue;
        if (track.path === 'weights') {
          if (!(target instanceof Mesh3D)) continue;
          target.syncMorphWeights();
          if (target.morphWeights.length < track.size) continue;
        }
        const key = target.id + ':' + track.path + ':' + track.size;
        let mix = this.#laid.get(key);
        if (!mix) this.#laid.set(key, (mix = new Laid(target, track.path, track.size, this.#touched)));
        if (track.size > this.#sample.length) this.#sample = new Float32Array(track.size);
        bound.push({ track, mix, hint: { index: 0 } });
      }
      action = new AnimationAction3D(clip, bound);
      this.#actions.set(clip, action);
    }
    if (mask) {
      for (const name of mask)
        if (typeof name !== 'string' || !this.root.getObjectByName(name))
          invalidPose3D('additive mask: no node named ' + name);
      action.setOverlay(mask);
    }
    return action;
  }
  /** Advance every playing action and lay it onto the pose. */
  update(deltaSeconds: number): void {
    const delta = requireFinite3D(deltaSeconds, 'deltaSeconds');
    // The pose now is the one to put back, even when the last one was not: a mixer has written over it since.
    this.#forget();
    for (const action of this.#actions.values()) action.advance(delta, this.#sample);
  }
  #forget(): void {
    const touched = this.#touched;
    for (let i = 0; i < touched.count; i++) touched.items[i]!.touched = false;
    touched.count = 0;
  }
  restore(): void {
    const touched = this.#touched;
    for (let i = touched.count - 1; i >= 0; i--) touched.items[i]!.restore();
    touched.count = 0;
  }
}
/** A layer that adds differences to the pose of the rig under `root`. */
export function createAdditiveLayer3D(root: Object3D): AdditiveLayer3D {
  return new AdditiveLayer3D(root);
}
