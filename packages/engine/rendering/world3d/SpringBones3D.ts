// SPDX-License-Identifier: Apache-2.0
// Secondary movement of hair, sleeves, skirts and ribbons: chains of joints whose ends are points that fall, trail
// and swing, are drawn back to the animated pose by a spring, and stay out of spheres and capsules on the body.
// The points move in steps of fixed length, and what drives them is read at the time of each step, so the result
// does not depend on the frame rate; the pose shown lies between the last two steps. A step solves each chain from
// the root to the tip, keeping every link at its length, with the velocity correction for the pull of the links
// below from M. Mueller, T.-Y. Kim and N. Chentanez, "Fast Simulation of Inextensible Hair and Fur" (VRIPHYS 2012).
// Spring, damping and air drag are solved implicitly, which holds for any stiffness.
import { World3DError, requireFinite3D } from './core3D.js';
import { Object3D } from './Object3D.js';
import { quatMultiply, vec3TransformQuat } from './math3D.js';
import type { PoseStep3D } from './PoseStack3D.js';
import {
  findJoint3D,
  invalidPose3D,
  quatConjugate,
  requireShare3D,
  requireVector3D,
  worldTurn3D
} from './poseMath3D.js';

/** The most chains, links in all, and colliders of one set of spring bones. */
export const SPRING_BONES3D_LIMITS = Object.freeze({ maxChains: 1024, maxLinks: 8192, maxColliders: 64 } as const);

/** A sphere or a capsule on the body that chains stay out of. */
export interface SpringCollider3D {
  /** The joint it moves with. */
  readonly joint: Object3D | string;
  readonly radius: number;
  /** One end of the capsule's core, or the sphere's center, in the joint's own axes. Defaults to the joint. */
  readonly start?: ArrayLike<number>;
  /** The other end. Without one it is a sphere. */
  readonly end?: ArrayLike<number>;
}
/** How a chain moves. Every value may be changed later with `tune`. */
export interface SpringTuning3D {
  /** The pull back to the animated pose, in 1/s²: 0 hangs free, 40 is loose hair, 1000 holds a style up. Defaults to 40. */
  readonly stiffness?: number;
  /** How quickly swinging dies out, in 1/s, against the joint the link hangs from. Defaults to 3. */
  readonly damping?: number;
  /** How strongly the air holds it, in 1/s: it trails when the character moves and follows the wind. Defaults to 1. */
  readonly drag?: number;
  /** The share of gravity it feels. A style modelled as it hangs needs less. Defaults to 1. */
  readonly gravity?: number;
  /** The radius of the links against colliders, in the units of the rig. Defaults to 0.01. */
  readonly radius?: number;
  /** The share of sliding speed lost on a collider. Defaults to 0.2. */
  readonly friction?: number;
  /** The furthest a link may turn from its animated direction, in radians. Defaults to no limit. */
  readonly maxAngle?: number;
}
/** A chain of joints: a strand of hair, a ribbon, one strip of a skirt. */
export interface SpringChain3D extends SpringTuning3D {
  /** The first joint that swings. It stays where its parent holds it. */
  readonly root: Object3D | string;
  /** The last joint. Defaults to following single children down from the root. */
  readonly end?: Object3D | string;
  /** How far the last joint reaches past itself, so that it swings too; 0 ends at it. Defaults to the link before. */
  readonly tip?: number;
  /** The colliders this chain stays out of, from those of the set. Defaults to all of them. */
  readonly colliders?: readonly SpringCollider3D[];
  /**
   * The root of the chain beside this one, when both are strips of one piece of cloth. Links of the same number then
   * stay about as they lie to each other in the rest pose, so that strips neither part nor pass each other. Let the
   * last strip name the first to close a skirt.
   */
  readonly beside?: Object3D | string;
}
/** The chains of a character, what they stay out of, and the forces on them. */
export interface SpringBonesOptions3D {
  readonly chains: readonly SpringChain3D[];
  readonly colliders?: readonly SpringCollider3D[];
  /** World acceleration. Defaults to 9.81 down. */
  readonly gravity?: ArrayLike<number>;
  /** World velocity of the air. Defaults to still. */
  readonly wind?: ArrayLike<number>;
  /** How far the wind gusts and wavers, as a share of its speed. Defaults to 0.4. */
  readonly turbulence?: number;
  /** Steps a second, 10 to 240, or 0 to hold the shape. Defaults to 60. */
  readonly rate?: number;
  /** The share of the character's own travel the chains feel, 0 to 1. Defaults to 1. */
  readonly travel?: number;
  /** A character that moves further than this in one update was put there: the chains go along. Defaults to 2. */
  readonly teleportDistance?: number;
  /** The most steps in one update; the chains are carried over the rest of a longer frame. Defaults to 4. */
  readonly maxSteps?: number;
}

const TUNING = 7;
// A share below one of the correction the paper applies in full keeps long loose chains from gaining speed.
const PULL = 0.85;
/** How far a link may stray from its place beside its neighbour, as a share of the distance between them. */
const SLACK = 0.4;
/** Steps from the rest pose to the pose a character starts in. */
const SETTLING = 12;
/** Below this rate, for characters far away, a leg moves so far in a step that holding links out of it makes them jump. */
const CLOSE_RATE = 30;
const REST_VECTOR = new Float64Array(3);
const REST_TURN = new Float64Array(4);
const WAVE = Float64Array.from({ length: 257 }, (_, i) => Math.sin((i / 256) * 2 * Math.PI));
/** Sine from a table, for wind: exactness does not show. */
function wave(phase: number): number {
  const turns = phase * (1 / (2 * Math.PI)),
    at = (turns - Math.floor(turns)) * 256,
    i = at | 0,
    low = WAVE[i]!;
  return low + (WAVE[i + 1]! - low) * (at - i);
}
/** Position, unit rotation and scale from a world matrix, into eight numbers. The scale is taken as uniform. */
function readFrame(out: Float64Array, at: number, m: Float32Array): void {
  const scale = Math.sqrt(m[0]! * m[0]! + m[1]! * m[1]! + m[2]! * m[2]!),
    k = scale > 0 ? 1 / scale : 0,
    m00 = m[0]! * k,
    m10 = m[1]! * k,
    m20 = m[2]! * k,
    m01 = m[4]! * k,
    m11 = m[5]! * k,
    m21 = m[6]! * k,
    m02 = m[8]! * k,
    m12 = m[9]! * k,
    m22 = m[10]! * k,
    trace = m00 + m11 + m22;
  let x: number, y: number, z: number, w: number;
  if (trace > 0) {
    w = 1 + trace;
    x = m21 - m12;
    y = m02 - m20;
    z = m10 - m01;
  } else if (m00 > m11 && m00 > m22) {
    x = 1 + m00 - m11 - m22;
    w = m21 - m12;
    y = m01 + m10;
    z = m02 + m20;
  } else if (m11 > m22) {
    y = 1 + m11 - m00 - m22;
    w = m02 - m20;
    x = m01 + m10;
    z = m12 + m21;
  } else {
    z = 1 + m22 - m00 - m11;
    w = m10 - m01;
    x = m02 + m20;
    y = m12 + m21;
  }
  const n = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  out[at] = m[12]!;
  out[at + 1] = m[13]!;
  out[at + 2] = m[14]!;
  // The same side of the sphere as the frame before, so that steps between the two take the short way.
  const s = out[at + 3]! * x + out[at + 4]! * y + out[at + 5]! * z + out[at + 6]! * w < 0 ? -n : n;
  out[at + 3] = x * s;
  out[at + 4] = y * s;
  out[at + 5] = z * s;
  out[at + 6] = w * s;
  out[at + 7] = scale;
}

/** The spring bones of one character. Create them in the rest pose; update them after everything else has moved it. */
export class SpringBones3D implements PoseStep3D {
  readonly root: Object3D;
  /** World acceleration, and the velocity of the air. Write to them freely. */
  readonly gravity = new Float64Array([0, -9.81, 0]);
  readonly wind = new Float64Array(3);
  turbulence: number;
  travel: number;
  teleportDistance: number;
  /** 0 shows the animation and costs nothing, 1 the springs. */
  weight = 1;
  /** World positions of the far ends of the links after the last step, three numbers each, chain after chain. */
  readonly points: Float64Array;
  readonly chainCount: number;
  readonly linkCount: number;
  readonly #maxSteps: number;
  #rate = 60;

