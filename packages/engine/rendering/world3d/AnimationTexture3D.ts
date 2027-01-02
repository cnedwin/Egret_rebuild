// SPDX-License-Identifier: Apache-2.0
// Crowds of animated characters in one draw call. Clips are sampled once into
// a table of bone matrices per frame; each instance then only names the two
// frames it is between, and the vertex stage looks its bones up in the table.
// DOM-free: backends upload the table as a float texture or a storage buffer.
import { Resource3D, World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import { AnimationMixer3D, type AnimationClip3D, sampleAnimationTrack3D } from './Animation3D.js';
import type { Geometry3D } from './Geometry3D.js';
import type { Material3D } from './Material3D.js';
import type { Camera3D } from './Camera3D.js';
import { InstancedMesh3D, Mesh3D, activeInstances3D, liveCrowdRows3D, setCrowdLive3D } from './Mesh3D.js';
import { Object3D } from './Object3D.js';
import { frustumIntersectsSphere, mat4Copy, mat4Identity, mat4Invert, mat4Multiply } from './math3D.js';

// sqrt(||A||_1 * ||A||_inf) bounds the stretch even when composed matrices shear.
function affineScaleBound(m: ArrayLike<number>, o: number): number {
  const a = Math.abs(m[o]!),
    b = Math.abs(m[o + 4]!),
    c = Math.abs(m[o + 8]!);
  const d = Math.abs(m[o + 1]!),
    e = Math.abs(m[o + 5]!),
    f = Math.abs(m[o + 9]!);
  const g = Math.abs(m[o + 2]!),
    h = Math.abs(m[o + 6]!),
    i = Math.abs(m[o + 10]!);
  const rows = Math.max(a + b + c, d + e + f, g + h + i);
  const columns = Math.max(a + d + g, b + e + h, c + f + i);
  return Math.sqrt(rows) * Math.sqrt(columns);
}

/** The most bone matrices, clips and frames a second an animation texture holds. */
export const ANIMATION_TEXTURE3D_LIMITS = Object.freeze({ maxMatrices: 2097152, maxClips: 256, maxFps: 240 } as const);

/** One clip baked into an animation texture: its name, first frame, frame count and length. */
export interface BakedClip3D {
  readonly name: string;
  /** First frame of the clip in the table. */
  readonly start: number;
  /** Frames stored, first and last pose included. */
  readonly frames: number;
  readonly duration: number;
}

/**
 * Bone matrices of one skinned mesh for every frame of a set of clips. The
 * table is a run of frames, each `stride` matrices of 16 floats: one per
 * bone, taking a vertex from the mesh's bind pose to its posed place in the
 * mesh's own space, and a last one whose 16 floats are the frame's morph
 * weights. Frame 0 is not a pose: its matrix for a bone holds, in the fourth
 * column, the point that bone turns about in the bind pose.
 */
export class AnimationTexture3D extends Resource3D {
  readonly boneCount: number;
  /** Matrices per frame: the bones and one for morph weights. */
  readonly stride: number;
  /** Morph targets whose weights are stored, at most 16. */
  readonly morphCount: number;
  readonly frameCount: number;
  readonly fps: number;
  readonly data: Float32Array;
  readonly clips: readonly BakedClip3D[];
  /** How far a bone travels from the mesh origin in any frame, relative to the geometry's bounding radius; instances widen their bounds by it. */
  readonly reach: number;

  constructor(
    boneCount: number,
    fps: number,
    data: Float32Array,
    clips: readonly BakedClip3D[],
    reach = 1,
    morphCount = 0
  ) {
    super();
    this.boneCount = requireCount3D(boneCount, 'boneCount', 1024);
    this.fps = requirePositive3D(fps, 'fps');
    this.stride = this.boneCount + 1;
    this.morphCount = requireCount3D(morphCount, 'morphCount', 16);
    if (
      this.boneCount < 1 ||
      !(data instanceof Float32Array) ||
      data.length < this.stride * 32 ||
      data.length % (this.stride * 16) !== 0
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'animation texture data');
    if (data.length / 16 > ANIMATION_TEXTURE3D_LIMITS.maxMatrices)
      throw new World3DError('WORLD3D_BUDGET', 'animation texture matrices');
    this.data = data;
    this.frameCount = data.length / (this.stride * 16);
    requireCount3D(clips.length, 'clips', ANIMATION_TEXTURE3D_LIMITS.maxClips);
    for (const clip of clips) {
      if (
        !Number.isSafeInteger(clip.start) ||
        !Number.isSafeInteger(clip.frames) ||
        clip.start < 1 ||
        clip.frames < 1 ||
        clip.start + clip.frames > this.frameCount ||
        !(clip.duration >= 0)
      )
        throw new World3DError('WORLD3D_INPUT_INVALID', 'baked clip range');
    }
    this.clips = Object.freeze(
      clips.map(clip =>
        Object.freeze({ name: clip.name, start: clip.start, frames: clip.frames, duration: clip.duration })
      )
    );
    this.reach = requirePositive3D(reach, 'reach');
  }
  /** Index of the clip with this name, or -1. */
  clipIndex(name: string): number {
    return this.clips.findIndex(clip => clip.name === name);
  }
  /**
   * The two table frames around a time in a clip and the blend between
   * them, written to `out` as [first, second, blend].
   */
  framesAt(clip: number, time: number, loop: boolean, out: Float32Array | number[], offset = 0): void {
    const baked = this.clips[clip];
    if (!baked) throw new World3DError('WORLD3D_INPUT_INVALID', 'clip index');
    const last = baked.frames - 1;
    let at = 0;
    if (baked.duration > 0 && last > 0) {
      at = (clipTime(time, baked.duration, loop) / baked.duration) * last;
    }
    const first = Math.min(Math.floor(at), last);
    out[offset] = baked.start + first;
    out[offset + 1] = baked.start + Math.min(first + 1, last);
    out[offset + 2] = at - first;
  }
}

/** How many frames a second clips are baked at. */
export interface BakeAnimationOptions3D {
  /** Poses stored per second of each clip. Default 30. */
  readonly fps?: number;
}

/**
 * Sample clips into an animation texture. `root` is the subtree the clips
 * animate, as for an AnimationMixer3D, and `mesh` the skinned mesh inside it
 * whose skeleton is baked. The subtree is posed while baking and put back as
 * it was. Bone transforms are stored, and the weights of the mesh's first 16
 * morph targets where a clip animates them.
 */
export function bakeAnimationTexture3D(
  root: Object3D,
  mesh: Mesh3D,
  clips: readonly AnimationClip3D[],
  options: BakeAnimationOptions3D = {}
): AnimationTexture3D {
  const skeleton = mesh?.skeleton;
  if (!skeleton || skeleton.bones.length === 0)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'bake needs a skinned mesh');
  if (!clips || clips.length === 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'bake needs at least one clip');
  requireCount3D(clips.length, 'clips', ANIMATION_TEXTURE3D_LIMITS.maxClips);
  const fps = requirePositive3D(options.fps ?? 30, 'fps');
  if (fps > ANIMATION_TEXTURE3D_LIMITS.maxFps) throw new World3DError('WORLD3D_BUDGET', 'fps');
  const bones = skeleton.bones,
    boneCount = bones.length;
  const names = new Map<string, Object3D>();
  root.traverse(object => {
    if (object.name && !names.has(object.name)) names.set(object.name, object);
  });
  const baked: BakedClip3D[] = [];
  // Frame 0 holds the bones' turning points; poses start at 1.
  let frameCount = 1;
  for (const clip of clips) {
    const frames = Math.max(1, Math.ceil(clip.duration * fps - 1e-6)) + 1;
    baked.push({ name: clip.name, start: frameCount, frames, duration: clip.duration });
    frameCount += frames;
  }
  const stride = boneCount + 1,
    morphCount = Math.min(16, mesh.geometry.morphTargets.length);
  if (frameCount * stride > ANIMATION_TEXTURE3D_LIMITS.maxMatrices)
    throw new World3DError('WORLD3D_BUDGET', 'animation texture matrices');
  const data = new Float32Array(frameCount * stride * 16);
  mesh.syncMorphWeights();
  const restWeights = mesh.morphWeights.slice(0, morphCount);
  // Remember every transform a clip may touch so the subtree can be put back.
  const saved = new Map<Object3D, Float32Array>();
  for (const clip of clips)
    for (const track of clip.tracks) {
      const target = names.get(track.targetName);
      if (target && !saved.has(target))
        saved.set(target, Float32Array.of(...target.position, ...target.quaternion, ...target.scale));
    }
  const restore = (): void => {
    for (const [target, values] of saved) {
      target.position.set(values.subarray(0, 3));
      target.quaternion.set(values.subarray(3, 7));
      target.scale.set(values.subarray(7, 10));
      target.markTransformDirty();
    }
  };
  const scratch = new Float32Array(Math.max(16, mesh.geometry.morphTargets.length)),
    toMesh = new Float32Array(16),
    posed = new Float32Array(16),
    hint = { index: 0 };
  // Turning points: where each bone sits in the bind pose, in the mesh's bind space.
  const fromSkeleton = new Float32Array(16);
  if (!mat4Invert(fromSkeleton, mesh.bindMatrix)) mat4Identity(fromSkeleton);
  for (let bone = 0; bone < stride; bone++) {
    const out = mat4Identity(data.subarray(bone * 16, bone * 16 + 16));
    if (bone < boneCount && mat4Invert(posed, skeleton.inverseBindMatrices.subarray(bone * 16, bone * 16 + 16))) {
      mat4Multiply(posed, fromSkeleton, posed);
      out[12] = posed[12]!;
      out[13] = posed[13]!;
      out[14] = posed[14]!;
    }
  }
  const radius = Math.max(mesh.geometry.boundingSphere[3]!, 1e-6);
  let far = 0;
  try {
    clips.forEach((clip, clipIndex) => {
      const entry = baked[clipIndex]!;
      for (let frame = 0; frame < entry.frames; frame++) {
        // Every clip starts from the rest pose, so a track missing from one clip does not inherit another's.
        restore();
        const time = entry.frames > 1 ? (frame / (entry.frames - 1)) * clip.duration : 0;
        const weights = data.subarray(
          ((entry.start + frame) * stride + boneCount) * 16,
          ((entry.start + frame) * stride + boneCount + 1) * 16
        );
        weights.fill(0);
        weights.set(restWeights);
        for (const track of clip.tracks) {
          const target = names.get(track.targetName);
          if (!target) continue;
          if (track.path === 'weights') {
            // Only the baked mesh's own weights are kept.
            if (target !== mesh || track.size > scratch.length) continue;
            hint.index = 0;
            sampleAnimationTrack3D(track, time, scratch, hint);
            for (let i = 0; i < Math.min(track.size, morphCount); i++) weights[i] = scratch[i]!;
            continue;
          }
          hint.index = 0;
          sampleAnimationTrack3D(track, time, scratch, hint);
          const to =
            track.path === 'position'
              ? target.position
              : track.path === 'quaternion'
                ? target.quaternion
                : target.scale;
          for (let i = 0; i < to.length; i++) to[i] = scratch[i]!;
          target.markTransformDirty();
        }
        root.updateWorldMatrices();
        mesh.updateWorldMatrix();
        if (!mat4Invert(toMesh, mesh.matrixWorld))
          throw new World3DError('WORLD3D_INPUT_INVALID', 'mesh transform is singular');
        for (let bone = 0; bone < boneCount; bone++) {
          const out = data.subarray(
            ((entry.start + frame) * stride + bone) * 16,
            ((entry.start + frame) * stride + bone + 1) * 16
          );
          mat4Multiply(
            posed,
            bones[bone]!.matrixWorld,
            skeleton.inverseBindMatrices.subarray(bone * 16, bone * 16 + 16)
          );
          mat4Multiply(posed, posed, mesh.bindMatrix);
          mat4Multiply(out, toMesh, posed);
          mat4Multiply(posed, toMesh, bones[bone]!.matrixWorld);
          far = Math.max(far, Math.hypot(posed[12]!, posed[13]!, posed[14]!));
        }
      }
    });
  } finally {
    restore();
    root.updateWorldMatrices();
  }
  return new AnimationTexture3D(boneCount, fps, data, baked, Math.max(1, far / radius + 0.5), morphCount);
}

