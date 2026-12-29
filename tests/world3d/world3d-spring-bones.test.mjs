// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Bone3D,
  Object3D,
  SPRING_BONES3D_LIMITS,
  World3DError,
  createSpringBones3D,
  quatFromEuler
} from '@egret/engine/world3d';

const near = (actual, expected, epsilon = 1e-5, what = '') => {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= epsilon, `${what}[${i}] ${actual[i]} != ${expected[i]}`);
};
const refuses = (run, words, code = 'WORLD3D_INPUT_INVALID') =>
  assert.throws(run, error => error instanceof World3DError && error.code === code && words.test(error.message));
const joint = (parent, name, x = 0, y = 0, z = 0) => {
  const node = new Object3D();
  node.name = name;
  node.setPosition(x, y, z);
  return parent ? parent.addChild(node) : node;
};
/** A head with one hanging strand of `count` joints `length` apart, the last reaching as far past itself. */
const strand = ({ count = 6, length = 0.1, chain = {}, colliders, direction = [0, -1, 0], ...options } = {}) => {
  const root = joint(undefined, 'root'),
    head = joint(root, 'head', 0, 1.6, 0),
    bones = [joint(head, 'c0', 0.12 * direction[0], 0.12 * direction[1], -0.12)];
  for (let i = 1; i < count; i++) bones.push(joint(bones[i - 1], 'c' + i, ...direction.map(v => v * length)));
  const made = createSpringBones3D(root, {
    chains: [{ root: 'c0', tip: length, ...chain }],
    ...(colliders ? { colliders } : {}),
    ...options
  });
  return { root, head, bones, springs: made };
};
const run = (springs, seconds, fps, move = () => {}) => {
  const frames = Math.round(seconds * fps);
  for (let i = 1; i <= frames; i++) {
    move(i / fps);
    springs.restore();
    springs.update(1 / fps);
  }
};
const point = (springs, i) => [...springs.points.slice(i * 3, i * 3 + 3)];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** World place of the end of the last joint, as the pose shows it. */
const shownTip = (bones, length) => bones.at(-1).localToWorld([0, 0, 0], [0, -length, 0]);

test('spring bones give the same motion at any frame rate', () => {
  for (const chain of [{}, { stiffness: 0, damping: 0.5, drag: 0.2 }, { stiffness: 400 }]) {
    const at = fps => {
      const { root, head, springs } = strand({ chain, wind: [2, 0, 1] });
      const move = t => {
        root.setPosition(Math.sin(t * 3), 0, t * 2);
        head.setRotation(0, Math.sin(t * 5), 0);
      };
      move(0);
      springs.update(0);
      run(springs, 3, fps, move);
      return point(springs, 5);
    };
    const reference = at(60);
    for (const fps of [24, 30, 50, 90, 144, 240]) near(at(fps), reference, 2e-3, fps + ' fps ');
  }
});

test('frames of uneven length do not make the shown pose stutter', () => {
  const show = lengths => {
    const { root, bones, springs } = strand({ chain: { drag: 2 } });
    springs.update(0);
    const path = [];
    let t = 0;
    for (let i = 0; t < 3; i++) {
      const dt = lengths[i % lengths.length];
      t += dt;
      root.setPosition(0, 0, 4 * t);
      springs.restore();
      springs.update(dt);
      if (t > 2.5) path.push(shownTip(bones, 0.1)[2] - 4 * t);
    }
    return Math.max(...path) - Math.min(...path);
  };
  // A character at a steady run: the strand trails steadily too, whether 0, 1 or 2 steps fall into a frame.
  assert.ok(show([1 / 60]) < 5e-3);
  assert.ok(show([0.011, 0.021, 0.0157, 0.024, 0.008]) < 5e-3);

  // Frames faster than the steps show the way between two steps instead of waiting for the next one.
  const { bones, springs } = strand({ chain: { stiffness: 0 }, direction: [1, 0, 0] }),
    tip = () => bones.at(-1).localToWorld([0, 0, 0], [0.1, 0, 0]),
    ways = [];
  springs.update(0);
  for (let i = 0, last = tip(); i < 72; i++) {
    springs.restore();
    springs.update(1 / 240);
    const now = tip();
    if (i > 36) ways.push(apart(now, last));
    last = now;
  }
  assert.ok(Math.min(...ways) > 0.5 * Math.max(...ways), `${Math.min(...ways)} to ${Math.max(...ways)} a frame`);
});

