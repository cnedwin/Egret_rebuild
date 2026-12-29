// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnimationMixer3D,
  FootIK3D,
  Mesh3D,
  Object3D,
  RenderList3D,
  Scene3D,
  World3DError,
  createAdditiveClip3D,
  createAdditiveLayer3D,
  createAnimationClip3D,
  createAnimationStateMachine3D,
  createBoxGeometry3D,
  createLimbIK3D,
  createLookAt3D,
  createPerspectiveCamera3D,
  createPoseStack3D,
  createRootMotion3D,
  createUnlitMaterial3D,
  quatFromEuler,
  quatMultiply,
  vec3TransformQuat
} from '@egret/engine/world3d';

const near = (actual, expected, epsilon = 1e-5, what = '') => {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= epsilon, `${what}[${i}] ${actual[i]} != ${expected[i]}`);
};
const refuses = (run, words) =>
  assert.throws(
    run,
    error => error instanceof World3DError && error.code === 'WORLD3D_INPUT_INVALID' && words.test(error.message)
  );
const joint = (parent, name, x = 0, y = 0, z = 0) => {
  const node = new Object3D();
  node.name = name;
  node.setPosition(x, y, z);
  return parent ? parent.addChild(node) : node;
};
const euler = (x, y, z) => [...quatFromEuler([0, 0, 0, 1], x, y, z)];
const worldTurn = node => {
  let q = [0, 0, 0, 1];
  for (let at = node; at; at = at.parent) q = quatMultiply([0, 0, 0, 1], at.quaternion, q);
  return q;
};
const direction = (node, axis) => [...vec3TransformQuat([0, 0, 0], axis, worldTurn(node))];
const angleBetween = (a, b) =>
  Math.acos(
    Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b))))
  );
const keys = (duration, count, at) => {
  const times = [],
    values = [];
  for (let i = 0; i <= count; i++) {
    times.push((i / count) * duration);
    values.push(...at(i / count));
  }
  return { times, values };
};

// ---- root motion ----------------------------------------------------------
/** Hips that walk forward with a bob and a sway, in a clip of one second. */
const stride = (length, name = 'stride') =>
  createAnimationClip3D({
    name,
    tracks: [
      {
        targetName: 'hips',
        path: 'position',
        ...keys(1, 60, t => [0.03 * Math.sin(t * 2 * Math.PI), 1 + 0.04 * Math.sin(t * 4 * Math.PI), length * t])
      }
    ]
  });

test('root motion carries the character over loop seams at any frame rate and leaves the bob on the bone', () => {
  for (const steps of [7, 60, 143, 1]) {
    const root = joint(undefined, 'root'),
      hips = joint(root, 'hips', 0, 1, 0),
      mixer = new AnimationMixer3D(root);
    mixer.clipAction(stride(1.5)).play();
    const motion = createRootMotion3D(mixer, { bone: 'hips' });
    let longest = 0;
    for (let i = 0; i < steps; i++) {
      mixer.update(3.25 / steps);
      motion.update();
      motion.applyTo();
      longest = Math.max(longest, motion.deltaPosition[2]);
      near([hips.position[0], hips.position[2]], [0, 0], 1e-6, 'bone keeps no travel ');
    }
    near(root.position, [0.03, 0, 1.5 * 3.25], 1e-4, steps + ' steps ');
    near([hips.position[1]], [1 + 0.04 * Math.sin(0.25 * 4 * Math.PI)], 1e-5);
    assert.ok(longest < (1.5 * 3.25) / steps + 1e-4, 'a seam moved further than the other frames');
  }
});

test('root motion runs backwards, back and forth, and once to the end', () => {
  const travel = (loop, timeScale, seconds, start = 0) => {
    const root = joint(undefined, 'root');
    joint(root, 'hips', 0, 1, 0);
    const mixer = new AnimationMixer3D(root),
      action = mixer.clipAction(stride(2)).play();
    action.loop = loop;
    action.timeScale = timeScale;
    action.time = start;
    const motion = createRootMotion3D(mixer, { bone: 'hips' });
    let z = 0;
    for (let i = 0; i < 10; i++) {
      mixer.update(seconds / 10);
      motion.update();
      z += motion.deltaPosition[2];
    }
    return z;
  };
  near([travel('repeat', -1, 2.5)], [-5], 1e-4);
  near([travel('pingpong', 1, 1.5)], [1], 1e-4);
  near([travel('once', 1, 3)], [2], 1e-4);
  near([travel('once', 1, 3, 0.5)], [1], 1e-4);
});

