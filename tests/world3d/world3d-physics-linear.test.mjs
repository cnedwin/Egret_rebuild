// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPhysicsWorld3D } from '@egret/engine/world3d';

function scene(solverSteps, reference) {
  const world = createPhysicsWorld3D({ solverSteps, allowSleep: false, iterations: 8 });
  const floor = world.createBody({
    type: 'static',
    shape: { type: 'box', halfExtents: [10, 0.5, 10] },
    position: [0, -0.5, 0],
    friction: 0.8
  });
  const ball = (mass, position) =>
    world.createBody({
      shape: { type: 'sphere', radius: 0.5 },
      mass,
      position,
      fixedRotation: true,
      friction: 0.55,
      restitution: 0.28
    });
  const bodies = [
    floor,
    ball(1, [0, 0.49, 0]).setLinearVelocity(1, -2, -0.8),
    ball(2, [0.94, 0.5, 0.22]).setLinearVelocity(-1.5, 0, 0.6),
    ball(0.8, [0.2, 1.47, -0.1]).setLinearVelocity(-0.1, -1.5, 0.35)
  ];
  // A distant joint selects the general solver without coupling it to any of the contacts.
  const anchor = x =>
    world.createBody({ shape: { type: 'sphere', radius: 0.1 }, mask: 0, mass: 1, position: [x, 0, 0] });
  const bodyA = anchor(30),
    bodyB = anchor(31);
  if (reference) world.createJoint({ type: 'distance', bodyA, bodyB });
  const contacts = [];
  world.onContact = ({ a, b, began, impulse, point, normal }) => {
    contacts.push({
      a: bodies.indexOf(a),
      b: bodies.indexOf(b),
      began,
      impulse,
      point: [...point],
      normal: [...normal]
    });
  };
  return {
    bodies,
    step() {
      contacts.length = 0;
      world.step(1 / 60);
      const poses = bodies.map(b => [...b.position, ...b.quaternion, ...b.linearVelocity, ...b.angularVelocity]);
      return { contacts, poses };
    }
  };
}

for (const slices of [1, 4]) {
  test(`locked contacts match general impulses, friction and poses on every step with ${slices} solver slices`, () => {
    const fast = scene(slices, false),
      reference = scene(slices, true);
    let impact = false,
      sustained = false;
    for (let tick = 0; tick < 180; tick++) {
      const frame = fast.step();
      assert.deepEqual(frame, reference.step(), `step ${tick}`);
      for (const c of frame.contacts) {
        if (c.began && c.impulse > 0 && c.a > 0 && c.b > 0) impact = true;
        if (!c.began && c.impulse > 0) sustained = true;
      }
    }
    assert.ok(impact && sustained);
  });
}

test('reused contacts respect assigned spin, moving surfaces and changes to the rotation lock', () => {
  const fast = scene(3, false),
    reference = scene(3, true);
  for (let tick = 0; tick < 80; tick++) {
    for (const {
      bodies: [floor, ball]
    } of [fast, reference]) {
      if (tick === 25) ball.setAngularVelocity(-1, 0.1, 1.3);
      if (tick === 35) {
        ball.setAngularVelocity(0, 0, 0);
        floor.setAngularVelocity(0, 0.6, 0);
      }
      if (tick === 45) {
        floor.setAngularVelocity(0, 0, 0);
        ball.fixedRotation = false;
        ball.setPosition(0, 0.49, 1).setLinearVelocity(1, -1, 2);
      }
      if (tick === 50) {
        ball.setAngularVelocity(0, 0, 0);
        ball.fixedRotation = true;
      }
    }
    assert.deepEqual(fast.step(), reference.step(), `step ${tick}`);
  }
});

test('a settled row reacts again when a neighbour changes its relative velocity', () => {
  function crowd(reference) {
    const world = createPhysicsWorld3D({ iterations: 16, allowSleep: false });
    const bodies = [];
    world.createBody({ type: 'static', shape: { type: 'plane' } });
    for (let i = 0; i < 16; i++) {
      const x = i % 4,
        z = Math.floor(i / 4);
      const body = world.createBody({
        shape: { type: 'sphere', radius: 0.5 },
        mass: 1,
        fixedRotation: true,
        position: [x * 0.99, 0.49, z * 0.98]
      });
      body.setLinearVelocity(((i * 17) % 7) - 3, 0, ((i * 13) % 9) - 4);
      bodies.push(body);
    }
    const anchor = x => world.createBody({ shape: { type: 'sphere', radius: 0.1 }, mask: 0, position: [x, 0, 0] });
    const bodyA = anchor(30),
      bodyB = anchor(31);
    if (reference) world.createJoint({ type: 'distance', bodyA, bodyB });
    return () => {
      world.step(1 / 60);
      return bodies.map(body => [...body.position, ...body.linearVelocity]);
    };
  }
  const fast = crowd(false),
    general = crowd(true);
  for (let tick = 0; tick < 30; tick++) assert.deepEqual(fast(), general(), 'step ' + tick);
});

test('a late impulse travels down a locked stack to a floor row that had converged', () => {
  function run(reference, direction) {
    const world = createPhysicsWorld3D({ iterations: 12, allowSleep: false, gravity: [0, 0, 0] });
    const floor = world.createBody({ type: 'static', shape: { type: 'plane' } });
    const ball = (x, y) =>
      world.createBody({
        shape: { type: 'sphere', radius: 0.5 },
        mass: 1,
        fixedRotation: true,
        position: [x, y, 0],
        friction: 0.45
      });
    const stack = Array.from({ length: 5 }, (_, i) => ball(direction * i * 0.01, 0.499 + i * 0.999));
    // Select the general solver without coupling these bodies to the joint.
    if (reference) world.createJoint({ type: 'distance', bodyA: ball(20, 1), bodyB: ball(21, 1) });
    const trace = [];
    world.onContact = row => {
      if (row.b === floor) trace.push([row.began, row.impulse, ...row.point]);
    };
    for (let i = 0; i < 12; i++) {
      if (i === 2) stack[4].setLinearVelocity(0, -3, 0);
      if (i === 5) floor.setLinearVelocity(0.4, 0, 0.2);
      if (i === 9) floor.setLinearVelocity(0, 0, 0);
      world.step(1 / 60);
      for (const body of stack) trace.push([...body.position, ...body.linearVelocity]);
    }
    return trace;
  }
  for (const direction of [-1, 1]) {
    const trace = run(false, direction);
    assert.ok(trace.some(row => row[0] === false && row[1] > 0));
    assert.deepEqual(trace, run(true, direction));
  }
});