test('a loose chain swings as a hanging chain does and comes to rest at its length', () => {
  const { bones, springs, head } = strand({
    chain: { stiffness: 0, damping: 0, drag: 0 },
    direction: [Math.sin(0.4), -Math.cos(0.4), 0]
  });
  springs.update(0);
  const x0 = head.localToWorld([0, 0, 0], bones[0].position)[0],
    crossings = [];
  let before = 0;
  for (let i = 1; i <= 1200; i++) {
    springs.restore();
    springs.update(1 / 60);
    const x = springs.points.at(-3) - x0;
    if (before * x < 0) crossings.push(i / 60);
    before = x;
    let from = head.localToWorld([0, 0, 0], bones[0].position);
    for (let k = 0; k < 6; k++) {
      near([apart(from, point(springs, k))], [0.1], 1e-6, 'link length ');
      from = point(springs, k);
    }
  }
  // The first mode of a hanging chain of 0.6: 2 pi sqrt(L / g) / 1.2024 is 1.29 seconds.
  near([(crossings[4] - crossings[0]) / 2], [1.29], 0.06);
  assert.ok(Math.abs(before) < 0.01, 'it still swings after twenty seconds');
});

test('one long frame, a sprint through it and a hard turn leave the chains in one piece', () => {
  for (const stiffness of [0, 40, 1e5]) {
    const { root, head, bones, springs } = strand({ chain: { stiffness }, teleportDistance: 100 });
    run(springs, 1, 60, t => root.setPosition(0, 0, 8 * t));
    const trail = root.position[2] - point(springs, 5)[2];
    root.setPosition(0, 0, 8 + 8 * 1.5);
    head.setRotation(0, 3, 0);
    springs.restore();
    springs.update(1.5);
    for (let i = 0; i < 120; i++) {
      root.setPosition(0, 0, 20 + (8 * i) / 60);
      const tip = point(springs, 5),
        reach = apart(tip, head.localToWorld([0, 0, 0], bones[0].position));
      assert.ok(reach < 0.8, `stiffness ${stiffness}: ${reach} from the head`);
      springs.restore();
      springs.update(1 / 60);
      assert.ok(springs.points.every(Number.isFinite));
      assert.ok(apart(tip, point(springs, 5)) < 0.45, 'a point was thrown');
    }
    if (stiffness === 0) assert.ok(trail > 0.2, 'running does not make it trail');
  }
  // A long frame in a steady run: the strand goes on trailing as it did, not dragged out behind the head.
  const { root, springs } = strand({ chain: { stiffness: 0 }, teleportDistance: 100 }),
    offset = () => point(springs, 5).map((v, i) => v - root.position[i]);
  run(springs, 4, 60, t => root.setPosition(0, 0, 5 * t));
  const steady = offset();
  root.setPosition(0, 0, 26);
  springs.restore();
  springs.update(1.2);
  near(offset(), steady, 0.02);
});