test('a clip that walks a circle brings the character back to its place and heading', () => {
  // The bone lies in an armature turned and scaled as files often have it, and its own axes point elsewhere.
  const root = joint(undefined, 'root'),
    armature = joint(root, 'armature');
  armature.setScale(0.01).setRotation(-Math.PI / 2, 0, 0);
  const rest = euler(0.4, 0.2, -0.1),
    hips = joint(armature, 'hips', 0, 0, 100);
  hips.quaternion.set(rest);
  const radius = 2,
    circle = createAnimationClip3D({
      tracks: [
        {
          targetName: 'hips',
          path: 'position',
          // Around (-2, 0) in the character's plane, starting at its origin and heading along +Z.
          ...keys(4, 240, t => {
            const a = t * 2 * Math.PI,
              x = radius * Math.cos(a) - radius,
              z = radius * Math.sin(a);
            // Character (x, y, z) is armature (x, -z, y) here, at a hundredth of the size.
            return [x * 100, -z * 100, 100];
          })
        },
        {
          targetName: 'hips',
          path: 'quaternion',
          ...keys(4, 240, t => [
            // Turning left as it goes: about +Y of the character, which is +Z of the armature.
            ...quatMultiply([0, 0, 0, 1], euler(0, 0, -t * 2 * Math.PI), rest)
          ])
        }
      ]
    });
  const mixer = new AnimationMixer3D(root);
  mixer.clipAction(circle).play();
  const motion = createRootMotion3D(mixer, { bone: hips });
  root.setPosition(5, 0, 7).setRotation(0, 0.6, 0).setScale(1.2);
  const heading = [...root.quaternion];
  let turned = 0,
    furthest = 0;
  for (let i = 0; i < 480; i++) {
    mixer.update(1 / 60);
    motion.update();
    motion.applyTo();
    turned += motion.deltaTurn;
    furthest = Math.max(furthest, Math.hypot(root.position[0] - 5, root.position[2] - 7));
    near(motion.deltaPosition.subarray(0, 1), [0], 2e-3, 'always moves the way it faces ');
    near(hips.position, [0, 0, 100], 1e-2);
  }
  near([turned], [-4 * Math.PI], 1e-3);
  near([furthest], [2 * radius * 1.2], 1e-2);
  near(root.position, [5, 0, 7], 2e-3);
  near([Math.abs(root.quaternion[1])], [Math.abs(heading[1])], 1e-3);
});

test('root motion blends clips by weight and takes only the parts asked for', () => {
  const root = joint(undefined, 'root'),
    hips = joint(root, 'hips', 0, 1, 0),
    mixer = new AnimationMixer3D(root),
    slow = mixer.clipAction(stride(1, 'slow')).play(),
    fast = mixer.clipAction(stride(4, 'fast')).play();
  slow.weight = 0.75;
  fast.weight = 0.25;
  const motion = createRootMotion3D(mixer, { bone: 'hips', turn: false });
  mixer.update(0.1);
  motion.update();
  near([motion.deltaPosition[2]], [0.1 * (0.75 + 1)], 1e-5);
  // Half the weight missing is half the travel, as the mixer fills the pose from rest.
  slow.weight = 0.5;
  fast.weight = 0;
  mixer.update(0.1);
  motion.update();
  near([motion.deltaPosition[2]], [0.05], 1e-5);
  // Weights above one in all are shares of their sum.
  slow.weight = fast.weight = 1;
  mixer.update(0.1);
  motion.update();
  near([motion.deltaPosition[2]], [0.25], 1e-5);

  const jump = createAnimationClip3D({
    name: 'jump',
    tracks: [
      { targetName: 'hips', path: 'position', times: [0, 1], values: [0, 1, 0, 0, 3, 0.5] },
      { targetName: 'hips', path: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, ...euler(0, 1, 0)] }
    ]
  });
  slow.stop();
  fast.stop();
  motion.setClipParts(jump, { horizontal: false, vertical: true });
  mixer.clipAction(jump).play();
  mixer.update(0.5);
  motion.update();
  near(motion.deltaPosition, [0, 1, 0], 1e-5);
  assert.equal(motion.deltaTurn, 0);
  near(hips.position, [0, 1, 0.25], 1e-5);
  near(hips.quaternion, euler(0, 0.5, 0), 1e-5);
});

