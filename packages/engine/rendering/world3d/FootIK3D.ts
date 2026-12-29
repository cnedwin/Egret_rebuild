// SPDX-License-Identifier: Apache-2.0
// A world-space two-link solve after clip sampling. The links rotate in their own parent frames.
// The ankle recovers the sampled heading before aligning its sole to the ground.
import { World3DError } from './core3D.js';
import { Object3D } from './Object3D.js';
import { Skeleton3D } from './Mesh3D.js';
import {
  length3D as vec3Length,
  normalize3D as vec3Normalize,
  normalizeTurn3D as quatNormalize
} from './poseMath3D.js';
import {
  EPSILON_3D,
  quatIdentity,
  quatMultiply,
  quatSlerp,
  vec3Add,
  vec3Copy,
  vec3Cross,
  vec3Dot,
  vec3Scale,
  vec3Set,
  vec3Sub,
  vec3TransformQuat
} from './math3D.js';

type Vector = ArrayLike<number>;
const up = [0, 1, 0];
const forward = [0, 0, 1];
const right = [1, 0, 0];
function invalid(detail: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', detail);
}
function vector(value: Vector, what: string, direction = false): void {
  if (
    value?.length !== 3 ||
    !Number.isFinite(value[0]) ||
    !Number.isFinite(value[1]) ||
    !Number.isFinite(value[2]) ||
    !Number.isFinite(vec3Length(value)) ||
    (direction && vec3Length(value) < EPSILON_3D)
  )
    invalid(what);
}
function inverse(out: Float64Array, q: Vector): void {
  out[0] = -q[0]!;
  out[1] = -q[1]!;
  out[2] = -q[2]!;
  out[3] = q[3]!;
}
// Unit vectors. At exactly 180 degrees choose a stable perpendicular rather than normalizing zero.
function turn(out: Float64Array, from: Vector, to: Vector): void {
  vec3Cross(out, from, to);
  out[3] = 1 + vec3Dot(from, to);
  if (out[3] < EPSILON_3D && vec3Length(out) < EPSILON_3D) {
    vec3Cross(out, from, Math.abs(from[0]!) < 0.9 ? right : forward);
    out[3] = 0;
  }
  quatNormalize(out, out);
}

/** A ground contact for an ankle, in world space. */
export interface FootIKOptions3D {
  /** Upward surface normal. Defaults to world +Y. */
  readonly normal?: ArrayLike<number>;
  /** Distance from the sole to the ankle along the normal. Defaults to zero. */
  readonly soleHeight?: number;
  /** Direction towards the front of the knee, not a world position. Defaults to the animated bend. */
  readonly bend?: ArrayLike<number>;
  /** Zero leaves the animation alone. One fully plants the foot. */
  readonly weight?: number;
}

/** Fit a contiguous upper leg, lower leg and ankle to a contact. Use one solver per foot. */
export class FootIK3D {
  readonly #hip: Object3D;
  readonly #knee: Object3D;
  readonly #ankle: Object3D;
  readonly #soleUp = new Float64Array(3);
  readonly #saved = new Float32Array(12);
  #applied = false;
  // All working storage belongs to this leg, including the scratch used for coordinate conversion.
  readonly #origin = new Float32Array(3);
  readonly #axis = new Float64Array(3);
  readonly #normal = new Float64Array(3);
  readonly #thigh = new Float64Array(3);
  readonly #shin = new Float64Array(3);
  readonly #from = new Float64Array(3);
  readonly #to = new Float64Array(3);
  readonly #parent = new Float64Array(4);
  readonly #footWorld = new Float64Array(4);
  readonly #delta = new Float64Array(4);
  readonly #upper = new Float64Array(4);
  readonly #lower = new Float64Array(4);
  readonly #foot = new Float64Array(4);

