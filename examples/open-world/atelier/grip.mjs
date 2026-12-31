// SPDX-License-Identifier: Apache-2.0
// Calibrated against the skinned surfaces, not only the finger joints. The
// shorter little finger needs a shallower distal curl than the middle finger.
export const palm = [0.015, -0.082, 0.002];
export const handleRadius = 0.0128;
// The thumb bends back across the index, opposite the curl of the palm.
export const curl = [0.42, 0.77, -0.585, 0.6, 1.239, 1.018, 0.66, 1.315, 1.125, 0.58, 1.27, 1.08, 0.49, 1.166, 0.798];
export const gripFan = [0.27, 0.011, 0.003, -0.006, -0.029];

function vector(v, count) {
  if (v?.length !== count || !Array.from(v).every(Number.isFinite)) throw new RangeError('Invalid grip vector');
  return Array.from(v);
}

// Coordinates are metres in the tool frame. A grip's rotation specifies the
// wrist axes, not the backward transform for attaching a model to the hand.
// Keeping the model beneath a separate frame preserves its authored transform.
export function bindProp(W, figure, limbs, model, { position, rotation, primary = {}, secondary } = {}) {
  if (!(model instanceof W.Object3D) || model.parent) throw new TypeError('Expected a detached prop');
  for (let p = figure.object; p; p = p.parent) if (p === model) throw new TypeError('Prop contains the actor');
  const mount = new W.Object3D();
  const fixed = position !== undefined;
  const main = primary.hand ?? 'R';
  const other = main === 'R' ? 'L' : 'R';
  function target(spec, side) {
    const limb = limbs.find((l) => l.suffix === side);
    if (!limb || (spec.hand !== undefined && spec.hand !== side)) throw new RangeError('Invalid grip hand');
    const { sign, hand } = limb;
    const radius = spec.radius ?? handleRadius;
    const amount = vector(spec.curl ?? [1, 1, 1, 1, 1], 5);
    if (!Number.isFinite(radius) || radius < 0.004 || radius > 0.035 || amount.some((v) => v < 0 || v > 1))
      throw new RangeError('Grip radius or curl outside fitted range');
    const point = vector(spec.position ?? [0, 0, 0], 3);
    const wrist = mount.addChild(new W.Object3D());
    wrist.setRotation(...vector(spec.rotation ?? [0, 0, 0], 3));
    // Move the wrist away from thicker shafts, opening the distal joints.
    const center = [-sign * (palm[0] + radius - handleRadius), palm[1], palm[2]];
    const offset = W.vec3TransformQuat([0, 0, 0], center, wrist.quaternion);
    wrist.setPosition(...point.map((v, i) => v - offset[i]));
    const close = (handleRadius / radius) ** 0.29;
    const fingers = limb.digits.map((digit, j) => {
      const f = Math.floor(j / 3),
        t = amount[f];
      const bend = t * Math.min(1.15, close) * curl[j];
      const angles = [j % 3 === 0 ? gripFan[f] : 0, j === 0 ? -sign * 0.36 * t : 0, -sign * bend];
      return [digit, W.quatFromEuler([0, 0, 0, 1], ...angles)];
    });
    const ik =
      fixed || side !== main ? W.createLimbIK3D(hand, { target: wrist, rotationWeight: 1, softness: 0.002 }) : null;
    const pole = [0, 0, 0],
      elbow = [sign * 0.58, -0.46, -0.24];
    return {
      hand,
      wrist,
      ik,
      solve(dt) {
        if (ik) {
          ik.pole = figure.bones.spine3.localToWorld(pole, elbow);
          ik.update(dt);
        }
        for (const [digit, q] of fingers) digit.setQuaternion(...q);
      }
    };
  }
  const first = target(primary, main);
  const second = secondary ? target(secondary, other) : null;
  if (fixed) {
    mount.setPosition(...vector(position, 3));
    mount.setRotation(...vector(rotation ?? [0, 0, 0], 3));
  } else {
    if (rotation !== undefined) throw new RangeError('Use primary.rotation for a hand-mounted prop');
    // Invert the grip when the animated hand drives the shaft.
    const [x, y, z, w] = first.wrist.quaternion;
    mount.setQuaternion(-x, -y, -z, w);
    const p = W.vec3TransformQuat([0, 0, 0], first.wrist.position, mount.quaternion);
    mount.setPosition(-p[0], -p[1], -p[2]);
  }
  (fixed ? figure.object : first.hand).addChild(mount);
  try {
    mount.addChild(model);
  } catch (error) {
    mount.removeFromParent();
    throw error;
  }
  return {
    model,
    mount,
    grip: second?.wrist ?? first.wrist,
    get gap() {
      return Math.max(first.ik?.gap ?? 0, second?.ik?.gap ?? 0);
    },
    update(dt) {
      first.solve(dt);
      second?.solve(dt);
    },
    release() {
      if (model.parent === mount) model.removeFromParent();
      mount.removeFromParent();
    }
  };
}