test('a masked layer moves the character only when its mask holds the root bone', () => {
  const root = joint(undefined, 'root');
  joint(joint(root, 'hips', 0, 1, 0), 'arm', 0, 1, 0);
  const mixer = new AnimationMixer3D(root);
  mixer.clipAction(stride(1)).play();
  const wave = createAnimationClip3D({
    tracks: [
      { targetName: 'hips', path: 'position', times: [0, 1], values: [0, 1, 0, 0, 1, 50] },
      { targetName: 'arm', path: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, ...euler(1, 0, 0)] }
    ]
  });
  const motion = createRootMotion3D(mixer, { bone: 'hips' });
  mixer.clipAction(wave).play().setOverlay(['arm']);
  mixer.update(0.5);
  motion.update();
  near([motion.deltaPosition[2]], [0.5], 1e-5);
  mixer.clipAction(wave).setOverlay(['hips']);
  mixer.update(0.1);
  motion.update();
  near([motion.deltaPosition[2]], [5], 1e-3);
});

test('root motion goes on for a character out of sight, and its bone keeps the pose it had', () => {
  const scene = new Scene3D(),
    root = scene.addChild(joint(undefined, 'root')),
    hips = joint(root, 'hips', 0, 1, 0),
    list = new RenderList3D();
  root.setPosition(0, 0, 10); // behind the camera
  hips.addChild(new Mesh3D(createBoxGeometry3D(), createUnlitMaterial3D()));
  const mixer = new AnimationMixer3D(root);
  mixer.cullWhenNotDrawn = true;
  mixer.clipAction(stride(1)).play();
  const motion = createRootMotion3D(mixer, { bone: 'hips' });
  mixer.update(0.125);
  motion.update();
  const pose = [...hips.position];
  list.build(scene, createPerspectiveCamera3D());
  mixer.update(2.2);
  motion.update();
  assert.ok(mixer.isCulled);
  near([motion.deltaPosition[2]], [2.2], 1e-5);
  near(hips.position, pose, 0);
});

test('worldDelta gives a physics character its step in world space', () => {
  const root = joint(undefined, 'root')
    .setRotation(0, Math.PI / 2, 0)
    .setScale(2);
  joint(root, 'hips', 0, 1, 0);
  const mixer = new AnimationMixer3D(root);
  mixer.clipAction(stride(1)).play();
  const motion = createRootMotion3D(mixer, { bone: 'hips' });
  mixer.update(0.5);
  motion.update();
  near(motion.worldDelta([0, 0, 0]), [1, 0, 0], 1e-4);
});

// ---- additive layers --------------------------------------------------------
test('an additive clip adds its difference in the joint axes, by weight, below its mask, and is undone', () => {
  const root = joint(undefined, 'root'),
    spine = joint(root, 'spine', 0, 1, 0),
    leg = joint(root, 'leg', 0, 0, 0);
  const breathe = createAnimationClip3D({
    tracks: [
      { targetName: 'spine', path: 'quaternion', times: [0, 1], values: [...euler(0.5, 0, 0), ...euler(0.9, 0, 0)] },
      { targetName: 'spine', path: 'position', times: [0, 1], values: [0, 1, 0, 0, 1.2, 0] },
      { targetName: 'spine', path: 'scale', times: [0, 1], values: [2, 2, 2, 4, 4, 4] },
      { targetName: 'leg', path: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, ...euler(1, 0, 0)] },
      { targetName: 'leg', path: 'position', times: [0, 1], values: [3, 3, 3, 3, 3, 3] }
    ]
  });
  const difference = createAdditiveClip3D(breathe);
  assert.equal(difference.tracks.length, 4, 'a joint that never moves has no difference');
  const layer = createAdditiveLayer3D(root),
    action = layer.clipAction(difference, ['spine']).play();
  action.loop = 'once';
  action.clampWhenFinished = true;
  action.weight = 0.5;
  spine.setRotation(0, 1, 0);
  layer.update(1);
  near(spine.quaternion, quatMultiply([0, 0, 0, 1], euler(0, 1, 0), euler(0.2, 0, 0)), 1e-5);
  near(spine.position, [0, 1.1, 0]);
  near(spine.scale, [1.5, 1.5, 1.5]);
  near(leg.quaternion, [0, 0, 0, 1]);
  layer.restore();
  near(spine.quaternion, euler(0, 1, 0));
  near(spine.position, [0, 1, 0]);
  near(spine.scale, [1, 1, 1]);
  layer.restore();
  near(spine.quaternion, euler(0, 1, 0));
});

