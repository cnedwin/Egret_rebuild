// SPDX-License-Identifier: Apache-2.0
// Shared by the steps that adjust a sampled pose: input checks, a joint's world turn without decomposing matrices,
// shortest arcs, and a critically damped approach that gives one result at any frame rate. Not in the public entry.
import { World3DError } from './core3D.js';
import { EPSILON_3D, quatIdentity, quatMultiply, vec3Cross, vec3Dot, type NumericArray3D } from './math3D.js';
import { Object3D } from './Object3D.js';

type Vector = ArrayLike<number>;

// Math.hypot boxes every argument, which adds up over a hundred joints a frame; lengths of a rig need no such care.
export function length3D(v: Vector): number {
  return Math.sqrt(v[0]! * v[0]! + v[1]! * v[1]! + v[2]! * v[2]!);
}
/** A zero-length input yields the zero vector instead of NaN. */
export function normalize3D(out: NumericArray3D, v: Vector): void {
  const length = Math.sqrt(v[0]! * v[0]! + v[1]! * v[1]! + v[2]! * v[2]!),
    inverse = length > 0 ? 1 / length : 0;
  out[0] = v[0]! * inverse;
  out[1] = v[1]! * inverse;
  out[2] = v[2]! * inverse;
}
export function normalizeTurn3D(out: NumericArray3D, q: Vector): void {
  const length = Math.sqrt(q[0]! * q[0]! + q[1]! * q[1]! + q[2]! * q[2]! + q[3]! * q[3]!);
  if (length === 0) {
    quatIdentity(out);
    return;
  }
  const inverse = 1 / length;
  out[0] = q[0]! * inverse;
  out[1] = q[1]! * inverse;
  out[2] = q[2]! * inverse;
  out[3] = q[3]! * inverse;
}
/** A turn about a unit axis. */
export function turnAbout3D(out: Float64Array, axis: Vector, radians: number): void {
  const s = Math.sin(radians * 0.5);
  out[0] = axis[0]! * s;
  out[1] = axis[1]! * s;
  out[2] = axis[2]! * s;
  out[3] = Math.cos(radians * 0.5);
}
export function invalidPose3D(detail: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', detail);
}
export function requireVector3D(value: Vector, what: string, direction = false): void {
  if (
    value?.length !== 3 ||
    !Number.isFinite(value[0]) ||
    !Number.isFinite(value[1]) ||
    !Number.isFinite(value[2]) ||
    (direction && length3D(value) < EPSILON_3D)
  )
    invalidPose3D(what);
}
export function requireShare3D(value: number, what: string): number {
  if (typeof value !== 'number' || !(value >= 0 && value <= 1)) invalidPose3D(what + ' must be from 0 to 1');
  return value;
}
/** A joint given itself or by its name under `root`. */
export function findJoint3D(root: Object3D, joint: Object3D | string, what: string): Object3D {
  if (joint instanceof Object3D) return joint;
  if (typeof joint !== 'string' || joint.length === 0) invalidPose3D(what + ' must be a node or its name');
  return root.getObjectByName(joint) ?? invalidPose3D(what + ': no node named ' + joint);
}
/** The conjugate, which is the inverse of a unit quaternion. */
export function quatConjugate(out: Float64Array, q: Vector): void {
  out[0] = -q[0]!;
  out[1] = -q[1]!;
  out[2] = -q[2]!;
  out[3] = q[3]!;
}
/** The world turn of a node from its own and its ancestors' quaternions; returns its world scale. */
export function worldTurn3D(out: Float64Array, node: Object3D | undefined, what: string): number {
  quatIdentity(out);
  let scale = 1;
  for (let at = node; at; at = at.parent) {
    const s = at.scale,
      q = at.quaternion;
    if (!(s[0]! > 0) || s[0] !== s[1] || s[0] !== s[2] || !Number.isFinite(s[0]! + q[0]! + q[1]! + q[2]! + q[3]!))
      invalidPose3D(what + ' requires positive uniform scale and finite rotations');
    scale *= s[0]!;
    quatMultiply(out, q, out);
  }
  normalizeTurn3D(out, out);
  return scale;
}
/** The shortest turn between two unit vectors. Exactly opposite ones turn about a fixed perpendicular. */
export function quatBetween(out: Float64Array, from: Vector, to: Vector): void {
  vec3Cross(out, from, to);
  out[3] = 1 + vec3Dot(from, to);
  if (out[3] < EPSILON_3D && length3D(out) < EPSILON_3D) {
    perpendicular3D(out, from);
    out[3] = 0;
  }
  normalizeTurn3D(out, out);
}
/** Some unit vector at a right angle to a unit vector, the same one every time. */
export function perpendicular3D(out: Float64Array, v: Vector): void {
  const x = v[0]!,
    y = v[1]!,
    z = v[2]!;
  if (Math.abs(x) < 0.9) {
    const inverse = 1 / Math.sqrt(y * y + z * z);
    out[0] = 0;
    out[1] = z * inverse;
    out[2] = -y * inverse;
  } else {
    const inverse = 1 / Math.sqrt(x * x + y * y);
    out[0] = y * inverse;
    out[1] = -x * inverse;
    out[2] = 0;
  }
}
/** `q` raised to a share of its turn, the short way round. Tolerates `out` being `q`. */
export function quatShare(out: Float64Array, q: Vector, share: number): void {
  const sign = q[3]! < 0 ? -1 : 1,
    sine = Math.sqrt(q[0]! * q[0]! + q[1]! * q[1]! + q[2]! * q[2]!);
  if (sine < 1e-12) {
    quatIdentity(out);
    return;
  }
  const half = Math.atan2(sine, q[3]! * sign) * share,
    k = (Math.sin(half) / sine) * sign;
  out[0] = q[0]! * k;
  out[1] = q[1]! * k;
  out[2] = q[2]! * k;
  out[3] = Math.cos(half);
}
/** Move `state[at]`, with its speed in `state[at + 1]`, towards `target` without overshoot from rest. */
export function approach3D(state: Float64Array, at: number, target: number, time: number, seconds: number): void {
  if (!(time > 0)) {
    state[at] = target;
    state[at + 1] = 0;
    return;
  }
  // The exact solution of a critically damped spring, so two half steps equal one whole step.
  const omega = 2 / time,
    decay = Math.exp(-omega * seconds),
    offset = state[at]! - target,
    rate = state[at + 1]! + omega * offset;
  state[at] = target + (offset + rate * seconds) * decay;
  state[at + 1] = (state[at + 1]! - rate * omega * seconds) * decay;
}