/** How an instance plays a baked clip: from when, how fast, whether it loops and how long it fades. */
export interface InstanceClipOptions3D {
  /** Where in the clip to start, in seconds. Default 0. */
  readonly time?: number;
  /** Playback rate; negative plays backwards. Default 1. */
  readonly speed?: number;
  /** Wrap around at the end instead of holding the last pose. Default true. */
  readonly loop?: boolean;
  /** Seconds to cross-fade from the clip the instance is playing now, which keeps running while it fades. Default 0. */
  readonly fade?: number;
}
/** How an instance blends two baked clips: from when, how fast, whether they loop and stay in step. */
export interface InstanceBlendOptions3D {
  readonly time?: number;
  readonly speed?: number;
  readonly loop?: boolean;
  /** Keep the second clip at the same share of its length as the first, as for a walk blended into a run. Default true. */
  readonly sync?: boolean;
}

/** The poses of a crowd before any instance is left out, and which instance stands in each drawn row. */
export interface CrowdPoses3D {
  /** 12 floats for each instance. */
  readonly animation: Float32Array;
  /** Undefined while the rows are the instances in order. */
  order: Uint32Array | undefined;
}
/**
 * What a renderer needs to tell where the drawn rows were in the last frame, and undefined in the first frame that
 * asks: from then on the crowd notes the order of its rows.
 */
