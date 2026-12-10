// SPDX-License-Identifier: Apache-2.0
// The nodes of a World3D physics world placed between its last two steps, on a screen faster than the steps, and the
// time a step budget lets go, checked through the public entry without a renderer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Object3D, World3DError, createPhysicsWorld3D } from '@egret/engine/world3d';

const code = value => error => error instanceof World3DError && error.code === value;
const close = (actual, expected, epsilon = 1e-3) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
// The turn of a quaternion about y, and an angle brought between -π and π.
const yaw = q => 2 * Math.atan2(q[1], q[3]);
const wrap = angle => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

test('with interpolate, a node moves and turns on every frame of a 144 Hz screen, a step behind its body; without, it stands still on some frames and jumps on others', () => {
  const frames = 288,
    h = 1 / 60,
    spin = 30,
    // What one step turns a body by: its turn is taken to first order and made unit again.
    perStep = 2 * Math.atan((h * spin) / 2);
  const run = options => {
    const world = createPhysicsWorld3D({ gravity: [0, 0, 0], allowSleep: false, ...options }),
      node = new Object3D(),
      body = world.createBody({
        shape: { type: 'sphere', radius: 0.5 },
        linearDamping: 0,
        angularDamping: 0,
        node
      });
    body.setLinearVelocity(3, 0, 0).setAngularVelocity(0, spin, 0);
    const rows = [];
    for (let i = 0; i < frames; i++) {
      const taken = world.step(1 / 144);
      rows.push({
        taken,
        shown: [node.position[0], yaw(node.quaternion)],
        pose: [...body.position, ...body.quaternion]
      });
    }
    return rows;
  };
  const smooth = run({ interpolate: true }),
    plain = run({}),
    off = run({ interpolate: false });
  // The bodies are stepped alike, to the last bit, and in the same updates; only where their nodes are differs.
  assert.deepEqual(
    smooth.map(row => [row.taken, row.pose]),
    plain.map(row => [row.taken, row.pose])
  );
  assert.deepEqual(off, plain, 'interpolate: false is the world as it was');
  // Without it, a node is where its body is: still on a frame that takes no step, a whole step on the others.
  let still = 0;
  for (let i = 1; i < frames; i++) {
    close(plain[i].shown[0], plain[i].pose[0], 1e-6);
    const moved = plain[i].shown[0] - plain[i - 1].shown[0];
    if (plain[i].taken === 0) {
      assert.equal(moved, 0);
      still++;
    } else close(moved, 3 * h, 1e-5);
  }
  // The last step of the two seconds waits for the frame after, its time short of a step by a rounding error of the sums.
  assert.equal(still, 168);
  assert.equal(
    plain.reduce((sum, row) => sum + row.taken, 0),
    119
  );
  // With it, from the first step on, the node is where the body was one step before: it moves by 3/144 and turns by the
  // same angle on every frame, inside a step as across one, which a turn blended in a line would not do.
  assert.equal(
    smooth.findIndex(row => row.taken > 0),
    2,
    'the first step is taken on the third frame'
  );
  for (let i = 2; i < frames; i++) {
    close(smooth[i].shown[0], 3 * ((i + 1) / 144 - h), 1e-5);
    close(wrap(smooth[i].shown[1] - (perStep / h) * ((i + 1) / 144 - h)), 0, 1e-5);
    if (i === 2) continue;
    close(smooth[i].shown[0] - smooth[i - 1].shown[0], 3 / 144, 1e-5);
    close(wrap(smooth[i].shown[1] - smooth[i - 1].shown[1]), perStep / h / 144, 1e-5);
  }
});

test('with interpolate, a pose that is set is shown at once while the rest is still blended, and a body added, even during a step, is shown where it is', () => {
  const world = createPhysicsWorld3D({ gravity: [0, -10, 0], interpolate: true, allowSleep: false }),
    node = new Object3D(),
    body = world.createBody({
      shape: { type: 'sphere', radius: 0.5 },
      position: [0, 50, 0],
      linearDamping: 0,
      angularDamping: 0,
      node
    });
  body.setLinearVelocity(3, 0, 0).setAngularVelocity(0, 2, 0);
  for (let i = 0; i < 10; i++) world.step(1 / 144);
  // Four steps and a sixth of a step left over: the node trails the body.
  close(node.position[0], 3 * (10 / 144 - 1 / 60), 1e-6);
  assert.ok(node.position[1] > body.position[1]);
  body.setPosition(10, 20, 0);
  assert.equal(world.step(1 / 144), 0);
  assert.deepEqual([...node.position], [10, 20, 0], 'shown where it was put, at once');
  assert.ok(yaw(body.quaternion) - yaw(node.quaternion) > 0.01, 'while its turn is still blended');
  body.setQuaternion(0, 1, 0, 1);
  const vy = body.linearVelocity[1];
  assert.equal(world.step(0), 0);
  // Turned at once, not from the turn it had.
  close(node.quaternion[1], Math.SQRT1_2, 1e-7);
  close(node.quaternion[3], Math.SQRT1_2, 1e-7);
  // From where it was put, it moves on as from anywhere: one step behind, from the fifth step on.
  for (let frame = 12; frame <= 20; frame++) {
    world.step(1 / 144);
    const since = frame / 144 - 5 / 60;
    close(node.position[0], 10 + 3 * since, 1e-5);
    // Down from where it was put too, as gravity adds to its fall.
    close(node.position[1], 20 + vy * since, 0.05);
  }
  // A body added between steps is shown where it was added until a step moves it.
  const lateNode = new Object3D();
  world.createBody({ shape: { type: 'sphere', radius: 0.5 }, position: [-5, 30, 0], node: lateNode });
  world.step(0);
  assert.deepEqual([...lateNode.position], [-5, 30, 0]);
  // A body added during a step, as a trigger is entered, is shown where it is, not blended from anywhere.
  const other = createPhysicsWorld3D({ gravity: [0, 0, 0], interpolate: true }),
    made = [];
  other.createBody({ type: 'static', shape: { type: 'box', halfExtents: [1, 1, 1] }, isTrigger: true });
  other
    .createBody({
      shape: { type: 'sphere', radius: 0.5 },
      position: [0.5, 0, 0],
      linearDamping: 0,
      node: new Object3D()
    })
    .setLinearVelocity(1, 0, 0);
  other.onContactBegin = () => {
    const added = new Object3D();
    made.push([
      added,
      other.createBody({ shape: { type: 'sphere', radius: 0.25 }, position: [10, 5, 0], linearDamping: 0, node: added })
    ]);
    made.at(-1)[1].setLinearVelocity(3, 0, 0);
  };
  assert.equal(other.step(1.5 / 60), 1);
  assert.equal(made.length, 1);
  const [[added, addedBody]] = made;
  assert.deepEqual([...added.position], [10, 5, 0]);
  // Then it is blended as every other body: a quarter of a step on from where the next step found it.
  assert.equal(other.step(0.75 / 60), 1);
  close(added.position[0], 10 + (3 / 60) * 0.25, 1e-6);
  close(addedBody.position[0], 10 + 3 / 60, 1e-12);
});