test('chains stay out of capsules and spheres, moving or not, and a snug rest pose is not pushed off', () => {
  const chest = { joint: 'chest', radius: 0.12, start: [-0.15, 0, 0], end: [0.15, 0, 0] },
    skull = { joint: 'head', radius: 0.14 },
    root = joint(undefined, 'root'),
    body = joint(root, 'chest', 0, 1.25, 0),
    head = joint(root, 'head', 0, 1.6, 0),
    chains = [];
  // Strands around the head whose first link starts inside the skull, as a scalp does.
  for (let c = 0; c < 12; c++) {
    const a = (c / 12) * Math.PI * 2;
    let bone = joint(head, 's' + c + '_0', 0.11 * Math.cos(a), 0, 0.11 * Math.sin(a));
    for (let i = 1; i < 6; i++) bone = joint(bone, `s${c}_${i}`, 0.005 * Math.cos(a), -0.08, 0.005 * Math.sin(a));
    chains.push({ root: `s${c}_0`, stiffness: 5, radius: 0.015 });
  }
  const springs = createSpringBones3D(root, { chains, colliders: [chest, skull] });
  springs.update(0);
  let deepest = 1,
    touched = 0;
  for (let i = 1; i <= 600; i++) {
    const t = i / 60;
    root.setPosition(Math.sin(t * 2) * 1.5, 0, 0);
    body.setRotation(Math.sin(t * 6) * 0.6, Math.sin(t * 4), 0);
    springs.restore();
    springs.update(1 / 60);
    body.updateWorldMatrix();
    const a = body.localToWorld([0, 0, 0], chest.start),
      b = body.localToWorld([0, 0, 0], chest.end),
      d = b.map((v, k) => v - a[k]);
    for (let k = 0; k < springs.linkCount; k++) {
      const p = point(springs, k),
        along = Math.min(
          1,
          Math.max(0, d.reduce((s, v, j) => s + v * (p[j] - a[j]), 0) / d.reduce((s, v) => s + v * v, 0))
        ),
        distance = apart(
          p,
          a.map((v, j) => v + d[j] * along)
        );
      deepest = Math.min(deepest, distance);
      if (distance < 0.14) touched++;
    }
  }
  assert.ok(touched > 500, 'the strands never came near the body');
  assert.ok(deepest > 0.118, 'a strand went into the chest: ' + deepest);

  const calm = createSpringBones3D(root, {
    chains: chains.map(chain => ({ ...chain, gravity: 0 })),
    colliders: [skull]
  });
  root.setPosition(0, 0, 0);
  springs.restore();
  calm.update(0);
  run(calm, 1, 60);
  near(calm.points.slice(0, 3), [0.115, 1.52, 0], 2e-3, 'the scalp ');
});

test('stiffness, limits, gravity, wind and travel do what they say', () => {
  const sag = chain => {
    const { springs } = strand({ chain, direction: [1, 0, 0] });
    run(springs, 6, 60);
    return 1.6 - point(springs, 5)[1];
  };
  const [loose, firm, hard] = [sag({ stiffness: 5 }), sag({ stiffness: 300 }), sag({ stiffness: 10000 })];
  assert.ok(loose > 0.55 && firm < loose && hard < 0.03, [loose, firm, hard].join(' '));
  assert.ok(sag({ stiffness: 0, gravity: 0 }) < 1e-6);
  assert.ok(sag({ stiffness: 0, gravity: -1 }) < -0.55);
  // Each link at most 0.1 from the one before: the fifth bends no further than their sum.
  assert.ok(sag({ stiffness: 0, maxAngle: 0.1 }) < 0.1 * (0.1 + 0.2 + 0.3 + 0.4 + 0.5 + 0.6) + 1e-3);

  const blown = (wind, turbulence) => {
    const { springs } = strand({ chain: { stiffness: 0, drag: 2 }, wind, turbulence });
    run(springs, 5, 60);
    const from = point(springs, 5);
    run(springs, 0.4, 60);
    return [from[0], apart(from, point(springs, 5)), Math.abs(point(springs, 5)[2] + 0.12)];
  };
  assert.ok(blown([5, 0, 0], 0)[0] > 0.3);
  assert.ok(blown([5, 0, 0], 0)[1] < 1e-3, 'steady air holds it still');
  assert.ok(blown([5, 0, 0], 0.6)[1] > 0.02, 'gusts move it');
  assert.ok(blown([5, 0, 0], 0.6)[2] > 0.005, 'and it wavers across the wind');

  const trail = travel => {
    const { root, springs } = strand({ chain: { stiffness: 0 }, travel });
    run(springs, 3, 60, t => root.setPosition(0, 0, 6 * t));
    return root.position[2] - 0.12 - point(springs, 5)[2];
  };
  const [full, half, none] = [trail(1), trail(0.5), trail(0)];
  assert.ok(
    full > 0.2 && half < full * 0.75 && half > full * 0.3 && Math.abs(none) < 1e-3,
    [full, half, none].join(' ')
  );

  const { springs } = strand({ chain: { stiffness: 5 }, direction: [1, 0, 0] });
  springs.tune(0, { stiffness: 10000 });
  run(springs, 6, 60);
  near([1.6 - point(springs, 5)[1]], [hard], 1e-6);
});

