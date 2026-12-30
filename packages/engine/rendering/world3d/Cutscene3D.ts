// SPDX-License-Identifier: Apache-2.0
// Plays a cutscene on a scene. Every picture is computed from the time alone and from what the camera, the actors and
// the objects were when the cutscene took them, never from the picture before it, so jumping to a moment gives exactly
// what playing up to it gives. Sounds, subtitles and events go out through callbacks; nothing here knows a browser.
import type { AnimationClip3D, AnimationTrack3D } from './Animation3D.js';
import { sampleAnimationTrack3D } from './Animation3D.js';
import type { Camera3D } from './Camera3D.js';
import { World3DError, requireFinite3D, requirePositive3D } from './core3D.js';
import { keyAt3D, sampleCurve3D, smooth3D, spanWeight3D, wander3D } from './cutsceneCurves3D.js';
import type { CompiledCurve3D } from './cutsceneCurves3D.js';
import { Cutscene3D, compiledCutscene3D, parseCutscene3D, rotationOf3D } from './CutsceneDocument3D.js';
import type {
  CompiledClip3D,
  CompiledCutscene3D,
  CompiledFace3D,
  CompiledFollow3D,
  CompiledObject3D,
  CompiledShot3D,
  CutsceneDocument3D,
  CutsceneEvent3D,
  CutsceneSound3D,
  CutsceneSubtitle3D
} from './CutsceneDocument3D.js';
import { FACE_SHAPES_3D, FacePlayer3D } from './Face3D.js';
import type { FaceLayer3D } from './Face3D.js';
import {
  mat4Decompose,
  mat4Invert,
  mat4LookAt,
  quatFromEuler,
  quatFromRotationMatrix,
  quatMultiply,
  quatNormalize,
  quatSlerp,
  vec3TransformMat4,
  vec3TransformQuat
} from './math3D.js';
import { Mesh3D } from './Mesh3D.js';
import { Object3D } from './Object3D.js';
import type { ParticleEmitter3D } from './Particles3D.js';

/** Someone the cutscene animates: the node its clips are bound under, and the clips by name. */
export interface CutsceneActor3D {
  readonly root: Object3D;
  readonly clips: readonly AnimationClip3D[];
}
/** The depth-of-field part of the renderer's post-processing settings, which a cutscene with a `focus` drives. */
export interface CutsceneLens3D {
  dof: boolean;
  dofFocus: number;
  dofRange: number;
  dofRadius: number;
}
/** An effect a cutscene turns on and off. */
export interface CutsceneEffect3D {
  /**
   * Show the effect as it is `seconds` after it began. Called for every picture while it is on; after a jump the time
   * may be later or earlier than the last one by any amount.
   */
  show(seconds: number): void;
  /** Take it off the screen. */
  hide(): void;
}
/** Plays the sounds of a cutscene. */
export interface CutsceneSoundPort3D {
  /**
   * Play the sound from `from` seconds into it, at `rate` times its speed. After a pause, a jump or a change of rate
   * a sound that should still be heard is started again from where it should be.
   */
  start(cue: CutsceneSound3D, from: number, rate: number): void;
  /** Stop a sound that was started. Called at its end too. */
  stop(cue: CutsceneSound3D): void;
}
/** An event as the game receives it. */
export interface CutsceneMoment3D extends CutsceneEvent3D {
  /** True when its moment was jumped over or skipped, and it is delivered because it has `catchUp`. */
  readonly caughtUp: boolean;
}
/** Why a cutscene gave everything back: it reached its end, it was skipped, or `stop` ended it early. */
export type CutsceneEnd3D = 'finished' | 'skipped' | 'stopped';
/** Where a player is: not begun, running, standing still on a picture, or done and everything given back. */
export type CutsceneState3D = 'ready' | 'playing' | 'paused' | 'ended';

/** What a cutscene plays on, and who hears of it. */
export interface CutscenePlayerOptions3D {
  /** The camera a camera track drives. */
  readonly camera?: Camera3D;
  /** The renderer's `postProcess` settings, for shots with a `focus`. Post-processing must be on to see it. */
  readonly lens?: CutsceneLens3D;
  /** Height of the picture in pixels, which the size of the blur follows; default 1080. */
  readonly screenHeight?: number;
  /** Objects by the names the document uses. A name not given here, nor an actor's, is looked for under `root`. */
  readonly objects?: Readonly<Record<string, Object3D>>;
  readonly root?: Object3D;
  readonly actors?: Readonly<Record<string, CutsceneActor3D>>;
  readonly faces?: Readonly<Record<string, FacePlayer3D>>;
  readonly effects?: Readonly<Record<string, CutsceneEffect3D>>;
  readonly sound?: CutsceneSoundPort3D;
  /** The line to show now, or undefined for none; `track` counts the subtitle tracks from 0. */
  readonly onSubtitle?: (line: CutsceneSubtitle3D | undefined, track: number) => void;
  readonly onEvent?: (event: CutsceneMoment3D) => void;
  /** Called once everything has been given back. */
  readonly onEnd?: (reason: CutsceneEnd3D) => void;
  /** Pause on the last picture instead of giving everything back; `stop` or `skip` then ends it. */
  readonly holdAtEnd?: boolean;
}

