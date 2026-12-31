// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { createFigure } from '../../examples/open-world/kit/figure.mjs';
import { createActions } from '../../examples/open-world/atelier/actions.mjs';
import { assembleActor } from '../../examples/open-world/atelier/actor.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';
import { createActorLocomotion } from '../../examples/open-world/atelier/locomotion.mjs';
import { createLocomotionStudy } from '../../examples/open-world/atelier/locomotion-study.mjs';

function rig(t) {
  const figure = createFigure(W, { cloth: {} }, { bones: 160, triangles: 2500, headless: true });
  const actions = createActions(W, figure);
  t.after(() => {
    actions.dispose();
    W.disposeSubtree3D(figure.object);
  });
  return { actions, figure, object: figure.object, update: actions.update };
}
const sides = ['R', 'L'];
const near = (value, expected, eps = 1e-5) => assert.ok(Math.abs(value - expected) < eps, value + ' vs ' + expected);

test('two independent world contacts follow a turning parent and restore the unmodified pose over 300 steps', t => {
  const actor = rig(t),
    base = rig(t);
  const parent = new W.Object3D().setPosition(2, 1, 3).setScale(1.25);
  parent.addChild(actor.object);
  parent.addChild(base.object);
  let calls = 0;
  const driver = createActorLocomotion(W, actor, {
    sample(x, z, side) {
      calls++;
      const other = base.figure.bones['foot' + side].getWorldPosition();
      near(x, other[0]);
      near(z, other[2]);
      return side === 'R' ? { height: 0.94, normal: [-0.2, 1, 0] } : { height: 1.07, normal: [0, 1, -0.12] };
    }
  });
  const bones = actor.figure.bones;
  const localGround = () => {
    throw new Error('the old sampler must not be applied on top');
  };
  actor.actions.setGround(localGround);
  for (let i = 0; i < 300; i++) {
    parent.setRotation(0, i * 0.04, 0);
    base.update(1 / 60);
    driver.update(1 / 60, { speed: 0 });
    for (const side of sides) {
      const foot = bones['foot' + side];
      const point = foot.localToWorld([0, 0, 0], [0, -0.09, 0]);
      near(point[1], side === 'R' ? 0.94 : 1.07);
      const m = foot.matrixWorld;
      near(m[4] / m[5], side === 'R' ? -0.2 : 0);
      near(m[6] / m[5], side === 'L' ? -0.12 : 0);
    }
  }
  assert.equal(calls, 600);
  driver.restore();
  driver.restore();
  assert.deepEqual(bones.hips.position, base.figure.bones.hips.position);
  for (const side of sides)
    for (const part of ['thigh', 'shin', 'foot']) {
      const key = part + side;
      bones[key].quaternion.forEach((v, i) => near(v, base.figure.bones[key].quaternion[i]));
    }
  assert.throws(() => actor.update(0), /old sampler/);
});

test('distance advances one gait cycle across both styles, a stop and an airborne interval', t => {
  const actor = rig(t);
  let hits = 0;
  const driver = createActorLocomotion(W, actor, {
    walk: 1,
    run: 2,
    sample() {
      hits++;
      return null;
    }
  });
  let previous = 0;
  for (let i = 0; i <= 120; i++) {
    const speed = 1 + i / 120;
    driver.update(1 / 120, { speed });
    assert.equal(actor.actions.speed, speed);
    if (i % 60 === 0) near(driver.runWeight, i / 120);
    const advance = (driver.phase - previous + 1) % 1;
    assert.ok(advance > 0 && advance < 0.025, 'no reset at the walk/run boundary');
    previous = driver.phase;
  }
  assert.equal(actor.actions.name, 'run');
  driver.update(0.2, { speed: 0 });
  assert.equal(actor.actions.name, 'idle');
  assert.equal(driver.phase, previous);
  const count = hits;
  actor.object.setPosition(0, 0.42, 0);
  driver.update(0.2, { speed: 2, grounded: false, verticalSpeed: 0 });
  assert.equal(actor.actions.name, 'jump');
  assert.equal(hits, count);
  assert.equal(driver.phase, previous);
  const hips = actor.figure.bones.hips;
  assert.ok(hips.position[1] < 1, 'no second ballistic arc above the root');
  actor.object.setPosition(0, 0, 0);
  driver.update(0.2, { speed: 0 });
  assert.equal(hits, count + 2);
  near(actor.figure.bones.footL.getWorldPosition()[1], 0.09);
});