export function crowdPoses3D(mesh: SkinnedInstancedMesh3D): CrowdPoses3D | undefined {
  return mesh['readPoses']();
}

// The time visible at a seek or step, including before the first update.
function clipTime(time: number, duration: number, loop: boolean): number {
  if (duration <= 0) return 0;
  if (!loop) return Math.min(duration, Math.max(0, time));
  const at = time % duration;
  return at < 0 ? at + duration : at;
}

/** @internal Logical playback, independent of a camera's packed order. */
export interface CrowdPlayback3D {
  clip: number;
  time: number;
  second: number;
  secondTime: number;
  weight: number;
}

/** @internal Read a row as sampled, without advancing any other row. */
export function crowdPlayback3D(mesh: SkinnedInstancedMesh3D, index: number, out: CrowdPlayback3D): void {
  mesh['readPlayback'](index, out);
}

/** @internal Interpolate the two pairs of stored skin matrices for an attachment. */
export function crowdSkin3D(mesh: SkinnedInstancedMesh3D, index: number, bone: number, out: Float32Array): void {
  mesh['readSkin'](index, bone, out);
}

const FLOATS = 12; // per instance: two frames and a blend for each of two clips, and a bone rotation
const scratchSphere = new Float32Array(4);

/**
 * How many instances a draw of `mesh` submits: the instances `activeInstances3D` counts, or the prepared `drawCount`
 * of a crowd, and never more than the instance matrices, colors or crowd animation it draws from hold. Both renderers
 * size the instance upload and the draw by this one number, so the two cannot disagree when a caller assigns a
 * shorter color array; the native players of the runtime SDK count the same rows.
 */
export function drawnInstances3D(mesh: InstancedMesh3D): number {
  if (!(mesh instanceof SkinnedInstancedMesh3D)) return activeInstances3D(mesh);
  const colors = mesh.drawColors;
  return Math.min(
    mesh.drawCount,
    Math.floor(mesh.drawMatrices.length / 16),
    colors ? Math.floor(colors.length / mesh.instanceColorSize) : Number.POSITIVE_INFINITY,
    Math.floor(mesh.drawAnimation.length / FLOATS)
  );
}

/**
 * Many copies of one skinned mesh in a single draw call, each at its own
 * place in its own clip. The geometry needs `joints` and `weights`; the mesh
 * needs no skeleton, because poses come from the animation texture. Call
 * `update(deltaSeconds)` once per frame.
 *
 * An instance plays one clip, optionally blended with a second at a weight
 * you set (walk into run) or cross-faded from the one before. One bone,
 * `lookBone`, can be given an extra rotation per instance, as for heads that
 * turn toward something. Before each draw the instances outside the camera's
 * view may be left out of the draw arrays. `count` and its alias `total`
 * remain the number of active instances, and `drawCount` reports the visible range.
 */
