// SPDX-License-Identifier: Apache-2.0
// An optional driver for a play or hero actor. The game moves its upright
// root first, facing local +Z. Pass actual horizontal travel per second
// relative to the support, not the requested speed into a wall.
const up = [0, 1, 0];
const clamp = x => Math.min(1, Math.max(0, x));
const ease = x => x * x * (3 - 2 * x);
const sole = 0.09; // atelier ankle height in the flat standing pose

export function createActorLocomotion(W, actor, { sample, toe = false, walk = 0.85, run = 2.1 } = {}) {
  if (!actor.actions?.driveStep) throw new TypeError('Expected an articulated atelier actor');
  if (sample != null && typeof sample !== 'function') throw new TypeError('Expected a ground sampler');
  if (!(Number.isFinite(walk) && Number.isFinite(run) && run > walk && walk > 0)) throw new RangeError('Gait speeds');
  const { object, actions, figure } = actor;
  const { hips } = figure.bones;
  const legs = ['R', 'L'].map(side => {
    const foot = figure.bones['foot' + side];
    return { side, foot, ik: new W.FootIK3D(foot), target: [0, 0, 0], normal: [0, 1, 0] };
  });
  // Foot IK bends the uphill knee after the base action has already draped
  // the skirt. Carry only the extra bend into its front panels. Ease the hem back towards vertical below the knee.
  const panels = Object.values(figure.bones)
    .filter(n => /^coat\d+_[023]$/.test(n.name))
    .map(n => {
      const index = Number(n.name.at(-1));
      let root = n;
      for (let i = 0; i < index; i++) root = root.parent;
      const [x, , z] = root.position;
      const front = clamp((Math.cos(Math.atan2(x, z)) + 0.3) / 0.85);
      const weight = front * (index === 0 ? 0.84 : index === 2 ? -0.32 : -0.48);
      return { n, weight, leg: legs[x > 0 ? 1 : 0], rest: n.quaternion.slice() };
    });
  const knee = [0, 0, 0],
    tilt = [0, 0, 0, 1],
    applied = [0, 0, 0, 1];
  function bend(leg) {
    figure.bones['shin' + leg.side].getWorldPosition(knee);
    hips.worldToLocal(knee, knee);
    return Math.max(0, Math.atan2(knee[2], -knee[1]));
  }
  function drape() {
    for (const leg of legs) leg.lift = Math.max(0, bend(leg) - leg.bend);
    for (const { n, rest, weight, leg } of panels) {
      const lift = weight * leg.lift;
      if (!lift) continue;
      W.quatFromEuler(tilt, -lift, 0, 0);
      W.quatMultiply(applied, tilt, rest);
      n.setQuaternion(...applied);
    }
  }
  const frame = { phase: 0 };
  let savedY;
  function restore() {
    if (savedY === undefined) return;
    for (const { n, rest } of panels) n.setQuaternion(...rest);
    for (const { ik } of legs) ik.restore();
    hips.setPosition(hips.position[0], savedY, hips.position[2]);
    savedY = undefined;
  }
  function contact(x, z, side) {
    const hit = sample(x, z, side);
    if (hit == null) return;
    const [a, b, c] = hit.normal ?? up;
    const length = Math.hypot(a, b, c);
    if (![hit.height, a, b, c, length].every(Number.isFinite) || !(b > 0 && b / length >= 0.5))
      throw new RangeError('Expected a finite ground height and an upward normal');
    return hit;
  }
  function plant(scale, floor) {
    // Read both contacts before changing the pelvis or either leg. Keep
    // the current swing clearance and lower both hips by the lower step.
    let lower = 0;
    for (const leg of legs) {
      const { foot, target, side, normal } = leg;
      foot.getWorldPosition(target);
      const m = foot.matrixWorld;
      let hit = contact(target[0], target[2], side);
      let height = hit?.height ?? floor;
      // A raycaster may return the same scratch record on its next call.
      let [x, y, z] = hit?.normal ?? up;
      // A boot may reach a rising edge before the heel crosses it. Compare
      // both tangent planes at the same sole point; never sum the offsets.
      if (toe) {
        const dx = 0.16 * m[8],
          dz = 0.16 * m[10];
        const front = contact(target[0] + dx, target[2] + dz, side);
        if (front) {
          const [a, b, c] = front.normal ?? up;
          const level = front.height + (a * dx + c * dz) / b;
          if (!hit || level > height + 1e-6) {
            height = level;
            hit = front;
            x = a;
            y = b;
            z = c;
          }
        }
      }
      const length = Math.hypot(x, y, z);
      const offset = (height - floor) / scale;
      if (Math.abs(offset) > 0.18 + 1e-6) throw new RangeError('Terrain step exceeds 18 cm');
      lower = Math.min(lower, offset);
      // At mid-swing keep the authored ankle rotation. At contact align
      // the sole to the plane. Keep the sole point fixed, letting the
      // ankle move by the shoe height along the surface normal.
      const lift = Math.max(0, (target[1] - floor) / scale - sole);
      const swing = ease(clamp(lift / 0.07));
      normal[0] = ((1 - swing) * x) / length + (swing * m[4]) / scale;
      normal[1] = ((1 - swing) * y) / length + (swing * m[5]) / scale;
      normal[2] = ((1 - swing) * z) / length + (swing * m[6]) / scale;
      const reach = (scale * sole * (1 - swing)) / length;
      target[0] += reach * x;
      target[1] = height + scale * (sole * swing + lift) + reach * y;
      target[2] += reach * z;
      leg.hit = hit != null;
    }
    for (const leg of legs) leg.bend = bend(leg);
    for (const { n, rest } of panels) rest.set(n.quaternion);
    savedY = hips.position[1];
    hips.setPosition(hips.position[0], savedY + lower, hips.position[2]);
    try {
      for (const leg of legs) {
        if (leg.hit || lower) leg.ik.apply(leg.target, { normal: leg.normal });
      }
      drape();
    } catch (error) {
      restore();
      throw error;
    }
  }
  // Replace actor.update(dt) for this step. Calling restore() before
  // handing the actor back removes just this layer's ground correction.
  function update(dt, { speed, grounded = true, verticalSpeed = 0 }) {
    if (![dt, speed, verticalSpeed].every(Number.isFinite) || dt < 0 || speed < 0)
      throw new RangeError('Expected nonnegative seconds and speed, and finite vertical speed');
    object.updateWorldMatrix();
    const m = object.matrixWorld;
    const scale = m[5];
    if (
      !(scale > 0) ||
      Math.abs(m[4]) + Math.abs(m[6]) > 1e-5 * scale ||
      Math.abs(Math.hypot(m[0], m[2]) - scale) + Math.abs(Math.hypot(m[8], m[10]) - scale) > 1e-5 * scale
    )
      throw new RangeError('Locomotion requires an upright, uniformly scaled actor');
    restore();
    frame.speed = speed;
    frame.distance = (speed * dt) / scale;
    frame.grounded = grounded;
    frame.run = ease(clamp((speed / scale - walk) / (run - walk)));
    frame.jumpTime = grounded ? undefined : 0.49 + 0.54 * clamp(0.5 - verticalSpeed * 0.19);
    actions.driveStep(frame);
    actor.update(dt);
    if (grounded && sample) plant(scale, m[13]);
  }
  return {
    update,
    restore,
    get phase() {
      return frame.phase;
    },
    get runWeight() {
      return frame.run ?? 0;
    }
  };
}
