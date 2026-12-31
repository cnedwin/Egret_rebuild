// SPDX-License-Identifier: Apache-2.0
// Actor space in metres. A vertical practice wall faces -Z at z=.40.
// The eight blocks are fixed throughout a complete ascent and descent.
const halfPi = Math.PI / 2;
const crawlPeriod = 1.83;
const strideFraction = 0.288;
// Integrate |cos| over every crossed half-cycle. The hand on the ground
// travels backwards by exactly this amount while its partner reaches ahead.
function advance(phase) {
  const half = Math.floor((phase + halfPi) / Math.PI);
  return 2 * half + Math.sin(phase - half * Math.PI);
}
export function crawlSpeed(time, dt, reach) {
  const w = (2 * Math.PI) / crawlPeriod,
    a = strideFraction * reach;
  const start = time - dt;
  return dt > 1e-8 ? (a * (advance(w * time) - advance(w * start))) / dt : a * w * Math.abs(Math.cos(w * time));
}
const smooth = (x) => x * x * (3 - 2 * x);
const lane = (t, start) => smooth(Math.max(0, Math.min(1, (t - start) / 0.119)));
const between = (t, from, back) => lane(t, from) - lane(t, back);

function layout(b) {
  const leg = (-b.shinR.position[1] - b.footR.position[1]) / 0.84;
  const shoulder =
    0.09 +
    0.89 * leg +
    b.spine1.position[1] +
    b.spine2.position[1] +
    b.spine3.position[1] +
    b.clavicleR.position[1] +
    b.upperArmR.position[1];
  return { leg, shoulder };
}

export function climbHolds(b) {
  const { leg, shoulder } = layout(b);
  const blocks = [];
  for (const s of [-1, 1])
    for (let level = 0; level <= 1; level++) {
      const side = (s > 0 ? 'L' : 'R') + level;
      blocks.push(
        {
          name: 'hand' + side,
          x: s * 0.245,
          y: shoulder - 0.058 + 0.265 * level,
          z: 0.316,
          width: 0.15,
          height: 0.056,
          depth: 0.168
        },
        {
          name: 'foot' + side,
          x: s * 0.193,
          y: (0.041 + 0.23 * level) * leg,
          z: 0.315,
          width: 0.175,
          height: 0.061,
          depth: 0.17
        }
      );
    }
  return blocks;
}

// The standing pass also solves the ankles. Do not feed its pole history
// to the second reach on the same frame (or vice versa).
const traversal = new WeakMap();
function solve(W, object, bone, target, pole, rotation, dt) {
  let ik = traversal.get(bone);
  if (!ik) {
    ik = W.createLimbIK3D(bone, { rotationWeight: 1, softness: 0.002 });
    traversal.set(bone, ik);
  }
  ik.target = object.localToWorld([0, 0, 0], target);
  ik.pole = object.localToWorld([0, 0, 0], pole);
  ik.rotation = rotation;
  ik.update(dt);
}