function invalid(problem: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', 'cutscene ' + problem);
}
const own = <T>(table: Readonly<Record<string, T>> | undefined, name: string): T | undefined =>
  table && Object.hasOwn(table, name) ? table[name] : undefined;

// Working storage of one picture; nothing in it lives longer.
const sample = new Float64Array(FACE_SHAPES_3D.length),
  place = new Float64Array(3),
  target = new Float64Array(3),
  spot = new Float64Array(3),
  turn = new Float64Array(4),
  extra = new Float64Array(4),
  matrix = new Float64Array(16),
  parentPlace = new Float64Array(3),
  parentTurn = new Float64Array(4),
  parentScale = new Float64Array(3),
  UP = [0, 1, 0] as const;

function one(curve: CompiledCurve3D, time: number): number {
  sampleCurve3D(curve, time, sample);
  return sample[0]!;
}

// ---- actors ----------------------------------------------------------------
interface PoseSlot {
  readonly node: Object3D;
  readonly path: AnimationTrack3D['path'];
  readonly at: number;
  readonly size: number;
}
interface PoseTrack {
  readonly track: AnimationTrack3D;
  readonly slot: PoseSlot;
  readonly hint: { index: number };
}
function slotStorage(slot: PoseSlot): Float32Array {
  return slot.path === 'weights' ? (slot.node as Mesh3D).morphWeights : slot.node[slot.path];
}
const turnA = new Float64Array(4),
  turnB = new Float64Array(4);
/** The time in the clip being read. Handed on here because a fraction passed to a call is an object made for it. */
const clipTime = new Float64Array(1);
/** Seconds into a cycle that count as the end of the one before it, on the last frame of a cutscene. */
const END_SLACK = 1e-4;
/** `sampleAnimationTrack3D` makes two views for every turn it reads; this one reads linear turns without. */
function sampleTrack(bound: PoseTrack, out: Float32Array): void {
  const { track, hint } = bound,
    { times, values } = track,
    last = times.length - 1,
    time = clipTime[0]!;
  if (last === 0) {
    for (let i = 0; i < track.size; i++) out[i] = values[i + (track.interpolation === 'cubic' ? track.size : 0)]!;
    return;
  }
  if (track.path !== 'quaternion' || track.interpolation !== 'linear' || time <= times[0]! || time >= times[last]!)
    return sampleAnimationTrack3D(track, time, out, hint);
  const key = (hint.index = keyAt3D(times, time, hint.index));
  for (let i = 0; i < 4; i++) {
    turnA[i] = values[key * 4 + i]!;
    turnB[i] = values[key * 4 + 4 + i]!;
  }
  quatSlerp(out, turnA, turnB, (time - times[key]!) / (times[key + 1]! - times[key]!));
}

/** The pose of one actor: what it was when taken, with the clips laid over it in order. */
class ActorPose {
  readonly #slots: PoseSlot[] = [];
  readonly #clips: { clip: CompiledClip3D; length: number; tracks: PoseTrack[] }[] = [];
  #base = new Float32Array(0);
  #pose = new Float64Array(0);
  #scratch = new Float32Array(4);

  constructor(readonly actor: CutsceneActor3D) {}