test('a teleport, a moved origin and a reset do not whip the chains', () => {
  const calm = strand({ chain: { stiffness: 0 } }),
    jumped = strand({ chain: { stiffness: 0 } }),
    shifted = strand({ chain: { stiffness: 0 } });
  // A child of half the size, and frames of two steps, so that nothing here may lean on 1 or on a whole frame.
  for (const rig of [calm, jumped, shifted]) {
    rig.root.setScale(0.5);
    rig.springs.reset();
  }
  const swing = (rig, from, to, x) => {
    for (let i = from; i < to; i++) {
      rig.root.setPosition(x + 0.3 * Math.sin(i * 0.1), 0, 0);
      rig.springs.restore();
      rig.springs.update(1 / 30);
    }
  };
  swing(calm, 0, 100, 0);
  swing(jumped, 0, 99, 0);
  const before = point(jumped.springs, 5).map((v, i) => v - jumped.root.position[i]);
  swing(jumped, 99, 100, 500);
  near(
    point(jumped.springs, 5).map((v, i) => v - jumped.root.position[i]),
    before,
    0.02,
    'keeps its shape '
  );
  swing(shifted, 0, 50, 0);
  shifted.springs.shiftOrigin(500, 0, 0);
  swing(shifted, 50, 100, 500);
  near(
    point(shifted.springs, 5).map((v, i) => v - [500, 0, 0][i]),
    point(calm.springs, 5),
    1e-3,
    'origin '
  );

  calm.springs.reset();
  calm.springs.restore();
  calm.springs.update(0);
  near(
    point(calm.springs, 5).map((v, i) => v - calm.root.position[i]),
    [0, (1.6 - 0.12 - 0.6) / 2, -0.06],
    1e-5
  );
});

test('a lower rate looks alike, a rate of 0 holds the shape on the moving head, and weight 0 lets go', () => {
  const swing = rate => {
    const rig = strand({ rate });
    run(rig.springs, 2, 60, t => rig.root.setPosition(Math.sin(t * 3), 0, 0));
    return rig;
  };
  const fine = swing(60),
    coarse = swing(30);
  near(point(coarse.springs, 5), point(fine.springs, 5), 0.06);

  const shape = fine.bones.map(bone => [...bone.quaternion]);
  assert.ok(Math.abs(shape[0][3]) < 0.9999, 'nothing to hold');
  fine.springs.rate = 0;
  run(fine.springs, 1, 60, t => fine.root.setPosition(5 * t, 3 * t, 0));
  fine.bones.forEach((bone, i) => near(bone.quaternion, shape[i]));
  // Back at work far from where it stopped: it goes on from the held shape.
  fine.springs.rate = 60;
  fine.springs.restore();
  fine.springs.update(1 / 60);
  fine.bones.forEach((bone, i) => near(bone.quaternion, shape[i], 0.05));

  fine.springs.weight = 0;
  fine.springs.restore();
  fine.springs.update(1 / 60);
  for (const bone of fine.bones) near(bone.quaternion, [0, 0, 0, 1], 0);
  refuses(() => (fine.springs.rate = 5), /rate/);
});

test('a rate that changes while the game is paused leaves the chains as they hang', () => {
  const { root, bones, springs } = strand({ rate: 20 });
  run(springs, 0.99, 60, t => root.setPosition(3 * t, 0, 0));
  const shape = bones.map(bone => [...bone.quaternion]);
  assert.ok(Math.abs(shape[0][3]) < 0.9999, 'nothing to keep');
  // Most of a long step is waiting, and it makes a whole one of the new length.
  springs.rate = 60;
  for (let i = 0; i < 3; i++) {
    springs.restore();
    springs.update(0);
    assert.ok(springs.points.every(Number.isFinite), 'the points are lost');
    bones.forEach((bone, k) => near(bone.quaternion, shape[k], 0.1));
  }
});

