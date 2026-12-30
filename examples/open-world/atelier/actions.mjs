// SPDX-License-Identifier: Apache-2.0
// In-place choreography for kit/figure. Distances are in metres, time in seconds.
// A game may advance its motor along local +Z at speed. No input or renderer is required.
const TAU = Math.PI * 2;
const FADE = 0.26;
const names = ['idle', 'walk', 'run', 'bow', 'slash', 'work', 'spear'];
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
// Calibrated against the skinned surfaces, not only the finger joints. The
// shorter little finger needs a shallower distal curl than the middle finger.
const palm = [0.015, -0.082, 0.002];
const handleRadius = 0.0128;
const curl = [0.42, 0.77, 1.24, 0.6, 1.252, 1.04, 0.66, 1.326, 1.14, 0.58, 1.28, 1.09, 0.49, 1.176, 0.81];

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
  const brass = metal(0xc49346),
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
    rod(brass, 0.017, 0.031, -0.106);
    bar(brass, 0.024, 0.164, 0.025, 0.11);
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

// The supporting foot travels backward at exactly motor speed. Swing joins the
// two ends of support with matching velocity. Keep the sole above ground on lift.
function gait(phase, run, scale) {
  const stance = run ? 0.39 : 0.6;
  const stride = (run ? 1.4 : 0.85) * scale;

  const flight = Math.max(0, (phase - stance) / (1 - stance));
  const lift = Math.sin(Math.PI * flight) ** 2;
  return {
    reach: stride * (stance / 2 - phase + smooth(flight)),
    lift: lift * (run ? 0.181 : 0.085) * scale,
    pitch: lift * (run ? 0.49 : 0.22) * (1.25 - 1.5 * flight),
    stride
  };
}