  // ---- what the rig is made of
  readonly #bones: readonly Object3D[];
  readonly #first: Int32Array;
  readonly #parentOf: Int32Array;
  readonly #parents: readonly Object3D[];
  readonly #offsets: Float64Array;
  readonly #lengths: Float64Array;
  readonly #reach: Float64Array;
  readonly #tuning: Float64Array;
  readonly #colliderNodes: readonly Object3D[];
  readonly #colliderShape: Float64Array;
  readonly #listed: Uint8Array;
  readonly #clearance: Float32Array;
  /** The parent joints and the colliders in the axes of the character, as they were in the rest pose. */
  readonly #framesRest: Float64Array;
  readonly #endsRest: Float64Array;
  readonly #rootTurn = new Float64Array(4);
  /** Links side by side in one cloth: their indices, parent joint and chain, and how the second lies at rest. */
  readonly #pairs: Int32Array;
  readonly #beside: Float64Array;

  // ---- what drives it, now and at the last update
  readonly #frames: Float64Array;
  readonly #framesBefore: Float64Array;
  readonly #framesAt: Float64Array;
  readonly #ends: Float64Array;
  readonly #endsBefore: Float64Array;
  readonly #capsules: Float64Array;
  readonly #rootPlace = new Float64Array(3);
  readonly #rootBefore = new Float64Array(3);
  readonly #rootAt = new Float64Array(3);
  readonly #local: Float64Array;

  // ---- the moving points
  readonly #velocity: Float64Array;
  readonly #anchors: Float64Array;
  readonly #shape: Float64Array;
  readonly #shapeBefore: Float64Array;
  readonly #held: Float32Array;
  readonly #near: Int32Array;
  readonly #nearCount: Int32Array;
  readonly #shown: Float64Array;
  #late = 0;
  #time = 0;
  #fresh = true;
  #resting = false;
  #applied = false;