  add(content: CompiledCutscene3D['animations'][number], things: Set<object>): void {
    const { root, clips } = this.actor,
      names = new Map<string, Object3D>();
    root.traverse(node => {
      if (node.name && !names.has(node.name)) names.set(node.name, node);
    });
    const roots = content.mask?.map(
      name => names.get(name) ?? invalid(content.where + '.mask: "' + root.name + '" has no node named "' + name + '"')
    );
    const masked = (node: Object3D | undefined): boolean => {
      for (; node; node = node.parent) if (roots!.includes(node)) return true;
      return false;
    };
    for (const clip of content.clips) {
      const found =
        clips.find(candidate => candidate.name === clip.clip) ??
        invalid(clip.where + '.clip: actor "' + content.actor + '" has no clip named "' + clip.clip + '"');
      const tracks: PoseTrack[] = [];
      for (const track of found.tracks) {
        const node = names.get(track.targetName);
        if (!node || (roots && !masked(node))) continue;
        if (track.path === 'weights') {
          if (!(node instanceof Mesh3D)) continue;
          node.syncMorphWeights();
          if (node.morphWeights.length < track.size) continue;
        }
        let slot = this.#slots.find(entry => entry.node === node && entry.path === track.path);
        if (!slot) {
          // Another player can address this bone directly or through a different actor root.
          things.add(node);
          const last = this.#slots[this.#slots.length - 1];
          // Clips may move different numbers of a mesh's weights; the slot has room for all of them.
          const size = track.path === 'weights' ? (node as Mesh3D).morphWeights.length : track.size;
          this.#slots.push((slot = { node, path: track.path, at: last ? last.at + last.size : 0, size }));
        }
        if (track.size > this.#scratch.length) this.#scratch = new Float32Array(track.size);
        tracks.push({ track, slot, hint: { index: 0 } });
      }
      if (tracks.length === 0)
        invalid(clip.where + ': "' + clip.clip + '" moves nothing of actor "' + content.actor + '"');
      this.#clips.push({ clip, length: found.duration, tracks });
    }
  }
  capture(): void {
    const last = this.#slots[this.#slots.length - 1]!;
    this.#base = new Float32Array(last.at + last.size);
    this.#pose = new Float64Array(this.#base.length);
    for (const slot of this.#slots) this.#base.set(slotStorage(slot).subarray(0, slot.size), slot.at);
  }
  restore(): void {
    this.#pose.set(this.#base);
    this.#write();
  }
  show(time: number): void {
    const pose = this.#pose,
      scratch = this.#scratch;
    pose.set(this.#base);
    for (let c = 0; c < this.#clips.length; c++) {
      const { clip, length, tracks } = this.#clips[c]!,
        weight = spanWeight3D(clip, time) * clip.weight;
      if (weight <= 0) continue;
      let at = clip.offset + (time - clip.start) * clip.speed;
      if (at >= length) {
        at = clip.loop && length > 0 ? at % length : length;
        // The last frame of a cutscene shows how a clip ends. If a cycle ends there too, to within what 32-bit key
        // times leave over, that is its last pose, not the first one of a cycle that never plays.
        if (time >= clip.end && at < END_SLACK) at = length;
      }
      clipTime[0] = at;
      for (let i = 0; i < tracks.length; i++) {
        const bound = tracks[i]!,
          o = bound.slot.at,
          size = bound.track.size;
        sampleTrack(bound, scratch);
        if (weight === 1) for (let k = 0; k < size; k++) pose[o + k] = scratch[k]!;
        else if (bound.slot.path === 'quaternion') {
          let dot = 0;
          for (let k = 0; k < 4; k++) dot += pose[o + k]! * scratch[k]!;
          const part = dot < 0 ? -weight : weight;
          let square = 0;
          for (let k = 0; k < 4; k++) {
            const value = pose[o + k]! * (1 - weight) + scratch[k]! * part;
            pose[o + k] = value;
            square += value * value;
          }
          const scale = 1 / Math.sqrt(square);
          for (let k = 0; k < 4; k++) pose[o + k]! *= scale;
        } else for (let k = 0; k < size; k++) pose[o + k]! += (scratch[k]! - pose[o + k]!) * weight;
      }
    }
    this.#write();
  }
  #write(): void {
    const pose = this.#pose;
    for (let i = 0; i < this.#slots.length; i++) {
      const slot = this.#slots[i]!,
        out = slotStorage(slot),
        size = Math.min(slot.size, out.length);
      for (let k = 0; k < size; k++) out[k] = pose[slot.at + k]!;
      if (slot.path !== 'weights') slot.node.markTransformDirty();
    }
  }
}

// ---- objects ---------------------------------------------------------------
class ObjectTrack {
  readonly #base = new Float32Array(10);
  #visible = true;
  constructor(
    readonly node: Object3D,
    readonly content: CompiledObject3D
  ) {}
  capture(): void {
    const { node } = this;
    this.#base.set(node.position, 0);
    this.#base.set(node.quaternion, 3);
    this.#base.set(node.scale, 7);
    this.#visible = node.visible;
  }
  /** Puts back what the track moved, and nothing else. */
  restore(): void {
    const { node, content } = this,
      base = this.#base;
    if (content.position) for (let i = 0; i < 3; i++) node.position[i] = base[i]!;
    if (content.rotation) for (let i = 0; i < 4; i++) node.quaternion[i] = base[3 + i]!;
    if (content.scale) for (let i = 0; i < 3; i++) node.scale[i] = base[7 + i]!;
    if (content.visible) node.visible = this.#visible;
    node.markTransformDirty();
  }
  show(time: number): void {
    const { node, content } = this;
    if (content.position) {
      sampleCurve3D(content.position, time, sample);
      for (let i = 0; i < 3; i++) node.position[i] = sample[i]!;
    }
    if (content.rotation) {
      sampleCurve3D(content.rotation, time, sample);
      rotationOf3D(content.rotation, sample, turn);
      for (let i = 0; i < 4; i++) node.quaternion[i] = turn[i]!;
    }
    if (content.scale) {
      sampleCurve3D(content.scale, time, sample);
      for (let i = 0; i < 3; i++) node.scale[i] = sample[i]!;
    }
    if (content.visible) node.visible = one(content.visible, time) !== 0;
    node.markTransformDirty();
  }
}

// ---- faces -----------------------------------------------------------------
class FaceTracks {
  readonly #layers: FaceLayer3D[] = [];
  readonly #tracks: { content: CompiledFace3D; layer: FaceLayer3D }[] = [];
  constructor(readonly face: FacePlayer3D) {}
  add(content: CompiledFace3D): void {
    const layer = this.face.layer(content.layer);
    if (content.layer !== 'idle' && !this.#layers.includes(layer)) this.#layers.push(layer);
    this.#tracks.push({ content, layer });
  }
  show(time: number): void {
    for (let i = 0; i < this.#layers.length; i++) {
      this.#layers[i]!.weight = 1;
      this.#layers[i]!.values.fill(0);
    }
    for (let i = 0; i < this.#tracks.length; i++) {
      const { content, layer } = this.#tracks[i]!,
        values = layer.values,
        share = Math.min(1, Math.max(0, one(content.weight, time)));
      if (content.layer === 'idle') {
        layer.weight = share;
        continue;
      }
      for (let c = 0; c < content.cues.length; c++) {
        const cue = content.cues[c]!,
          weight = spanWeight3D(cue, time) * cue.weight * share;
        if (weight > 0) for (let k = 0; k < cue.shapes.length; k++) values[cue.shapes[k]!]! += cue.values[k]! * weight;
      }
      if (content.curves && share > 0) {
        const { shapes, curve, quiet } = content.curves;
        // A face with many lines has many of these, and all but one are silent.
        if (quiet && (time <= curve.times[0]! || time >= curve.times[curve.times.length - 1]!)) continue;
        sampleCurve3D(curve, time, sample);
        for (let k = 0; k < shapes.length; k++) values[shapes[k]!]! += sample[k]! * share;
      }
    }
    this.face.time = time;
    this.face.show();
  }
}

// ---- camera ----------------------------------------------------------------
interface Shot {
  readonly content: CompiledShot3D;
  readonly from: Object3D | undefined;
  readonly lookAt: Object3D | undefined;
  readonly focus: Object3D | undefined;
}
function worldPlace(node: Object3D, out: Float64Array, offset?: ArrayLike<number>): void {
  node.updateWorldMatrix();
  for (let i = 0; i < 3; i++) out[i] = node.matrixWorld[12 + i]! + (offset ? offset[i]! : 0);
}
const FRAME_HEIGHT = 0.024;
const DEFAULT_APERTURE = 2.8;
/** Degrees of view of a lens of `millimeters` over a frame 24 mm high. */
const degreesOf = (millimeters: number): number => (Math.atan(FRAME_HEIGHT / (0.002 * millimeters)) * 360) / Math.PI;

class CameraTrack {
  readonly #base = new Float32Array(7);
  /** The view the camera had in the world when it was taken. */
  readonly #world = new Float64Array(7);
  #fov = 50;
  readonly #lensBase: CutsceneLens3D = { dof: false, dofFocus: 0, dofRange: 0, dofRadius: 0 };
  constructor(
    readonly camera: Camera3D,
    readonly lens: CutsceneLens3D | undefined,
    readonly screenHeight: number,
    readonly shots: readonly Shot[],
    readonly blendIn: number,
    readonly blendOut: number,
    readonly end: number
  ) {}
  capture(): void {
    const { camera } = this;
    this.#base.set(camera.position, 0);
    this.#base.set(camera.quaternion, 3);
    this.#fov = camera.fov;
    camera.updateWorldMatrix();
    mat4Decompose(camera.matrixWorld, parentPlace, parentTurn, parentScale);
    this.#world.set(parentPlace, 0);
    this.#world.set(parentTurn, 3);
    if (this.lens) this.#copyLens(this.#lensBase, this.lens);
  }
  restore(): void {
    const { camera } = this,
      base = this.#base;
    for (let i = 0; i < 3; i++) camera.position[i] = base[i]!;
    for (let i = 0; i < 4; i++) camera.quaternion[i] = base[3 + i]!;
    camera.markTransformDirty();
    camera.fov = this.#fov;
    if (this.lens) this.#copyLens(this.lens, this.#lensBase);
  }
  #copyLens(to: CutsceneLens3D, from: CutsceneLens3D): void {
    to.dof = from.dof;
    to.dofFocus = from.dofFocus;
    to.dofRange = from.dofRange;
    to.dofRadius = from.dofRadius;
  }
  show(time: number): void {
    const { camera, shots } = this;
    let index = shots.length - 1;
    while (index >= 0 && shots[index]!.content.start > time) index--;
    if (index < 0) return this.restore();
    const { content, from, lookAt, focus } = shots[index]!;

    sampleCurve3D(content.position, time, place);
    if (from) {
      worldPlace(from, spot);
      for (let i = 0; i < 3; i++) place[i]! += spot[i]!;
    }
    if (content.rotation) {
      sampleCurve3D(content.rotation, time, sample);
      rotationOf3D(content.rotation, sample, turn);
    } else {
      if (lookAt) worldPlace(lookAt, target, content.lookAtObject!.offset);
      else sampleCurve3D(content.lookAt!, time, target);
      mat4LookAt(matrix, place, target, UP);
      quatFromRotationMatrix(turn, matrix);
    }
    if (content.roll) {
      quatFromEuler(extra, 0, 0, one(content.roll, time));
      quatMultiply(turn, turn, extra);
    }
    if (content.shake) {
      const { seed, turn: angle, shift, frequency } = content.shake;
      for (let i = 0; i < 3; i++) spot[i] = wander3D(time, frequency, seed, i) * shift;
      vec3TransformQuat(spot, spot, turn);
      for (let i = 0; i < 3; i++) place[i]! += spot[i]!;
      quatFromEuler(
        extra,
        wander3D(time, frequency, seed, 3) * angle,
        wander3D(time, frequency, seed, 4) * angle,
        wander3D(time, frequency, seed, 5) * angle * 0.5
      );
      quatMultiply(turn, turn, extra);
    }
    let fov = content.fov
      ? one(content.fov, time)
      : content.focalLength
        ? degreesOf(one(content.focalLength, time))
        : this.#fov;

    // The game's own view shows through at the two ends.
    let share = this.blendIn > 0 ? smooth3D((time - shots[0]!.content.start) / this.blendIn) : 1;
    if (this.blendOut > 0) share = Math.min(share, smooth3D((this.end - time) / this.blendOut));
    this.#focus(content, focus, time, fov, share);
    if (share < 1) {
      const world = this.#world;
      for (let i = 0; i < 3; i++) place[i] = world[i]! + (place[i]! - world[i]!) * share;
      for (let i = 0; i < 4; i++) extra[i] = world[3 + i]!;
      quatSlerp(turn, extra, turn, share);
      fov = this.#fov + (fov - this.#fov) * share;
    }

    const parent = camera.parent;
    if (parent) {
      parent.updateWorldMatrix();
      if (!mat4Invert(matrix, parent.matrixWorld)) invalid('camera: its parent has a scale of 0');
      vec3TransformMat4(place, place, matrix);
      mat4Decompose(parent.matrixWorld, parentPlace, parentTurn, parentScale);
      for (let i = 0; i < 3; i++) parentTurn[i] = -parentTurn[i]!;
      quatMultiply(turn, parentTurn, turn);
    }
    quatNormalize(turn, turn);
    for (let i = 0; i < 3; i++) camera.position[i] = place[i]!;
    for (let i = 0; i < 4; i++) camera.quaternion[i] = turn[i]!;
    camera.markTransformDirty();
    camera.fov = fov;
  }
  /**
   * Sets the renderer's blur from a thin lens. That blur is one ramp, sharp up to `dofRange` from the focus and at its
   * largest twice as far, so it follows the lens around the subject and only comes near it far away.
   */
  #focus(content: CompiledShot3D, node: Object3D | undefined, time: number, fov: number, share: number): void {
    const lens = this.lens;
    if (!lens) return;
    if (!content.focus && !node) return this.#copyLens(lens, this.#lensBase);
    let distance: number;
    if (node) {
      // Depth of field works on depth: the distance along the view, not to the object.
      worldPlace(node, spot, content.focusObject!.offset);
      extra[0] = extra[1] = 0;
      extra[2] = -1;
      vec3TransformQuat(extra, extra, turn);
      distance = 0;
      for (let i = 0; i < 3; i++) distance += (spot[i]! - place[i]!) * extra[i]!;
      distance = Math.max(0.01, distance);
    } else distance = one(content.focus!, time);
    const length = FRAME_HEIGHT / (2 * Math.tan((fov * Math.PI) / 360)),
      aperture = content.aperture ? one(content.aperture, time) : DEFAULT_APERTURE,
      // Blur circle of something infinitely far, as a share of the picture's height.
      far = (length * length) / (aperture * Math.max(distance - length, length)) / FRAME_HEIGHT,
      // A blur of less than a thousandth of the height is seen as sharp.
      sharp = far > 0.001 ? (distance * 0.001) / (far - 0.001) : distance;
    lens.dof = true;
    lens.dofFocus = distance;
    lens.dofRange = Math.min(distance, Math.max(sharp, distance * 0.15));
    lens.dofRadius = Math.min(24, 0.5 * far * this.screenHeight) * share;
  }
}

/** Things a running cutscene drives, and the player that has each. */
const taken = new WeakMap<object, CutscenePlayer3D>();

/**
 * Plays one cutscene: `play`, then `update` once a frame after everything else that moves the scene. While it runs it
 * has the camera, the actors, the faces and the objects its tracks name; at the end it puts each back as it was.
 *
 * Events: played through, each event happens once, at the first update that reaches its time. A jump delivers only the
 * events before the new time that have `catchUp` and have not happened yet, in order and marked `caughtUp`; jumping
 * back delivers nothing, and playing on delivers the ordinary events again but one with `catchUp` never twice. An event
 * at exactly the time jumped to happens when playback goes on. `skip` delivers every `catchUp` event still to come,
 * then ends; `stop` delivers none.
 */
export class CutscenePlayer3D {
  readonly cutscene: Cutscene3D;
  /**
   * What the cutscene has that this player was given nothing for, and that therefore does not happen: `focus` without
   * a `lens`, `sound`, `subtitle` and `event` without their callback.
   */
  readonly inactive: readonly ('focus' | 'sound' | 'subtitle' | 'event')[];
  readonly #options: CutscenePlayerOptions3D;
  readonly #content: CompiledCutscene3D;
  readonly #actors: ActorPose[] = [];
  readonly #objects: ObjectTrack[] = [];
  readonly #faces: FaceTracks[] = [];
  readonly #camera: CameraTrack | undefined;
  readonly #effects: { start: number; until: number; effect: CutsceneEffect3D; on: boolean }[];
  readonly #soundOn: Uint8Array;
  readonly #lines: Int32Array;
  readonly #moments: readonly (readonly [played: CutsceneMoment3D, caught: CutsceneMoment3D])[];
  readonly #happened: Uint8Array;
  readonly #things = new Set<object>();
  #next = 0;
  /** A jump or a skip has yet to deliver its `catchUp` events: a callback that threw came before them. */
  #owed = false;
  #time = 0;
  #rate = 1;
  #state: CutsceneState3D = 'ready';
  /** Changes whenever a call moves the playhead or ends the run, so that a callback's caller sees it was overtaken. */
  #turn = 0;