test('an aim offset is taken from another clip, and cubic keys keep their curve', () => {
  const at = (name, angle) =>
    createAnimationClip3D({
      name,
      tracks: [{ targetName: 'arm', path: 'quaternion', times: [0], values: euler(0, angle, 0) }]
    });
  const root = joint(undefined, 'root'),
    arm = joint(root, 'arm'),
    layer = createAdditiveLayer3D(root);
  const left = createAdditiveClip3D(at('left', 1), { reference: at('ahead', 0.4) });
  layer.clipAction(left).play();
  layer.update(0);
  near(arm.quaternion, euler(0, 0.6, 0));

  const curve = createAnimationClip3D({
    tracks: [
      {
        targetName: 'arm',
        path: 'position',
        interpolation: 'cubic',
        times: [0, 2],
        values: [0, 0, 0, 5, 0, 0, 1, 0, 0, 0, 0, 0, 7, 0, 0, 0, 0, 0]
      }
    ]
  });
  const mixer = new AnimationMixer3D(root),
    plain = mixer.clipAction(curve).play();
  mixer.update(0.8);
  const x = arm.position[0];
  plain.stop();
  arm.setPosition(0, 0, 0);
  const other = createAdditiveLayer3D(root);
  other.clipAction(createAdditiveClip3D(curve)).play();
  other.update(0.8);
  near([arm.position[0]], [x - 5], 1e-5);
});

test('additive clips refuse what they cannot take a difference from', () => {
  const clip = createAnimationClip3D({
      tracks: [{ targetName: 'a', path: 'position', times: [0], values: [1, 0, 0] }]
    }),
    other = createAnimationClip3D({ tracks: [] });
  refuses(() => createAdditiveClip3D(clip, { reference: other }), /no position track for a/);
  refuses(() => createAdditiveClip3D(createAdditiveClip3D(clip)), /already/);
  const root = joint(undefined, 'root');
  joint(root, 'a');
  refuses(() => createAdditiveLayer3D(root).clipAction(clip), /createAdditiveClip3D/);
  refuses(() => createAdditiveLayer3D(root).clipAction(createAdditiveClip3D(clip), ['nobody']), /nobody/);
});

// ---- limb IK ------------------------------------------------------------------
const arm = () => {
  const root = joint(undefined, 'root'),
    upper = joint(root, 'upper', 0.2, 1.4, 0),
    fore = joint(upper, 'fore', 0.3, 0, 0),
    hand = joint(fore, 'hand', 0.25, 0, 0);
  fore.setRotation(0, -0.4, 0);
  return { root, upper, fore, hand };
};

test('limb IK brings the hand to a grip, takes its turn, points the elbow, and is undone', () => {
  const { root, upper, fore, hand } = arm();
  root.setPosition(3, 0, -2).setRotation(0, 0.7, 0).setScale(1.5);
  const weapon = joint(root, 'weapon', 0.3, 1.1, 0.35).setRotation(0.3, 0.2, 1),
    grip = joint(weapon, 'grip', 0, 0.1, 0),
    before = [upper, fore, hand].map(node => [...node.quaternion]);
  const pole = [3, -5, -2],
    ik = createLimbIK3D(hand, { target: grip, rotationWeight: 1, pole });
  for (let i = 0; i < 40; i++) {
    ik.restore();
    weapon.setRotation(0.3 + i * 0.02, 0.2, 1 - i * 0.03);
    ik.update(1 / 60);
    near(hand.getWorldPosition([0, 0, 0]), grip.getWorldPosition([0, 0, 0]), 1e-5);
    assert.ok(ik.gap < 1e-9);
    assert.ok(angleBetween(direction(hand, [1, 0, 0]), direction(grip, [1, 0, 0])) < 1e-3);
    assert.ok(angleBetween(direction(hand, [0, 1, 0]), direction(grip, [0, 1, 0])) < 1e-3);
  }
  // The elbow lies in the half plane of the pole.
  const a = upper.getWorldPosition([0, 0, 0]),
    b = fore.getWorldPosition([0, 0, 0]),
    c = hand.getWorldPosition([0, 0, 0]),
    line = c.map((v, i) => v - a[i]),
    off = v => {
      const k = v.reduce((s, x, i) => s + x * line[i], 0) / line.reduce((s, x) => s + x * x, 0);
      return v.map((x, i) => x - line[i] * k);
    };
  assert.ok(angleBetween(off(b.map((v, i) => v - a[i])), off(pole.map((v, i) => v - a[i]))) < 1e-3);
  near([Math.hypot(...b.map((v, i) => v - a[i])), Math.hypot(...c.map((v, i) => v - b[i]))], [0.45, 0.375], 1e-5);
  ik.restore();
  [upper, fore, hand].forEach((node, i) => near(node.quaternion, before[i]));
});