  /** The ankle's parent is the knee and its grandparent the hip. soleUp is in ankle-local space. */
  constructor(ankle: Object3D, soleUp: Vector = up) {
    if (!(ankle instanceof Object3D) || !ankle.parent?.parent) invalid('foot IK chain');
    vector(soleUp, 'foot IK sole axis', true);
    vec3Normalize(this.#soleUp, soleUp);
    this.#ankle = ankle;
    this.#knee = ankle.parent;
    this.#hip = ankle.parent.parent;
  }
  /** Undo the previous adjustment before advancing the animation, including joints without a clip track. */
  restore(): void {
    if (!this.#applied) return;
    this.#applied = false;
    this.#restore(this.#hip, 0);
    this.#restore(this.#knee, 4);
    this.#restore(this.#ankle, 8);
  }
  #restore(joint: Object3D, i: number): void {
    const q = this.#saved;
    joint.setQuaternion(q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!);
  }
  #aim(out: Float64Array, joint: Object3D, offset: Vector, direction: Vector): void {
    // Preserve twist by swinging the sampled joint through the shortest arc, then advance the parent frame.
    const from = this.#from,
      to = this.#to,
      parent = this.#parent,
      delta = this.#delta;
    vec3TransformQuat(from, offset, joint.quaternion);
    vec3Normalize(from, from);
    inverse(delta, parent);
    vec3TransformQuat(to, direction, delta);
    vec3Normalize(to, to);
    turn(delta, from, to);
    quatMultiply(out, delta, joint.quaternion);
    quatMultiply(parent, parent, out);
    quatNormalize(parent, parent);
  }
  #apply(joint: Object3D, target: Vector, weight: number, offset: number): void {
    this.#saved.set(joint.quaternion, offset);
    quatSlerp(joint.quaternion, joint.quaternion, target, weight);
    quatNormalize(joint.quaternion, joint.quaternion);
    joint.markTransformDirty();
  }
  /** Solve after sampling. Returns false at zero weight or for a clamped target. Links never stretch. */
  apply(point: Vector, options: FootIKOptions3D = {}): boolean {
    if (!options || typeof options !== 'object') invalid('foot IK options');
    const { normal = up, soleHeight = 0, bend, weight = 1 } = options;
    const hip = this.#hip,
      knee = this.#knee,
      ankle = this.#ankle;
    if (ankle.parent !== knee || knee.parent !== hip) invalid('foot IK chain');
    vector(point, 'foot IK point');
    vector(normal, 'foot IK normal', true);
    if (bend !== undefined) vector(bend, 'foot IK bend', true);
    if (!Number.isFinite(soleHeight) || soleHeight < 0 || !Number.isFinite(weight) || weight < 0 || weight > 1)
      invalid('foot IK contact');
    if (weight === 0) return false;
    const parent = this.#parent,
      footWorld = this.#footWorld;
    quatIdentity(parent);
    let scale = 1;
    for (let node: Object3D | undefined = ankle; node; node = node.parent) {
      const s = node.scale,
        q = node.quaternion;
      if (
        !(s[0]! > 0) ||
        !Number.isFinite(s[0]) ||
        s[0] !== s[1] ||
        s[0] !== s[2] ||
        !Number.isFinite(q[0]! + q[1]! + q[2]! + q[3]!)
      )
        invalid('foot IK requires positive uniform scale and finite rotations');
      if (node !== ankle) scale *= s[0]!;
      if (node !== ankle && node !== knee && node !== hip) quatMultiply(parent, node.quaternion, parent);
    }
    const a = (vec3Length(knee.position) * scale) / knee.scale[0]!,
      b = vec3Length(ankle.position) * scale;
    if (!(a > EPSILON_3D && b > EPSILON_3D && Number.isFinite(Math.fround(a + b)))) invalid('foot IK lengths');
    quatNormalize(parent, parent);
    quatMultiply(footWorld, parent, hip.quaternion);
    const thigh = this.#thigh,
      shin = this.#shin,
      axis = this.#axis,
      n = this.#normal;
    if (bend !== undefined) vec3Copy(thigh, bend);
    else vec3TransformQuat(thigh, knee.position, footWorld);
    quatMultiply(footWorld, footWorld, knee.quaternion);
    quatMultiply(footWorld, footWorld, ankle.quaternion);
    quatNormalize(footWorld, footWorld);
    hip.getWorldPosition(this.#origin);
    vec3Normalize(n, normal);
    vec3Scale(axis, n, soleHeight);
    vec3Add(axis, axis, point);
    vec3Sub(axis, axis, this.#origin);
    const distance = vec3Length(axis);
    if (!Number.isFinite(distance)) invalid('foot IK distance');
    // At the hip the folded leg has no unique aim. A vertical axis still lets the knee bend forward.
    if (distance < EPSILON_3D) vec3Set(axis, 0, -1, 0);
    else vec3Normalize(axis, axis);
    const min = Math.abs(a - b),
      max = a + b,
      d = Math.min(max, Math.max(min, distance));
    const along = d === 0 ? 0 : (d * d + (a - b) * (a + b)) / (2 * d);
    const height = Math.sqrt(Math.max(0, a * a - along * along));
    // Project the pole into the plane perpendicular to the hip-ankle line.
    vec3Normalize(thigh, thigh);
    vec3Scale(shin, axis, vec3Dot(axis, thigh));
    vec3Sub(thigh, thigh, shin);
    if (vec3Length(thigh) < EPSILON_3D) {
      const pole = Math.abs(axis[2]!) < 0.9 ? forward : right;
      vec3Scale(shin, axis, vec3Dot(axis, pole));
      vec3Sub(thigh, pole, shin);
    }
    vec3Normalize(thigh, thigh);
    vec3Scale(thigh, thigh, height);
    vec3Scale(shin, axis, along);
    vec3Add(thigh, thigh, shin);
    vec3Scale(shin, axis, d);
    vec3Sub(shin, shin, thigh);
    this.#aim(this.#upper, hip, knee.position, thigh);
    this.#aim(this.#lower, knee, ankle.position, shin);
    vec3TransformQuat(this.#from, this.#soleUp, footWorld);
    turn(this.#delta, this.#from, n);
    quatMultiply(footWorld, this.#delta, footWorld);
    inverse(this.#delta, parent);
    quatMultiply(this.#foot, this.#delta, footWorld);
    this.#apply(hip, this.#upper, weight, 0);
    this.#apply(knee, this.#lower, weight, 4);
    this.#apply(ankle, this.#foot, weight, 8);
    this.#applied = true;
    return distance >= min - EPSILON_3D && distance <= max + EPSILON_3D;
  }
}

/** Add an independent local offset beneath a uniquely named skeleton joint. Detach with removeFromParent(). */
export function createBoneSocket3D(skeleton: Skeleton3D, name: string): Object3D {
  if (!(skeleton instanceof Skeleton3D) || typeof name !== 'string' || !name) invalid('socket bone');
  let match: Object3D | undefined;
  for (const bone of skeleton.bones)
    if (bone.name === name) {
      if (match) invalid('ambiguous socket bone');
      match = bone;
    }
  if (!match) invalid('missing socket bone');
  return match.addChild(new Object3D());
}