test('invalid terrain cannot partially apply either leg and a missing sample does not keep the last one', t => {
  const actor = rig(t);
  let hit = { height: 0.1 };
  const driver = createActorLocomotion(W, actor, { sample: (x, z, side) => (side === 'R' ? { height: -0.05 } : hit) });
  assert.throws(() => createActorLocomotion(W, actor, { walk: 2, run: 1 }), /speeds/);
  assert.throws(() => driver.update(0, { speed: NaN }), /speed/);
  actor.object.setScale(1, 2, 1);
  assert.throws(() => driver.update(0, { speed: 0 }), /upright/);
  actor.object.setScale(1);
  const idle = () => driver.update(1 / 60, { speed: 0 });
  idle();
  near(actor.figure.bones.footL.getWorldPosition()[1], 0.19);
  for (hit of [{ height: 0.2 }, { height: NaN }, { height: 0, normal: [0, -1, 0] }]) {
    assert.throws(idle, /Terrain|height/);
    near(actor.figure.bones.footR.getWorldPosition()[1], 0.09);
  }
  hit = null;
  idle();
  near(actor.figure.bones.footL.getWorldPosition()[1], 0.09);
  near(actor.figure.bones.footR.getWorldPosition()[1], 0.04);
  driver.restore();

  // A lower patch at the toe shares the raycaster's scratch buffer.
  // Keep the original slope under the heel even after the second probe.
  const scratch = { height: 0, normal: [0, 1, 0] };
  const edge = createActorLocomotion(W, actor, {
    toe: true,
    sample(x, z) {
      scratch.height = z > 0 ? -0.1 : 0;
      scratch.normal[0] = z > 0 ? 0 : -0.2;
      return scratch;
    }
  });
  edge.update(1 / 60, { speed: 0 });
  const right = actor.figure.bones.footR;
  right.updateWorldMatrix();
  near(right.matrixWorld[4] / right.matrixWorld[5], -0.2);
});

test('the front panel follows the high knee and restores its original folds', t => {
  for (const raised of ['L', 'R']) {
    const actor = rig(t);
    const { bones } = actor.figure;
    const driver = createActorLocomotion(W, actor, {
      sample(x, z, side) {
        return { height: side === raised ? 0.06 : -0.06 };
      }
    });
    const sign = raised === 'L' ? 1 : -1;
    const panel = Object.values(bones)
      .filter(n => /^coat\d+_0$/.test(n.name) && n.position[0] * sign > 0)
      .sort((a, b) => b.position[2] - a.position[2])[0];
    const hem = bones[panel.name.slice(0, -1) + '3'];
    driver.update(1 / 60, { speed: 0 });
    const from = panel.quaternion[0],
      to = hem.quaternion[0];
    driver.restore();
    assert.ok(panel.quaternion[0] - from > 0.08, 'raise the uphill panel');
    assert.ok(to - hem.quaternion[0] > 0.04, 'round the fold below the knee');
  }
});

// Read the visible shoe vertices against the four board surfaces, not the
// sampler used to drive the pose. This is a vertex check, not a sweep.
function clearance(shoe) {
  const p = shoe.geometry.getAttribute('position').data;
  shoe.updateWorldMatrix();
  const m = shoe.matrixWorld;
  let min = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const x = m[0] * p[i] + m[4] * p[i + 1] + m[8] * p[i + 2] + m[12];
    const y = m[1] * p[i] + m[5] * p[i + 1] + m[9] * p[i + 2] + m[13];
    const z = m[2] * p[i] + m[6] * p[i + 1] + m[10] * p[i + 2] + m[14];
    const ground = z < 1.5 ? (x < 0 ? -0.06 : 0.06) : z < 4.5 ? 0.38 * x : 0;
    min = Math.min(min, y - ground);
  }
  return min;
}

test('one complete play actor traverses the same course with and without speed and terrain adaptation', async t => {
  const path = [];
  for (const adapt of [false, true]) {
    const actor = await assembleActor(W, preparePortrait({ id: 1 }, 'play'));
    const study = createLocomotionStudy(W, actor, { adapt });
    t.after(() => study.dispose());
    const feet = sides.map(side => actor.figure.bones['foot' + side]);
    const shoes = sides.map((side, i) => feet[i].getObjectByName('toecap' + side));
    const jumps = [];
    let previous,
      count = 0,
      slide = 0,
      min = Infinity;
    for (let step; (step = study.step()); ) {
      const { frame, jumped } = step;
      if (adapt) assert.deepEqual(step, path[frame - 1]);
      else path.push(step);
      if (jumped) jumps.push(frame);
      const at = feet.map(foot => [...foot.getWorldPosition()]);
      for (const [i, shoe] of shoes.entries()) {
        assert.ok(shoe.visible);
        min = Math.min(min, clearance(shoe));
        // Only compare consecutive support samples on the constant-speed
        // split and flat straights, using each clip's own standing height.
        if (!((frame > 60 && frame <= 110) || (frame > 235 && frame <= 260))) continue;
        const p = at[i],
          q = previous[i],
          level = 0.09 + (adapt && frame <= 110 ? (i ? 0.06 : -0.06) : 0);
        if (Math.max(Math.abs(p[1] - level), Math.abs(q[1] - level)) > 1e-5) continue;
        slide = Math.max(slide, Math.hypot(p[0] - q[0], p[2] - q[2]));
        count++;
      }
      previous = at;
    }
    assert.equal(path.length, 400);
    assert.deepEqual(jumps, [323, 356]);
    assert.ok(count >= 50);
    assert.ok(adapt ? slide < 0.0001 : slide > 0.005, 'stance travel ' + slide);
    assert.ok(adapt ? min > 0.001 : min < -0.05, 'minimum shoe height ' + min);
    t.diagnostic(JSON.stringify({ adapt, count, slide, min }));
  }
});