test('a limb straightens towards a target out of reach without a jump, and says how far it stayed', () => {
  const { upper, fore, hand } = arm(),
    ik = createLimbIK3D(hand, { pole: [0.2, -3, 0] });
  let last,
    fastest = 0;
  for (let i = 0; i <= 200; i++) {
    const x = 0.4 + i * 0.002;
    ik.restore();
    ik.target = [0.2 + x, 1.4, 0];
    ik.update(1 / 60);
    const elbow = fore.getWorldPosition([0, 0, 0]);
    if (last) fastest = Math.max(fastest, Math.hypot(...elbow.map((v, k) => v - last[k])));
    last = elbow;
  }
  // Without the easing the elbow would drop the last centimeters in one frame.
  assert.ok(fastest < 0.008, 'the elbow jumped by ' + fastest);
  near([angleBetween(direction(upper, [1, 0, 0]), [1, 0, 0])], [0], 0.03);
  near([ik.gap], [0.8 - 0.55], 0.001);
  near(hand.getWorldPosition([0, 0, 0]), [0.75, 1.4, 0], 0.001);
});

test('the elbow turns over instead of flipping when the pole crosses the limb, and keeps still when it lies on it', () => {
  const { fore, hand } = arm(),
    ik = createLimbIK3D(hand, { target: [0.6, 1.4, 0], pole: [0.4, 1.7, 0] });
  ik.update(1 / 60);
  let last = fore.getWorldPosition([0, 0, 0]);
  const start = last;
  assert.ok(last[1] > 1.4);
  let most = 0;
  for (let i = 0; i < 60; i++) {
    ik.restore();
    ik.pole = [0.4, i < 30 ? 1.7 - i * 0.02 : 1.1, 0];
    ik.update(1 / 60);
    const at = fore.getWorldPosition([0, 0, 0]);
    most = Math.max(most, Math.hypot(...at.map((v, k) => v - last[k])));
    last = at;
  }
  assert.ok(last[1] < 1.4, 'the elbow went over');
  assert.ok(most < 0.12, 'the elbow flipped by ' + most);
  // A pole on the line says nothing: the bend stays where it was.
  ik.restore();
  ik.pole = [0.5, 1.4, 0];
  ik.update(1 / 60);
  near(fore.getWorldPosition([0, 0, 0]), last, 1e-5);
  assert.notDeepEqual(start, last);
});

test('the elbow bends as a hinge: the upper arm does not roll to reach', () => {
  const { root, upper, fore, hand } = arm();
  // The hinge of this arm is its own Y axis. Reaching anywhere must keep the forearm in the plane at right angles to it.
  const ik = createLimbIK3D(hand, {});
  for (const target of [
    [0.5, 1.2, 0.2],
    [0.1, 1.6, 0.35],
    [0.4, 1.1, -0.2],
    [0.2, 0.95, 0.1]
  ]) {
    ik.target = target;
    ik.update(1 / 60);
    near(hand.getWorldPosition([0, 0, 0]), target, 1e-5);
    const [x, , z] = fore.quaternion;
    near([x, z], [0, 0], 1e-5, 'only the hinge moves ');
    ik.restore();
  }
  // An animation that passes through straight keeps the hinge it was last seen to bend about.
  root.setRotation(0.9, 0, 0);
  fore.setRotation(0, 0, 0);
  ik.target = root.localToWorld([0, 0, 0], [0.5, 1.2, 0.2]);
  ik.update(1 / 60);
  near([fore.quaternion[0], fore.quaternion[2]], [0, 0], 1e-5);
  assert.ok(fore.quaternion[1] < -0.1, 'it bends to the same side');
  ik.restore();
  root.setRotation(0, 0, 0);
  // Animated straight from the start, it bends about the hinge it was given.
  fore.setRotation(0, 0, 0);
  const straight = createLimbIK3D(hand, { target: [0.55, 1.4, 0], hinge: [0, 0, 1] });
  straight.update(1 / 60);
  near([fore.quaternion[0], fore.quaternion[1]], [0, 0], 1e-5);
  assert.ok(Math.abs(upper.quaternion[2]) > 0.1);
});