  constructor(cutscene: Cutscene3D, options: CutscenePlayerOptions3D = {}) {
    this.cutscene = cutscene;
    this.#options = options;
    const content = (this.#content = compiledCutscene3D(cutscene)),
      { camera, faces, effects } = options;

    const actors = new Map<CutsceneActor3D, ActorPose>();
    for (const animation of content.animations) {
      const actor =
        own(options.actors, animation.actor) ??
        invalid(animation.where + '.actor: the player was given no actor "' + animation.actor + '"');
      let pose = actors.get(actor);
      if (!pose) {
        if (!(actor.root instanceof Object3D) || !Array.isArray(actor.clips))
          invalid(
            'actors: "' + animation.actor + '" must have a `root`, which is an Object3D, and `clips`, which is a list'
          );
        actors.set(actor, (pose = new ActorPose(actor)));
        this.#actors.push(pose);
        this.#things.add(actor.root);
      }
      pose.add(animation, this.#things);
    }
    for (const object of content.objects) {
      const node = this.#find(object.object);
      this.#objects.push(new ObjectTrack(node, object));
      this.#things.add(node);
    }
    const byFace = new Map<FacePlayer3D, FaceTracks>();
    for (const track of content.faces) {
      const face = own(faces, track.face) ?? invalid('faces: the player was given no face "' + track.face + '"');
      let tracks = byFace.get(face);
      if (!tracks) {
        if (!(face instanceof FacePlayer3D))
          invalid('faces: "' + track.face + '" must be a face player; make one with createFacePlayer3D');
        byFace.set(face, (tracks = new FaceTracks(face)));
        this.#faces.push(tracks);
        this.#things.add(face);
      }
      tracks.add(track);
    }
    if (content.camera) {
      if (!camera) invalid('has a camera track, but the player was given no `camera`');
      const { shots, blendIn, blendOut } = content.camera,
        follow = (name: string | undefined): Object3D | undefined =>
          name === undefined ? undefined : this.#find(name),
        followed = (point: CompiledFollow3D | undefined): Object3D | undefined => follow(point?.object);
      this.#camera = new CameraTrack(
        camera!,
        options.lens,
        requirePositive3D(options.screenHeight ?? 1080, 'cutscene screenHeight'),
        shots.map(shot => ({
          content: shot,
          from: follow(shot.from),
          lookAt: followed(shot.lookAtObject),
          focus: followed(shot.focusObject)
        })),
        blendIn,
        blendOut,
        cutscene.duration
      );
      this.#things.add(camera!);
      if (options.lens) this.#things.add(options.lens);
    }
    this.#effects = content.effects.map(({ start, until, effect }) => ({
      start,
      until,
      effect: own(effects, effect) ?? invalid('effects: the player was given no effect "' + effect + '"'),
      on: false
    }));
    this.#soundOn = new Uint8Array(content.sounds.length);
    this.#lines = new Int32Array(content.subtitles.length).fill(-1);
    this.#happened = new Uint8Array(content.events.length);
    this.#moments = content.events.map(
      event => [Object.freeze({ ...event, caughtUp: false }), Object.freeze({ ...event, caughtUp: true })] as const
    );
    const focuses = content.camera?.shots.some(shot => shot.focus || shot.focusObject);
    this.inactive = Object.freeze([
      ...(focuses && !options.lens ? (['focus'] as const) : []),
      ...(content.sounds.length > 0 && !options.sound ? (['sound'] as const) : []),
      ...(content.subtitles.length > 0 && !options.onSubtitle ? (['subtitle'] as const) : []),
      ...(content.events.length > 0 && !options.onEvent ? (['event'] as const) : [])
    ]);
  }

  #find(name: string): Object3D {
    const { objects, actors, root } = this.#options,
      found = own(objects, name) ?? own(actors, name)?.root ?? root?.getObjectByName(name);
    return found instanceof Object3D
      ? found
      : invalid('objects: nothing is named "' + name + '" in `objects`, `actors` or under `root`');
  }

  get state(): CutsceneState3D {
    return this.#state;
  }
  /** Seconds from the start. */
  get time(): number {
    return this.#time;
  }
  get duration(): number {
    return this.cutscene.duration;
  }
  /** How fast it plays: 1 as written, 0 stands still. Sounds under way are started again at the new rate. */
  get rate(): number {
    return this.#rate;
  }
  set rate(value: number) {
    if (requireFinite3D(value, 'cutscene rate') < 0)
      invalid('rate is ' + value + '; it cannot run backwards. Use `seek`');
    if (value === this.#rate) return;
    const turn = this.#turn;
    this.#silence();
    this.#rate = value;
    if (turn === this.#turn) this.#sound();
  }

  /** Begin, or go on after a pause. From the end, or once it has ended, it begins again. */
  play(): this {
    if (this.#state === 'playing') return this;
    if (this.#state === 'paused') {
      this.#state = 'playing';
      if (this.#options.holdAtEnd && this.#time >= this.duration) this.#jump(0);
      else this.#sound();
      return this;
    }
    this.#begin();
    this.#state = 'playing';
    this.#show(this.#turn);
    return this;
  }
  /** Stand still on this picture. Sounds stop. */
  pause(): this {
    if (this.#state !== 'playing') return this;
    this.#state = 'paused';
    this.#silence();
    return this;
  }
  /**
   * Go to a time, held to the length of the cutscene. A player that is not running begins and stays paused there, so a
   * slider can drive it. The picture is the one playing to that time would show.
   */
  seek(seconds: number): this {
    const time = Math.max(0, Math.min(this.duration, requireFinite3D(seconds, 'cutscene time')));
    if (this.#state === 'ready' || this.#state === 'ended') {
      this.#begin();
      this.#state = 'paused';
    } else if (time === this.#time) return this;
    this.#jump(time);
    return this;
  }
  /** Go to the end at once and give everything back. Objects with `keep` stay as the cutscene ends with them. */
  skip(): this {
    if (this.#state !== 'playing' && this.#state !== 'paused') return this;
    const turn = ++this.#turn;
    this.#time = this.duration;
    this.#next = this.#moments.length;
    this.#owed = true;
    this.#silence();
    if (turn !== this.#turn) return this;
    this.#picture();
    try {
      if (this.#catchUp(turn)) this.#finish('skipped');
    } catch (cause) {
      // The game's own mistake does not leave the cutscene standing at its end with the camera.
      if (turn === this.#turn) this.#finish('skipped');
      throw cause;
    }
    return this;
  }
  /** Give everything back now. Before the end nothing is kept. */
  stop(): this {
    if (this.#state === 'playing' || this.#state === 'paused')
      this.#finish(this.#time >= this.duration ? 'finished' : 'stopped');
    return this;
  }
  /** Advance by the time since the last frame, in seconds, and show the picture. Only a playing cutscene moves. */
  update(deltaSeconds: number): void {
    const delta = requireFinite3D(deltaSeconds, 'deltaSeconds');
    if (delta < 0) invalid('update: deltaSeconds is ' + delta + '; it cannot be negative');
    if (this.#state !== 'playing') return;
    const turn = this.#turn,
      to = (this.#time = Math.min(this.duration, this.#time + delta * this.#rate));
    if (!this.#show(turn) || (this.#owed && !this.#catchUp(turn))) return;
    while (this.#next < this.#moments.length && this.#content.events[this.#next]!.time <= to) {
      const index = this.#next++;
      if (!this.#deliver(index, 0, turn)) return;
    }
    // The last event may have paused it.
    if (to < this.duration || (this.#state as CutsceneState3D) !== 'playing') return;
    if (!this.#options.holdAtEnd) this.#finish('finished');
    else this.pause();
  }

  #begin(): void {
    for (const thing of this.#things) {
      const holder = taken.get(thing);
      if (holder && holder !== this)
        invalid(
          '"' + this.cutscene.name + '" needs something "' + holder.cutscene.name + '" has: stop that one before it'
        );
    }
    for (const thing of this.#things) taken.set(thing, this);
    this.#turn++;
    this.#time = 0;
    this.#next = 0;
    this.#owed = false;
    this.#happened.fill(0);
    for (const actor of this.#actors) actor.capture();
    for (const object of this.#objects) object.capture();
    for (const { face } of this.#faces) face.borrow();
    this.#camera?.capture();
  }
  #jump(time: number): void {
    const turn = ++this.#turn,
      { events } = this.#content;
    this.#time = time;
    this.#owed = true;
    this.#next = events.length;
    while (this.#next > 0 && events[this.#next - 1]!.time >= time) this.#next--;
    this.#silence();
    if (turn === this.#turn && this.#show(turn)) this.#catchUp(turn);
  }
  /**
   * Deliver the events with `catchUp` that lie behind the playhead and have not happened. False when overtaken. A
   * callback that throws keeps none of the others from happening; what it threw first is thrown on at the end.
   */
  #catchUp(turn: number): boolean {
    let failed = false,
      failure: unknown;
    for (let i = 0; i < this.#next && turn === this.#turn; i++) {
      if (!this.#content.events[i]!.catchUp) continue;
      try {
        this.#deliver(i, 1, turn);
      } catch (cause) {
        if (!failed) failure = cause;
        failed = true;
      }
    }
    const last = turn === this.#turn;
    if (last) this.#owed = false;
    if (failed) throw failure;
    return last;
  }
  #deliver(index: number, kind: 0 | 1, turn: number): boolean {
    if (this.#content.events[index]!.catchUp && this.#happened[index]) return true;
    this.#happened[index] = 1;
    this.#options.onEvent?.(this.#moments[index]![kind]);
    return turn === this.#turn;
  }

  /** What a renderer draws at this time. Calls nobody back. */
  #picture(): void {
    const time = this.#time;
    for (let i = 0; i < this.#actors.length; i++) this.#actors[i]!.show(time);
    for (let i = 0; i < this.#objects.length; i++) this.#objects[i]!.show(time);
    for (let i = 0; i < this.#faces.length; i++) this.#faces[i]!.show(time);
    this.#camera?.show(time);
  }
  /** The picture, then the effects, subtitles and sounds of this time. False when a callback moved the playhead. */
  #show(turn: number): boolean {
    this.#picture();
    const time = this.#time,
      effects = this.#effects;
    // An effect may be on again in its next cue, so all that end come before any that begin.
    for (let i = 0; i < effects.length; i++) {
      const cue = effects[i]!;
      if (!cue.on || (time >= cue.start && time < cue.until)) continue;
      cue.on = false;
      cue.effect.hide();
      if (turn !== this.#turn) return false;
    }
    for (let i = 0; i < effects.length; i++) {
      const cue = effects[i]!;
      if (time < cue.start || time >= cue.until) continue;
      cue.on = true;
      cue.effect.show(time - cue.start);
      if (turn !== this.#turn) return false;
    }
    for (let track = 0; track < this.#lines.length; track++) {
      const lines = this.#content.subtitles[track]!;
      let now = -1;
      for (let i = 0; i < lines.length && lines[i]!.start <= time; i++) if (time < lines[i]!.until) now = i;
      if (now === this.#lines[track]) continue;
      this.#lines[track] = now;
      this.#options.onSubtitle?.(lines[now]?.cue, track);
      if (turn !== this.#turn) return false;
    }
    return this.#sound();
  }
  /** Start and stop sounds so that those of this time are heard. False when a callback moved the playhead. */
  #sound(): boolean {
    const port = this.#options.sound;
    if (!port) return true;
    const turn = this.#turn,
      time = this.#time,
      audible = this.#state === 'playing' && this.#rate > 0;
    for (let i = 0; i < this.#soundOn.length; i++) {
      const { start, end, cue } = this.#content.sounds[i]!,
        on = audible && time >= start && time < end ? 1 : 0;
      if (on === this.#soundOn[i]) continue;
      this.#soundOn[i] = on;
      if (on) port.start(cue, cue.offset! + time - start, this.#rate);
      else port.stop(cue);
      if (turn !== this.#turn) return false;
    }
    return true;
  }
  #silence(): void {
    for (let i = 0; i < this.#soundOn.length; i++) {
      if (!this.#soundOn[i]) continue;
      this.#soundOn[i] = 0;
      this.#options.sound!.stop(this.#content.sounds[i]!.cue);
    }
  }

  #finish(reason: CutsceneEnd3D): void {
    this.#turn++;
    // Everything is given back before anyone is told, so that a callback which throws leaves nothing taken.
    for (const actor of this.#actors) actor.restore();
    for (const object of this.#objects) {
      // Shown again: a clip that moves the same node has just been taken off it.
      if (reason !== 'stopped' && object.content.keep) object.show(this.#time);
      else object.restore();
    }
    for (const { face } of this.#faces) face.giveBack();
    this.#camera?.restore();
    for (const thing of this.#things) taken.delete(thing);
    this.#state = 'ended';
    const turn = this.#turn,
      failures: unknown[] = [];
    const tell = (call: () => void): void => {
      try {
        call();
      } catch (cause) {
        failures.push(cause);
      }
    };
    for (let i = 0; i < this.#soundOn.length; i++)
      if (this.#soundOn[i]) {
        this.#soundOn[i] = 0;
        tell(() => this.#options.sound!.stop(this.#content.sounds[i]!.cue));
      }
    for (const cue of this.#effects)
      if (cue.on) {
        cue.on = false;
        tell(() => cue.effect.hide());
      }
    for (let track = 0; track < this.#lines.length; track++)
      if (this.#lines[track]! >= 0) {
        this.#lines[track] = -1;
        tell(() => this.#options.onSubtitle?.(undefined, track));
      }
    if (turn === this.#turn) tell(() => this.#options.onEnd?.(reason));
    if (failures.length > 0) throw failures[0];
  }
}

/** Makes a player for a cutscene: a checked one, or a document or JSON text to check. */
export function createCutscenePlayer3D(
  cutscene: Cutscene3D | CutsceneDocument3D | string,
  options: CutscenePlayerOptions3D = {}
): CutscenePlayer3D {
  return new CutscenePlayer3D(cutscene instanceof Cutscene3D ? cutscene : parseCutscene3D(cutscene), options);
}

/** Particles take steps of this length, so that the same moment always has the same particles. */
const PARTICLE_STEP = 1 / 60;
/**
 * An effect for `effects` made of a particle emitter. It is simulated in fixed steps from the start of its cue, so a
 * jump shows the particles playing would have shown; a jump far into a long cue has to simulate up to there, 60 steps
 * a second of it. Keep the emitter still while its cue is on: particles are born where it is now. Its node is hidden
 * between cues. To let the last particles fade, give the emitter a `duration` shorter than the cue.
 */
export function createParticleEffect3D(emitter: ParticleEmitter3D): CutsceneEffect3D {
  let steps = -1;
  emitter.visible = false;
  return {
    show(seconds) {
      const wanted = Math.floor(seconds / PARTICLE_STEP + 1e-6);
      if (steps < 0 || wanted < steps) {
        emitter.reset();
        steps = 0;
      }
      for (; steps < wanted; steps++) emitter.update(PARTICLE_STEP);
      emitter.visible = true;
    },
    hide() {
      emitter.visible = false;
      emitter.reset();
      steps = -1;
    }
  };
}
