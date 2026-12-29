// SPDX-License-Identifier: Apache-2.0
// Turns a head towards something. The way to the target is split between the joints given: the neck a share, the head
// a share, and the eyes, which are quicker, what is left. The gaze is held as a heading and a height in the axes of
// the character, so the head stays upright, keeps within its limits, and never turns the long way round its back.
// Behind the character the look lets go, and the head returns to the animation.
import { quatMultiply, vec3Copy, vec3Cross, vec3Dot, vec3TransformQuat } from './math3D.js';
import { Object3D } from './Object3D.js';
import type { PoseStep3D } from './PoseStack3D.js';
import {
  approach3D,
  findJoint3D,
  invalidPose3D,
  quatConjugate,
  quatShare,
  requireShare3D,
  requireVector3D,
  worldTurn3D,
  length3D,
  turnAbout3D,
  normalizeTurn3D
} from './poseMath3D.js';

/** A joint that takes part in a look. */
export interface LookAtJoint3D {
  readonly joint: Object3D | string;
  /** The share of the way to the target this joint turns, 0 to 1. What all of them leave is for the eyes. */
  readonly share: number;
}
/** Which joints look, how far they turn, and how quickly. Angles are in radians. */
export interface LookAtOptions3D {
  /** Joints from the spine up to the head, the head last. Shares may sum to at most 1. */
  readonly joints: readonly LookAtJoint3D[];
  /** Eye joints, moved after the head. */
  readonly eyes?: readonly (Object3D | string)[];
  /** What the character faces at rest, in the axes of `root`. Defaults to +Z. */
  readonly forward?: ArrayLike<number>;
  /** Up in the axes of `root`. Defaults to +Y. */
  readonly up?: ArrayLike<number>;
  /** The furthest the gaze turns to a side from where the character faces. Defaults to 1.3. */
  readonly maxYaw?: number;
  /** The furthest it rises or falls. Defaults to 0.7. */
  readonly maxPitch?: number;
  /** The furthest an eye turns from the head. Defaults to 0.4. */
  readonly maxEye?: number;
  /** A target further round than this is behind: the look lets go. Defaults to 2.1. */
  readonly behind?: number;
  /** Seconds the head takes to follow, about. 0 follows at once. Defaults to 0.25. */
  readonly smoothTime?: number;
  /** Seconds the eyes take. Defaults to 0.06. */
  readonly eyeSmoothTime?: number;
}
interface Joint {
  readonly node: Object3D;
  readonly share: number;
  /** What the joint faces at rest, in its own axes. */
  readonly forward: Float64Array;
  readonly saved: Float32Array;
}

/** A character's look. Create it while the rig is in its rest pose, facing `forward`. */
export class LookAt3D implements PoseStep3D {
  /** The node the limits are measured from: the character, or its chest. */
  readonly root: Object3D;
  /** What to look at: a world position or a node. Undefined returns to the animation. */
  target: Object3D | ArrayLike<number> | undefined;
  /** 0 to 1; changes ease in and out over `smoothTime`. */
  weight = 1;
  maxYaw: number;
  maxPitch: number;
  maxEye: number;
  behind: number;
  smoothTime: number;
  eyeSmoothTime: number;
  readonly #joints: readonly Joint[];
  readonly #eyes: readonly Joint[];
  readonly #total: number;
  // The root's axes: x to the character's side, y up, z forward.
  readonly #axes = new Float64Array(9);
  // Yaw, pitch and strength, each with its speed; then the eyes' yaw and pitch.
  readonly #state = new Float64Array(10);
  #engaged = false;
  #applied = false;
  readonly #rootTurn = new Float64Array(4);
  readonly #turn = new Float64Array(4);
  readonly #parent = new Float64Array(4);
  readonly #scratch = new Float64Array(4);
  readonly #vector = new Float64Array(3);
  readonly #gaze = new Float64Array(2);
  readonly #place = new Float32Array(3);
  readonly #goal = new Float32Array(3);