test('limb IK fades by weight and refuses broken input with advice', () => {
  const { root, upper, hand } = arm(),
    ik = createLimbIK3D(hand, { target: [0.4, 1.1, 0.2], weight: 0 }),
    from = hand.getWorldPosition([0, 0, 0]);
  ik.update(1 / 60);
  near(hand.getWorldPosition([0, 0, 0]), from);
  ik.weight = 0.5;
  ik.update(1 / 60);
  const half = hand.getWorldPosition([0, 0, 0]),
    left = Math.hypot(half[0] - 0.4, half[1] - 1.1, half[2] - 0.2);
  near([ik.gap], [left], 1e-6);
  assert.ok(left > 0.02 && left < Math.hypot(from[0] - 0.4, from[1] - 1.1, from[2] - 0.2));
  ik.restore();
  ik.weight = 1.5;
  refuses(() => ik.update(0.1), /weight/);
  ik.weight = 1;
  ik.rotationWeight = 1;
  refuses(() => ik.update(0.1), /world rotation/);
  ik.restore();
  ik.target = joint(hand, 'inHand');
  refuses(() => ik.update(0.1), /hangs from the limb/);
  ik.target = [NaN, 0, 0];
  refuses(() => ik.update(0.1), /target/);
  refuses(() => createLimbIK3D(upper), /two joints/);
  upper.setScale(1, 2, 1);
  ik.target = root;
  refuses(() => ik.update(0.1), /uniform scale/);
});

test('a limb the animation keeps straight does not roll about itself while its pole and its target move', () => {
  const root = joint(undefined, 'root'),
    upper = joint(root, 'upper', 0, 1.4, 0),
    hand = joint(joint(upper, 'fore', 0, -0.3, 0), 'hand', 0, -0.25, 0),
    ik = createLimbIK3D(hand, {});
  let last,
    fastest = 0;
  // The pole passes below the arm, through the direction the arm hangs in.
  for (let i = 0; i <= 120; i++) {
    const t = i / 60;
    ik.restore();
    ik.target = [0, 1.4 + 0.02 * Math.sin(t), 0.4];
    ik.pole = [0.6 - 0.6 * t, 0.6, 0.2];
    ik.update(1 / 60);
    const turn = worldTurn(upper);
    if (last)
      fastest = Math.max(
        fastest,
        2 * Math.acos(Math.min(1, Math.abs(turn.reduce((sum, v, k) => sum + v * last[k], 0))))
      );
    last = turn;
    near(hand.getWorldPosition([0, 0, 0]), ik.target, 1e-5);
  }
  assert.ok(fastest < 0.2, `the upper arm turned by ${fastest} in one frame`);
});

test('an arm that fades to a hold overhead goes up on one side instead of whipping over to the other', () => {
  for (const at of [
    [0.2, 1.89, 0.17],
    [0.18, 1.84, 0.14],
    [0.31, 1.9, 0.08],
    [0.3, 1.83, 0.05],
    [0.35, 1.8, 0.06]
  ])
    for (let phase = 0; phase < 8; phase++) {
      const root = joint(undefined, 'root'),
        upper = joint(root, 'upper', 0.2, 1.4, 0),
        fore = joint(upper, 'fore', 0, -0.28, 0),
        hand = joint(fore, 'hand', 0, -0.25, 0),
        ik = createLimbIK3D(hand, { target: at });
      let last,
        fastest = 0;
      for (let i = 0; i <= 30; i++) {
        ik.restore();
        upper.setRotation(0.5 * Math.sin(i / 10 + phase), 0, 0.1);
        fore.setRotation(-0.35, 0, 0);
        ik.weight = Math.min(1, i / 24);
        ik.update(1 / 60);
        const turn = worldTurn(upper);
        if (last)
          fastest = Math.max(
            fastest,
            2 * Math.acos(Math.min(1, Math.abs(turn.reduce((sum, v, k) => sum + v * last[k], 0))))
          );
        last = turn;
      }
      near(hand.getWorldPosition([0, 0, 0]), at, 0.005);
      assert.ok(fastest < 0.8, `the upper arm turned by ${fastest} in one frame on its way to ${at}`);
    }
});