test('the pose shown stays out of a body part that moves fast, at 30 steps a second as at 60', () => {
  for (const [rate, fps] of [
    [60, 60],
    [60, 144],
    [30, 60]
  ]) {
    const root = joint(undefined, 'root'),
      hips = joint(root, 'hips', 0, 1, 0),
      leg = joint(hips, 'leg', 0, 0, 0),
      bones = [joint(hips, 'c0', 0, 0, 0.14)];
    for (let i = 1; i < 6; i++) bones.push(joint(bones[i - 1], 'c' + i, 0, -0.1, 0));
    const collider = { joint: leg, radius: 0.08, start: [0, 0, 0], end: [0, -0.8, 0] },
      springs = createSpringBones3D(root, {
        rate,
        colliders: [collider],
        chains: [{ root: 'c0', tip: 0.1, radius: 0.02, stiffness: 10 }]
      });
    let deepest = 1,
      lifted = 0;
    // Kicks of four meters a second at the end of the strand.
    run(springs, 3, fps, t => {
      if (t > 1 / fps)
        for (const place of [...bones.slice(1).map(bone => bone.getWorldPosition([0, 0, 0])), shownTip(bones, 0.1)]) {
          const p = leg.worldToLocal([0, 0, 0], place);
          deepest = Math.min(deepest, Math.hypot(p[0], p[1] - Math.min(0, Math.max(-0.8, p[1])), p[2]) - 0.1);
          lifted = Math.max(lifted, place[2]);
        }
      leg.setRotation(-0.5 - 0.5 * Math.sin(t * 14), 0, 0);
    });
    assert.ok(lifted > 0.4, 'the leg never lifted the strand');
    assert.ok(deepest > -0.002, `${rate} steps at ${fps} frames: shown ${-deepest} inside`);
  }
});

test('joints follow the points from the animated pose of the frame, scaled and turned rigs included', () => {
  const { root, head, bones, springs } = strand({ chain: { stiffness: 8 } });
  root.setScale(0.5).setRotation(0.2, 1, 0);
  const wave = quatFromEuler([0, 0, 0, 1], 0.3, 0, 0.1);
  for (let i = 0; i < 90; i++) {
    head.setRotation(0, Math.sin(i * 0.1), 0);
    springs.restore();
    for (const bone of bones) near(bone.quaternion, i === 0 ? [0, 0, 0, 1] : wave, 1e-6);
    for (const bone of bones) bone.setQuaternion(...wave);
    springs.update(1 / 60);
  }
  near(shownTip(bones, 0.1), point(springs, 5), 0.02);
  near([apart(bones[5].getWorldPosition([0, 0, 0]), shownTip(bones, 0.1))], [0.05], 1e-5);
});

/** Hips with a closed skirt of ten strips, five links each, and two legs to walk in it. */
const skirt = tied => {
  const root = joint(undefined, 'root'),
    hips = joint(root, 'hips', 0, 1, 0),
    legs = [0.1, -0.1].map((x, i) => joint(hips, 'leg' + i, x, -0.05, 0)),
    strips = [];
  for (let c = 0; c < 10; c++) {
    const around = ((c + 0.5) / 10) * Math.PI * 2,
      at = down => [Math.sin(around) * (0.2 + down * 0.1), -down, Math.cos(around) * (0.2 + down * 0.1)];
    let parent = hips,
      before = [0, 0, 0];
    for (let i = 0; i < 5; i++) {
      const place = at(i * 0.12);
      parent = joint(parent, `s${c}_${i}`, ...place.map((v, k) => v - before[k]));
      before = place;
    }
    strips.push({
      root: `s${c}_0`,
      stiffness: 15,
      radius: 0.02,
      ...(tied ? { beside: `s${(c + 1) % 10}_0` } : {})
    });
  }
  const colliders = legs.map(leg => ({ joint: leg, radius: 0.08, start: [0, 0, 0], end: [0, -0.6, 0] })),
    springs = createSpringBones3D(root, { chains: strips, colliders });
  const step = (angle, seconds = 1 / 60) => {
    legs[0].setRotation(-angle, 0, 0);
    legs[1].setRotation(angle, 0, 0);
    springs.restore();
    springs.update(seconds);
    root.updateWorldMatrices();
  };
  /** Pairs of neighbours that passed each other, and how deep the cloth between two strips lies in a leg. */
  const look = () => {
    let passed = 0,
      deepest = 0;
    for (let c = 0; c < 10; c++)
      for (let i = 1; i < 5; i++) {
        const a = point(springs, c * 5 + i),
          b = point(springs, ((c + 1) % 10) * 5 + i);
        if (a[2] * b[0] - a[0] * b[2] < 0) passed++;
        for (const leg of legs) {
          const p = leg.worldToLocal(
            [0, 0, 0],
            [0, 1, 2].map(k => (a[k] + b[k]) / 2)
          );
          deepest = Math.max(deepest, 0.08 - Math.hypot(p[0], p[1] - Math.min(0, Math.max(-0.6, p[1])), p[2]));
        }
      }
    return { passed, deepest };
  };
  return { springs, step, look };
};
test('strips of one cloth keep their order around walking legs, and the legs do not come out between them', () => {
  const walk = tied => {
    const { step, look } = skirt(tied);
    let passed = 0,
      deepest = 0;
    for (let i = 0; i < 240; i++) {
      step(0.6 * Math.sin(i * 0.1));
      const now = look();
      passed += now.passed;
      if (i > 60) deepest = Math.max(deepest, now.deepest);
    }
    return { passed, deepest };
  };
  const tied = walk(true),
    loose = walk(false);
  assert.equal(tied.passed, 0);
  assert.ok(tied.deepest < 0.03, `the cloth lies ${tied.deepest} deep in a leg`);
  assert.ok(loose.deepest > 0.06, `without the ties it lies ${loose.deepest} deep, so this test shows nothing`);
});