export class SkinnedInstancedMesh3D extends InstancedMesh3D {
  readonly animations: AnimationTexture3D;
  #legacyAnimation: Float32Array | undefined;
  /** Four floats per logical instance: first frame, second frame, blend and bone count. */
  get instanceAnimation(): Float32Array {
    if (!this.#legacyAnimation) {
      this.#legacyAnimation = new Float32Array(this.capacity * 4);
      for (let i = 0; i < this.capacity; i++) this.writeLegacy(i, this.#legacyAnimation);
    }
    return this.#legacyAnimation;
  }
  /** Alias for the active instance count. */
  get total(): number {
    return this.count;
  }
  set total(value: number) {
    this.count = value;
  }
  /** Number of entries prepared for the current draw. */
  get drawCount(): number {
    return this.#drawCount;
  }
  /** Draw matrices in the prepared instance order. */
  get drawMatrices(): Float32Array {
    return this.#compacting ? this.#compactMatrices! : this.instanceMatrices;
  }
  /** Draw colors in the prepared instance order. */
  get drawColors(): Float32Array | undefined {
    return this.#compacting && this.instanceColors ? this.#compactColors : this.instanceColors;
  }
  /** Packed GPU animation data in the prepared instance order. */
  get drawAnimation(): Float32Array {
    return this.#compacting ? this.#compactAnimation! : this.#animation;
  }
  /** Enables view culling when a conservative posed radius is available. */
  cullInstances = true;
  /** Extra radius multiples retained around the view. Default 3. */
  cullPadding = 3;
  #cullRadius: number | undefined;
  /**
   * A sphere about the instance origin covering every used skin, morph and bone pose.
   * Without this authored bound, drawing keeps all instances.
   */
  get cullRadius(): number | undefined {
    return this.#cullRadius;
  }
  set cullRadius(value: number | undefined) {
    this.#cullRadius = value === undefined ? undefined : requirePositive3D(value, 'posed crowd culling radius');
  }
  #drawCount = 0;
  #compacting = false;
  #compactMatrices: Float32Array | undefined;
  #compactColors: Float32Array | undefined;
  #compactAnimation: Float32Array | undefined;
  #order: Uint32Array | undefined;
  #poses: CrowdPoses3D | undefined;
  readonly #animation: Float32Array;
  readonly #clip: Int32Array;
  readonly #time: Float32Array;
  readonly #speed: Float32Array;
  readonly #loop: Uint8Array;
  // The second clip of each instance: -1 for none.
  readonly #clipB: Int32Array;
  readonly #timeB: Float32Array;
  readonly #speedB: Float32Array;
  readonly #flagsB: Uint8Array; // bit 0: loop, bit 1: follow the first clip's phase
  readonly #weightB: Float32Array;
  readonly #fadeRate: Float32Array; // weight lost per second while cross-fading, 0 for a blend that stays
  #lookBone = -1;

  constructor(
    geometry: Geometry3D,
    material: Material3D | Material3D[],
    animations: AnimationTexture3D,
    capacity: number,
    instanceColorSize: 3 | 4 = 3
  ) {
    super(geometry, material, capacity, instanceColorSize);
    if (!(animations instanceof AnimationTexture3D)) throw new World3DError('WORLD3D_INPUT_INVALID', 'animations');
    if (!geometry.getAttribute('joints') || !geometry.getAttribute('weights'))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'geometry needs joints and weights');
    this.animations = animations;
    this.boundsScale = animations.reach;
    this.frustumCulled = false;
    const n = this.capacity;
    this.#animation = new Float32Array(n * FLOATS);
    this.#clip = new Int32Array(n);
    this.#time = new Float32Array(n);
    this.#speed = new Float32Array(n).fill(1);
    this.#loop = new Uint8Array(n).fill(1);
    this.#clipB = new Int32Array(n).fill(-1);
    this.#timeB = new Float32Array(n);
    this.#speedB = new Float32Array(n).fill(1);
    this.#flagsB = new Uint8Array(n);
    this.#weightB = new Float32Array(n);
    this.#fadeRate = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.#animation[i * FLOATS + 11] = 1;
      this.write(i);
    }
    this.compact(undefined);
    this.beforeRender = (camera: Camera3D) => this.compact(this.cullInstances ? camera : undefined);
  }
  /** The bone that per-instance rotations apply to, or -1. Vertices weighted to it turn about its joint; bones below it do not follow. */
  get lookBone(): number {
    return this.#lookBone;
  }
  set lookBone(bone: number) {
    if (!Number.isSafeInteger(bone) || bone < -1 || bone >= this.animations.boneCount)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'lookBone');
    this.#lookBone = bone;
    for (let i = 0; i < this.capacity; i++) this.write(i);
    this.compact(undefined);
  }
  /** Extra rotation of the look bone for one instance, as a quaternion in the mesh's own axes. */
  setBoneRotationAt(index: number, x: number, y: number, z: number, w: number): void {
    this.check(index);
    const o = index * FLOATS + 8,
      length = Math.hypot(x, y, z, w);
    if (!(length > 1e-9)) throw new World3DError('WORLD3D_INPUT_INVALID', 'rotation');
    this.#animation[o] = x / length;
    this.#animation[o + 1] = y / length;
    this.#animation[o + 2] = z / length;
    this.#animation[o + 3] = w / length;
  }
  /** Play a clip, by index or name, on one instance. */
  setClipAt(index: number, clip: number | string, options: InstanceClipOptions3D = {}): void {
    this.check(index);
    const resolved = this.resolve(clip),
      fade = requireFinite3D(options.fade ?? 0, 'fade'),
      time = requireFinite3D(options.time ?? 0, 'time'),
      speed = requireFinite3D(options.speed ?? 1, 'speed');
    if (fade > 0) {
      // The clip playing now becomes the second one and runs on while its weight drops to nothing.
      this.#clipB[index] = this.#clip[index]!;
      this.#timeB[index] = this.#time[index]!;
      this.#speedB[index] = this.#speed[index]!;
      this.#flagsB[index] = this.#loop[index]!;
      this.#weightB[index] = 1;
      this.#fadeRate[index] = 1 / fade;
    } else if (this.#fadeRate[index]! > 0) {
      this.#clipB[index] = -1;
      this.#weightB[index] = 0;
      this.#fadeRate[index] = 0;
    }
    this.#clip[index] = resolved;
    this.#time[index] = time;
    this.#speed[index] = speed;
    this.#loop[index] = options.loop === false ? 0 : 1;
    this.write(index);
  }
  /**
   * Blend a second clip into an instance at a weight from 0 to 1, until
   * changed: 0.3 shows 70% of its clip and 30% of this one. A weight of 0
   * removes the second clip.
   */
  setBlendAt(index: number, clip: number | string, weight: number, options: InstanceBlendOptions3D = {}): void {
    this.check(index);
    const amount = requireFinite3D(weight, 'weight');
    if (amount < 0 || amount > 1) throw new World3DError('WORLD3D_INPUT_INVALID', 'weight');
    if (amount === 0) {
      this.#clipB[index] = -1;
      this.#weightB[index] = 0;
      this.#fadeRate[index] = 0;
      this.write(index);
      return;
    }
    const resolved = this.resolve(clip),
      speed = requireFinite3D(options.speed ?? 1, 'speed');
    // Changing a standing blend's weight does not restart its clock. An independent
    // start time can be supplied on the step that detaches it from the first clip.
    const detach = (this.#flagsB[index]! & 2) !== 0 && options.sync === false && options.time !== undefined;
    if (this.#clipB[index] !== resolved || this.#fadeRate[index]! > 0 || detach) {
      this.#timeB[index] = requireFinite3D(options.time ?? 0, 'time');
      this.#clipB[index] = resolved;
    }
    this.#speedB[index] = speed;
    this.#flagsB[index] = (options.loop === false ? 0 : 1) | (options.sync === false ? 0 : 2);
    this.#weightB[index] = amount;
    this.#fadeRate[index] = 0;
    this.write(index);
  }
  clipAt(index: number): number {
    this.check(index);
    return this.#clip[index]!;
  }
  timeAt(index: number): number {
    this.check(index);
    return this.#time[index]!;
  }
  /** Weight of the instance's second clip, 0 when it has none. */
  blendAt(index: number): number {
    this.check(index);
    return this.#clipB[index]! < 0 ? 0 : this.#weightB[index]!;
  }
  setTimeAt(index: number, seconds: number): void {
    this.check(index);
    this.#time[index] = requireFinite3D(seconds, 'time');
    this.write(index);
  }
  setSpeedAt(index: number, speed: number): void {
    this.check(index);
    this.#speed[index] = requireFinite3D(speed, 'speed');
  }
  /** True once a clip that does not loop has reached its end. */
  isFinishedAt(index: number): boolean {
    this.check(index);
    return (
      this.#loop[index] === 0 &&
      (this.#speed[index]! >= 0
        ? this.#time[index]! >= this.animations.clips[this.#clip[index]!]!.duration
        : this.#time[index]! <= 0)
    );
  }
  /** Advance every instance by a time step in seconds. */
  update(deltaSeconds: number): void {
    const dt = requireFinite3D(deltaSeconds, 'deltaSeconds'),
      clips = this.animations.clips;
    for (let i = 0; i < Math.min(this.total, this.capacity); i++) {
      const duration = clips[this.#clip[i]!]!.duration;
      this.#time[i] = clipTime(this.#time[i]! + dt * this.#speed[i]!, duration, this.#loop[i] === 1);
      const second = this.#clipB[i]!;
      if (second >= 0) {
        const other = clips[second]!.duration,
          flags = this.#flagsB[i]!;
        if (!(flags & 2)) this.#timeB[i] = clipTime(this.#timeB[i]! + dt * this.#speedB[i]!, other, (flags & 1) === 1);
        if (this.#fadeRate[i]! > 0) {
          this.#weightB[i] = this.#weightB[i]! - this.#fadeRate[i]! * Math.abs(dt);
          if (this.#weightB[i]! <= 0) {
            this.#clipB[i] = -1;
            this.#weightB[i] = 0;
            this.#fadeRate[i] = 0;
          }
        }
      }
      this.write(i);
    }
    this.compact(undefined);
  }
  /**
   * Fill the drawn arrays from the instances a camera can see, or from all
   * of them without one. Rendering does this by itself.
   */
  compact(camera: Camera3D | undefined): void {
    const total = activeInstances3D(this),
      size = this.instanceColorSize,
      colors = this.instanceColors,
      m = this.instanceMatrices;
    let drawn = 0;
    // Camera compaction is shared by the shadow draw. Keep all casters
    // until shadow and camera lists can consume separate instance ranges.
    const live = liveCrowdRows3D(this);
    const cull = camera && this.#cullRadius !== undefined && !this.castShadow && Number.isFinite(this.cullPadding);
    if (cull || live) {
      this.#compacting = true;
      this.#compactMatrices ??= new Float32Array(this.capacity * 16);
      this.#compactAnimation ??= new Float32Array(this.capacity * FLOATS);
      if (colors) this.#compactColors ??= new Float32Array(this.capacity * size);
      if (cull) {
        this.updateWorldMatrix();
        camera.updateViewMatrices();
      }
      const world = this.matrixWorld,
        sphere = scratchSphere;
      const worldRadius = cull
        ? this.#cullRadius! * (1 + Math.max(0, this.cullPadding)) * affineScaleBound(world, 0)
        : 0;
      for (let i = 0; i < total; i++) {
        if (live?.has(i)) continue;
        if (!cull) {
          this.place(drawn++, i, size, colors);
          continue;
        }
        const o = i * 16;
        const x = m[o + 12]!,
          y = m[o + 13]!,
          z = m[o + 14]!;
        sphere[0] = world[0]! * x + world[4]! * y + world[8]! * z + world[12]!;
        sphere[1] = world[1]! * x + world[5]! * y + world[9]! * z + world[13]!;
        sphere[2] = world[2]! * x + world[6]! * y + world[10]! * z + world[14]!;
        sphere[3] = worldRadius * affineScaleBound(m, o);
        if (!Number.isFinite(sphere[3]) || frustumIntersectsSphere(camera.frustum, sphere))
          this.place(drawn++, i, size, colors);
      }
    } else {
      this.#compacting = false;
      drawn = total;
    }
    this.#drawCount = drawn;
    this.instanceVersion++;
  }
  override clone(): this {
    const copy = new SkinnedInstancedMesh3D(
      this.geometry,
      this.material,
      this.animations,
      this.capacity,
      this.instanceColorSize
    ) as this;
    copy.copyFrom(this);
    copy.total = this.total;
    copy.cullInstances = this.cullInstances;
    copy.cullPadding = this.cullPadding;
    copy.#cullRadius = this.#cullRadius;
    copy.instanceMatrices.set(this.instanceMatrices);
    copy.#animation.set(this.#animation);
    if (this.instanceColors) copy.instanceColors = this.instanceColors.slice();
    copy.#clip.set(this.#clip);
    copy.#time.set(this.#time);
    copy.#speed.set(this.#speed);
    copy.#loop.set(this.#loop);
    copy.#clipB.set(this.#clipB);
    copy.#timeB.set(this.#timeB);
    copy.#speedB.set(this.#speedB);
    copy.#flagsB.set(this.#flagsB);
    copy.#weightB.set(this.#weightB);
    copy.#fadeRate.set(this.#fadeRate);
    copy.#lookBone = this.#lookBone;
    copy.compact(undefined);
    return copy;
  }
  /** @internal */
  private readPoses(): CrowdPoses3D | undefined {
    const known = this.#order !== undefined || !this.#compacting;
    this.#order ??= new Uint32Array(this.capacity);
    const poses = (this.#poses ??= { animation: this.#animation, order: undefined });
    poses.order = this.#compacting ? this.#order : undefined;
    return known ? poses : undefined;
  }
  private place(slot: number, index: number, size: number, colors: Float32Array | undefined): void {
    if (this.#order) this.#order[slot] = index;
    // Avoid two or three temporary array views per row, per pass.
    for (let i = 0; i < 16; i++) this.#compactMatrices![slot * 16 + i] = this.instanceMatrices[index * 16 + i]!;
    for (let i = 0; i < FLOATS; i++) this.#compactAnimation![slot * FLOATS + i] = this.#animation[index * FLOATS + i]!;
    if (colors) for (let i = 0; i < size; i++) this.#compactColors![slot * size + i] = colors[index * size + i]!;
  }
  private resolve(clip: number | string): number {
    const resolved = typeof clip === 'string' ? this.animations.clipIndex(clip) : clip;
    if (!Number.isSafeInteger(resolved) || resolved < 0 || resolved >= this.animations.clips.length)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'clip');
    return resolved;
  }
  private check(index: number): void {
    if (!Number.isSafeInteger(index) || index < 0 || index >= this.capacity)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'instance index');
  }
  private readPlayback(index: number, out: CrowdPlayback3D): void {
    const clips = this.animations.clips;
    out.clip = this.#clip[index]!;
    out.time = clipTime(this.#time[index]!, clips[out.clip]!.duration, this.#loop[index] === 1);
    out.second = this.#clipB[index]!;
    out.weight = this.#weightB[index]!;
    out.secondTime =
      out.second < 0 ? 0 : clipTime(this.#timeB[index]!, clips[out.second]!.duration, (this.#flagsB[index]! & 3) === 1);
  }
  private readSkin(index: number, bone: number, out: Float32Array): void {
    const { data, stride } = this.animations,
      a = this.#animation,
      o = index * FLOATS;
    const a0 = (a[o]! * stride + bone) * 16,
      a1 = (a[o + 1]! * stride + bone) * 16,
      u = a[o + 2]!;
    const b0 = (a[o + 4]! * stride + bone) * 16,
      b1 = (a[o + 5]! * stride + bone) * 16,
      v = a[o + 6]!,
      w = a[o + 7]!;
    for (let i = 0; i < 16; i++) {
      const first = data[a0 + i]! * (1 - u) + data[a1 + i]! * u;
      const second = data[b0 + i]! * (1 - v) + data[b1 + i]! * v;
      out[i] = first * (1 - w) + second * w;
    }
  }
  private write(index: number): void {
    const a = this.#animation,
      o = index * FLOATS,
      second = this.#clipB[index]!;
    this.animations.framesAt(this.#clip[index]!, this.#time[index]!, this.#loop[index] === 1, a, o);
    // The fourth float carries two numbers every instance shares: matrices per frame and the look bone.
    a[o + 3] = this.animations.stride + 2048 * (this.#lookBone + 1);
    if (second >= 0) {
      // Setters and seeks publish a drawable pose too. A synced row follows the first
      // clip's folded phase, including its held end, even before the first update.
      const flags = this.#flagsB[index]!;
      if (flags & 2) {
        const clips = this.animations.clips,
          duration = clips[this.#clip[index]!]!.duration;
        const at = clipTime(this.#time[index]!, duration, this.#loop[index] === 1);
        this.#timeB[index] = duration > 0 ? (at / duration) * clips[second]!.duration : 0;
      }
      this.animations.framesAt(second, this.#timeB[index]!, (flags & 3) === 1, a, o + 4);
      a[o + 7] = this.#weightB[index]!;
    } else {
      a[o + 4] = a[o]!;
      a[o + 5] = a[o + 1]!;
      a[o + 6] = 0;
      a[o + 7] = 0;
    }
    if (this.#legacyAnimation) this.writeLegacy(index, this.#legacyAnimation);
  }
  private writeLegacy(index: number, target: Float32Array): void {
    const o = index * FLOATS,
      to = index * 4,
      data = this.#animation;
    if (this.#fadeRate[index]! > 0) {
      // The legacy four-float view can report only the nearest frame of each fading clip.
      target[to] = data[o + (data[o + 6]! < 0.5 ? 4 : 5)]!;
      target[to + 1] = data[o + (data[o + 2]! < 0.5 ? 0 : 1)]!;
      target[to + 2] = 1 - data[o + 7]!;
    } else {
      target[to] = data[o]!;
      target[to + 1] = data[o + 1]!;
      target[to + 2] = data[o + 2]!;
    }
    target[to + 3] = this.animations.boneCount;
  }
}
/** A baked skin can extend beyond the available sphere, including when a bone scales in place. */
export function worldRenderSphere3D(mesh: Mesh3D): Float32Array | undefined {
  return mesh instanceof SkinnedInstancedMesh3D ? undefined : mesh.worldBoundingSphere;
}

/** Makes many skinned instances of one mesh, each playing baked clips from an animation texture. */
export function createSkinnedInstancedMesh3D(
  geometry: Geometry3D,
  material: Material3D | Material3D[],
  animations: AnimationTexture3D,
  capacity: number,
  instanceColorSize: 3 | 4 = 3
): SkinnedInstancedMesh3D {
  return new SkinnedInstancedMesh3D(geometry, material, animations, capacity, instanceColorSize);
}

// A crowd row keeps time even while a rig stands in for it. The choice
// belongs to the simulation step, before any camera or shadow list is built.
/** A dedicated live rig at the rest pose used to bake the crowd. Keep the hierarchy and binding fixed. */
export interface CrowdHandoffOptions3D {
  readonly crowd: SkinnedInstancedMesh3D;
  /** Logical row in the crowd, not a row in a camera's compacted draw. */
  readonly index: number;
  /** The rig's root supplies the placement. Put it outside the crowd and use a separate root per actor. */
  readonly root: Object3D;
  /** The live skinned mesh. Its skeleton order and bind space must match the bake. */
  readonly mesh: Mesh3D;
  /** The source clips, in bake order. */
  readonly clips: readonly AnimationClip3D[];
  /** Keep the live mixer's rotations whenever both clips contribute, including during a fade. Default false. */
  readonly keepLiveWhileBlending?: boolean;
}

/** Why a requested crowd draw kept the live rig. */
export type CrowdHandoffReason3D =
  | 'blend'
  | 'inactive'
  | 'attachments'
  | 'animated-placement'
  | 'visibility'
  | 'material'
  | 'instance-color'
  | 'vertex-colors'
  | 'uv1'
  | 'tangent'
  | 'morphs'
  | 'transform';

/** One logical actor with a choice of two renderings and one playback clock. */
export interface CrowdHandoff3D {
  /** The last choice, initially live. */
  readonly mode: 'live' | 'baked';
  /** Present only when a baked request fell back to the rig. */
  readonly reason: CrowdHandoffReason3D | undefined;
  /** Call after setting or advancing the crowd, once before drawing any view. Returns the actual choice. */
  sync(mode: 'live' | 'baked'): 'live' | 'baked';
  /** Write a bone's world matrix in the chosen pose for a separate attachment, after sync. */
  boneWorld(bone: number, out: Float32Array): Float32Array;
  /** Release the row and restore its placement, the rig's rest pose and original visibility. Time stays advanced. */
  dispose(): void;
}

const rigs = new WeakSet<Object3D>();
const rows = new WeakMap<SkinnedInstancedMesh3D, Set<number>>();

function within(node: Object3D, root: Object3D): boolean {
  for (let at: Object3D | undefined = node; at; at = at.parent) if (at === root) return true;
  return false;
}

// Recheck mutable material fields, including coordinate sets that can change without a material version bump.
function unsupported(
  crowd: SkinnedInstancedMesh3D,
  index: number,
  root: Object3D,
  mesh: Mesh3D
): CrowdHandoffReason3D | undefined {
  if (index >= activeInstances3D(crowd)) return 'inactive';
  // The handoff owns root.visible, but it must respect hidden parents and a rig that hides its own mesh.
  for (let at: Object3D | undefined = mesh; at; at = at.parent) if (at !== root && !at.visible) return 'visibility';
  for (let at: Object3D | undefined = crowd; at; at = at.parent) if (!at.visible) return 'visibility';
  if (
    crowd.pickable !== mesh.pickable ||
    crowd.layers !== mesh.layers ||
    crowd.castShadow !== mesh.castShadow ||
    crowd.receiveShadow !== mesh.receiveShadow ||
    mesh.cullDistance !== Infinity ||
    crowd.renderOrder !== mesh.renderOrder
  )
    return 'visibility';
  const colors = crowd.instanceColors,
    size = crowd.instanceColorSize;
  if (colors) for (let i = 0; i < size; i++) if (colors[index * size + i] !== 1) return 'instance-color';
  const geometry = mesh.geometry;
  const morphs = geometry.morphTargets.length;
  if (
    morphs !== crowd.geometry.morphTargets.length ||
    morphs !== crowd.animations.morphCount ||
    morphs > Math.min(crowd.maxMorphInfluences, mesh.maxMorphInfluences)
  )
    return 'morphs';
  const count = Array.isArray(mesh.material) ? mesh.material.length : 1;
  if (count !== (Array.isArray(crowd.material) ? crowd.material.length : 1)) return 'material';
  for (let i = 0; i < count; i++) {
    const material = mesh.materialAt(i);
    if (material !== crowd.materialAt(i)) return 'material';
    if (material.vertexColors && geometry.getAttribute('color')) return 'vertex-colors';
    // Anisotropic highlights follow authored tangents. A baked draw can only reconstruct a frame from UVs.
    if (material.extension?.program.needs.includes('tangent') && geometry.getAttribute('tangent')) return 'tangent';
    if (
      geometry.getAttribute('uv1') &&
      (material.emissiveMap?.channel === 1 || material.lightMap?.channel === 1 || material.occlusionMap?.channel === 1)
    )
      return 'uv1';
  }
  return undefined;
}

/**
 * Hand one actor between a live mixer and an instance. Drive time, rate, looping, fades and blends on the crowd
 * in both modes. A live row is omitted when the crowd compacts, including when it draws every shadow caster.
 * A baked row follows the mesh's world transform. Matrix interpolation can differ from the live mixer's rotations.
 * Use boneWorld for props outside the root. Additional renderables under it keep the actor live.
 */
export function createCrowdHandoff3D(options: CrowdHandoffOptions3D): CrowdHandoff3D {
  const { root, mesh, crowd, index, clips, keepLiveWhileBlending } = options;
  if (
    !(root instanceof Object3D) ||
    !(mesh instanceof Mesh3D) ||
    mesh.isInstanced ||
    !(crowd instanceof SkinnedInstancedMesh3D) ||
    crowd.skeleton ||
    crowd.lookBone !== -1 ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= crowd.capacity
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd handoff');
  const skeleton = mesh.skeleton,
    table = crowd.animations;
  if (
    !skeleton ||
    skeleton.bones.length !== table.boneCount ||
    !Array.isArray(clips) ||
    clips.length !== table.clips.length ||
    !table.clips.every((entry, i) => entry.name === clips[i]?.name && entry.duration === clips[i]?.duration)
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd handoff needs the baked skeleton and clips');
  if (
    !within(mesh, root) ||
    within(crowd, root) ||
    within(root, crowd) ||
    skeleton.bones.some(bone => !within(bone, root))
  )
    throw new World3DError('WORLD3D_HIERARCHY_INVALID', 'crowd handoff needs a separate complete rig');
  const claimed = rows.get(crowd) ?? new Set<number>();
  if (rigs.has(root) || claimed.has(index))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd row or rig already in use');

  // A baked pose is relative to its mesh. It cannot reproduce motion on the way to that mesh.
  const placement = new Set<string>();
  for (let at: Object3D | undefined = mesh; at; at = at.parent) {
    if (at.name) placement.add(at.name);
    if (at === root) break;
  }
  const moves = clips.map((clip: AnimationClip3D) =>
    clip.tracks.some(track => track.path !== 'weights' && placement.has(track.targetName))
  );
  let attachments = false;
  root.traverse(node => {
    if ((node.kind === 'mesh' && node !== mesh) || node.kind === 'light') attachments = true;
  });

  const visible = root.visible,
    original = crowd.instanceMatrices.slice(index * 16, index * 16 + 16);
  let mixer: AnimationMixer3D | undefined;
  const local = new Float32Array(16),
    pose = new Float32Array(16);
  const sockets = new Map<number, Float32Array>();
  const clock: CrowdPlayback3D = { clip: 0, time: 0, second: -1, secondTime: 0, weight: 0 };
  let mode: 'live' | 'baked' = 'live',
    reason: CrowdHandoffReason3D | undefined,
    disposed = false;
  let first: AnimationClip3D | undefined, second: AnimationClip3D | undefined;

  function sample(mixer: AnimationMixer3D, clip: AnimationClip3D, time: number, weight: number): void {
    const action = mixer.clipAction(clip);
    action.time = time;
    action.weight = weight;
    action.paused = true;
    action.play();
  }

  function poseRig(): void {
    // restorePose covers every channel ever bound, even after uncache. Restore only the previous
    // contributors, then rebind when their set changes so retired tracks release their targets.
    const a = clock.weight < 1 ? clips[clock.clip] : undefined,
      b = clock.weight > 0 ? clips[clock.second] : undefined;
    mixer?.restorePose();
    if (!mixer || first !== a || second?.tracks !== b?.tracks) {
      mixer = new AnimationMixer3D(root);
      first = a;
      // A fade can use two different times of the same clip. The mixer keys actions by clip identity.
      second = b && { name: b.name, duration: b.duration, tracks: b.tracks };
    }
    if (first) sample(mixer, first, clock.time, 1 - clock.weight);
    if (second) sample(mixer, second, clock.secondTime, clock.weight);
    mixer.update(0);
  }

  function prepare(): CrowdHandoffReason3D | undefined {
    // Two posed matrices blend differently from two local rotations, even at the exact stored frames.
    if (keepLiveWhileBlending && clock.weight > 0 && clock.weight < 1) return 'blend';
    if (attachments) return 'attachments';
    if ((clock.weight < 1 && moves[clock.clip]) || (clock.weight > 0 && moves[clock.second]))
      return 'animated-placement';
    const mismatch = unsupported(crowd, index, root, mesh);
    if (mismatch) return mismatch;
    crowd.updateWorldMatrix();
    if (!mat4Invert(local, crowd.matrixWorld)) return 'transform';
    if (mixer) {
      mixer.restorePose();
      mixer = undefined;
    }
    mesh.updateWorldMatrix();
    mat4Multiply(local, local, mesh.matrixWorld);
    crowd.setMatrixAt(index, local);
    return undefined;
  }

  function sync(request: 'live' | 'baked'): 'live' | 'baked' {
    if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'crowd handoff');
    if (
      (request !== 'live' && request !== 'baked') ||
      crowd.lookBone !== -1 ||
      crowd.skeleton ||
      mesh.skeleton !== skeleton
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd handoff needs an unchanged rig without lookBone');
    crowdPlayback3D(crowd, index, clock);
    reason = request === 'baked' ? prepare() : undefined;
    mode = reason ? 'live' : request;
    if (mode === 'live') poseRig();
    setCrowdLive3D(crowd, index, mode === 'live');
    root.visible = mode === 'live';
    return mode;
  }

  sync('live');
  claimed.add(index);
  rows.set(crowd, claimed);
  rigs.add(root);
  return {
    get mode() {
      return mode;
    },
    get reason() {
      return reason;
    },
    sync,
    boneWorld(bone, out) {
      if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'crowd handoff');
      if (
        !Number.isSafeInteger(bone) ||
        bone < 0 ||
        bone >= table.boneCount ||
        !(out instanceof Float32Array) ||
        out.length < 16
      )
        throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd handoff bone or output');
      if (mode === 'live') {
        const node = skeleton.bones[bone]!;
        node.updateWorldMatrix();
        mat4Copy(out, node.matrixWorld);
      } else {
        // Undo the right factors of inverse(meshWorld) * boneWorld * inverseBind * bindMatrix.
        let socket = sockets.get(bone);
        if (!socket) {
          socket = new Float32Array(16);
          if (
            !mat4Invert(socket, mesh.bindMatrix) ||
            !mat4Invert(pose, skeleton.inverseBindMatrices.subarray(bone * 16, bone * 16 + 16))
          )
            throw new World3DError('WORLD3D_INPUT_INVALID', 'crowd attachment needs invertible bind matrices');
          mat4Multiply(socket, socket, pose);
          sockets.set(bone, socket);
        }
        crowdSkin3D(crowd, index, bone, pose);
        mat4Multiply(out, mesh.matrixWorld, pose);
        mat4Multiply(out, out, socket);
      }
      return out;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer?.restorePose();
      root.visible = visible;
      crowd.setMatrixAt(index, original);
      setCrowdLive3D(crowd, index, false);
      rigs.delete(root);
      claimed.delete(index);
    }
  };
}