test('limb IK and a look refuse nodes without a place and limits that are not numbers', () => {
  const { hand } = arm(),
    lost = joint(undefined, 'lost', NaN, 1, 1),
    ik = createLimbIK3D(hand, { target: lost });
  refuses(() => ik.update(1 / 60), /target node has no finite world position/);
  ik.target = [0.4, 1.1, 0.2];
  ik.pole = lost;
  refuses(() => ik.update(1 / 60), /pole node has no finite world position/);
  const { root, skull } = head(),
    options = { joints: [{ joint: 'head', share: 0.6 }] },
    look = createLookAt3D(root, options),
    before = [...skull.quaternion];
  look.target = lost;
  refuses(() => look.update(1 / 60), /target node has no finite world position/);
  look.target = [1, 1.5, 2];
  look.maxPitch = NaN;
  refuses(() => look.update(1 / 60), /maxPitch/);
  near(skull.quaternion, before, 0);
  for (const name of ['maxYaw', 'maxPitch', 'maxEye', 'behind', 'smoothTime', 'eyeSmoothTime'])
    for (const value of [NaN, -1]) refuses(() => createLookAt3D(root, { ...options, [name]: value }), new RegExp(name));
});

// ---- look-at --------------------------------------------------------------------
const head = () => {
  const root = joint(undefined, 'root'),
    neck = joint(root, 'neck', 0, 1.4, 0),
    skull = joint(neck, 'head', 0, 0.12, 0),
    left = joint(skull, 'eyeL', 0.03, 0.08, 0.09),
    right = joint(skull, 'eyeR', -0.03, 0.08, 0.09);
  // Axes that point anywhere, as rigs have them.
  neck.setRotation(0.3, 0.8, -0.2);
  skull.setRotation(-1, 0.1, 0.4);
  return { root, neck, skull, left, right };
};
const settle = (look, seconds = 3) => {
  for (let i = 0; i < seconds * 60; i++) {
    look.restore();
    look.update(1 / 60);
  }
};

test('a look is shared by neck, head and eyes, stays upright and reaches the target', () => {
  const { root, neck, skull, left } = head(),
    faces = [neck, skull, left].map(node =>
      vec3TransformQuat(
        [0, 0, 0],
        [0, 0, 1],
        worldTurn(node).map((v, i) => (i < 3 ? -v : v))
      )
    ),
    ups = vec3TransformQuat(
      [0, 0, 0],
      [0, 1, 0],
      worldTurn(skull).map((v, i) => (i < 3 ? -v : v))
    );
  root.setPosition(4, 1, 2).setRotation(0, 1, 0);
  const look = createLookAt3D(root, {
    joints: [
      { joint: 'neck', share: 0.3 },
      { joint: 'head', share: 0.5 }
    ],
    eyes: ['eyeL', 'eyeR']
  });
  // 0.8 radians to the side and level with the eyes.
  const eye = left.getWorldPosition([0, 0, 0]);
  look.target = [eye[0] + 50 * Math.sin(1.8), eye[1], eye[2] + 50 * Math.cos(1.8)];
  settle(look);
  const turn = (node, i) => {
    const d = direction(node, faces[i]);
    return Math.atan2(d[0], d[2]) - 1;
  };
  near([turn(neck, 0), turn(skull, 1), turn(left, 2)], [0.24, 0.64, 0.8], 3e-3);
  assert.ok(angleBetween(direction(skull, ups), [0, 1, 0]) < 2e-3, 'the head tilts');
  near([look.strength], [1], 1e-6);
});