export function traversePose({
  W,
  kind,
  t,
  b,
  limbs,
  object,
  root,
  leg,
  reach,
  profile,
  longFront,
  hips,
  q,
  mul,
  dt,
  mount = 1
}) {
  const wide = profile === 'broad' && longFront;
  const climb = kind === 'climb';
  const cycle = (t / (climb ? 5.2 : crawlPeriod)) % 1;
  const wave = 2 * Math.PI * cycle;
  const { shoulder } = layout(b);
  const progress = between(cycle, 0.125, 0.51);
  const weight = Math.sin(2 * wave - 0.72);
  const pump = Math.sin(wave);
  if (climb) {
    b.hips.setPosition(0.043 * weight, hips[1] + leg * (-0.043 + 0.063 * progress), -0.11 + 0.061 * progress);
    b.hips.setRotation(0.12, 0.082 * pump, -0.038 * weight);
    b.spine1.setRotation(0.059, -0.063 * pump, 0.012 * weight);
    b.spine2.setRotation(0.052, -0.074 * pump, 0.017 * weight);
    b.spine3.setRotation(-0.018, -0.062 * pump, -0.023 * weight);
    b.neck2.setRotation(-0.23, 0.11 * weight, 0);
    b.head.setRotation(-0.26 - 0.079 * pump, 0.13 * weight, 0.036 * weight);
  } else {
    b.hips.setPosition(0.026 * pump, 0.233 + 0.014 * Math.sin(2 * wave), -0.056);
    b.hips.setRotation(1.56, 0.047 * pump, 0.072 * pump);
    b.spine1.setRotation(-0.041, -0.052 * pump, -0.038 * pump);
    b.spine2.setRotation(-0.103, -0.052 * pump, -0.088 * pump);
    b.spine3.setRotation(-0.111, -0.022 * pump, -0.067 * pump);
    b.neck2.setRotation(-0.571, 0.028 * pump, 0.025 * pump);
    b.head.setRotation(-0.436 + 0.039 * weight, 0.106 * pump, 0.016 * pump);
  }
  for (const { sign: s, suffix, upper, fore, hand, thigh, shin, foot, digits } of limbs) {
    // Move one limb at a time. The working hand opens during transport,
    // then curls over the edge while the opposite foot carries the load.
    const highHand = s < 0 ? between(cycle, 0, 0.875) : between(cycle, 0.25, 0.625);
    const highFoot = s < 0 ? between(cycle, 0.375, 0.5) : between(cycle, 0.125, 0.75);
    const handLift = Math.sin(Math.PI * highHand);
    const footLift = Math.sin(Math.PI * highFoot);
    const beat = s * Math.sin(wave);
    const fold = 0.5 - 0.5 * beat;
    thigh.setRotation(0, 0, 0);
    shin.setRotation(0.14, 0, 0);
    foot.setRotation(0, 0, 0);
    b['toe' + suffix].setRotation(0, 0, 0);
    const ankle = climb
      ? [
          s * (0.193 + 0.052 * footLift),
          (0.041 + 0.23 * highFoot) * leg + 0.1198 + 0.071 * footLift,
          0.142 - 0.195 * footLift
        ]
      : [s * (0.13 + 0.077 * fold), 0.151 + 0.053 * fold, -0.056 - leg * (0.853 - 0.222 * fold)];
    const knee = climb ? [s * 0.97, 0.49 * leg, 0.44] : [s * 0.82, -0.16, -0.32];
    const shoe = climb ? q(0, 0, 0) : q(2.07 - 0.37 * fold, s * 0.14, 0);
    solve(W, object, foot, ankle, knee, mul(root, shoe), dt);
    upper.setRotation(-0.52, 0, s * 0.09);
    fore.setRotation(-0.84, 0, 0);
    hand.setRotation(0, 0, 0);
    const swing = Math.max(0, s * Math.cos(wave)) ** 2;
    const wrist = climb
      ? [
          s * (0.245 + 0.043 * handLift),
          shoulder - 0.124 + 0.265 * highHand + 0.058 * handLift,
          0.202 - 0.099 * handLift
        ]
      : [
          s * (0.228 + 0.049 * swing),
          (wide ? 0.161 : 0.111) + 0.068 * swing,
          0.42 + reach * (0.51 + strideFraction * beat)
        ];
    // Both the approach and the loaded pose must use the same elbow
    // pole and twist history. Ease back before reaching over the lip.
    if (climb && mount < 1) {
      const high = smooth(Math.min(1, mount / 0.64));
      const over = smooth(Math.max(0, (mount - 0.64) / 0.36));
      const path = 1 - over;
      wrist[0] += s * 0.042 * path;
      wrist[1] += (shoulder - 0.196 + 0.23 * high - wrist[1]) * path;
      wrist[2] += (0.058 - wrist[2]) * path;
    }
    const elbow = climb ? [s * 0.71, shoulder - 0.43, -0.43] : [s * 0.67, wide ? 0.257 : -0.089, 0.41];
    const grip = climb
      ? mul(q(0, -s * halfPi, 0), q(0, 0, Math.PI))
      : q(-halfPi + (wide ? 1.225 : 0.715), -s * halfPi, 0);
    solve(W, object, hand, wrist, elbow, mul(root, grip), dt);
    for (let j = 0; j < digits.length; j++) {
      const thumb = j < 3,
        i = Math.floor(j / 3),
        k = j % 3;
      const fan = thumb ? (climb && j === 0 ? -0.12 : 0.13) : k === 0 ? (i - 2.5) * 0.084 : 0;
      const bend = thumb
        ? (climb ? [0.16, 0.12, 0.08] : [0.32, 0.29, 0.26])[j]
        : climb
          ? [[0.62069, 0.63964, 0.63819, 0.60005][i - 1], 1, 0.43][k] * (1 - 0.77 * handLift)
          : 0.039 + 0.008 * i + swing * 0.087;
      digits[j].setRotation(fan, thumb && j === 0 ? -s * 0.38 : 0, -s * bend);
    }
  }
}