  constructor(root: Object3D, options: SpringBonesOptions3D) {
    if (!(root instanceof Object3D)) invalidPose3D('spring bones root');
    if (!Array.isArray(options?.chains) || options.chains.length === 0) invalidPose3D('spring bones chains');
    if (options.chains.length > SPRING_BONES3D_LIMITS.maxChains)
      throw new World3DError('WORLD3D_BUDGET', 'spring chains');
    this.root = root;
    if (options.gravity) {
      requireVector3D(options.gravity, 'spring bones gravity');
      this.gravity.set(options.gravity);
    }
    if (options.wind) {
      requireVector3D(options.wind, 'spring bones wind');
      this.wind.set(options.wind);
    }
    this.turbulence = requireFinite3D(options.turbulence ?? 0.4, 'spring bones turbulence');
    this.travel = requireShare3D(options.travel ?? 1, 'spring bones travel');
    this.teleportDistance = options.teleportDistance ?? 2;
    this.#maxSteps = options.maxSteps ?? 4;
    if (!(this.teleportDistance > 0)) invalidPose3D('spring bones teleportDistance must be positive');
    if (!Number.isInteger(this.#maxSteps) || this.#maxSteps < 1 || this.#maxSteps > 16)
      invalidPose3D('spring bones maxSteps must be from 1 to 16');
    this.rate = options.rate ?? 60;

    const colliders = options.colliders ?? [],
      k = colliders.length;
    if (k > SPRING_BONES3D_LIMITS.maxColliders) throw new World3DError('WORLD3D_BUDGET', 'spring colliders');
    this.#colliderShape = new Float64Array(k * 7);
    this.#colliderNodes = colliders.map((collider, i) => {
      const start = collider.start ?? [0, 0, 0],
        end = collider.end ?? start;
      requireVector3D(start, 'spring collider start');
      requireVector3D(end, 'spring collider end');
      if (!(collider.radius > 0 && Number.isFinite(collider.radius))) invalidPose3D('spring collider radius');
      this.#colliderShape.set([start[0]!, start[1]!, start[2]!, end[0]!, end[1]!, end[2]!, collider.radius], i * 7);
      return findJoint3D(root, collider.joint, 'spring collider joint');
    });

    const chains = options.chains.length,
      bones: Object3D[] = [],
      taken = new Set<Object3D>(),
      parents: Object3D[] = [],
      offsets: number[] = [],
      lengths: number[] = [];
    this.#first = new Int32Array(chains + 1);
    this.#parentOf = new Int32Array(chains);
    this.#reach = new Float64Array(chains);
    this.#tuning = new Float64Array(chains * TUNING);
    this.#listed = new Uint8Array(chains * k);
    options.chains.forEach((chain, c) => {
      const joints = this.#jointsOf(chain),
        parent = joints[0]!.parent!;
      for (const joint of joints) {
        if (taken.has(joint)) invalidPose3D('spring chains share the joint ' + (joint.name || joint.id));
        taken.add(joint);
      }
      if (!parents.includes(parent)) parents.push(parent);
      this.#parentOf[c] = parents.indexOf(parent);
      let scale = 1,
        last = 0;
      const add = (joint: Object3D, x: number, y: number, z: number, length: number): void => {
        bones.push(joint);
        offsets.push(x, y, z);
        lengths.push(length);
        this.#reach[c]! += length;
      };
      joints.forEach((joint, i) => {
        const s = joint.scale[0]!;
        if (!(s > 0) || s !== joint.scale[1] || s !== joint.scale[2])
          invalidPose3D('a spring chain joint needs positive uniform scale');
        scale *= s;
        const next = joints[i + 1];
        if (next) {
          const [x, y, z] = next.position as unknown as [number, number, number],
            size = Math.hypot(x, y, z);
          if (!(size > 1e-6)) invalidPose3D('spring chain joints lie on each other at ' + (next.name || next.id));
          last = size * scale;
          add(joint, x / size, y / size, z / size, last);
          return;
        }
        // Past the last joint: on in the direction the link above it has, in this joint's own axes.
        const tip = chain.tip === undefined ? last : requireFinite3D(chain.tip, 'spring chain tip') * scale;
        if (tip < 0) invalidPose3D('spring chain tip');
        if (tip === 0) {
          if (i === 0) invalidPose3D('a spring chain of one joint needs a tip length');
          return;
        }
        const p = joint.position,
          size = Math.hypot(p[0]!, p[1]!, p[2]!),
          q = joint.quaternion;
        if (!(size > 1e-6)) invalidPose3D('a spring chain needs an offset from its parent to point its tip');
        const x = p[0]! / size,
          y = p[1]! / size,
          z = p[2]! / size,
          tx = 2 * (q[2]! * y - q[1]! * z),
          ty = 2 * (q[0]! * z - q[2]! * x),
          tz = 2 * (q[1]! * x - q[0]! * y);
        add(
          joint,
          x + q[3]! * tx - (q[1]! * tz - q[2]! * ty),
          y + q[3]! * ty - (q[2]! * tx - q[0]! * tz),
          z + q[3]! * tz - (q[0]! * ty - q[1]! * tx),
          tip
        );
      });
      this.#first[c + 1] = bones.length;
      for (let i = 0; i < k; i++) this.#listed[c * k + i] = chain.colliders ? 0 : 1;
      for (const collider of chain.colliders ?? []) {
        const at = colliders.indexOf(collider);
        if (at < 0) invalidPose3D('a spring chain names a collider that the set does not have');
        this.#listed[c * k + at] = 1;
      }
    });
    const links = bones.length;
    if (links > SPRING_BONES3D_LIMITS.maxLinks) throw new World3DError('WORLD3D_BUDGET', 'spring links');
    this.chainCount = chains;
    this.linkCount = links;
    this.#bones = bones;
    this.#parents = parents;
    this.#offsets = Float64Array.from(offsets);
    this.#lengths = Float64Array.from(lengths);
    this.#frames = new Float64Array(parents.length * 8);
    this.#framesBefore = new Float64Array(parents.length * 8);
    this.#framesAt = new Float64Array(parents.length * 7);
    this.#ends = new Float64Array(k * 7);
    this.#endsBefore = new Float64Array(k * 7);
    this.#capsules = new Float64Array(k * 8);
    this.#local = new Float64Array(links * 4);
    this.points = new Float64Array(links * 3);
    this.#velocity = new Float64Array(links * 3);
    this.#anchors = new Float64Array(chains * 3);
    this.#shape = new Float64Array(links * 3);
    this.#shapeBefore = new Float64Array(links * 3);
    this.#held = new Float32Array(links * 4);
    this.#near = new Int32Array(chains * k);
    this.#nearCount = new Int32Array(chains);
    this.#shown = new Float64Array(k * 8);
    for (let c = 0; c < chains; c++) this.#tune(c, options.chains[c]!, true);

    // Hair that grows from inside a head cannot leave it: from the root to where the chain first comes out, each link
    // may be as deep in that collider as it is at rest. Past that point it is held out like any other.
    this.#clearance = new Float32Array(links * k).fill(1);
    this.#read();
    this.#pose();
    this.#between(1);
    this.#framesRest = new Float64Array(this.#frames.length);
    this.#endsRest = new Float64Array(this.#ends.length);
    this.#turnRest(true);
    this.#anchor(this.#anchors);
    const pairs: number[] = [],
      beside: number[] = [];
    options.chains.forEach((chain, c) => {
      if (chain.beside === undefined) return;
      const other = findJoint3D(root, chain.beside, 'spring chain beside'),
        d = this.#first.subarray(0, chains).findIndex(at => bones[at] === other);
      if (d < 0 || d === c) invalidPose3D('a spring chain lies beside the root of another chain of the set');
      const from = this.#first[c]!,
        by = this.#first[d]!,
        count = Math.min(this.#first[c + 1]! - from, this.#first[d + 1]! - by),
        shape = this.#shape,
        p = bones[from]!.position,
        q = bones[by]!.position;
      if (this.#parentOf[c] !== this.#parentOf[d]) invalidPose3D('spring chains side by side hang from one joint');
      for (let i = 0; i < count; i++) {
        pairs.push(from + i, by + i, this.#parentOf[c]!, c);
        for (let axis = 0; axis < 3; axis++)
          beside.push(shape[(by + i) * 3 + axis]! + q[axis]! - shape[(from + i) * 3 + axis]! - p[axis]!);
      }
    });
    this.#pairs = Int32Array.from(pairs);
    this.#beside = Float64Array.from(beside);
    for (let c = 0; c < chains; c++) {
      const radius = this.#tuning[c * TUNING + 4]! * this.#frames[this.#parentOf[c]! * 8 + 7]!;
      for (let j = 0; j < k; j++) {
        if (this.#depth(this.#anchors, c, j, radius) >= 1) continue;
        for (let i = this.#first[c]!; i < this.#first[c + 1]!; i++) {
          const share = this.#depth(this.points, i, j, radius);
          if (share >= 1) break;
          this.#clearance[i * k + j] = share;
        }
      }
    }
  }
  /** The distance of a point from a collider's core, as a share of the distance it is held at. */
  #depth(points: Float64Array, i: number, collider: number, radius: number): number {
    const capsules = this.#capsules,
      o = collider * 8,
      x = points[i * 3]! - capsules[o]!,
      y = points[i * 3 + 1]! - capsules[o + 1]!,
      z = points[i * 3 + 2]! - capsules[o + 2]!,
      dx = capsules[o + 3]!,
      dy = capsules[o + 4]!,
      dz = capsules[o + 5]!,
      t = Math.min(1, Math.max(0, (x * dx + y * dy + z * dz) * capsules[o + 6]!));
    return Math.hypot(x - dx * t, y - dy * t, z - dz * t) / (capsules[o + 7]! + radius);
  }
  #jointsOf(chain: SpringChain3D): Object3D[] {
    const start = findJoint3D(this.root, chain?.root, 'spring chain root'),
      joints: Object3D[] = [];
    if (!start.parent || start === this.root) invalidPose3D('a spring chain root needs a parent below the character');
    if (chain.end !== undefined) {
      const end = findJoint3D(this.root, chain.end, 'spring chain end');
      let node: Object3D | undefined = end;
      for (; node && node !== start; node = node.parent) joints.unshift(node);
      if (!node) invalidPose3D('the end of a spring chain must be below its root');
      joints.unshift(start);
    } else
      for (let node: Object3D | undefined = start; node; ) {
        joints.push(node);
        const next: Object3D[] = node.children.filter(child => child.kind === start.kind);
        if (next.length > 1)
          invalidPose3D('the spring chain branches at ' + (node.name || node.id) + ': give its end joint');
        node = next[0];
      }
    return joints;
  }

  get rate(): number {
    return this.#rate;
  }
  /**
   * Steps a second. Lower it with distance: the look stays close and the cost falls with it. 0 holds each chain in
   * the shape it has, still following its parent joint, for the price of writing it. Below 30 a body part that moves
   * fast shows through a chain for a moment.
   */
  set rate(value: number) {
    if (value !== 0 && !(value >= 10 && value <= 240)) invalidPose3D('spring bones rate must be 0, or 10 to 240');
    if (value > 0) this.#late = Math.min(this.#late, 1 / value);
    this.#rate = value;
  }
  /** Change how a chain moves; what is left out stays as it is. */
  tune(chain: number, tuning: SpringTuning3D): void {
    if (!Number.isInteger(chain) || chain < 0 || chain >= this.chainCount) invalidPose3D('spring chain index');
    this.#tune(chain, tuning, false);
  }
  #tune(chain: number, tuning: SpringTuning3D, defaults: boolean): void {
    const at = chain * TUNING,
      all = this.#tuning,
      put = (i: number, value: number | undefined, otherwise: number, what: string, most = Infinity): void => {
        if (value === undefined) {
          if (defaults) all[at + i] = otherwise;
          return;
        }
        if (typeof value !== 'number' || !(value >= 0 && value <= most)) invalidPose3D('spring chain ' + what);
        all[at + i] = value;
      };
    put(0, tuning.stiffness, 40, 'stiffness', 1e6);
    put(1, tuning.damping, 3, 'damping', 1e4);
    put(2, tuning.drag, 1, 'drag', 1e4);
    put(4, tuning.radius, 0.01, 'radius', 1e4);
    put(5, tuning.friction, 0.2, 'friction', 1);
    put(6, tuning.maxAngle === undefined ? undefined : Math.min(tuning.maxAngle, Math.PI), Math.PI, 'maxAngle');
    if (tuning.gravity !== undefined || defaults)
      all[at + 3] = requireFinite3D(tuning.gravity ?? 1, 'spring chain gravity');
  }
  /** Put every chain back into the animated pose at rest, as after a cut or a change of costume. */
  reset(): void {
    this.#fresh = true;
  }
  /**
   * Tell the chains that the game moved the origin of its world, by the offset it added to every position. They go on
   * as if nothing had happened, which no jump in place can do.
   */
  shiftOrigin(x: number, y: number, z: number): void {
    const by = [requireFinite3D(x, 'x'), requireFinite3D(y, 'y'), requireFinite3D(z, 'z')],
      shift = (list: Float64Array, stride: number, at = 0): void => {
        for (let o = at; o < list.length; o += stride) for (let i = 0; i < 3; i++) list[o + i]! += by[i]!;
      };
    shift(this.points, 3);
    shift(this.#anchors, 3);
    shift(this.#rootBefore, 3);
    shift(this.#rootAt, 3);
    shift(this.#framesBefore, 8);
    shift(this.#endsBefore, 7);
    shift(this.#endsBefore, 7, 3);
  }
  restore(): void {
    if (!this.#applied) return;
    this.#applied = false;
    const bones = this.#bones,
      local = this.#local;
    for (let i = 0; i < bones.length; i++) {
      const q = bones[i]!.quaternion,
        o = i * 4;
      q[0] = local[o]!;
      q[1] = local[o + 1]!;
      q[2] = local[o + 2]!;
      q[3] = local[o + 3]!;
      bones[i]!.markTransformDirty();
    }
  }

  /** Move the chains by `deltaSeconds` and write their joints. */
  update(deltaSeconds: number): void {
    const seconds = Math.max(0, requireFinite3D(deltaSeconds, 'deltaSeconds')),
      weight = requireShare3D(this.weight, 'spring bones weight');
    this.#applied = false;
    if (weight === 0) {
      this.#fresh = true;
      return;
    }
    this.#readLocal();
    if (this.#rate === 0 && !this.#fresh) {
      this.#resting = true;
      this.#hold(weight);
      return;
    }
    this.#read();
    if (this.#fresh) this.#settle();
    else {
      const now = this.#rootPlace,
        before = this.#rootBefore,
        moved = Math.hypot(now[0]! - before[0]!, now[1]! - before[1]!, now[2]! - before[2]!);
      if (this.#resting || moved > this.teleportDistance) this.#carry(1);
      if (this.#rate > 0) this.#advance(seconds);
    }
    this.#resting = false;
    this.#write(weight);
    this.#framesBefore.set(this.#frames);
    this.#endsBefore.set(this.#ends);
    this.#rootBefore.set(this.#rootPlace);
  }

  /** The animated turns of the joints, before anything here changes them. */
  #readLocal(): void {
    const bones = this.#bones,
      local = this.#local;
    for (let i = 0; i < bones.length; i++) {
      const q = bones[i]!.quaternion,
        o = i * 4;
      local[o] = q[0]!;
      local[o + 1] = q[1]!;
      local[o + 2] = q[2]!;
      local[o + 3] = q[3]!;
    }
  }
  /** Where the joints that carry the chains and the colliders are now. */
  #read(): void {
    const parents = this.#parents,
      nodes = this.#colliderNodes,
      shape = this.#colliderShape,
      ends = this.#ends,
      root = this.root;
    if (this.#fresh) this.#readLocal();
    root.updateWorldMatrix();
    for (let i = 0; i < 3; i++) this.#rootPlace[i] = root.matrixWorld[12 + i]!;
    for (let i = 0; i < parents.length; i++) {
      parents[i]!.updateWorldMatrix();
      readFrame(this.#frames, i * 8, parents[i]!.matrixWorld);
    }
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!,
        m = node.matrixWorld,
        o = i * 7;
      node.updateWorldMatrix();
      for (let e = 0; e < 6; e += 3) {
        const x = shape[o + e]!,
          y = shape[o + e + 1]!,
          z = shape[o + e + 2]!;
        ends[o + e] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        ends[o + e + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        ends[o + e + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      }
      ends[o + 6] = shape[o + 6]! * Math.sqrt(m[0]! * m[0]! + m[1]! * m[1]! + m[2]! * m[2]!);
    }
  }
  /** Points and shape of the animated pose, at rest. */
  #pose(): void {
    const frames = this.#frames,
      local = this.#local,
      offsets = this.#offsets,
      points = this.points,
      shape = this.#shape;
    for (let c = 0; c < this.chainCount; c++) {
      const f = this.#parentOf[c]! * 8,
        px = frames[f]!,
        py = frames[f + 1]!,
        pz = frames[f + 2]!,
        qx = frames[f + 3]!,
        qy = frames[f + 4]!,
        qz = frames[f + 5]!,
        qw = frames[f + 6]!,
        scale = frames[f + 7]!,
        root = this.#bones[this.#first[c]!]!.position;
      // The chain in the axes of the parent joint, from its anchor; `q` turns with each joint.
      let x = 0,
        y = 0,
        z = 0,
        ax = 0,
        ay = 0,
        az = 0,
        aw = 1;
      for (let i = this.#first[c]!; i < this.#first[c + 1]!; i++) {
        const o = i * 4,
          bx = local[o]!,
          by = local[o + 1]!,
          bz = local[o + 2]!,
          bw = local[o + 3]!,
          cx = ax * bw + aw * bx + ay * bz - az * by,
          cy = ay * bw + aw * by + az * bx - ax * bz,
          cz = az * bw + aw * bz + ax * by - ay * bx,
          cw = aw * bw - ax * bx - ay * by - az * bz;
        ax = cx;
        ay = cy;
        az = cz;
        aw = cw;
        const ox = offsets[i * 3]!,
          oy = offsets[i * 3 + 1]!,
          oz = offsets[i * 3 + 2]!,
          tx = 2 * (ay * oz - az * oy),
          ty = 2 * (az * ox - ax * oz),
          tz = 2 * (ax * oy - ay * ox),
          length = this.#lengths[i]!;
        x += (ox + aw * tx + ay * tz - az * ty) * length;
        y += (oy + aw * ty + az * tx - ax * tz) * length;
        z += (oz + aw * tz + ax * ty - ay * tx) * length;
        shape[i * 3] = x;
        shape[i * 3 + 1] = y;
        shape[i * 3 + 2] = z;
        const wx = (x + root[0]!) * scale,
          wy = (y + root[1]!) * scale,
          wz = (z + root[2]!) * scale,
          sx = 2 * (qy * wz - qz * wy),
          sy = 2 * (qz * wx - qx * wz),
          sz = 2 * (qx * wy - qy * wx);
        points[i * 3] = px + wx + qw * sx + qy * sz - qz * sy;
        points[i * 3 + 1] = py + wy + qw * sy + qz * sx - qx * sz;
        points[i * 3 + 2] = pz + wz + qw * sz + qx * sy - qy * sx;
      }
    }
    this.#shapeBefore.set(shape);
  }
  #settle(): void {
    this.#pose();
    this.#velocity.fill(0);
    this.#late = 0;
    if (this.#colliderNodes.length > 0) {
      // A leg that is raised in the first pose would start inside the skirt and part it. Come to the pose from the
      // rest pose instead, with no other force, so that what the body lifts is lifted from the right side.
      this.#turnRest(false);
      this.#sort();
      for (let i = 1; i <= SETTLING; i++) {
        this.#carry(i / SETTLING);
        this.#velocity.fill(0);
        this.#step(1 / 60, i / SETTLING, 0);
      }
      this.#velocity.fill(0);
    }
    this.#framesBefore.set(this.#frames);
    this.#endsBefore.set(this.#ends);
    this.#rootBefore.set(this.#rootPlace);
    this.#rootAt.set(this.#rootPlace);
    this.#between(1);
    this.#anchor(this.#anchors);
    this.#fresh = false;
  }
  /** Keep the joints and colliders as they are for the rest pose, or lay the rest pose out where the character is. */
  #turnRest(keep: boolean): void {
    const turn = this.#rootTurn,
      place = this.#rootPlace,
      v = REST_VECTOR,
      q = REST_TURN,
      size = worldTurn3D(turn, this.root, 'spring bones'),
      scale = keep ? 1 / size : size;
    if (keep) quatConjugate(turn, turn);
    const move = (from: Float64Array, to: Float64Array, o: number): void => {
      for (let i = 0; i < 3; i++) v[i] = keep ? (from[o + i]! - place[i]!) * scale : from[o + i]! * scale;
      vec3TransformQuat(v, v, turn);
      for (let i = 0; i < 3; i++) to[o + i] = keep ? v[i]! : v[i]! + place[i]!;
    };
    let from = keep ? this.#frames : this.#framesRest,
      to = keep ? this.#framesRest : this.#framesBefore;
    for (let o = 0; o < from.length; o += 8) {
      move(from, to, o);
      for (let i = 0; i < 4; i++) q[i] = from[o + 3 + i]!;
      quatMultiply(q, turn, q);
      for (let i = 0; i < 4; i++) to[o + 3 + i] = q[i]!;
    }
    from = keep ? this.#ends : this.#endsRest;
    to = keep ? this.#endsRest : this.#endsBefore;
    for (let o = 0; o < from.length; o += 7) {
      move(from, to, o);
      move(from, to, o + 3);
    }
  }
  /** Take the chains along, in the shape they have, to a time in this update; 1 is its end. */
  #carry(share: number): void {
    const before = this.#rootBefore,
      now = this.#rootPlace;
    this.#between(share);
    this.#anchor(this.#anchors);
    for (let i = 0; i < 3; i++) this.#rootAt[i] = before[i]! + (now[i]! - before[i]!) * share;
    const at = this.#framesAt,
      frames = this.#frames,
      anchors = this.#anchors,
      shape = this.#shape,
      points = this.points;
    for (let c = 0; c < this.chainCount; c++) {
      const f = this.#parentOf[c]! * 7,
        qx = at[f + 3]!,
        qy = at[f + 4]!,
        qz = at[f + 5]!,
        qw = at[f + 6]!,
        scale = frames[this.#parentOf[c]! * 8 + 7]!;
      for (let i = this.#first[c]! * 3; i < this.#first[c + 1]! * 3; i += 3) {
        const x = shape[i]! * scale,
          y = shape[i + 1]! * scale,
          z = shape[i + 2]! * scale,
          tx = 2 * (qy * z - qz * y),
          ty = 2 * (qz * x - qx * z),
          tz = 2 * (qx * y - qy * x);
        points[i] = anchors[c * 3]! + x + qw * tx + qy * tz - qz * ty;
        points[i + 1] = anchors[c * 3 + 1]! + y + qw * ty + qz * tx - qx * tz;
        points[i + 2] = anchors[c * 3 + 2]! + z + qw * tz + qx * ty - qy * tx;
      }
    }
    if (share < 1) return;
    // Put somewhere else: nothing of the way there counts as movement.
    this.#velocity.fill(0);
    this.#framesBefore.set(frames);
    this.#endsBefore.set(this.#ends);
    this.#rootBefore.set(now);
  }
  /** The parent joints and the colliders at a time within this update. */
  #between(share: number): void {
    const a = this.#framesBefore,
      b = this.#frames,
      at = this.#framesAt;
    for (let i = 0, o = 0; o < at.length; i += 8, o += 7) {
      for (let j = 0; j < 3; j++) at[o + j] = a[i + j]! + (b[i + j]! - a[i + j]!) * share;
      const same = a[i + 3]! * b[i + 3]! + a[i + 4]! * b[i + 4]! + a[i + 5]! * b[i + 5]! + a[i + 6]! * b[i + 6]!,
        k = same < 0 ? share - 1 : 1 - share,
        x = a[i + 3]! * k + b[i + 3]! * share,
        y = a[i + 4]! * k + b[i + 4]! * share,
        z = a[i + 5]! * k + b[i + 5]! * share,
        w = a[i + 6]! * k + b[i + 6]! * share,
        n = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
      at[o + 3] = x * n;
      at[o + 4] = y * n;
      at[o + 5] = z * n;
      at[o + 6] = w * n;
    }
    const c = this.#endsBefore,
      d = this.#ends,
      capsules = this.#capsules;
    for (let i = 0, o = 0; i < d.length; i += 7, o += 8) {
      const x = c[i]! + (d[i]! - c[i]!) * share,
        y = c[i + 1]! + (d[i + 1]! - c[i + 1]!) * share,
        z = c[i + 2]! + (d[i + 2]! - c[i + 2]!) * share,
        dx = c[i + 3]! + (d[i + 3]! - c[i + 3]!) * share - x,
        dy = c[i + 4]! + (d[i + 4]! - c[i + 4]!) * share - y,
        dz = c[i + 5]! + (d[i + 5]! - c[i + 5]!) * share - z,
        size = dx * dx + dy * dy + dz * dz;
      capsules[o] = x;
      capsules[o + 1] = y;
      capsules[o + 2] = z;
      capsules[o + 3] = dx;
      capsules[o + 4] = dy;
      capsules[o + 5] = dz;
      capsules[o + 6] = size > 0 ? 1 / size : 0;
      capsules[o + 7] = d[i + 6]!;
    }
  }
  /** Where the chains hang from at the time #between was given. */
  #anchor(out: Float64Array): void {
    const at = this.#framesAt,
      frames = this.#frames;
    for (let c = 0; c < this.chainCount; c++) {
      const f = this.#parentOf[c]! * 7,
        scale = frames[this.#parentOf[c]! * 8 + 7]!,
        p = this.#bones[this.#first[c]!]!.position,
        x = p[0]! * scale,
        y = p[1]! * scale,
        z = p[2]! * scale,
        qx = at[f + 3]!,
        qy = at[f + 4]!,
        qz = at[f + 5]!,
        qw = at[f + 6]!,
        tx = 2 * (qy * z - qz * y),
        ty = 2 * (qz * x - qx * z),
        tz = 2 * (qx * y - qy * x);
      out[c * 3] = at[f]! + x + qw * tx + qy * tz - qz * ty;
      out[c * 3 + 1] = at[f + 1]! + y + qw * ty + qz * tx - qx * tz;
      out[c * 3 + 2] = at[f + 2]! + z + qw * tz + qx * ty - qy * tx;
    }
  }
  /** Which colliders each chain could reach at any time in this update. */
  #sort(): void {
    const k = this.#colliderNodes.length,
      ends = this.#ends,
      before = this.#endsBefore,
      frames = this.#frames,
      framesBefore = this.#framesBefore,
      capsules = this.#capsules;
    this.#between(1);
    for (let c = 0; c < this.chainCount; c++) {
      const f = this.#parentOf[c]! * 8,
        scale = frames[f + 7]!,
        root = this.#bones[this.#first[c]!]!.position,
        arm = Math.sqrt(root[0]! * root[0]! + root[1]! * root[1]! + root[2]! * root[2]!) * scale,
        x = frames[f]!,
        y = frames[f + 1]!,
        z = frames[f + 2]!,
        ux = x - framesBefore[f]!,
        uy = y - framesBefore[f + 1]!,
        uz = z - framesBefore[f + 2]!,
        // Centered on the parent joint, which holds however that joint turned meanwhile.
        reach =
          arm + (this.#reach[c]! + this.#tuning[c * TUNING + 4]!) * scale + Math.sqrt(ux * ux + uy * uy + uz * uz);
      let count = 0;
      for (let i = 0; i < k; i++) {
        if (this.#listed[c * k + i] === 0) continue;
        const e = i * 7,
          o = i * 8,
          vx = x - capsules[o]!,
          vy = y - capsules[o + 1]!,
          vz = z - capsules[o + 2]!,
          dx = capsules[o + 3]!,
          dy = capsules[o + 4]!,
          dz = capsules[o + 5]!;
        let t = (vx * dx + vy * dy + vz * dz) * capsules[o + 6]!;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const wx = vx - dx * t,
          wy = vy - dy * t,
          wz = vz - dz * t,
          moved =
            Math.abs(ends[e]! - before[e]!) +
            Math.abs(ends[e + 1]! - before[e + 1]!) +
            Math.abs(ends[e + 2]! - before[e + 2]!) +
            Math.abs(ends[e + 3]! - before[e + 3]!) +
            Math.abs(ends[e + 4]! - before[e + 4]!) +
            Math.abs(ends[e + 5]! - before[e + 5]!),
          far = reach + ends[e + 6]! + moved;
        if (wx * wx + wy * wy + wz * wz < far * far) this.#near[c * k + count++] = i;
      }
      this.#nearCount[c] = count;
    }
  }
  #advance(seconds: number): void {
    // A paused frame has no time to place a step in, even when a changed rate has left a whole one waiting.
    if (seconds === 0) {
      if (this.#colliderNodes.length > 0) this.#sort();
      return;
    }
    const step = 1 / this.#rate,
      waiting = this.#late + seconds;
    // Rounding must not cost a step when frames and steps are equally long.
    let steps = Math.floor(waiting / step + 1e-6);
    this.#late = Math.max(0, waiting - steps * step);
    const skipped = steps - this.#maxSteps;
    if (skipped > 0) {
      this.#carry(Math.min(0.999999, 1 - (this.#late + this.#maxSteps * step) / seconds));
      this.#time += skipped * step;
      steps = this.#maxSteps;
    }
    if (this.#colliderNodes.length > 0) this.#sort();
    for (let i = steps - 1; i >= 0; i--) {
      this.#time += step;
      this.#step(step, Math.max(0, 1 - (this.#late + i * step) / seconds), 1);
    }
  }

  #step(h: number, share: number, forces: number): void {
    this.#between(share);
    const k = this.#colliderNodes.length,
      at = this.#framesAt,
      frames = this.#frames,
      capsules = this.#capsules,
      near = this.#near,
      clearance = this.#clearance,
      tuning = this.#tuning,
      local = this.#local,
      offsets = this.#offsets,
      lengths = this.#lengths,
      points = this.points,
      velocity = this.#velocity,
      anchors = this.#anchors,
      shape = this.#shape,
      first = this.#first,
      wind = this.wind,
      gravity = this.gravity,
      time = this.#time,
      perSecond = 1 / h,
      rootAt = this.#rootAt,
      rootBefore = this.#rootBefore,
      rootPlace = this.#rootPlace,
      unfelt = 1 - this.travel;
    // The part of the character's own travel that the chains do not feel moves them along.
    let shiftX = 0,
      shiftY = 0,
      shiftZ = 0;
    {
      const x = rootBefore[0]! + (rootPlace[0]! - rootBefore[0]!) * share,
        y = rootBefore[1]! + (rootPlace[1]! - rootBefore[1]!) * share,
        z = rootBefore[2]! + (rootPlace[2]! - rootBefore[2]!) * share;
      shiftX = (x - rootAt[0]!) * unfelt;
      shiftY = (y - rootAt[1]!) * unfelt;
      shiftZ = (z - rootAt[2]!) * unfelt;
      rootAt[0] = x;
      rootAt[1] = y;
      rootAt[2] = z;
    }
    const windX = wind[0]! * forces,
      windY = wind[1]! * forces,
      windZ = wind[2]! * forces,
      blows = windX !== 0 || windY !== 0 || windZ !== 0,
      gusts = blows ? this.turbulence : 0,
      // Across the wind and level, where a ribbon wavers to.
      flat = Math.sqrt(windX * windX + windZ * windZ),
      acrossX = flat > 0 ? windZ : Math.abs(windY),
      acrossZ = flat > 0 ? -windX : 0;
    this.#shapeBefore.set(shape);
    if (this.#pairs.length > 0) this.#tie(perSecond);

    for (let c = 0; c < this.chainCount; c++) {
      const f = this.#parentOf[c]! * 7,
        scale = frames[this.#parentOf[c]! * 8 + 7]!,
        t = c * TUNING,
        stiffness = tuning[t]!,
        damping = tuning[t + 1]!,
        drag = tuning[t + 2]!,
        heavy = tuning[t + 3]! * forces,
        radius = tuning[t + 4]! * scale,
        slide = 1 - tuning[t + 5]!,
        most = tuning[t + 6]!,
        limited = most < Math.PI,
        cosine = Math.cos(most),
        sine = Math.sin(most),
        gx = gravity[0]! * heavy,
        gy = gravity[1]! * heavy,
        gz = gravity[2]! * heavy,
        damp = 1 / (1 + h * (drag + damping) + h * h * stiffness),
        root = this.#bones[first[c]!]!.position,
        count = this.#nearCount[c]!,
        list = c * k;
      const px = at[f + 3]!,
        py = at[f + 4]!,
        pz = at[f + 5]!,
        pw = at[f + 6]!;
      let qx = px,
        qy = py,
        qz = pz,
        qw = pw;
      const rx = root[0]! * scale,
        ry = root[1]! * scale,
        rz = root[2]! * scale,
        ex = 2 * (py * rz - pz * ry),
        ey = 2 * (pz * rx - px * rz),
        ez = 2 * (px * ry - py * rx),
        anchorX = at[f]! + rx + pw * ex + py * ez - pz * ey,
        anchorY = at[f + 1]! + ry + pw * ey + pz * ex - px * ez,
        anchorZ = at[f + 2]! + rz + pw * ez + px * ey - py * ex;
      // The joint the next link hangs from: its place, and its velocity.
      let hx = anchorX,
        hy = anchorY,
        hz = anchorZ,
        ux = (anchorX - anchors[c * 3]! - shiftX) * perSecond,
        uy = (anchorY - anchors[c * 3 + 1]! - shiftY) * perSecond,
        uz = (anchorZ - anchors[c * 3 + 2]! - shiftZ) * perSecond;
      anchors[c * 3] = anchorX;
      anchors[c * 3 + 1] = anchorY;
      anchors[c * 3 + 2] = anchorZ;
      let airX = windX,
        airY = windY,
        airZ = windZ,
        phase = 0;
      if (gusts > 0) {
        const gust = 1 + gusts * (0.6 * wave(time * 1.7 + c * 0.61) + 0.4 * wave(time * 4.3 + c * 2.17));
        airX *= gust;
        airY *= gust;
        airZ *= gust;
        phase = time * 6.1 + c * 1.33;
      }

      for (let i = first[c]!, last = first[c + 1]!, link = 0; i < last; i++, link++) {
        const o = i * 3,
          l = i * 4,
          length = lengths[i]! * scale,
          bx = local[l]!,
          by = local[l + 1]!,
          bz = local[l + 2]!,
          bw = local[l + 3]!,
          // The joint's world turn as animated, below the joints already moved.
          ax = qx * bw + qw * bx + qy * bz - qz * by,
          ay = qy * bw + qw * by + qz * bx - qx * bz,
          az = qz * bw + qw * bz + qx * by - qy * bx,
          aw = qw * bw - qx * bx - qy * by - qz * bz,
          ox = offsets[o]!,
          oy = offsets[o + 1]!,
          oz = offsets[o + 2]!,
          sx = 2 * (ay * oz - az * oy),
          sy = 2 * (az * ox - ax * oz),
          sz = 2 * (ax * oy - ay * ox),
          // The animated direction of the link.
          tx = ox + aw * sx + ay * sz - az * sy,
          ty = oy + aw * sy + az * sx - ax * sz,
          tz = oz + aw * sz + ax * sy - ay * sx,
          x = points[o]! + shiftX,
          y = points[o + 1]! + shiftY,
          z = points[o + 2]! + shiftZ;
        let wx = airX,
          wz = airZ;
        if (gusts > 0) {
          const waver = gusts * wave(phase - link * 0.9);
          wx += acrossX * waver;
          wz += acrossZ * waver;
        }
        let vx = (velocity[o]! + h * (gx + drag * wx + damping * ux + stiffness * (hx + tx * length - x))) * damp,
          vy = (velocity[o + 1]! + h * (gy + drag * airY + damping * uy + stiffness * (hy + ty * length - y))) * damp,
          vz = (velocity[o + 2]! + h * (gz + drag * wz + damping * uz + stiffness * (hz + tz * length - z))) * damp;
        const freeX = x + vx * h,
          freeY = y + vy * h,
          freeZ = z + vz * h;
        let dx = freeX - hx,
          dy = freeY - hy,
          dz = freeZ - hz,
          size = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (size > 1e-9) {
          size = 1 / size;
          dx *= size;
          dy *= size;
          dz *= size;
        } else {
          dx = tx;
          dy = ty;
          dz = tz;
        }
        if (limited) {
          const along = dx * tx + dy * ty + dz * tz;
          if (along < cosine) {
            // Back onto the cone around the animated direction.
            const nx = dx - tx * along,
              ny = dy - ty * along,
              nz = dz - tz * along,
              off = Math.sqrt(nx * nx + ny * ny + nz * nz),
              s = off > 1e-9 ? sine / off : 0,
              r = off > 1e-9 ? cosine : 1;
            dx = tx * r + nx * s;
            dy = ty * r + ny * s;
            dz = tz * r + nz * s;
          }
        }
        let nextX = hx + dx * length,
          nextY = hy + dy * length,
          nextZ = hz + dz * length;
        vx = (nextX - x) * perSecond;
        vy = (nextY - y) * perSecond;
        vz = (nextZ - z) * perSecond;
        if (link > 0) {
          // The length this link was corrected by pulls on the joint above it.
          const pull = PULL * perSecond;
          velocity[o - 3]! -= (nextX - freeX) * pull;
          velocity[o - 2]! -= (nextY - freeY) * pull;
          velocity[o - 1]! -= (nextZ - freeZ) * pull;
        }
        // More than once where it touches: back at its length, a link may have come into the body again.
        for (let pass = 0; pass < 3; pass++) {
          let touched = false;
          for (let j = 0; j < count; j++) {
            const n = near[list + j]!,
              e = n * 8,
              cx = nextX - capsules[e]!,
              cy = nextY - capsules[e + 1]!,
              cz = nextZ - capsules[e + 2]!,
              ux1 = capsules[e + 3]!,
              uy1 = capsules[e + 4]!,
              uz1 = capsules[e + 5]!;
            let along = (cx * ux1 + cy * uy1 + cz * uz1) * capsules[e + 6]!;
            along = along < 0 ? 0 : along > 1 ? 1 : along;
            let nx = cx - ux1 * along,
              ny = cy - uy1 * along,
              nz = cz - uz1 * along;
            const gap = (capsules[e + 7]! + radius) * clearance[i * k + n]!,
              square = nx * nx + ny * ny + nz * nz;
            if (square >= gap * gap || square < 1e-18) continue;
            const distance = Math.sqrt(square),
              depth = gap - distance;
            nx /= distance;
            ny /= distance;
            nz /= distance;
            nextX += nx * depth;
            nextY += ny * depth;
            nextZ += nz * depth;
            touched = true;
            // It loses the speed into the body, and some of the speed along it.
            const into = vx * nx + vy * ny + vz * nz;
            if (into < 0) {
              vx = (vx - nx * into) * slide;
              vy = (vy - ny * into) * slide;
              vz = (vz - nz * into) * slide;
            }
          }
          if (!touched) break;
          dx = nextX - hx;
          dy = nextY - hy;
          dz = nextZ - hz;
          size = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (size < 1e-9) {
            dx = tx;
            dy = ty;
            dz = tz;
          } else {
            dx /= size;
            dy /= size;
            dz /= size;
          }
          nextX = hx + dx * length;
          nextY = hy + dy * length;
          nextZ = hz + dz * length;
        }
        points[o] = nextX;
        points[o + 1] = nextY;
        points[o + 2] = nextZ;
        velocity[o] = vx;
        velocity[o + 1] = vy;
        velocity[o + 2] = vz;
        // The joint turned from its animated direction to where the link went; the next one hangs from it.
        let mx = ty * dz - tz * dy,
          my = tz * dx - tx * dz,
          mz = tx * dy - ty * dx,
          mw = 1 + tx * dx + ty * dy + tz * dz,
          mn = mx * mx + my * my + mz * mz + mw * mw;
        if (mn > 1e-12) {
          mn = 1 / Math.sqrt(mn);
          mx *= mn;
          my *= mn;
          mz *= mn;
          mw *= mn;
        } else {
          mx = my = mz = 0;
          mw = 1;
        }
        qx = mx * aw + mw * ax + my * az - mz * ay;
        qy = my * aw + mw * ay + mz * ax - mx * az;
        qz = mz * aw + mw * az + mx * ay - my * ax;
        qw = mw * aw - mx * ax - my * ay - mz * az;
        hx = nextX;
        hy = nextY;
        hz = nextZ;
        ux = vx;
        uy = vy;
        uz = vz;
        // The shape in the axes of the parent joint, which keeps up with it between steps.
        const inverse = 1 / scale,
          kx = (nextX - anchorX) * inverse,
          ky = (nextY - anchorY) * inverse,
          kz = (nextZ - anchorZ) * inverse,
          lx = 2 * (pz * ky - py * kz),
          ly = 2 * (px * kz - pz * kx),
          lz = 2 * (py * kx - px * ky);
        shape[o] = kx + pw * lx - (py * lz - pz * ly);
        shape[o + 1] = ky + pw * ly - (pz * lx - px * lz);
        shape[o + 2] = kz + pw * lz - (px * ly - py * lx);
      }
    }
  }

  /**
   * Bring links side by side in one cloth towards the way they lie at rest, and the cloth between them out of the
   * body, which would otherwise pass between two strips. Both are speeds for the step to come.
   */
  #tie(perSecond: number): void {
    const pairs = this.#pairs,
      beside = this.#beside,
      at = this.#framesAt,
      points = this.points,
      velocity = this.#velocity,
      capsules = this.#capsules,
      k = this.#colliderNodes.length,
      // A link has two neighbours, and both sides move: a quarter each closes half the way in a step.
      share = 0.25 * perSecond;
    for (let p = 0, o = 0; p < pairs.length; p += 4, o += 3) {
      const i = pairs[p]!,
        j = pairs[p + 1]!,
        c = pairs[p + 3]!,
        a = i * 3,
        b = j * 3,
        f = pairs[p + 2]! * 7,
        scale = this.#frames[pairs[p + 2]! * 8 + 7]!,
        x = beside[o]! * scale,
        y = beside[o + 1]! * scale,
        z = beside[o + 2]! * scale,
        qx = at[f + 3]!,
        qy = at[f + 4]!,
        qz = at[f + 5]!,
        qw = at[f + 6]!,
        tx = 2 * (qy * z - qz * y),
        ty = 2 * (qz * x - qx * z),
        tz = 2 * (qx * y - qy * x),
        ax = points[a]!,
        ay = points[a + 1]!,
        az = points[a + 2]!,
        bx = points[b]!,
        by = points[b + 1]!,
        bz = points[b + 2]!,
        dx = bx - ax - (x + qw * tx + qy * tz - qz * ty),
        dy = by - ay - (y + qw * ty + qz * tx - qx * tz),
        dz = bz - az - (z + qw * tz + qx * ty - qy * tx),
        off = Math.sqrt(dx * dx + dy * dy + dz * dz),
        // What cloth gives by folding and by its weave.
        free = SLACK * Math.sqrt(x * x + y * y + z * z);
      if (off > free) {
        const pull = (1 - free / off) * share;
        velocity[a]! += dx * pull;
        velocity[a + 1]! += dy * pull;
        velocity[a + 2]! += dz * pull;
        velocity[b]! -= dx * pull;
        velocity[b + 1]! -= dy * pull;
        velocity[b + 2]! -= dz * pull;
      }
      const count = this.#nearCount[c]!,
        radius = this.#tuning[c * TUNING + 4]! * scale;
      for (let m = 0; m < count; m++) {
        const n = this.#near[c * k + m]!,
          e = n * 8,
          cx = (ax + bx) / 2 - capsules[e]!,
          cy = (ay + by) / 2 - capsules[e + 1]!,
          cz = (az + bz) / 2 - capsules[e + 2]!,
          ux = capsules[e + 3]!,
          uy = capsules[e + 4]!,
          uz = capsules[e + 5]!;
        let along = (cx * ux + cy * uy + cz * uz) * capsules[e + 6]!;
        along = along < 0 ? 0 : along > 1 ? 1 : along;
        const nx = cx - ux * along,
          ny = cy - uy * along,
          nz = cz - uz * along,
          distance = Math.sqrt(nx * nx + ny * ny + nz * nz),
          gap = (capsules[e + 7]! + radius) * Math.min(this.#clearance[i * k + n]!, this.#clearance[j * k + n]!);
        if (distance >= gap || distance < 1e-9) continue;
        const push = ((gap - distance) / distance) * 0.7 * perSecond;
        velocity[a]! += nx * push;
        velocity[a + 1]! += ny * push;
        velocity[a + 2]! += nz * push;
        velocity[b]! += nx * push;
        velocity[b + 1]! += ny * push;
        velocity[b + 2]! += nz * push;
      }
    }
  }
  /** The colliders each chain could reach as they are now, in the axes of its parent joint, for #write. */
  #present(c: number): void {
    const f = this.#parentOf[c]! * 8,
      frames = this.#frames,
      ends = this.#ends,
      shown = this.#shown,
      root = this.#bones[this.#first[c]!]!.position,
      k = this.#colliderNodes.length,
      inverse = 1 / frames[f + 7]!,
      px = -frames[f + 3]!,
      py = -frames[f + 4]!,
      pz = -frames[f + 5]!,
      pw = frames[f + 6]!;
    for (let j = 0; j < this.#nearCount[c]!; j++) {
      const e = this.#near[c * k + j]! * 7,
        o = j * 8;
      for (let end = 0; end < 6; end += 3) {
        const x = (ends[e + end]! - frames[f]!) * inverse,
          y = (ends[e + end + 1]! - frames[f + 1]!) * inverse,
          z = (ends[e + end + 2]! - frames[f + 2]!) * inverse,
          tx = 2 * (py * z - pz * y),
          ty = 2 * (pz * x - px * z),
          tz = 2 * (px * y - py * x);
        shown[o + end] = x + pw * tx + py * tz - pz * ty - root[0]!;
        shown[o + end + 1] = y + pw * ty + pz * tx - px * tz - root[1]!;
        shown[o + end + 2] = z + pw * tz + px * ty - py * tx - root[2]!;
      }
      for (let axis = 0; axis < 3; axis++) shown[o + 3 + axis]! -= shown[o + axis]!;
      const dx = shown[o + 3]!,
        dy = shown[o + 4]!,
        dz = shown[o + 5]!,
        size = dx * dx + dy * dy + dz * dz;
      shown[o + 6] = size > 0 ? 1 / size : 0;
      shown[o + 7] = ends[e + 6]! * inverse + this.#tuning[c * TUNING + 4]!;
    }
  }
  /**
   * Turn the joints along the shape between the last two steps, in the axes of the parent joint. That shape is up to a
   * step older than the body it is shown with, so a leg that swings forward would show through; the links are held out
   * of the colliders once more, as these are now.
   */
  #write(weight: number): void {
    const share = this.#rate > 0 ? Math.min(1, this.#late * this.#rate) : 1,
      bones = this.#bones,
      local = this.#local,
      offsets = this.#offsets,
      now = this.#shape,
      before = this.#shapeBefore,
      held = this.#held,
      first = this.#first,
      lengths = this.#lengths,
      shown = this.#shown,
      near = this.#near,
      clearance = this.#clearance,
      k = this.#colliderNodes.length;
    for (let c = 0; c < this.chainCount; c++) {
      const count = k > 0 && this.#rate >= CLOSE_RATE ? this.#nearCount[c]! : 0;
      if (count > 0) this.#present(c);
      let qx = 0,
        qy = 0,
        qz = 0,
        qw = 1,
        hx = 0,
        hy = 0,
        hz = 0;
      for (let i = first[c]!; i < first[c + 1]!; i++) {
        const o = i * 3,
          l = i * 4,
          bx = local[l]!,
          by = local[l + 1]!,
          bz = local[l + 2]!,
          bw = local[l + 3]!,
          ax = qx * bw + qw * bx + qy * bz - qz * by,
          ay = qy * bw + qw * by + qz * bx - qx * bz,
          az = qz * bw + qw * bz + qx * by - qy * bx,
          aw = qw * bw - qx * bx - qy * by - qz * bz,
          ox = offsets[o]!,
          oy = offsets[o + 1]!,
          oz = offsets[o + 2]!,
          sx = 2 * (ay * oz - az * oy),
          sy = 2 * (az * ox - ax * oz),
          sz = 2 * (ax * oy - ay * ox),
          tx = ox + aw * sx + ay * sz - az * sy,
          ty = oy + aw * sy + az * sx - ax * sz,
          tz = oz + aw * sz + ax * sy - ay * sx;
        let x = before[o]! + (now[o]! - before[o]!) * share,
          y = before[o + 1]! + (now[o + 1]! - before[o + 1]!) * share,
          z = before[o + 2]! + (now[o + 2]! - before[o + 2]!) * share;
        for (let pass = 0; pass < 3; pass++) {
          let touched = false;
          for (let j = 0; j < count; j++) {
            const e = j * 8,
              cx = x - shown[e]!,
              cy = y - shown[e + 1]!,
              cz = z - shown[e + 2]!,
              ux = shown[e + 3]!,
              uy = shown[e + 4]!,
              uz = shown[e + 5]!;
            let along = (cx * ux + cy * uy + cz * uz) * shown[e + 6]!;
            along = along < 0 ? 0 : along > 1 ? 1 : along;
            const nx = cx - ux * along,
              ny = cy - uy * along,
              nz = cz - uz * along,
              gap = shown[e + 7]! * clearance[i * k + near[c * k + j]!]!,
              square = nx * nx + ny * ny + nz * nz;
            if (square >= gap * gap || square < 1e-18) continue;
            const push = gap / Math.sqrt(square) - 1;
            x += nx * push;
            y += ny * push;
            z += nz * push;
            touched = true;
          }
          if (!touched) break;
          // Back at the link's length, as in a step.
          const ex = x - hx,
            ey = y - hy,
            ez = z - hz,
            size = Math.sqrt(ex * ex + ey * ey + ez * ez);
          if (size < 1e-9) break;
          const fit = lengths[i]! / size;
          x = hx + ex * fit;
          y = hy + ey * fit;
          z = hz + ez * fit;
        }
        let dx = x - hx,
          dy = y - hy,
          dz = z - hz;
        const size = Math.sqrt(dx * dx + dy * dy + dz * dz);
        hx = x;
        hy = y;
        hz = z;
        if (size > 1e-9) {
          dx /= size;
          dy /= size;
          dz /= size;
        } else {
          dx = tx;
          dy = ty;
          dz = tz;
        }
        let mx = ty * dz - tz * dy,
          my = tz * dx - tx * dz,
          mz = tx * dy - ty * dx,
          mw = 1 + tx * dx + ty * dy + tz * dz,
          mn = mx * mx + my * my + mz * mz + mw * mw;
        if (mn > 1e-12) {
          mn = 1 / Math.sqrt(mn);
          mx *= mn;
          my *= mn;
          mz *= mn;
          mw *= mn;
        } else {
          mx = my = mz = 0;
          mw = 1;
        }
        const nx = mx * aw + mw * ax + my * az - mz * ay,
          ny = my * aw + mw * ay + mz * ax - mx * az,
          nz = mz * aw + mw * az + mx * ay - my * ax,
          nw = mw * aw - mx * ax - my * ay - mz * az;
        // parent^-1 * turned
        held[l] = qw * nx - qx * nw - qy * nz + qz * ny;
        held[l + 1] = qw * ny - qy * nw - qz * nx + qx * nz;
        held[l + 2] = qw * nz - qz * nw - qx * ny + qy * nx;
        held[l + 3] = qw * nw + qx * nx + qy * ny + qz * nz;
        qx = nx;
        qy = ny;
        qz = nz;
        qw = nw;
      }
    }
    this.#hold(weight);
  }
  /** Write the joints' last turns, or a share of the way to them from the animated ones. */
  #hold(weight: number): void {
    const bones = this.#bones,
      held = this.#held,
      local = this.#local;
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i]!,
        q = bone.quaternion,
        l = i * 4;
      let x = held[l]!,
        y = held[l + 1]!,
        z = held[l + 2]!,
        w = held[l + 3]!;
      const ax = local[l]!,
        ay = local[l + 1]!,
        az = local[l + 2]!,
        aw = local[l + 3]!;
      let share = weight,
        rest = 0;
      if (weight < 1) rest = x * ax + y * ay + z * az + w * aw < 0 ? weight - 1 : 1 - weight;
      x = x * share + ax * rest;
      y = y * share + ay * rest;
      z = z * share + az * rest;
      w = w * share + aw * rest;
      share = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
      q[0] = x * share;
      q[1] = y * share;
      q[2] = z * share;
      q[3] = w * share;
      bone.markTransformDirty();
    }
    this.#applied = true;
  }
}
/** Spring bones for the rig under `root`. Create them in its rest pose. */
export function createSpringBones3D(root: Object3D, options: SpringBonesOptions3D): SpringBones3D {
  return new SpringBones3D(root, options);
}