  constructor(root: Object3D, options: LookAtOptions3D) {
    if (!(root instanceof Object3D)) invalidPose3D('look-at root');
    if (!Array.isArray(options?.joints) || options.joints.length === 0) invalidPose3D('look-at joints');
    this.root = root;
    const axes = this.#axes,
      up = options.up ?? [0, 1, 0],
      forward = options.forward ?? [0, 0, 1],
      side = new Float64Array(3);
    requireVector3D(up, 'look-at up', true);
    requireVector3D(forward, 'look-at forward', true);
    const height = Math.hypot(up[0]!, up[1]!, up[2]!);
    for (let i = 0; i < 3; i++) axes[3 + i] = up[i]! / height;
    vec3Cross(side, axes.subarray(3, 6), forward);
    const width = Math.hypot(side[0]!, side[1]!, side[2]!);
    if (!(width > 1e-3)) invalidPose3D('look-at forward and up must not be parallel');
    for (let i = 0; i < 3; i++) axes[i] = side[i]! / width;
    axes.set(vec3Cross(side, axes.subarray(0, 3), axes.subarray(3, 6)) as Float64Array, 6);
    let total = 0;
    const make = (joint: Object3D | string, share: number): Joint => {
      const node = findJoint3D(root, joint, 'look-at joint'),
        away = new Float64Array(3);
      let above: Object3D | undefined = node;
      while (above && above !== root) above = above.parent;
      if (!above || node === root) invalidPose3D('look-at joints must be below the root');
      worldTurn3D(this.#rootTurn, root, 'look-at');
      worldTurn3D(this.#turn, node, 'look-at');
      quatConjugate(this.#turn, this.#turn);
      vec3TransformQuat(away, axes.subarray(6, 9), this.#rootTurn);
      vec3TransformQuat(away, away, this.#turn);
      return { node, share, forward: away, saved: new Float32Array(4) };
    };
    this.#joints = options.joints.map(entry => {
      total += requireShare3D(entry?.share, 'look-at share');
      return make(entry.joint, entry.share);
    });
    if (total > 1 + 1e-6) invalidPose3D('look-at shares sum to more than 1');
    this.#total = total;
    this.#eyes = (options.eyes ?? []).map(eye => make(eye, 1));
    this.maxYaw = options.maxYaw ?? 1.3;
    this.maxPitch = options.maxPitch ?? 0.7;
    this.maxEye = options.maxEye ?? 0.4;
    this.behind = options.behind ?? 2.1;
    this.smoothTime = options.smoothTime ?? 0.25;
    this.eyeSmoothTime = options.eyeSmoothTime ?? 0.06;
    this.#check();
  }
  /** One that is not a number would stay in the motion for good. */
  #check(): void {
    if (!(this.maxYaw >= 0 && this.maxPitch >= 0 && this.maxEye >= 0 && this.behind >= 0))
      invalidPose3D('look-at maxYaw, maxPitch, maxEye and behind must be angles of 0 or more');
    if (!(this.smoothTime >= 0 && this.eyeSmoothTime >= 0))
      invalidPose3D('look-at smoothTime and eyeSmoothTime must be 0 or more');
  }
  /** How much of the look shows now, 0 to 1: it lags behind `weight` and falls to 0 for a target behind. */
  get strength(): number {
    return this.#state[4]!;
  }
  /** Forget the motion, as after a cut or a teleport: the next update looks at the target at once. */
  reset(): void {
    this.#state.fill(0);
    this.#engaged = false;
    this.#snap = true;
  }
  #snap = false;
  restore(): void {
    if (!this.#applied) return;
    this.#applied = false;
    const eyes = this.#eyes,
      joints = this.#joints;
    for (let i = eyes.length - 1; i >= 0; i--) this.#put(eyes[i]!);
    for (let i = joints.length - 1; i >= 0; i--) this.#put(joints[i]!);
  }
  #put(joint: Joint): void {
    const q = joint.saved;
    joint.node.setQuaternion(q[0]!, q[1]!, q[2]!, q[3]!);
  }
  /** Turn the joints from the pose as it is now. */
  update(deltaSeconds: number): void {
    if (typeof deltaSeconds !== 'number' || !Number.isFinite(deltaSeconds)) invalidPose3D('deltaSeconds');
    this.#check();
    this.#applied = false;
    const seconds = Math.max(0, deltaSeconds),
      state = this.#state,
      gaze = this.#gaze,
      snap = this.#snap,
      target = this.target,
      weight = requireShare3D(this.weight, 'look-at weight');
    let yaw = 0,
      pitch = 0,
      seen = target !== undefined && weight > 0;
    if (!seen && state[4]! < 1e-4) {
      this.#engaged = false;
      state.fill(0);
      return;
    }
    worldTurn3D(this.#rootTurn, this.root, 'look-at');
    if (target !== undefined && seen) {
      const goal = this.#goal;
      if (target instanceof Object3D) {
        target.getWorldPosition(goal);
        requireVector3D(goal, 'look-at target node has no finite world position');
      } else {
        requireVector3D(target, 'look-at target');
        vec3Copy(goal, target);
      }
      const eye = this.#eyePoint(),
        away = this.#vector;
      for (let i = 0; i < 3; i++) away[i] = goal[i]! - eye[i]!;
      // On top of the eyes there is no direction to take; the last one still holds.
      if (length3D(away) > 1e-5) {
        this.#angles(gaze, away);
        yaw = gaze[0]!;
        pitch = gaze[1]!;
        // Let go behind the back, and take hold again only a little further round.
        this.#engaged = Math.abs(yaw) < (this.#engaged ? this.behind : this.behind - 0.25);
      } else {
        yaw = state[0]!;
        pitch = state[2]!;
      }
      seen = this.#engaged;
    }
    const time = snap ? 0 : this.smoothTime;
    this.#snap = false;
    if (seen) {
      const headYaw = Math.max(-this.maxYaw, Math.min(this.maxYaw, yaw)),
        headPitch = Math.max(-this.maxPitch, Math.min(this.maxPitch, pitch)),
        // With nothing shown yet there is nothing to follow on from.
        follow = state[4]! < 1e-3 ? 0 : time;
      approach3D(state, 0, headYaw, follow, seconds);
      approach3D(state, 2, headPitch, follow, seconds);
    } else this.#engaged = false;
    approach3D(state, 4, seen ? weight : 0, time, seconds);
    const strength = Math.min(1, Math.max(0, state[4]!)),
      joints = this.#joints,
      head = joints[joints.length - 1]!;
    if (strength === 0) return;
    this.#applied = true;

    // The head's own gaze now, and the one turn that takes it to the look; every joint makes its share of that turn.
    worldTurn3D(this.#parent, head.node, 'look-at');
    this.#angles(gaze, vec3TransformQuat(this.#vector, head.forward, this.#parent) as Float64Array);
    const fromYaw = gaze[0]!,
      fromPitch = gaze[1]!,
      lookYaw = fromYaw + (state[0]! - fromYaw) * strength,
      lookPitch = fromPitch + (state[2]! - fromPitch) * strength;
    this.#turnBetween(this.#turn, fromYaw, fromPitch, lookYaw, lookPitch);
    for (let i = 0; i < joints.length; i++) this.#apply(joints[i]!, this.#turn, joints[i]!.share);

    const eyes = this.#eyes;
    if (eyes.length === 0) return;
    // The eyes cover what the head leaves, up to their own limit, and settle first.
    const headYaw = fromYaw + (lookYaw - fromYaw) * this.#total,
      headPitch = fromPitch + (lookPitch - fromPitch) * this.#total;
    let eyeYaw = seen ? yaw - headYaw : 0,
      eyePitch = seen ? pitch - headPitch : 0;
    const far = Math.sqrt(eyeYaw * eyeYaw + eyePitch * eyePitch);
    if (far > this.maxEye) {
      eyeYaw *= this.maxEye / far;
      eyePitch *= this.maxEye / far;
    }
    const eyeTime = snap ? 0 : this.eyeSmoothTime;
    approach3D(state, 6, eyeYaw, eyeTime, seconds);
    approach3D(state, 8, eyePitch, eyeTime, seconds);
    this.#turnBetween(this.#turn, headYaw, headPitch, headYaw + state[6]! * strength, headPitch + state[8]! * strength);
    for (let i = 0; i < eyes.length; i++) this.#apply(eyes[i]!, this.#turn, 1);
  }
  /** Between the eyes, or at the head without any. */
  #eyePoint(): Float64Array {
    const out = this.#vector,
      eyes = this.#eyes,
      place = this.#place;
    if (eyes.length === 0) {
      this.#joints[this.#joints.length - 1]!.node.getWorldPosition(place);
      vec3Copy(out, place);
      return out;
    }
    let x = 0,
      y = 0,
      z = 0;
    for (let i = 0; i < eyes.length; i++) {
      eyes[i]!.node.getWorldPosition(place);
      x += place[0]!;
      y += place[1]!;
      z += place[2]!;
    }
    out[0] = x / eyes.length;
    out[1] = y / eyes.length;
    out[2] = z / eyes.length;
    return out;
  }
  /** Yaw and pitch of a world direction in the character's axes. */
  #angles(out: Float64Array, direction: Float64Array): void {
    const q = this.#scratch,
      axes = this.#axes;
    quatConjugate(q, this.#rootTurn);
    vec3TransformQuat(direction, direction, q);
    const x = direction[0]!,
      y = direction[1]!,
      z = direction[2]!,
      side = x * axes[0]! + y * axes[1]! + z * axes[2]!,
      up = x * axes[3]! + y * axes[4]! + z * axes[5]!,
      ahead = x * axes[6]! + y * axes[7]! + z * axes[8]!,
      flat = Math.sqrt(side * side + ahead * ahead);
    out[0] = flat > 1e-9 ? Math.atan2(side, ahead) : 0;
    out[1] = Math.atan2(up, flat);
  }
  /** The world turn from one gaze to another: pitch and yaw changed apart, so the head does not tilt. */
  #turnBetween(out: Float64Array, fromYaw: number, fromPitch: number, toYaw: number, toPitch: number): void {
    const part = this.#scratch,
      axis = this.#vector,
      axes = this.#axes;
    axis[0] = axes[3]!;
    axis[1] = axes[4]!;
    axis[2] = axes[5]!;
    turnAbout3D(out, axis, toYaw);
    axis[0] = axes[0]!;
    axis[1] = axes[1]!;
    axis[2] = axes[2]!;
    turnAbout3D(part, axis, fromPitch - toPitch);
    quatMultiply(out, out, part);
    axis[0] = axes[3]!;
    axis[1] = axes[4]!;
    axis[2] = axes[5]!;
    turnAbout3D(part, axis, -fromYaw);
    quatMultiply(out, out, part);
    // From the character's axes to the world's.
    quatMultiply(out, this.#rootTurn, out);
    quatConjugate(part, this.#rootTurn);
    quatMultiply(out, out, part);
  }
  #apply(joint: Joint, turn: Float64Array, share: number): void {
    const node = joint.node,
      parent = this.#parent,
      part = this.#scratch;
    joint.saved.set(node.quaternion);
    if (share === 0) return;
    // The local turn that leaves the joint, in the world, turned by this share: parent^-1 * turn * parent * local.
    worldTurn3D(parent, node.parent, 'look-at');
    quatShare(part, turn, share);
    quatMultiply(part, part, parent);
    quatConjugate(parent, parent);
    quatMultiply(part, parent, part);
    quatMultiply(part, part, node.quaternion);
    normalizeTurn3D(node.quaternion, part);
    node.markTransformDirty();
  }
}
/** A look that turns the joints of the rig under `root` towards its `target`. */
export function createLookAt3D(root: Object3D, options: LookAtOptions3D): LookAt3D {
  return new LookAt3D(root, options);
}