test('with interpolate, contact reports, rays, overlaps and the bodies themselves tell the poses the steps gave, as without it', () => {
  const run = interpolate => {
    const world = createPhysicsWorld3D({ interpolate }),
      told = [],
      seen = [],
      nodes = [];
    world.createBody({ type: 'static', shape: { type: 'box', halfExtents: [10, 0.5, 10] }, position: [0, -0.5, 0] });
    const bodies = [0, 1, 2].map(i => {
      const node = new Object3D();
      nodes.push(node);
      return world.createBody({
        shape: i === 1 ? { type: 'box', halfExtents: [0.4, 0.4, 0.4] } : { type: 'sphere', radius: 0.4 },
        position: [i * 1.5, 1 + i, 0],
        restitution: 0.4,
        node
      });
    });
    bodies[0].setLinearVelocity(1, 0, 0);
    bodies[1].setAngularVelocity(0, 3, 0);
    const index = body => bodies.indexOf(body);
    world.onContact = c => told.push(['contact', index(c.a), index(c.b), ...c.point, ...c.normal, c.impulse, c.began]);
    world.onContactBegin = (a, b) => told.push(['begin', index(a), index(b)]);
    world.onContactEnd = (a, b) => told.push(['end', index(a), index(b)]);
    let apart = 0;
    for (let i = 0; i < 216; i++) {
      world.step(1 / 144);
      const hit = world.raycast([-2, 0.3, 0], [1, 0, 0]);
      seen.push([
        bodies.map(body => [...body.position, ...body.quaternion, ...body.linearVelocity, body.isSleeping]),
        hit === undefined ? undefined : [index(hit.body), ...hit.point, ...hit.normal, hit.distance],
        world.overlapSphere([1.5, 0.4, 0], 0.5).map(index)
      ]);
      bodies.forEach((body, k) => {
        if (Math.abs(nodes[k].position[1] - body.position[1]) > 1e-4) apart++;
      });
    }
    return { told, seen, apart };
  };
  const smooth = run(true),
    plain = run(false);
  assert.ok(
    plain.told.some(row => row[0] === 'begin'),
    'the bodies met the ground'
  );
  assert.deepEqual(smooth.told, plain.told);
  assert.deepEqual(smooth.seen, plain.seen);
  assert.equal(plain.apart, 0);
  assert.ok(smooth.apart > 100, 'the nodes were blended: ' + smooth.apart);
});

test('time a step budget cannot take is counted in seconds and in the steps it held, with or without interpolate', () => {
  for (const interpolate of [false, true]) {
    const world = createPhysicsWorld3D({ fixedStep: 0.25, maxSubSteps: 2, interpolate }),
      counts = () => [world.pendingSeconds, world.droppedSeconds, world.droppedSteps];
    assert.equal(world.interpolate, interpolate);
    assert.deepEqual(counts(), [0, 0, 0]);
    assert.equal(world.step(0.75), 2);
    assert.deepEqual(counts(), [0.25, 0, 0], 'a whole step owed is kept, and nothing dropped');
    assert.equal(world.step(1), 2);
    assert.deepEqual(counts(), [0, 0.75, 3], 'of 1.25, two steps are taken and the rest dropped');
    assert.equal(world.step(0.625), 2);
    assert.deepEqual(counts(), [0.125, 0.75, 3], 'a call within the budget drops nothing');
    assert.equal(world.step(2.125), 2);
    assert.deepEqual(counts(), [0, 2.5, 10], 'and they add up');
  }
  // Of 0.55 seconds, 33 steps: 4 are taken and 29 dropped, though the sums leave the seconds dropped a rounding error
  // short of 29 steps.
  const world = createPhysicsWorld3D({ maxSubSteps: 4 });
  assert.equal(world.interpolate, false);
  assert.equal(world.step(0.55), 4);
  assert.equal(world.pendingSeconds, 0);
  close(world.droppedSeconds, 0.55 - 4 / 60, 1e-12);
  assert.ok(world.droppedSeconds < 29 / 60);
  assert.equal(world.droppedSteps, 29);
  assert.throws(() => {
    world.interpolate = true;
  }, TypeError);
  for (const interpolate of [1, 'yes', null])
    assert.throws(() => createPhysicsWorld3D({ interpolate }), code('WORLD3D_INPUT_INVALID'), String(interpolate));
});
