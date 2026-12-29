// SPDX-License-Identifier: Apache-2.0
// Brings the end of a two-link limb to a place: a hand to a grip, a hold or a rail, a foot to a ledge. The middle
// joint bends as a hinge, about the axis it bends about in the animation; then the whole limb swings to the target
// and turns about the line to it until the hinge points at the pole. The skin therefore turns with the limb instead
// of twisting at the elbow. The law of cosines gives the bend; the last share of the reach is eased, because the
// angle of an almost straight limb changes without bound with its length.
import { Object3D } from './Object3D.js';
import { quatMultiply, vec3Copy, vec3Cross, vec3Dot, vec3Scale, vec3Sub, vec3TransformQuat } from './math3D.js';
import type { PoseStep3D } from './PoseStack3D.js';
import {
  invalidPose3D,
  perpendicular3D,
  quatBetween,
  quatConjugate,
  requireShare3D,
  requireVector3D,
  worldTurn3D,
  turnAbout3D,
  normalizeTurn3D,
  length3D
} from './poseMath3D.js';

/** Where a limb reaches, and how. */
export interface LimbIKOptions3D {
  /** What the end reaches for: a world position, or a node to follow, such as a grip on a weapon. */
  readonly target?: Object3D | ArrayLike<number>;
  /** A world position or a node the elbow or knee points towards. Without one it bends as in the animation. */
  readonly pole?: Object3D | ArrayLike<number>;
  /** 0 leaves the animation alone, 1 reaches the target. Defaults to 1. */
  readonly weight?: number;
  /** How far the end takes the turn of the target node, or `rotation`. Defaults to 0: it keeps its own. */
  readonly rotationWeight?: number;
  /** World rotation for the end when the target is a position. */
  readonly rotation?: ArrayLike<number>;
  /** The share of the limb's reach over which it eases into being straight. Defaults to 0.02. */
  readonly softness?: number;
  /** The axis the middle joint bends about, in the upper joint's own axes, for a limb the animation keeps straight. */
  readonly hinge?: ArrayLike<number>;
}

// The fastest the bend may turn about the limb, in radians a second: faster than a body, slower than a flip.
const POLE_SPEED = 25;

/** Two-link reach with a pole, for arms and legs. One per limb; update it after the pose it corrects is complete. */
export class LimbIK3D implements PoseStep3D {
  readonly end: Object3D;
  /** What the end reaches for. Undefined leaves the animation alone. A position is read on every update. */
  target: Object3D | ArrayLike<number> | undefined;
  pole: Object3D | ArrayLike<number> | undefined;
  rotation: ArrayLike<number> | undefined;
  weight: number;
  rotationWeight: number;
  softness: number;
  /** How far the end stayed from the target in the last update, in world units: 0 within reach at full weight. */
  gap = 0;
  readonly #upper: Object3D;
  readonly #middle: Object3D;
  readonly #saved = new Float32Array(12);
  #applied = false;
  // The bend of the last update in the axes of the limb's parent, and the hinge in the upper joint's own.
  #bent = false;
  readonly #bend = new Float64Array(3);
  // How each joint last turned from the animation to the reach; zeros before it did.
  readonly #ways = new Float64Array(12);
  #hinged = false;
  /** The hinge is a guess of this reach, for a limb never seen bent: it holds until the reach ends. */
  #guessed = false;
  readonly #hinge = new Float64Array(3);
  readonly #parent = new Float64Array(4);
  readonly #upperTurn = new Float64Array(4);
  readonly #lowerTurn = new Float64Array(4);
  readonly #endTurn = new Float64Array(4);
  readonly #turn = new Float64Array(4);
  readonly #swing = new Float64Array(4);
  readonly #fold = new Float64Array(4);
  readonly #way = new Float64Array(4);
  readonly #inverse = new Float64Array(4);
  readonly #from = new Float64Array(3);
  readonly #goal = new Float64Array(3);
  readonly #place = new Float32Array(3);
  readonly #axis = new Float64Array(3);
  readonly #u = new Float64Array(3);
  readonly #l = new Float64Array(3);
  readonly #n = new Float64Array(3);
  readonly #side = new Float64Array(3);
  readonly #last = new Float64Array(3);
  readonly #v = new Float64Array(3);

