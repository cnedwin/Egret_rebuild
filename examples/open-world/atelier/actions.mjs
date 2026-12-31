// SPDX-License-Identifier: Apache-2.0
// In-place choreography for kit/figure. Distances are in metres, time in seconds.
// A game may advance its motor along local +Z at speed. No input or renderer is required.
const TAU = Math.PI * 2;
import { swordFitting } from './ferrule.mjs';
import { cue, extraMoves } from './cues.mjs';
import { traversePose, crawlSpeed } from './traverse.mjs';
import { traverseCloth } from './folds.mjs';
import { seatCloth } from './seat.mjs';
const FADE = 0.25;
const names = ['idle', 'walk', 'run', 'bow', 'slash', 'work', 'spear', 'crawl', 'climb', ...extraMoves];
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
import { bindProp, palm, handleRadius, curl, gripFan } from './grip.mjs';
// Off-duty fingers rest in a staggered cascade. The left hand covers a
// closed right fist during a salute; leave the shaft poses independent.
const idleCurl = [0.26, 0.24, 0.18, 0.11, 0.24, 0.09, 0.18, 0.31, 0.14, 0.26, 0.39, 0.17, 0.33, 0.46, 0.21];
// Curl each finger independently around the sloping knuckle line of the fist.
const saluting = [0.773, 0.209, 0.112, 0.334, 0.367, 0.18, 0.216, 0.296, 0.16, 0.183, 0.205, 0.097, 0.193, 0.21, 0.12];
const saluteCurl = [0.884, 0.319, 0.286, 1.17, 1.484, 0.945, 1.2, 1.494, 1.025, 1.26, 1.454, 1.025, 1.31, 1.434, 1.055];
const fistCurl = [1.045, 0.26, 0.29, 1.27, 1.55, 0.97, 1.3, 1.56, 1.05, 1.36, 1.52, 1.05, 1.41, 1.5, 1.08];
const spread = [0, -0.118, -0.022, 0.042, 0.157];
const thumbRest = [0.26, 0.163, 0.081],
  thumbCover = [0.37, 0.11, 0.06],
  thumbFist = [0.054, 0.475, 0.107];

function turn(W, node) {
  const q = [0, 0, 0, 1];
  for (let n = node; n; n = n.parent) W.quatMultiply(q, n.quaternion, q);
  return q;
}