test('a look keeps its limits and lets go of a target behind without turning through the front', () => {
  const { root, skull } = head();
  const look = createLookAt3D(root, { joints: [{ joint: 'head', share: 1 }], maxYaw: 1, maxPitch: 0.5 }),
    face = vec3TransformQuat(
      [0, 0, 0],
      [0, 0, 1],
      worldTurn(skull).map((v, i) => (i < 3 ? -v : v))
    ),
    rest = [...skull.quaternion],
    yaw = () => {
      const d = direction(skull, face);
      return Math.atan2(d[0], d[2]);
    };
  look.target = [20 * Math.sin(1.7), 60, 20 * Math.cos(1.7)];
  settle(look);
  near([yaw()], [1], 1e-3);
  near([Math.asin(direction(skull, face)[1])], [0.5], 1e-3);
  // All the way round the back, a full turn in four seconds: quiet at every frame, and never beyond the limit.
  let last = yaw(),
    fastest = 0,
    behind = 1;
  for (let i = 0; i < 240; i++) {
    const a = 1.7 + (i / 240) * 2 * Math.PI;
    look.target = [20 * Math.sin(a), 1.5, 20 * Math.cos(a)];
    look.restore();
    look.update(1 / 60);
    const now = yaw();
    fastest = Math.max(fastest, Math.abs(now - last));
    assert.ok(Math.abs(now) < 1.001);
    if (Math.abs(((a + Math.PI) % (2 * Math.PI)) - Math.PI) > 3) behind = Math.min(behind, look.strength);
    last = now;
  }
  assert.ok(fastest < 0.12, 'the head snapped by ' + fastest);
  assert.ok(behind < 0.05, 'the look held on behind the back');
  look.target = undefined;
  settle(look);
  near(skull.quaternion, rest);
  assert.equal(look.strength, 0);
});

test('a look follows alike at 30 and 144 frames a second, and at once after reset', () => {
  const at = fps => {
    const { root, skull } = head(),
      look = createLookAt3D(root, { joints: [{ joint: 'head', share: 1 }], smoothTime: 0.3 });
    look.target = [0, 1.5, 10];
    look.reset();
    look.update(1 / fps);
    look.target = [8, 1.5, 10];
    for (let i = 0; i < 0.5 * fps; i++) {
      look.restore();
      look.update(1 / fps);
    }
    return skull.quaternion;
  };
  near(at(30), at(144), 1e-5);
  const { root, skull } = head(),
    look = createLookAt3D(root, { joints: [{ joint: 'head', share: 1 }] });
  look.target = [5, 1.5, 5];
  look.reset();
  look.update(1 / 60);
  const snapped = [...skull.quaternion];
  settle(look);
  near(skull.quaternion, snapped, 2e-3);
  refuses(
    () =>
      createLookAt3D(root, {
        joints: [
          { joint: 'neck', share: 0.7 },
          { joint: 'head', share: 0.7 }
        ]
      }),
    /more than 1/
  );
  refuses(() => createLookAt3D(root, { joints: [{ joint: 'nose', share: 1 }] }), /nose/);
});

// ---- the order ---------------------------------------------------------------------
test('a pose stack undoes in reverse, so joints no clip writes do not drift', () => {
  const { root, upper, fore, hand } = arm(),
    nod = createAnimationClip3D({
      tracks: [{ targetName: 'upper', path: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, ...euler(0.3, 0, 0)] }]
    }),
    idle = createAnimationClip3D({ duration: 1, tracks: [] }),
    layer = createAdditiveLayer3D(root),
    look = createLookAt3D(root, { joints: [{ joint: 'upper', share: 0.5 }], smoothTime: 0 }),
    ik = createLimbIK3D(hand, { target: [0.5, 1.2, 0.2] }),
    foot = new FootIK3D(hand),
    order = [];
  layer.clipAction(createAdditiveClip3D(nod)).play().time = 0.5;
  layer.clipAction(createAdditiveClip3D(nod)).play();
  look.target = [3, 1, 3];
  const spy = (name, step) => ({
    update(seconds) {
      order.push(name);
      step.update(seconds);
    },
    restore() {
      order.push('-' + name);
      step.restore();
    }
  });
  const machine = createAnimationStateMachine3D(new AnimationMixer3D(root))
      .addState('idle', { clip: idle })
      .play('idle'),
    stack = createPoseStack3D(machine, [
      spy('layer', layer),
      spy('look', look),
      spy('ik', ik),
      { update: () => foot.apply([0.45, 1.15, 0.2], { weight: 0.5 }), restore: () => foot.restore() }
    ]),
    rest = [upper, fore, hand].map(node => [...node.quaternion]);
  for (let i = 0; i < 300; i++) stack.update(1 / 60);
  assert.deepEqual(order.slice(-6), ['-ik', '-look', '-layer', 'layer', 'look', 'ik']);
  assert.ok(angleBetween(direction(upper, [1, 0, 0]), [1, 0, 0]) > 0.1, 'the steps did something');
  stack.restore();
  [upper, fore, hand].forEach((node, i) => near(node.quaternion, rest[i], 1e-5));
  refuses(() => createPoseStack3D(machine, [foot]), /update/);
  refuses(() => createPoseStack3D(machine, [ik, ik]), /twice/);
});