test('a character that starts in the middle of a stride has the leg behind its skirt, not through it', () => {
  const { springs, step, look } = skirt(true);
  step(0.8, 0);
  // Strips 0 and 9 hang in front of the raised leg: their ends are carried forward with it.
  const ends = [0, 9].map(c => point(springs, c * 5 + 4));
  assert.ok(ends[0][2] > 0.35, `the strip before the leg hangs at ${ends[0]}`);
  assert.equal(look().passed, 0);
  assert.ok(look().deepest < 0.05, `${look().deepest} deep`);
});

test('spring bones refuse chains they cannot move, with advice', () => {
  const root = joint(undefined, 'root'),
    head = joint(root, 'head', 0, 1, 0),
    a = joint(head, 'a', 0, 0.1, 0);
  joint(a, 'b', 0, 0.1, 0);
  joint(a, 'c', 0.1, 0.1, 0);
  const make = (chain, options) => createSpringBones3D(root, { chains: [chain], ...options });
  refuses(() => make({ root: 'a' }), /branches at a/);
  assert.equal(make({ root: 'a', end: 'c' }).linkCount, 2);
  assert.equal(make({ root: 'a', end: 'c', tip: 0 }).linkCount, 1);
  refuses(() => make({ root: 'b', end: 'c' }), /below its root/);
  refuses(() => make({ root: 'nobody' }), /nobody/);
  refuses(() => make({ root: 'c', tip: 0 }), /tip length/);
  refuses(
    () =>
      createSpringBones3D(root, {
        chains: [
          { root: 'b', tip: 1 },
          { root: 'b', tip: 1 }
        ]
      }),
    /share the joint b/
  );
  refuses(() => make({ root: 'b', tip: 0.1, colliders: [{ joint: 'head', radius: 1 }] }), /does not have/);
  refuses(() => make({ root: 'b', tip: 0.1, stiffness: -1 }), /stiffness/);
  refuses(() => make({ root: 'b', tip: 0.1, beside: 'b' }), /beside the root of another chain/);
  refuses(() => make({ root: 'b', tip: 0.1, beside: 'head' }), /beside the root of another chain/);
  refuses(() => make({ root: 'b', tip: 0.1 }, { colliders: [{ joint: 'head', radius: 0 }] }), /radius/);
  refuses(
    () =>
      make(
        { root: 'b', tip: 0.1 },
        { colliders: Array(SPRING_BONES3D_LIMITS.maxColliders + 1).fill({ joint: 'head', radius: 1 }) }
      ),
    /colliders/,
    'WORLD3D_BUDGET'
  );
  // Something worn on a bone is not a joint of the chain.
  const bone = a.addChild(new Bone3D());
  bone.setPosition(0, 0.1, 0);
  bone.addChild(new Object3D());
  assert.equal(createSpringBones3D(root, { chains: [{ root: bone, tip: 0.1 }] }).linkCount, 1);
});