  /** The end's parent is the middle joint, and its grandparent the upper one. */
  constructor(end: Object3D, options: LimbIKOptions3D = {}) {
    if (!(end instanceof Object3D) || !end.parent?.parent)
      invalidPose3D('limb IK needs an end with two joints above it');
    if (!options || typeof options !== 'object') invalidPose3D('limb IK options');
    this.end = end;
    this.#middle = end.parent;
    this.#upper = end.parent.parent;
    this.target = options.target;
    this.pole = options.pole;
    this.rotation = options.rotation;
    this.weight = options.weight ?? 1;
    this.rotationWeight = options.rotationWeight ?? 0;
    this.softness = options.softness ?? 0.02;
    if (options.hinge !== undefined) {
      requireVector3D(options.hinge, 'limb IK hinge', true);
      vec3Copy(this.#hinge, options.hinge);
      vec3Scale(this.#hinge, this.#hinge, 1 / length3D(this.#hinge));
      this.#hinged = true;
    }
  }
  /** Put back the joints as the last update found them. */
  restore(): void {
    if (!this.#applied) return;
    this.#applied = false;
    this.#put(this.#upper, 0);
    this.#put(this.#middle, 4);
    this.#put(this.end, 8);
  }
  #put(joint: Object3D, at: number): void {
    const q = this.#saved;
    joint.setQuaternion(q[at]!, q[at + 1]!, q[at + 2]!, q[at + 3]!);
  }
  #where(out: Float64Array, at: Object3D | ArrayLike<number>, what: string): void {
    if (at instanceof Object3D) {
      // A target below the limb would move with every correction of it.
      for (let node: Object3D | undefined = at; node; node = node.parent)
        if (node === this.#upper) invalidPose3D(what + ' hangs from the limb it steers');
      at.getWorldPosition(this.#place);
      requireVector3D(this.#place, what + ' node has no finite world position');
      vec3Copy(out, this.#place);
    } else {
      requireVector3D(at, what);
      vec3Copy(out, at);
    }
  }
  /** Reach for the target from the pose as it is now. `deltaSeconds` only limits how fast the bend may turn over. */
  update(deltaSeconds: number): void {
    const upper = this.#upper,
      middle = this.#middle,
      end = this.end,
      weight = requireShare3D(this.weight, 'limb IK weight');
    this.#applied = false;
    this.gap = 0;
    if (this.target === undefined || weight === 0) {
      this.#bent = false;
      if (this.#guessed) this.#guessed = this.#hinged = false;
      this.#ways.fill(0);
      return;
    }
    if (end.parent !== middle || middle.parent !== upper) invalidPose3D('limb IK joints were moved apart');
    if (typeof deltaSeconds !== 'number' || !Number.isFinite(deltaSeconds)) invalidPose3D('deltaSeconds');
    requireShare3D(this.softness, 'limb IK softness');
    const parent = this.#parent,
      upperTurn = this.#upperTurn,
      lowerTurn = this.#lowerTurn,
      from = this.#from,
      axis = this.#axis,
      u = this.#u,
      l = this.#l,
      n = this.#n,
      v = this.#v,
      side = this.#side;
    const a = upper.scale,
      b = middle.scale;
    if (!(a[0]! > 0 && b[0]! > 0) || a[0] !== a[1] || a[0] !== a[2] || b[0] !== b[1] || b[0] !== b[2])
      invalidPose3D('limb IK requires positive uniform scale and finite rotations');
    let scale = worldTurn3D(parent, upper.parent, 'limb IK') * upper.scale[0]!;
    quatMultiply(upperTurn, parent, upper.quaternion);
    quatMultiply(lowerTurn, upperTurn, middle.quaternion);
    // The two links as they are, as world vectors.
    vec3TransformQuat(u, middle.position, upperTurn);
    const first = length3D(u) * scale;
    vec3Scale(u, u, scale / first);
    scale *= middle.scale[0]!;
    vec3TransformQuat(l, end.position, lowerTurn);
    const second = length3D(l) * scale;
    vec3Scale(l, l, scale / second);
    if (!(first > 1e-8 && second > 1e-8 && Number.isFinite(first + second))) invalidPose3D('limb IK lengths');
    upper.getWorldPosition(this.#place);
    vec3Copy(from, this.#place);
    this.#where(this.#goal, this.target, 'limb IK target');
    vec3Sub(axis, this.#goal, from);
    const distance = length3D(axis),
      longest = first + second,
      ease = this.softness * longest,
      begin = longest - ease;
    let reach = distance;
    if (distance > begin) reach = ease > 0 ? longest - ease * Math.exp((begin - distance) / ease) : longest;
    reach = Math.max(reach, Math.abs(first - second));
    this.gap = Math.abs(reach - distance);
    // A target in the joint itself gives no direction: keep the one the limb has.
    if (distance > 1e-6 * longest) vec3Scale(axis, axis, 1 / distance);
    else {
      for (let i = 0; i < 3; i++) axis[i] = u[i]! * first + l[i]! * second;
      const length = length3D(axis);
      if (length > 1e-6 * longest) vec3Scale(axis, axis, 1 / length);
      else vec3Copy(axis, u);
    }

    // The hinge: how the animated limb bends, or how it last did where the animation is too straight to tell.
    vec3Cross(n, u, l);
    const bent = length3D(n);
    quatConjugate(this.#inverse, upperTurn);
    if (bent > 0.05) {
      vec3Scale(n, n, 1 / bent);
      vec3TransformQuat(this.#hinge, n, this.#inverse);
      this.#hinged = true;
      this.#guessed = false;
    } else if (this.#hinged) {
      vec3TransformQuat(n, this.#hinge, upperTurn);
      const along = vec3Dot(n, u);
      for (let i = 0; i < 3; i++) n[i]! -= u[i]! * along;
      const length = length3D(n);
      if (length > 1e-3) vec3Scale(n, n, 1 / length);
      else perpendicular3D(n, u);
    }
    // The line from the upper joint to the end as animated.
    for (let i = 0; i < 3; i++) v[i] = u[i]! * first + l[i]! * second;
    const span = length3D(v);
    if (span > 1e-9 * longest) vec3Scale(v, v, 1 / span);
    else vec3Copy(v, u);
    this.#bendTowards(side, axis, v, this.#hinged && !this.#guessed ? n : undefined, deltaSeconds);
    if (!this.#hinged) {
      // Never seen bent: fold so that the middle joint goes to that side, and stay with that axis. Another one every
      // frame would roll the limb about itself wherever the side comes close to its own direction.
      vec3Cross(n, side, u);
      const length = length3D(n);
      if (length > 1e-3) vec3Scale(n, n, 1 / length);
      else perpendicular3D(n, u);
      quatConjugate(this.#inverse, upperTurn);
      vec3TransformQuat(this.#hinge, n, this.#inverse);
      this.#hinged = this.#guessed = true;
    }
    vec3Cross(v, u, l);
    const angle = Math.atan2(vec3Dot(v, n), vec3Dot(u, l)),
      cosine = (reach * reach - first * first - second * second) / (2 * first * second),
      wanted = Math.acos(Math.min(1, Math.max(-1, cosine))),
      fold = this.#fold,
      swing = this.#swing,
      turn = this.#turn;
    turnAbout3D(fold, n, wanted - angle);
    vec3TransformQuat(l, l, fold);
    // Swing the folded limb onto the line to the target, then turn it about that line.
    for (let i = 0; i < 3; i++) v[i] = u[i]! * first + l[i]! * second;
    const length = length3D(v);
    if (length > 1e-9 * longest) {
      vec3Scale(v, v, 1 / length);
      quatBetween(swing, v, axis);
    } else quatBetween(swing, u, axis);
    vec3TransformQuat(n, n, swing);
    vec3Cross(v, axis, n);
    vec3Cross(u, v, side);
    turnAbout3D(turn, axis, Math.atan2(vec3Dot(u, axis), vec3Dot(v, side)));
    quatMultiply(turn, turn, swing);
    quatMultiply(fold, turn, fold);

    // World turns back to local ones, blended by weight.
    const inverse = this.#inverse;
    quatMultiply(turn, turn, upperTurn);
    quatConjugate(inverse, parent);
    quatMultiply(inverse, inverse, turn);
    this.#set(upper, inverse, weight, 0);
    quatMultiply(fold, fold, lowerTurn);
    quatConjugate(inverse, turn);
    quatMultiply(inverse, inverse, fold);
    this.#set(middle, inverse, weight, 4);
    this.#saved.set(end.quaternion, 8);
    this.#applied = true;
    if (weight < 1) {
      end.getWorldPosition(this.#place);
      this.gap = Math.hypot(
        this.#place[0]! - this.#goal[0]!,
        this.#place[1]! - this.#goal[1]!,
        this.#place[2]! - this.#goal[2]!
      );
    }
    this.#align(weight);
  }
  /** The side of the limb its middle joint goes to, at a right angle to the line to the target. */
  #bendTowards(
    side: Float64Array,
    axis: Float64Array,
    line: Float64Array,
    hinge: Float64Array | undefined,
    seconds: number
  ): void {
    const last = this.#last,
      parent = this.#parent;
    // How far off the line the side is given: 0 when nothing tells.
    let clear = 0;
    if (this.pole !== undefined) {
      this.#where(side, this.pole, 'limb IK pole');
      vec3Sub(side, side, this.#from);
      const length = length3D(side),
        along = vec3Dot(side, axis);
      for (let i = 0; i < 3; i++) side[i]! -= axis[i]! * along;
      const off = length3D(side);
      if (off > 1e-4 * length) {
        clear = off / length;
        vec3Scale(side, side, 1 / off);
      }
    } else if (hinge) {
      // The side the animation bends to, carried over to the new line by the shortest swing.
      vec3Cross(side, line, hinge);
      quatBetween(this.#swing, line, axis);
      vec3TransformQuat(side, side, this.#swing);
      vec3Scale(side, side, 1 / length3D(side));
      clear = 1;
    }
    let known = false;
    if (this.#bent) {
      vec3TransformQuat(last, this.#bend, parent);
      const off = vec3Dot(last, axis);
      for (let i = 0; i < 3; i++) last[i]! -= axis[i]! * off;
      const size = length3D(last);
      known = size > 1e-3;
      if (known) vec3Scale(last, last, 1 / size);
    }
    if (known) {
      // Near the line the pole says little, and passing through it swaps the side: turn over instead of flipping.
      let angle = 0;
      if (clear > 0) {
        vec3Cross(this.#v, last, side);
        angle = Math.atan2(vec3Dot(this.#v, axis), vec3Dot(last, side));
      }
      const most = POLE_SPEED * Math.max(0, seconds) * Math.min(1, clear / 0.15);
      if (clear === 0 || Math.abs(angle) > most) {
        turnAbout3D(this.#swing, axis, Math.min(most, Math.max(-most, angle)));
        vec3TransformQuat(side, last, this.#swing);
      }
    } else if (clear === 0) perpendicular3D(side, axis);
    quatConjugate(this.#inverse, parent);
    vec3TransformQuat(this.#bend, side, this.#inverse);
    this.#bent = true;
  }
  #set(joint: Object3D, wanted: Float64Array, weight: number, at: number): void {
    this.#saved.set(joint.quaternion, at);
    this.#blend(joint, wanted, weight, at);
  }
  /**
   * Turn a joint a share of the way to `wanted`, round the same side as in the last update. The shorter way swaps sides
   * where the two are half a turn apart, as for a hanging arm that fades to a hold overhead, and the arm would whip over.
   */
  #blend(joint: Object3D, wanted: Float64Array, share: number, at: number): void {
    const ways = this.#ways,
      way = this.#way,
      q = joint.quaternion;
    quatConjugate(way, q);
    quatMultiply(way, way, wanted);
    const same = way[0]! * ways[at]! + way[1]! * ways[at + 1]! + way[2]! * ways[at + 2]! + way[3]! * ways[at + 3]!;
    // A new reach takes the shorter way, and one that has gone two thirds of a turn round takes it again.
    let sign = same < 0 || (same === 0 && way[3]! < 0) ? -1 : 1;
    if (way[3]! * sign < -0.5) sign = -sign;
    for (let i = 0; i < 4; i++) ways[at + i] = way[i]! *= sign;
    if (share < 1) {
      const sine = Math.sqrt(way[0]! * way[0]! + way[1]! * way[1]! + way[2]! * way[2]!),
        half = Math.atan2(sine, way[3]!) * share,
        k = sine > 1e-12 ? Math.sin(half) / sine : 0;
      way[0]! *= k;
      way[1]! *= k;
      way[2]! *= k;
      way[3] = Math.cos(half);
      quatMultiply(wanted, q, way);
    }
    normalizeTurn3D(q, wanted);
    joint.markTransformDirty();
  }
  #align(weight: number): void {
    const share = requireShare3D(this.rotationWeight, 'limb IK rotationWeight') * weight,
      wanted = this.#endTurn,
      target = this.target;
    if (share === 0) {
      this.#ways.fill(0, 8);
      return;
    }
    if (target instanceof Object3D) worldTurn3D(wanted, target, 'limb IK target');
    else {
      const q = this.rotation;
      if (q?.length !== 4 || !Number.isFinite(q[0]! + q[1]! + q[2]! + q[3]!))
        invalidPose3D('limb IK rotation: a target position needs a world rotation to align to');
      normalizeTurn3D(wanted, q);
    }
    const end = this.end,
      turn = this.#turn,
      inverse = this.#inverse;
    quatMultiply(turn, this.#parent, this.#upper.quaternion);
    quatMultiply(turn, turn, this.#middle.quaternion);
    quatConjugate(inverse, turn);
    quatMultiply(wanted, inverse, wanted);
    this.#blend(end, wanted, share, 8);
  }
}
/** A two-link reach for the limb that ends in `end`: a hand below a forearm and an upper arm, or a foot. */
export function createLimbIK3D(end: Object3D, options: LimbIKOptions3D = {}): LimbIK3D {
  return new LimbIK3D(end, options);
}