// Tools are made on first use. All shafts point along the gripping hand's +Z.
function makeProp(W, kind, apart) {
  const prop = new W.Object3D();
  prop.name = kind;
  prop.setPosition(...palm);
  const owned = new Set();
  function own(value) {
    owned.add(value);
    return value;
  }
  const metal = color => own(W.createStandardMaterial3D({ color, metallic: 0.82, roughness: 0.34 }));
  const brass =
      kind === 'slash'
        ? own(W.createStandardMaterial3D({ color: 0xffffff, vertexColors: true, roughness: 0.32, metallic: 0.65 }))
        : metal(0xc49346),
    steel = metal(0xb8cdd4);
  const wood = own(W.createStandardMaterial3D({ color: 0x662f21, roughness: 0.55 }));
  function part(geometry, material, z) {
    const mesh = prop.addChild(new W.Mesh3D(own(geometry), material));
    mesh.setPosition(0, 0, z);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
  function rod(material, radius, length, z, tip = radius, segments = 12) {
    const body = W.createCylinderGeometry3D({
      radiusTop: tip,
      radiusBottom: radius,
      height: length,
      radialSegments: segments
    });
    return part(body, material, z).setRotation(Math.PI / 2, 0, 0);
  }
  function bar(material, x, y, z, depth) {
    return part(W.createBoxGeometry3D(), material, depth).setScale(x, y, z);
  }
  let grip;
  if (kind === 'spear') {
    rod(wood, handleRadius, 1.62, 0.32);
    rod(brass, 0.018, 0.05, -0.48);
    rod(brass, 0.019, 0.09, 1.11);
    rod(steel, 0.049, 0.29, 1.29, 0, 4).setScale(1, 1, 0.24);
    // Both palms close on one shaft. Express the target wrist in shaft space.
    grip = prop.addChild(new W.Object3D());
    grip.name = 'leftGrip';
    grip.setRotation(0, 0, -0.88);
    const offset = W.vec3TransformQuat([0, 0, 0], [-palm[0], palm[1], palm[2]], grip.quaternion);
    grip.setPosition(-offset[0], -offset[1], apart - offset[2]);
  } else if (kind === 'slash') {
    rod(wood, handleRadius, 0.22, 0);
    part(swordFitting(W), brass, 0);
    rod(steel, 0.026, 0.63, 0.436, 0.019, 4).setScale(0.25, 1, 1);
    rod(steel, 0.019, 0.097, 0.7995, 0, 4).setScale(0.25, 1, 1);
  } else {
    rod(wood, handleRadius, 0.49, 0.142);
    rod(brass, 0.018, 0.023, -0.096);
    bar(steel, 0.064, 0.179, 0.074, 0.34);
    bar(brass, 0.067, 0.034, 0.078, 0.34);
  }
  return { prop, grip, owned };
}

// A guard, a high chamber on the rear leg, then a diagonal cut. The hips
// turn first, the elbow opens next and the blade finishes after the hand.
// Separate ramps let the body settle before the hand returns to guard.
function cutAt(t) {
  const beat = t % 1.8;
  const ramp = (a, b) => smooth(Math.max(0, Math.min(1, (beat - a) / (b - a))));
  const load = ramp(0.04, 0.44);
  const drive = ramp(0.38, 0.69);
  const cut = ramp(0.49, 0.81);
  const snap = ramp(0.55, 0.73);
  const settle = ramp(0.72, 1.01);
  const reset = ramp(1.03, 1.73);
  return {
    coil: load - drive,
    shift: drive - ramp(0.93, 1.62),
    chamber: load - cut,
    follow: cut - reset,
    extend: snap - settle,
    roll: ramp(0.48, 0.84) - ramp(1.02, 1.58)
  };
}

// The supporting foot travels backward at exactly motor speed. Swing joins the
// two ends of support with matching velocity. Keep the sole above ground on lift.
function strideLength(run, scale, broad) {
  return mix(broad ? 0.94 : 0.9, broad ? 1.43 : 1.4, run) * scale;
}
function gait(phase, run, scale, broad) {
  const stance = mix(0.6, 0.39, run);
  const stride = strideLength(run, scale, broad);
  const swing = Math.max(0, (phase - stance) / (1 - stance));
  // Recover the heel first, then bring the shin through and uncurl the
  // toe. Speed and slope meet the support curve on both sides of swing.
  const arc = Math.sin(Math.PI * swing);
  const recovery = swing + mix(0.094, 0.129, run) * arc;
  const height = Math.sin(Math.PI * recovery) ** 2;
  const roll = smooth(Math.min(1, swing * 2));
  const dorsiflex = Math.sin(Math.PI * Math.max(0, (swing - 0.55) / 0.45)) ** 2;
  const heel = 1 - smooth(Math.min(1, Math.min(phase, 1 - phase) / 0.075));
  const toe = 1 - smooth(Math.min(1, Math.abs(phase - stance) / 0.065));
  const settle = run * Math.sin(Math.PI * Math.max(0, (swing - 0.62) / 0.38)) ** 2;
  return {
    reach:
      stride * (stance / 2 - phase + smooth(swing - mix(0.025, 0.055, run) * arc ** 2)) +
      (mix(0.009, 0.025, run) - 0.025 * settle) * scale,
    lift:
      (height * mix(0.084, 0.203, run) +
        settle * 0.036 +
        run * 0.018 * Math.sin(Math.PI * Math.min(1, Math.min(swing, 1 - swing) / 0.165)) ** 2) *
      scale,
    // Transfer pressure from heel to forefoot within the two millimetres
    // below the welt. The ankle remains locked throughout stance.
    pitch:
      height * mix(0.34 - 0.23 * roll, 0.95 - 0.59 * roll, run) * Math.min(1, scale) -
      dorsiflex * mix(0.19, 0.143, run) -
      heel * mix(0.022, 0.013, run) +
      0.0035 * toe,
    outward: arc * arc * mix(0.012, 0.015, run),
    stride
  };
}

/** Create immediately after createFigure. The controller borrows the rig, including its clothes. */
export function createActions(W, figure, { profile = 'slender', longFront = false } = {}) {
  const { object, bones: b } = figure;
  const hips = [...b.hips.position];
  const q = (x, y, z) => W.quatFromEuler([0, 0, 0, 1], x, y, z);
  const mul = (a, b) => W.quatMultiply([0, 0, 0, 1], a, b);
  const opening = Object.values(b)
    .filter(n => !/^(jaw|eye|spare|hair)/.test(n.name))
    .map(n => ({ n, rest: n.quaternion.slice(), from: n.quaternion.slice() }));
  const start = [...hips];
  const outfit = new Map();
  const reach = Math.hypot(...b.foreArmR.position) + Math.hypot(...b.handR.position);
  const shoulder = Math.abs(b.upperArmR.position[0] + b.clavicleR.position[0]);
  const shoulderY = b.upperArmR.position[1] + b.clavicleR.position[1];
  const leg = (-b.shinR.position[1] - b.footR.position[1]) / 0.84;
  // The bind pose already flares out from shoulder to hand. Ease the
  // elbows off the ribcage, then bring the forearms back in towards the hips.
  const { hips: pelvis, waist, build, chest } = figure.shape;
  const width = 1 + (build - 1) * 0.53;
  const hip = Math.max(pelvis, waist) * width;
  const broad = profile === 'broad';
  // Allow for the fixed shoe width even when the hips are very narrow.
  const track = (broad ? 0.063 : 0.057) + Math.max(0, hip - 1) * 0.029;
  // A very short torso can fold the waistband through itself. Limit the
  // drop at the front edge (depth * sin(angle)) to 90% of the lumbar span.
  // Carry any remaining bow at the upper spine to keep the intended lean.
  const lumbar = Math.asin(Math.min(1, (0.9 * b.spine1.position[1]) / (0.15 * hip)));
  const wristX = (profile === 'broad' ? 0.252 : 0.231) + (shoulder - 0.18) * 0.24 + (hip - 1) * 0.12;
  const elbowX = Math.max(wristX + 0.004, shoulder + 0.036, 0.158 * width * (1 + 0.34 * (chest - 1)) + build * 0.059);
  function align(bone, shift) {
    const [x, y] = bone.position;
    return Math.asin(shift / Math.hypot(x, y)) - Math.atan2(Math.abs(x), -y);
  }
  const upperZ = align(b.foreArmR, elbowX - shoulder);
  const lowerZ = align(b.handR, wristX - elbowX) - upperZ;
  const knee = [0, 0, 0];
  const coat = Object.values(b)
    .filter(n => /^coat\d+_\d+$/.test(n.name))
    .map(n => {
      const i = Number(n.name.split('_')[1]);
      let root = n;
      for (let j = 0; j < i; j++) root = root.parent;
      const side = Math.sign(root.position[0]);
      const around = Math.atan2(Math.abs(root.position[0]), root.position[2]) / Math.PI;
      return {
        n,
        bind: n.position.slice(),
        saved: n.position.slice(),
        i,
        side,
        radial: Math.atan2(root.position[0], root.position[2]),
        front: Math.max(0, Math.min(1, 1.22 - 1.23 * around))
      };
    });
  const limbs = ['R', 'L'].map((suffix, i) => {
    const thigh = b['thigh' + suffix],
      shin = b['shin' + suffix],
      foot = b['foot' + suffix];
    const ankle = hips.map((x, k) => x + thigh.position[k] + shin.position[k] + foot.position[k]);
    const hand = b['hand' + suffix];
    return {
      suffix,
      sign: i ? 1 : -1,
      ankle,
      upper: b['upperArm' + suffix],
      fore: b['foreArm' + suffix],
      hand,
      arm: W.createLimbIK3D(hand, { rotationWeight: 1 }),
      thigh,
      shin,
      foot,
      legIK: W.createLimbIK3D(foot, { rotationWeight: 1, hinge: [1, 0, 0], softness: 0.002 }),
      digits: Array.from({ length: 15 }, (_, k) => b['finger' + Math.floor(k / 3) + (k % 3) + suffix])
    };
  });
  // A pair of critically damped modes per coat. Track thigh angular
  // displacements, not frame deltas. The bottom edge has more inertia.
  const trainMode = Array.from({ length: 2 }, () => ({ x: 0, v: 0 }));
  const shear = longFront ? (broad ? 0.65 : 1) : broad ? 0.45 : 0.82;
  function followCloth(m, target, dt) {
    const freq = (longFront ? 13 : 18) * (broad ? 1.08 : 1);
    const d = m.x - target,
      rate = m.v + freq * d;
    if (dt > 1) {
      m.x = target;
      m.v = 0;
      return;
    }
    const e = Math.exp(-dt * freq);
    m.x = target + (d + rate * dt) * e;
    m.v = (m.v - rate * dt * freq) * e;
  }
  let previous,
    previousTime = 0;
  let releasingBow = false,
    rollOver = false;
  let kind = 'idle',
    clock = 0,
    t = 0,
    elapsed = FADE,
    duration = FADE,
    retain = false,
    active,
    held,
    ground,
    dead = false,
    speed = 0,
    priorSpeed = 0;
  // A borrowed prop overrides the stock tool only while held. A bad
  // replacement cannot detach the old prop or change a game's own model.
  function hold(model, options) {
    if (dead) throw new Error('Actions disposed');
    const next = model === null ? null : bindProp(W, figure, limbs, model, options);
    held?.release();
    held = next;
    if (active) active.prop.visible = !held && (retain || elapsed === duration);
    return held?.mount ?? null;
  }
  function setGround(sample) {
    if (dead) throw new Error('Actions disposed');
    if (sample != null && typeof sample !== 'function') throw new TypeError('Expected a terrain sampler');
    ground = sample;
  }
  function set(next, transition = FADE) {
    if (dead) throw new Error('Actions disposed');
    if (!names.includes(next)) throw new RangeError('Unknown figure action');
    if (next === kind) return;
    if (!(transition > 0 && Number.isFinite(transition))) throw new RangeError('Invalid transition time');
    duration = transition;
    const tool = next === 'hold' || next === 'guard' ? 'slash' : next;
    if (['spear', 'slash', 'work'].includes(tool) && !outfit.has(tool)) {
      outfit.set(tool, makeProp(W, tool, Math.min(0.4, reach * 0.65)));
    }
    if (active) b.handR.removeChild(active.prop);
    retain = !!active && active === outfit.get(tool) && active.prop.visible;
    active = outfit.get(tool);
    if (active) {
      active.prop.visible = retain;
      b.handR.addChild(active.prop);
    }
    for (const { n, from } of opening) from.set(n.quaternion);
    for (let i = 0; i < 3; i++) start[i] = b.hips.position[i];
    for (const c of coat) c.saved.set(c.n.position);
    priorSpeed = speed;
    releasingBow = kind === 'bow';
    rollOver = (kind === 'meditate' && next === 'crawl') || (kind === 'crawl' && next === 'meditate');
    previous = kind;
    previousTime = t;
    kind = next;
    elapsed = t = 0;
  }

  // A single measured step from locomotion.mjs. Keep both styles on one
  // stride clock and use the same support curve as the unassisted clips.
  let pending;
  function driveStep(frame) {
    if (dead) throw new Error('Actions disposed');
    const { speed, grounded, run, phase } = frame;
    const next = !grounded ? 'jump' : speed === 0 ? 'idle' : run < 0.5 ? 'walk' : 'run';
    if ((kind === 'walk' || kind === 'run') && (next === 'walk' || next === 'run')) kind = next;
    else set(next, 0.12);
    if (next === 'walk' || next === 'run') {
      frame.phase = (phase + frame.distance / strideLength(run, leg, broad)) % 1;
    }
    pending = frame;
  }

  function update(dt) {
    if (dead) throw new Error('Actions disposed');
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Expected nonnegative seconds');
    // Each frame starts from a fresh local pose, never the preceding IK result.
    // The gait, tool cycle and breathing have different periods. Wrapping all
    // three on a common short timer would introduce a visible step.
    const input = pending;
    pending = undefined;
    clock += dt;
    t += dt;
    elapsed = Math.min(duration, elapsed + dt);
    const fade = smooth(elapsed / duration);
    for (const c of coat) c.n.setPosition(...c.bind);
    const running = kind === 'run',
      moving = running || kind === 'walk';
    const period = running ? 0.68 : 1.08;
    if (input) t = moving ? input.phase * period : (input.jumpTime ?? t);
    const phase = (t / period) % 1;
    const run = moving && input ? input.run : Number(running);
    const swing = moving ? Math.cos(TAU * (phase - mix(0.045, 0.022, run))) : 0;
    const breath = Math.sin(clock * 1.76);
    const bow = kind === 'bow' ? Math.sin(t * 1.24) ** 2 : 0;
    const cut = kind === 'slash' ? cutAt(t) : null;
    const sweep = kind === 'work' ? Math.sin(t * 4.4 - 1.28) : 0;
    const thrust = kind === 'spear' ? Math.sin(t * 2.9) : 0;
    let rise = active ? 0.045 : kind === 'bow' ? 0.008 : 0.003;
    if (moving)
      rise = mix(
        0.038 + 0.024 * Math.cos((phase - 0.04) * 2 * TAU),
        0.062 + 0.016 * Math.cos((phase - 0.197) * 2 * TAU),
        run
      );
    else if (cut) rise = 0.064 + 0.022 * cut.coil + 0.038 * cut.shift;
    const transfer = cut ? cut.shift - cut.coil : 0;
    const yaw = cut
      ? -0.055 + 0.18 * transfer
      : moving
        ? -mix(0.096, 0.108, run) * Math.cos(TAU * (phase + 0.008))
        : thrust * 0.035;
    const turnChest = cut ? 0.31 * transfer : 0;
    const drive = run ? Math.cos((phase - 0.22) * 2 * TAU) : 0;
    const lean =
      bow * 0.74 +
      (moving ? mix(0.048 + 0.012 * Math.sin(phase * TAU * 2), (broad ? 0.272 : 0.251) + 0.034 * drive, run) : 0) +
      (cut ? 0.091 + 0.154 * cut.shift - 0.044 * cut.coil : 0) +
      breath * 0.013 +
      (kind === 'work' ? 0.165 + 0.11 * sweep : 0);
    const balance = moving ? Math.cos(TAU * (phase - mix(0.3, 0.19, run))) : 0;
    const transferWeight = mix(0.043 * balance * (1.6 - 0.6 * balance ** 2), 0.019 * balance, run);
    const roll = balance * mix(broad ? 0.032 : 0.044, 0.022, run);
    const sway =
      (moving ? transferWeight * Math.sqrt(hip) : (kind === 'idle' ? -0.006 : 0) + 0.003 * Math.sin(clock)) +
      0.018 * thrust +
      0.042 * transfer;
    if (moving) {
      // Let a long step pull the pelvis down only as far as required for the
      // planted boot. Account for the turn of the pelvis and a trailing toe.
      const pelvisTurn = q(0, yaw, roll);
      for (const limb of limbs) {
        const step = gait((phase + (limb.sign > 0 ? 0 : 0.5)) % 1, run, leg, broad);
        limb.step = step;
        const joint = W.vec3TransformQuat([0, 0, 0], limb.thigh.position, pelvisTurn);
        const dx = limb.sign * (track + step.outward) - sway - joint[0];
        const dz = limb.ankle[2] + step.reach - joint[2];
        const down = Math.sqrt((0.84 * leg - 0.004) ** 2 - dx * dx - dz * dz);
        // Smooth the change from free motion to the leg's reach limit.
        const limit = 0.84 - (down + step.lift + limb.thigh.position[1] - joint[1]) / leg;
        rise = Math.max(rise, limit) + 0.0055 * Math.max(0, 1 - Math.abs(rise - limit) / 0.022) ** 2;
      }
    }
    b.hips.setPosition(sway, hips[1] - rise * leg, cut ? 0.078 * transfer * leg : -bow * 0.07);
    b.hips.setRotation(0, yaw, roll);
    const lower = Math.min(lean * 0.46, lumbar);
    const chestSwing = swing * mix(0.105, 0.136, run);
    b.spine1.setRotation(lower, chestSwing + turnChest * 0.32, moving ? -0.91 * roll : 0);
    b.spine2.setRotation(lean * 0.34, chestSwing + turnChest * 0.39, -sway * 0.6 - turnChest * 0.14);
    b.spine3.setRotation(lean * 0.2 + (lean * 0.46 - lower), swing * 0.051 + turnChest * 0.29, 0);
    b.neck2.setRotation(0.1 * bow - 0.28 * lean, -swing * mix(0.052, 0.074, run) - turnChest * 0.43, 0);
    if (kind === 'idle') {
      // Transfer weight to the left leg while the chest counter-rotates.
      // The feet are planted by the same limb solve as locomotion.
      const shift = Math.sin(clock * 0.7),
        twist = 0.052 + shift * 0.008;
      b.hips.setPosition(0.009 + 0.002 * shift, hips[1] - 0.006 * leg, -0.004);
      b.hips.setRotation(0, twist, -0.014);
      b.spine1.setRotation(0.012 + 0.006 * breath, -twist * 0.48, 0.021);
      b.spine2.setRotation(-0.015, -twist * 0.52, 0.007);
      b.spine3.setRotation(0.006 + 0.005 * breath, -twist * 0.34, -0.009);
      b.neck2.setRotation(-0.008, twist * 0.18, -0.01);
    }
    b.head.setRotation(
      0.16 * bow + 0.017 * breath - 0.35 * lean,
      kind === 'idle' ? 0.105 * Math.sin(clock * 0.94) : -yaw * 0.6 - swing * 0.079 - turnChest * 0.39,
      0
    );
    const extra = cue(kind, t, leg, profile === 'slender', !!input);
    if (extra) extra.pose(b, hips);
    // Sample local ground at the intended landing point. Lower the pelvis
    // with the lower foot, keeping the other knee free to bend on a step.
    if (!input && ground && (moving || kind === 'idle')) {
      let low = Infinity;
      for (const limb of limbs) {
        const x = moving ? limb.sign * (track + limb.step.outward) : limb.ankle[0];
        const z = limb.ankle[2] + (moving ? limb.step.reach : 0);
        const level = ground(x, z, limb.suffix) ?? 0;
        if (!Number.isFinite(level) || Math.abs(level) > 0.18) throw new RangeError('Terrain step exceeds 18 cm');
        limb.ground = level;
        low = Math.min(low, level);
      }
      const [x, y, z] = b.hips.position;
      b.hips.setPosition(x, y + low, z);
    } else for (const limb of limbs) limb.ground = 0;
    const torso = active || kind === 'bow' ? turn(W, b.spine3) : null;
    const root = turn(W, object);
    let right = 0,
      left = 0;
    let travel = 0;
    for (const limb of limbs) {
      const { suffix, sign: s, ankle, thigh, shin, foot, legIK, upper, fore, hand, arm, digits } = limb;
      const footfall = limb.step;
      if (moving) travel = footfall.stride / period;
      const forward = moving ? footfall.reach : active && !extra ? s * (cut ? 0.237 : 0.142) * leg : 0;
      const pitch = moving ? footfall.pitch : 0;
      thigh.setRotation(0, 0, 0);
      shin.setRotation(0.14, 0, 0);
      foot.setRotation(0, 0, 0);
      const at = [
        moving ? s * (track + footfall.outward) : ankle[0] + (active && !extra ? s * (cut ? 0.054 : 0.025) : 0),
        ankle[1] + (moving ? footfall.lift : 0) + limb.ground,
        ankle[2] + forward
      ];
      const pivot = extra ? extra.foot(at, s) : 0;
      legIK.target = object.localToWorld([0, 0, 0], at);
      legIK.pole =
        kind === 'meditate'
          ? object.localToWorld([0, 0, 0], [s * 0.61, 0.16, 0.34])
          : object.localToWorld(
              [0, 0, 0],
              [at[0] + s * (moving ? 0.119 : 0.08) + Math.sin(pivot), 0.51 * leg, Math.cos(pivot)]
            );
      legIK.rotation = mul(
        root,
        q(
          kind === 'meditate' ? 0.66 : pitch,
          pivot + s * (moving ? 0.026 : cut && s < 0 ? 0.39 : 0.085),
          kind === 'meditate' ? s * 0.81 : 0
        )
      );
      legIK.update(dt);
      // A bent knee can advance while the lifted foot still trails behind.
      shin.getWorldPosition(knee);
      b.hips.worldToLocal(knee, knee);
      const lift = Math.atan2(knee[2], -knee[1]);
      if (s < 0) right = lift;
      else left = lift;
      b['toe' + suffix].setRotation(-Math.max(0, pitch) * 0.54, 0, 0);
      if (moving) {
        // Opposite shoulder leads, elbow opens behind the hip and the
        // relaxed wrist trails the change of direction.
        const pump = s * Math.cos(TAU * (phase - mix(0.034, 0.005, run)));
        const follow = s * Math.cos(TAU * (phase - mix(0.096, 0.061, run)));
        const wrist = s * Math.sin(TAU * (phase - 0.096));
        const open = broad ? 0.052 : 0.036;
        upper.setRotation(
          mix(0.095 + (broad ? 0.327 : 0.296) * pump, 0.047 + (broad ? 0.67 : 0.63) * pump, run),
          -s * mix(0.042, 0.136, run),
          s * (upperZ + open + 0.031 * run)
        );
        fore.setRotation(
          mix(-0.309 + 0.085 * follow, -1.246 + 0.193 * follow, run),
          -s * mix(0.036, 0.092, run),
          s * (lowerZ - mix(0.038, 0.075, run))
        );
        hand.setRotation(
          mix(0.089 - 0.077 * wrist, 0.053 - 0.062 * wrist, run),
          -s * mix(0.49 + 0.08 * pump, 0.31, run),
          s * mix(0.091, -upperZ - lowerZ, run)
        );
      } else if (kind === 'idle') {
        // On the narrower stance the high skirt flares under the hanging
        // fingers. Bring the arm slightly forward before turning the palm.
        // The covering hand trails the fist and needs a little more room.
        const narrow = profile === 'slender';
        upper.setRotation(
          (narrow ? -0.048 : 0.047) + 0.04 * s + 0.01 * breath,
          -s * 0.023,
          s * (upperZ + 0.004 * breath)
        );
        fore.setRotation(-0.277 - 0.012 * s + 0.012 * breath, 0, s * lowerZ);
        hand.setRotation(0.133 + s * 0.022, -s * (0.62 + s * 0.075), s * (narrow ? 0.28 + 0.034 * s : 0.131));
      } else if (!cut) {
        const rest = 0.005 + s * 0.033 + breath * 0.01;
        const space = moving ? 0.04 : 0;
        upper.setRotation(rest + s * swing * 0.39, 0, s * (upperZ + space + 0.004 * breath));
        fore.setRotation(moving ? -0.37 - 0.16 * s * swing : -0.245, 0, s * lowerZ);
        hand.setRotation(-0.045, -s * 0.06, -s * (upperZ + lowerZ));
      }
      const closed = !!active && (s < 0 || kind === 'spear');
      for (let j = 0; j < digits.length; j++) {
        if (!closed) {
          const cover = kind === 'bow',
            fist = cover && s < 0;
          const bend = fist ? saluteCurl[j] : cover ? saluting[j] : idleCurl[j] * (0.88 + s * 0.04 + 0.055 * breath);
          const fan = j % 3 === 0 ? spread[j / 3] * (cover ? 0.51 : 1) : 0;
          const pitch = j < 3 ? (fist ? thumbFist : cover ? thumbCover : thumbRest)[j] : fan;
          const twist = j === 0 ? -s * (fist ? 0.371 : cover ? 0.22 : 0.43) : 0;
          // Set the thumb over the folded index as the stride opens up.
          const folded = j === 0 ? 0.3 : j < 3 ? thumbRest[j] * 0.39 : 0;
          digits[j].setRotation(
            mix(pitch, folded, run),
            mix(twist, j === 0 ? -s * 0.29 : 0, run),
            -s * mix(bend, j === 0 ? 0.81 : fistCurl[j] * 0.67, run)
          );
          continue;
        }
        const bend = curl[j];
        // Oppose the thumb across the shaft toward the index finger.
        digits[j].setRotation(j % 3 === 0 ? gripFan[j / 3] : 0, j === 0 ? -s * 0.36 : 0, -s * bend);
      }
      if (kind === 'spear') arm.pole = b.spine3.localToWorld([0, 0, 0], [s * 0.67, -0.45, -0.3]);
      if (closed && s > 0) {
        // Solve the far hand after the main hand, including the actual wrist rotation.
        arm.target = active.grip;
        arm.rotation = undefined;
        arm.update(dt);
      } else if (closed && kind === 'spear') {
        const pitch = -0.46 + thrust * 0.065;
        const angle = mul(mul(q(0, 1.25, 0), q(pitch, 0, 0)), q(0, 0, -0.95));
        const offset = W.vec3TransformQuat([0, 0, 0], palm, angle);
        const position = [
          -shoulder - 0.065 - offset[0],
          shoulderY - reach * 0.67 - offset[1],
          (0.52 + 0.09 * thrust) * reach - offset[2]
        ];
        arm.target = b.spine3.localToWorld([0, 0, 0], position);
        arm.rotation = mul(torso, angle);
        arm.update(dt);
      } else if (cut) {
        const { chamber, follow, extend, roll } = cut;
        if (s < 0) {
          // Rotate about the long axis of the forearm. Leave the wrist almost
          // straight as the blade changes from upright guard to a low finish.
          upper.setQuaternion(
            ...mul(
              q(0, 0.25 - 0.44 * chamber + 0.42 * follow, 0),
              q(-0.58 - 0.92 * chamber - 0.11 * follow - 0.34 * extend, 0, 0.07 - 0.15 * chamber)
            )
          );
          fore.setRotation(-0.95 - 0.03 * chamber + 0.22 * follow + 0.46 * extend, -0.15 - 1.71 * roll, 0.08);
          hand.setRotation(0.41, 0.05, 0.025);
        } else {
          // Open the off arm as a counterweight beyond the returning guard.
          upper.setRotation(-0.14 - 0.45 * chamber + 1.03 * follow, -0.18, 0.04 + 0.57 * follow);
          fore.setRotation(-1.05 - 0.22 * chamber + 0.77 * follow, -0.38, -0.35);
          hand.setRotation(0.1, -0.37, 0);
        }
        arm.target = undefined;
        arm.update(dt);
      } else if (closed) {
        upper.setRotation(-0.31 + 0.05 * sweep, 0.16, 0.035);
        fore.setRotation(-0.8 + 0.46 * sweep, 0, 0);
        hand.setRotation(0.17 + 0.09 * sweep, 0.08 * sweep, 0);
        arm.target = undefined;
        arm.update(dt);
      } else if (kind === 'bow') {
        // Solve both wrists in one chest frame. Arm length changes the
        // reach, but the hands keep their actual size across body presets.
        const place = reach * 0.545,
          lift = shoulderY - reach * 0.212;
        const target = s < 0 ? [-0.094, lift, place] : [0.065, lift - 0.058, place + 0.03086];
        // Approach from either side before closing, with the covering palm
        // leading in depth. Decay to rest at zero speed at the end of the blend.
        const open = 1 - fade ** 5;
        target[0] += s * 0.105 * open;
        // Keep depth clearance until the crossing wrists have rolled into place.
        target[2] += s * 0.069 * (1 - fade ** 17);
        upper.setRotation(0.05, 0, -s * 0.1);
        fore.setRotation(-0.68, 0, -s * 0.21);
        hand.setRotation(0, 0, 0);
        arm.target = b.spine3.localToWorld([0, 0, 0], target);
        arm.pole = b.spine3.localToWorld([0, 0, 0], [s * 0.59, -0.58, -0.19]);
        const palm = mul(q(-Math.PI / 2, 0, 0), q(0, 0, (-s * Math.PI) / 2));
        arm.rotation = mul(torso, mul(q(0, 0, s < 0 ? 0.09 : -0.68), palm));
        arm.update(dt);
      } else {
        arm.target = undefined;
        arm.update(dt);
      }
    }
    if (extra) for (const limb of limbs) extra.hands(limb, upperZ, lowerZ, idleCurl, fistCurl, spread);
    // Lift each panel from the solved knee in pelvis space, and taper the
    // support around to the side seams. Keep the hem softer than its anchor.
    const trailing = Math.min(0, right, left);
    const carry = cut ? 0.16 * (cut.shift - cut.coil) : 0;
    followCloth(trainMode[0], moving ? left : carry, dt);
    followCloth(trainMode[1], moving ? right : -carry, dt);
    if (kind !== 'climb' && kind !== 'crawl' && kind !== 'meditate')
      for (const { n, i, side, front, radial } of coat) {
        const lift = Math.max(0, side > 0 ? left : right);
        // In the wide guard the loaded hip rotates away from the leading
        // knee. Carry the front panel around the thigh, including its side seam.
        const guard = cut ? 0.105 + (side > 0 ? 0.155 : 0.057) * cut.coil : 0;
        const support = mix(trailing, lift, front + guard * (1 - front));
        const furl = 0.011 * Math.sin(2 * clock + side * 2.1 - i * 0.5);
        const follow = (i === 0 ? -(0.855 + 0.19 * (leg - 1)) : 0.076) * support;
        const spread =
          i === 0
            ? side * ((moving ? 0.061 : 0.014) + guard + 0.157 * Math.abs(support) * Math.min(1, 1.9 * front))
            : 0;
        // A full-length front closes the gap between the two seams and
        // picks up both sides' weights. Carry it over the leading knee.
        const clearance = longFront && cut && i === 0 ? 0.118 * front * front * (0.32 + 0.68 * cut.shift) : 0;
        const deep = kind === 'crouch' ? extra.bend : kind === 'jump' ? Math.max(0, extra.down / 0.2) : 0;
        const room = extra && i === 0 ? Math.max(0, support) * (0.104 * front + 0.026) : 0;
        if (extra && kind !== 'turn') {
          const over = Math.max(front, front > 0 ? Math.min(1, front + 0.27) : 0);
          const u = Math.max(0, support);
          const fold = lift * over;
          const trail = deep * Math.pow(1 - over, 2);
          const flick = kind === 'jump' ? extra.air * (0.25 + 0.75 * front) * (side > 0 ? 0.68 : 1.14) : 0;
          const swing =
            [
              -0.93 * fold - 0.04 * deep + 0.27 * trail,
              -0.15 * fold + 0.26 * trail,
              0.28 * fold + 0.16 * trail,
              0.68 * fold - 0.17 * trail,
              0.08 * fold
            ][i] || 0;
          n.setRotation(
            swing + furl - room - flick * (i === 1 ? 0.39 : i === 2 ? 0.66 : i === 3 ? 0.04 : 0),
            0,
            spread + furl * 0.47 + (i === 0 ? side * (0.115 * u + 0.035 * deep) : 0)
          );
          continue;
        }
        // Let the cloth leave the knee and trail the body. The last two
        // links catch up after the thigh instead of rotating as one plate.
        const ripple =
          moving && i >= 2
            ? (0.15 + 0.85 * front) * mix(0.036, 0.063, run) * Math.sin(phase * TAU * 2 - 0.83 * i + 0.31 * side)
            : 0;
        const hem = moving && i === 3 ? Math.max(0, support) * front * mix(0.13, 0.21, run) : 0;
        const train = run && longFront && i === 1 ? run * 0.121 * Math.max(0, -Math.cos(radial)) : 0;
        const mode = trainMode[side > 0 ? 0 : 1];
        const target = moving ? (side > 0 ? left : right) : side * carry;
        const lag =
          (moving || cut ? 1 : 0) * (i === 2 ? 0.21 : i === 3 ? 0.36 : i === 4 ? 0.22 : 0) * shear * (target - mode.x);
        const free = (0.35 + 0.65 * front) * lag;
        n.setRotation(
          follow + furl - clearance - room + ripple + hem + train + free,
          0,
          spread + furl * 0.47 + 0.41 * side * ripple + side * lag * (0.13 + 0.14 * Math.cos(radial * 3))
        );
      }
    if (kind === 'crouch' || kind === 'jump') {
      // Allow the back seam to round the pelvis as the knees flex.
      const settle = kind === 'crouch' ? extra.bend : Math.max(0, (extra.down - 0.03) / 0.21);
      for (const { n, i, radial, bind } of coat) {
        const back = Math.max(0, -Math.cos(radial));
        if (!back || i < 1 || i > 2) continue;
        const sweep = settle * back * (i === 1 ? 0.054 : -0.027);
        n.setPosition(bind[0] + sweep * 0.62 * Math.sin(radial), bind[1], bind[2] - sweep);
      }
    }
    if (kind === 'crawl' || kind === 'climb') {
      traversePose({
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
        hips,
        q,
        mul,
        dt,
        longFront,
        mount: previous === 'idle' && kind === 'climb' ? elapsed / duration : 1
      });
      traverseCloth(coat, b, leg, profile, longFront, W, kind, t);
      if (kind === 'crawl') travel = crawlSpeed(t, dt, reach);
    }
    if (kind === 'meditate') {
      seatCloth(coat, b, leg, profile, longFront, W);
      for (const { arm, sign: s } of limbs) {
        // Hands rest softly on the lap. Shoulder height varies considerably
        // more than forearm length between the four character studies.
        arm.target = object.localToWorld(
          [0, 0, 0],
          [s * (0.279 + 0.19 * (shoulder - 0.18)), 0.303 + 0.023 * (leg - 1), 0.208 * leg]
        );
        arm.pole = object.localToWorld([0, 0, 0], [s * 0.47, 0.29, -0.25]);
        arm.rotation = mul(root, mul(q(0, -s * 0.52, 0), mul(q(-1.41, 0, 0), q(0, -s * 1.5, 0))));
        arm.update(dt);
      }
    }
    // The incoming tool must not cut across the previous pose before the
    // palms have closed and the support hand has reached the shaft.
    if (active) active.prop.visible = !held && (retain || fade === 1);
    speed = input?.speed ?? mix(priorSpeed, travel, fade);
    if (fade < 1) {
      const end = b.hips.position;
      const prone = previous === 'crawl' ? 1 - fade : kind === 'crawl' ? fade : 0;
      const ramp = x => smooth(Math.max(0, Math.min(1, x)));
      // Keep clearance until the crossed ankles have swept under the hips.
      const room = rollOver ? 0.134 * ramp((prone - 0.385) / 0.34) * (1 - Math.max(0, 1 - (1 - prone) / 0.21) ** 3) : 0;
      const lift = rollOver ? 0.364 * 16 * fade ** 2 * (1 - fade) ** 2 + room : 0;
      b.hips.setPosition(mix(start[0], end[0], fade), mix(start[1], end[1], fade) + lift, mix(start[2], end[2], fade));
      for (const { n, saved } of coat)
        n.setPosition(
          mix(saved[0], n.position[0], fade),
          mix(saved[1], n.position[1], fade),
          mix(saved[2], n.position[2], fade)
        );
      const blended = [0, 0, 0, 1];
      const mount = kind === 'climb' && previous === 'idle';
      const ready = mount ? ramp(elapsed / duration / 0.66) : fade;
      for (const { n, from } of opening) {
        const arm = mount && /^(upperArm|foreArm|hand|finger)/.test(n.name);
        n.setQuaternion(...W.quatSlerp(blended, from, n.quaternion, arm ? ready : fade));
      }
      // Clear the index before folding the thumb across it. The same short
      // arc in reverse opens the grip without brushing through the fingertip.
      // A retained weapon never changes hand pose during the blend.
      if (fade > 0 && !retain) {
        const salute = previous === 'bow' || kind === 'bow';
        const tool =
          active ||
          previous === 'slash' ||
          previous === 'hold' ||
          previous === 'guard' ||
          previous === 'work' ||
          previous === 'spear';
        const reach = 4 * fade * (1 - fade);
        if (salute || tool) {
          const k = (salute ? 1 : 0.78) * reach;
          b.finger00R.setQuaternion(...mul(q(-0.08 * k, -0.31 * k, 0.31 * k), b.finger00R.quaternion));
        }
        if (kind === 'spear' || previous === 'spear') {
          const k = 0.78 * reach;
          b.finger00L.setQuaternion(...mul(q(-0.08 * k, 0.31 * k, -0.31 * k), b.finger00L.quaternion));
        }
      }
      if (fade > 0) for (const limb of limbs) supportFoot(limb, root);
      // Bend forward while the ankles uncross. Reach down just outside
      // the knees, allowing each elbow to carry through to the prone pose.
      if (rollOver && fade > 0) {
        const brace = ramp(prone / 0.45) * ramp((1 - prone) / 0.41);
        const demand = ramp((prone - 0.08) / 0.39) * ramp((1 - prone) / 0.18);
        for (const [part, arc] of [
          [b.spine1, 0.245],
          [b.spine2, 0.385],
          [b.spine3, 0.348],
          [b.neck2, -0.31],
          [b.head, -0.31]
        ])
          part.setQuaternion(...mul(part.quaternion, q(arc * brace, 0, 0)));
        for (const limb of limbs) {
          const { upper, fore, hand, sign: s } = limb;
          const source = turn(W, hand);
          const u = upper.quaternion.slice(),
            v = fore.quaternion.slice(),
            h = hand.quaternion.slice();
          const shoulder = object.worldToLocal([0, 0, 0], upper.getWorldPosition());
          const ik = (limb.braceIK ??= W.createLimbIK3D(hand, { rotationWeight: 1, softness: 0.006 }));
          const target = mul(root, q(-0.68, (-s * Math.PI) / 2, 0));
          ik.rotation = W.quatSlerp([0, 0, 0, 1], source, target, 0.87);
          const footward = 0.308 - 0.059 * ramp((prone - 0.41) / 0.38);
          const y = Math.max(broad && longFront ? 0.171 : 0.151, shoulder[1] - reach * 0.94);
          ik.pole = object.localToWorld([0, 0, 0], [s * 0.68, 0.23, -0.26]);
          ik.target = object.localToWorld([0, 0, 0], [s * footward, y, 0.438 + 0.183 * ramp((prone - 0.36) / 0.58)]);
          ik.update(0);
          upper.setQuaternion(...W.quatSlerp(blended, u, upper.quaternion, demand));
          fore.setQuaternion(...W.quatSlerp(blended, v, fore.quaternion, demand));
          hand.setQuaternion(...W.quatSlerp(blended, h, hand.quaternion, demand));
        }
      }
      // Refit in pelvis space after the support IK. Interpolating the endpoint
      // folds alone misses the arc swept by both knees when the heels rise.
      if (fade > 0 && (kind === 'crawl' || previous === 'crawl' || (previous === 'climb' && kind === 'idle'))) {
        const influence = rollOver
          ? Math.min(1, 10 * prone, 65 * (1 - prone))
          : Math.min(1, 9 * fade, 9 * (1 - fade), 3.55 * (1 - prone));
        for (const link of coat) {
          (link.prior ??= link.n.position.slice()).set(link.n.position);
          (link.rot ??= link.n.quaternion.slice()).set(link.n.quaternion);
        }
        traverseCloth(coat, b, leg, profile, longFront, W, 'climb', t, true);
        // Follow the current knees, not the leg positions at either endpoint.
        if (rollOver && prone > 0.48) {
          const settle = ramp((prone - 0.48) / 0.51);
          for (const link of coat) (link.lap ??= link.n.position.slice()).set(link.n.position);
          traverseCloth(coat, b, leg, profile, longFront, W, 'crawl', previous === 'crawl' ? previousTime : t);
          for (const { n, lap } of coat) {
            const p = n.position;
            n.setPosition(mix(lap[0], p[0], settle), mix(lap[1], p[1], settle), mix(lap[2], p[2], settle));
          }
        }
        if (rollOver && prone < 0.4) {
          const open = smooth(Math.max(0, (prone - 0.2) / 0.2));
          for (const link of coat) (link.lap ??= link.n.position.slice()).set(link.n.position);
          seatCloth(coat, b, leg, profile, longFront, W, true);
          for (const { n, lap } of coat) {
            const p = n.position;
            n.setPosition(mix(p[0], lap[0], open), mix(p[1], lap[1], open), mix(p[2], lap[2], open));
          }
        }
        for (const { n, prior, rot } of coat) {
          const p = n.position;
          n.setPosition(mix(prior[0], p[0], influence), mix(prior[1], p[1], influence), mix(prior[2], p[2], influence));
          n.setQuaternion(...W.quatSlerp(blended, rot, n.quaternion, influence));
        }
      }
      if (rollOver) {
        // Ease the front slit over the crossed boot. Fan out over both knees
        // later in the turn. Add only the parent-relative share to each link.
        const slit = 0.082 * ramp(prone / 0.06) * ramp((0.61 - prone) / 0.095);
        const fan = ramp((prone - 0.48) / 0.22) * ramp((1 - prone) / 0.17);
        if (slit || fan)
          for (const { n, i, radial } of coat)
            if (i > 0 && i < 4) {
              const p = n.position,
                c = Math.cos(radial),
                front = Math.max(0, c);
              const h = fan * (i === 1 ? 0.15 : i === 2 ? 0.65 : 0.2);
              const edge = slit * front ** 5 * (i === 1 ? 0.18 : i === 2 ? 0.82 : 0);
              n.setPosition(
                p[0] + 0.062 * Math.sin(radial) * h,
                p[1],
                p[2] + (0.034 * c + 0.068 * front ** 2) * h + edge
              );
            }
      }
      if (releasingBow) {
        // Separate at the shoulders before the wrists uncurl. This offset
        // vanishes at both endpoints, including an interrupted transition.
        const release = fade * (1 - fade) ** 4;
        for (const { upper, sign } of limbs) {
          const side = sign * release;
          upper.setQuaternion(...mul(q(-1.45 * side, 2.5 * side, 0), upper.quaternion));
        }
      }
    }
    held?.update(dt);
  }
  // Local rotations sweep the shoe below both endpoints when a knee folds.
  // Project only the offending ankle, in actor space, preserving foot direction.
  function supportFoot(limb, root) {
    const { foot, suffix, ankle } = limb;
    const at = object.worldToLocal([0, 0, 0], foot.getWorldPosition());
    const rotation = turn(W, foot);
    const [x, y, z, w] = rotation;
    const up = W.vec3TransformQuat([0, 0, 0], [0, 1, 0], root);
    W.vec3TransformQuat(up, up, [-x, -y, -z, w]);
    const points = foot.getObjectByName('toecap' + suffix)?.geometry.getAttribute('position').data;
    let floor = 0;
    if (points) {
      for (let i = 0; i < points.length; i += 3) {
        floor = Math.min(floor, points[i] * up[0] + points[i + 1] * up[1] + points[i + 2] * up[2]);
      }
    } else {
      floor = -ankle[1];
    }
    const level = 0.0001 + limb.ground;
    if (at[1] + floor >= level) return;
    const pole = object.worldToLocal([0, 0, 0], limb.shin.getWorldPosition());
    // Between two low poses the knee also sweeps through the floor.
    // Unfold outwards only while both knee and sole need clearance.
    const fan = Math.min(level - floor - at[1], Math.max(0, 0.115 + limb.ground - pole[1]));
    at[1] = level - floor + 0.022 * smooth(Math.min(1, fan / 0.045));
    at[0] += limb.sign * 1.17 * fan;
    pole[1] += 1.7 * fan;
    // The regular solve has its own animated pole. Keep its history intact.
    const ik = (limb.floorIK ??= W.createLimbIK3D(foot, { rotationWeight: 1, hinge: [1, 0, 0], softness: 0 }));
    ik.rotation = rotation;
    ik.pole = object.localToWorld(pole, pole);
    ik.target = object.localToWorld(at, at);
    ik.update(0);
    // Clear the corrective pole so it cannot steer a later, unrelated blend.
    ik.target = undefined;
    ik.update(0);
  }

  function dispose() {
    if (dead) return;
    dead = true;
    held?.release();
    held = ground = undefined;
    if (active) b.handR.removeChild(active.prop);
    const failures = [];
    for (const { owned } of outfit.values())
      for (const item of owned) {
        try {
          item.dispose();
        } catch (error) {
          failures.push(error);
        }
      }
    outfit.clear();
    active = undefined;
    b.hips.setPosition(...hips);
    for (const { n, rest } of opening) n.setQuaternion(...rest);
    for (const c of coat) c.n.setPosition(...c.bind);
    speed = 0;
    if (failures.length) throw new AggregateError(failures, 'Equipment disposal');
  }
  update(0);
  return {
    set,
    hold,
    setGround,
    driveStep,
    update,
    dispose,
    get name() {
      return kind;
    },
    get time() {
      return t;
    },
    get blend() {
      return smooth(elapsed / duration);
    },
    get speed() {
      return speed;
    },
    get prop() {
      return held?.model ?? active?.prop ?? null;
    },
    get grip() {
      return held?.grip ?? active?.grip ?? null;
    },
    get handGap() {
      if (held) return held.gap;
      if (!active?.grip) return 0;
      const p = active.grip.getWorldPosition(),
        h = b.handL.getWorldPosition();
      return Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]);
    }
  };
}