/** Create immediately after createFigure. The controller borrows the rig, including its clothes. */
export function createActions(W, figure, { profile = 'slender' } = {}) {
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
      return { n, i, side, front: Math.max(0, Math.min(1, 1.22 - 1.23 * around)) };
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
  let kind = 'idle',
    clock = 0,
    t = 0,
    elapsed = FADE,
    active,
    dead = false,
    speed = 0,
    priorSpeed = 0;
  function set(next) {
    if (dead) throw new Error('Actions disposed');
    if (!names.includes(next)) throw new RangeError('Unknown figure action');
    if (next === kind) return;
    if (['spear', 'slash', 'work'].includes(next) && !outfit.has(next)) {
      outfit.set(next, makeProp(W, next, Math.min(0.4, reach * 0.65)));
    }
    if (active) b.handR.removeChild(active.prop);
    active = outfit.get(next);
    if (active) {
      active.prop.visible = false;
      b.handR.addChild(active.prop);
    }
    for (const { n, from } of opening) from.set(n.quaternion);
    for (let i = 0; i < 3; i++) start[i] = b.hips.position[i];
    priorSpeed = speed;
    kind = next;
    elapsed = t = 0;
  }

  function update(dt) {
    if (dead) throw new Error('Actions disposed');
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Expected nonnegative seconds');
    // Each frame starts from a fresh local pose, never the preceding IK result.
    // The gait, tool cycle and breathing have different periods. Wrapping all
    // three on a common short timer would introduce a visible step.
    clock += dt;
    t += dt;
    elapsed = Math.min(FADE, elapsed + dt);
    const fade = smooth(elapsed / FADE);
    const running = kind === 'run',
      moving = running || kind === 'walk';
    const period = running ? 0.68 : 1.08;
    const phase = (t / period) % 1;
    const swing = moving ? Math.cos(TAU * (phase - 0.04)) : 0;
    const breath = Math.sin(clock * 1.76);
    const bow = kind === 'bow' ? Math.sin(t * 1.24) ** 2 : 0;
    const strike = kind === 'slash' || kind === 'work';
    const sweep = strike ? Math.sin(t * (kind === 'work' ? 4.4 : 3.5) - 1.28) : 0;
    const thrust = kind === 'spear' ? Math.sin(t * 2.9) : 0;
    let rise = moving
      ? (running ? 0.043 : 0.029) + (running ? 0.012 : 0.016) * Math.cos((phase + 0.06) * 2 * TAU)
      : active
        ? 0.045
        : kind === 'bow'
          ? 0.008
          : 0.003;
    const yaw = (kind === 'slash' ? sweep * 0.18 : 0) - swing * 0.055 + thrust * 0.035;
    const lean =
      bow * 0.74 +
      (running ? 0.16 : moving ? 0.065 : 0) +
      breath * 0.013 +
      (kind === 'work' ? 0.165 + 0.11 * sweep : 0);
    const sway =
      (moving ? 0.017 * Math.sin(phase * TAU) : (kind === 'idle' ? -0.006 : 0) + 0.003 * Math.sin(clock)) +
      0.018 * thrust;
    if (moving) {
      // Let a long step pull the pelvis down only as far as required for the
      // planted boot. Account for the turn of the pelvis and a trailing toe.
      for (const limb of limbs) {
        const step = gait((phase + (limb.sign > 0 ? 0 : 0.5)) % 1, running, leg);
        limb.step = step;
        const jointX = limb.thigh.position[0];
        const dx = limb.ankle[0] - sway - Math.cos(yaw) * jointX;
        const dz = limb.ankle[2] + step.reach + Math.sin(yaw) * jointX;
        const down = Math.sqrt((0.84 * leg - 0.002) ** 2 - dx * dx - dz * dz);
        rise = Math.max(rise, 0.84 - (down + step.lift) / leg);
      }
    }
    b.hips.setPosition(sway, hips[1] - rise * leg, -bow * 0.07);
    b.hips.setRotation(0, yaw, 0);
    const lower = Math.min(lean * 0.46, lumbar);
    b.spine1.setRotation(lower, swing * 0.057, 0);
    b.spine2.setRotation(lean * 0.34, swing * 0.057 + (kind === 'slash' ? 0.1 * sweep : 0), -sway * 0.6);
    b.spine3.setRotation(lean * 0.2 + (lean * 0.46 - lower), swing * 0.051, 0);
    b.neck2.setRotation(0.1 * bow - 0.28 * lean, -swing * 0.052, 0);
    b.head.setRotation(
      0.16 * bow + 0.017 * breath - 0.35 * lean,
      kind === 'idle' ? 0.105 * Math.sin(clock * 0.94) : -yaw * 0.6 - swing * 0.079,
      0
    );
    const torso = active || kind === 'bow' ? turn(W, b.spine3) : null;
    const root = turn(W, object);
    let right = 0,
      left = 0;
    let travel = 0;
    for (const limb of limbs) {
      const { suffix, sign: s, ankle, thigh, shin, foot, legIK, upper, fore, hand, arm, digits } = limb;
      const footfall = limb.step;
      if (moving) travel = footfall.stride / period;
      const forward = moving ? footfall.reach : active ? s * 0.142 * leg : 0;
      const pitch = moving ? footfall.pitch : 0;
      thigh.setRotation(0, 0, 0);
      shin.setRotation(0.14, 0, 0);
      foot.setRotation(0, 0, 0);
      const at = [ankle[0] + (active ? s * 0.025 : 0), ankle[1] + (moving ? footfall.lift : 0), ankle[2] + forward];
      legIK.target = object.localToWorld([0, 0, 0], at);
      legIK.pole = object.localToWorld([0, 0, 0], [at[0] + s * 0.08, 0.51 * leg, 1]);
      legIK.rotation = mul(root, q(pitch, s * (moving ? 0.026 : 0.085), 0));
      legIK.update(dt);
      // A bent knee can advance while the lifted foot still trails behind.
      shin.getWorldPosition(knee);
      b.hips.worldToLocal(knee, knee);
      const lift = Math.atan2(knee[2], -knee[1]);
      if (s < 0) right = lift;
      else left = lift;
      b['toe' + suffix].setRotation(-Math.max(0, pitch) * 0.54, 0, 0);
      const rest = 0.005 + s * 0.033 + breath * 0.01;
      const space = moving ? 0.04 : 0;
      upper.setRotation(rest + s * swing * (running ? 0.56 : 0.39), 0, s * (upperZ + space + 0.004 * breath));
      fore.setRotation(running ? -1.19 : moving ? -0.37 - 0.16 * s * swing : -0.245, 0, s * lowerZ);
      hand.setRotation(-0.045, -s * 0.06, -s * (upperZ + lowerZ));
      const closed = !!active && (s < 0 || kind === 'spear');
      for (let j = 0; j < digits.length; j++) {
        const bend = closed ? curl[j] : running ? 0.57 : 0.122 + j * 0.008;
        // Oppose the thumb across the shaft toward the index finger.
        digits[j].setRotation(j === 0 ? (closed ? 0.27 : -0.21) : 0, closed && j === 0 ? -s * 0.36 : 0, -s * bend);
      }
      if (kind === 'spear' || kind === 'bow') arm.pole = b.spine3.localToWorld([0, 0, 0], [s * 0.67, -0.45, -0.3]);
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
      } else if (closed) {
        // Drive the cut from the shoulder and elbow, keeping the grip aligned
        // with the forearm instead of forcing the wrist onto a separate arc.
        upper.setRotation(-0.31 + 0.05 * sweep, kind === 'work' ? 0.16 : 0.14 + 0.53 * sweep, 0.035);
        fore.setRotation(-0.8 + 0.46 * sweep, 0, 0);
        hand.setRotation(0.17 + 0.09 * sweep, 0.08 * sweep, 0);
        arm.target = undefined;
        arm.update(dt);
      } else if (kind === 'bow') {
        arm.target = b.spine3.localToWorld([0, 0, 0], [s * 0.094, shoulderY - reach * 0.27, reach * 0.58]);
        arm.rotation = mul(torso, mul(q(-0.87, 0, 0), q(0, 0, -s * 1.12)));
        arm.update(dt);
      } else {
        arm.target = undefined;
        arm.update(dt);
      }
    }
    // Lift each panel from the solved knee in pelvis space, and taper the
    // support around to the side seams. Keep the hem softer than its anchor.
    const trailing = Math.min(0, right, left);
    for (const { n, i, side, front } of coat) {
      const lift = Math.max(0, side > 0 ? left : right);
      const support = mix(trailing, lift, front);
      const furl = 0.011 * Math.sin(2 * clock + side * 2.1 - i * 0.5);
      const follow = (i === 0 ? -(0.855 + 0.19 * (leg - 1)) : 0.076) * support;
      const spread =
        i === 0 ? side * ((moving ? 0.061 : 0.014) + 0.157 * Math.abs(support) * Math.min(1, 1.9 * front)) : 0;
      n.setRotation(follow + furl, 0, spread + furl * 0.47);
    }
    // The incoming tool must not cut across the previous pose before the
    // palms have closed and the support hand has reached the shaft.
    if (active) active.prop.visible = fade === 1;
    speed = mix(priorSpeed, travel, fade);
    if (fade < 1) {
      const end = b.hips.position;
      b.hips.setPosition(mix(start[0], end[0], fade), mix(start[1], end[1], fade), mix(start[2], end[2], fade));
      const blended = [0, 0, 0, 1];
      for (const { n, from } of opening) n.setQuaternion(...W.quatSlerp(blended, from, n.quaternion, fade));
    }
  }
  function dispose() {
    if (dead) return;
    dead = true;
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
    speed = 0;
    if (failures.length) throw new AggregateError(failures, 'Equipment disposal');
  }
  update(0);
  return {
    set,
    update,
    dispose,
    get name() {
      return kind;
    },
    get speed() {
      return speed;
    },
    get prop() {
      return active?.prop ?? null;
    },
    get grip() {
      return active?.grip ?? null;
    },
    get handGap() {
      if (!active?.grip) return 0;
      const p = active.grip.getWorldPosition(),
        h = b.handL.getWorldPosition();
      return Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]);
    }
  };
}
