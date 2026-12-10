// SPDX-License-Identifier: Apache-2.0
// The 2D physics world: shapes that meet, bodies that fall, bounce, slide and rest, sensors, queries and character movement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DisplayObjectContainer } from '@egret/engine';
import { createPhysicsWorld } from '@egret/engine/physics2d';

const coded = code => error => error?.code === code;
const near = (actual, expected, label, tolerance = 1e-9) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    label + ': ' + actual + ' is not ' + expected + ' within ' + tolerance
  );
const box = (width, height) => ({ kind: 'box', width, height }),
  circle = radius => ({ kind: 'circle', radius });

test('PH01 options of the world and of a body are checked', () => {
  for (const options of [
    null,
    7,
    { gravity: { x: 1 } },
    { fixedStep: 0 },
    { fixedStep: 2 },
    { maxSteps: 0 },
    { maxSteps: 121 },
    { iterations: 0 },
    { iterations: 65 },
    { cellSize: 0 },
    { maxBodies: 0 },
    { maxBodies: 65537 },
    { maxSteps: 1.5 }
  ])
    assert.throws(() => createPhysicsWorld(options), coded('PHYSICS_OPTIONS_INVALID'), JSON.stringify(options));
  const world = createPhysicsWorld({ maxBodies: 2 });
  for (const options of [
    null,
    {},
    { shape: 7 },
    { shape: { kind: 'star' } },
    { shape: circle(0) },
    { shape: box(1, 0) },
    {
      shape: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 }
        ]
      }
    },
    {
      shape: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
          { x: 1, y: 1 },
          { x: 2, y: 2 },
          { x: 0, y: 2 }
        ]
      }
    },
    {
      shape: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 2, y: 0 }
        ]
      }
    },
    { shape: circle(1), kind: 'ghost' },
    { shape: circle(1), x: NaN },
    { shape: circle(1), density: 0 },
    { shape: circle(1), restitution: 1.1 },
    { shape: circle(1), restitution: -0.1 },
    { shape: circle(1), friction: -1 },
    { shape: circle(1), layer: -1 },
    { shape: circle(1), mask: 2 ** 32 },
    { shape: circle(1), sensor: 1 },
    { shape: circle(1), display: {} }
  ])
    assert.throws(() => world.addBody(options), coded('PHYSICS_OPTIONS_INVALID'), JSON.stringify(options));
  const a = world.addBody({ shape: circle(1) });
  world.addBody({
    shape: {
      kind: 'polygon',
      points: [
        { x: 0, y: 0 },
        { x: 0, y: 2 },
        { x: 2, y: 0 }
      ]
    }
  });
  assert.throws(() => world.addBody({ shape: circle(1) }), coded('PHYSICS_BODY_LIMIT'));
  for (const bad of [
    () => {
      a.x = NaN;
    },
    () => {
      a.vx = Infinity;
    },
    () => {
      a.restitution = -1;
    },
    () => {
      a.friction = NaN;
    },
    () => {
      a.layer = 1.5;
    },
    () => {
      a.gravityScale = NaN;
    },
    () => a.applyImpulse(NaN, 0),
    () => a.applyForce(0, '1'),
    () => {
      world.gravity = { x: 0 };
    },
    () => world.step(-1),
    () => world.step(NaN)
  ])
    assert.throws(bad, coded('PHYSICS_OPTIONS_INVALID'));
  assert.ok(Object.isFrozen(a) && Object.isFrozen(world) && Object.isFrozen(a.shape));
  assert.deepEqual([a.id, a.kind, a.sensor, a.state, a.mass], [1, 'dynamic', false, 'active', Math.PI]);
  world.dispose();
});

test('PH02 a body falls under gravity in fixed steps, whatever the updates, and keeps what is left over', () => {
  const run = updates => {
    const w = createPhysicsWorld({ gravity: { x: 0, y: 100 } }),
      b = w.addBody({ shape: circle(1) });
    let steps = 0;
    for (const u of updates) steps += w.step(u);
    return { y: b.y, vy: b.vy, steps, pending: w.snapshot().pending };
  };
  const once = run([0.5]),
    many = run(Array(30).fill(1 / 60)),
    uneven = run([0.1, 0.05, 0.1, 0.1, 0.05, 0.1]);
  assert.deepEqual([once.steps, many.steps, uneven.steps], [8, 30, 30]);
  // A long update is cut to the most steps there may be, and what is left is let go.
  near(once.pending, 1 / 60, 'left over', 1e-12);
  near(many.y, uneven.y, 'the same fall', 1e-9);
  near(many.vy, 50, 'its speed', 1e-9);
  // Semi-implicit: the speed of the step moves the body in the same step.
  near(many.y, 100 * (1 / 60) * (1 / 60) * ((30 * 31) / 2), 'the place', 1e-9);
  const w = createPhysicsWorld({ gravity: { x: 0, y: 10 } }),
    b = w.addBody({ shape: circle(1) });
  assert.equal(w.step(1 / 120), 0);
  assert.equal(w.step(1 / 120), 1);
  b.gravityScale = 0;
  b.vy = 0;
  w.step(1);
  assert.equal(b.vy, 0);
  w.gravity = { x: 5, y: 0 };
  assert.deepEqual(w.gravity, { x: 5, y: 0 });
});

test('PH03 a ball dropped on the ground stops on it; a bouncing one comes back up as much as it is told', () => {
  const drop = restitution => {
    const w = createPhysicsWorld({ gravity: { x: 0, y: 500 } });
    w.addBody({ kind: 'static', shape: box(400, 20), x: 0, y: 100 });
    const ball = w.addBody({ shape: circle(10), y: 0, restitution });
    // The highest it comes back to once it has first turned upwards.
    let highest = Infinity,
      bounced = false;
    for (let i = 0; i < 180; i++) {
      w.step(1 / 60);
      if (ball.vy < 0) bounced = true;
      if (bounced) highest = Math.min(highest, ball.y);
    }
    return { ball, highest };
  };
  const dead = drop(0);
  // Resting on the ground: the bottom of the ball at its top (90), within the slop.
  near(dead.ball.y, 80, 'at rest', 0.05);
  near(dead.ball.vy, 0, 'still', 1);
  const bouncy = drop(0.8);
  assert.ok(bouncy.highest < 60, 'it came back up to ' + bouncy.highest);
});

test('PH04 bodies push each other by their masses, and a heavy body barely moves for a light one', () => {
  const w = createPhysicsWorld();
  const light = w.addBody({ shape: box(10, 10), x: 0, vx: 100, density: 1 }),
    heavy = w.addBody({ shape: box(10, 10), x: 15, density: 100 });
  for (let i = 0; i < 30; i++) w.step(1 / 60);
  // Momentum is kept: what the light one lost the heavy one has.
  near(light.vx * light.mass + heavy.vx * heavy.mass, 100 * light.mass, 'momentum', 1e-6);
  assert.ok(heavy.vx > 0 && heavy.vx < 2, 'the heavy one ' + heavy.vx);
  assert.ok(heavy.x - light.x >= 10 - 0.05, 'apart');
});

test('PH05 friction holds a box on a slope that is gentle, and lets it slide on one that is steep', () => {
  const slide = (degrees, friction) => {
    const w = createPhysicsWorld({ gravity: { x: 0, y: 400 } });
    w.addBody({ kind: 'static', shape: box(1000, 20), angle: degrees, x: 0, y: 0, friction });
    // Set on the slope: above its middle, along its normal.
    const a = (degrees * Math.PI) / 180,
      n = { x: Math.sin(a), y: -Math.cos(a) };
    const b = w.addBody({ shape: circle(5), x: n.x * 15.5, y: n.y * 15.5, friction });
    for (let i = 0; i < 60; i++) w.step(1 / 60);
    return Math.hypot(b.x - n.x * 15.5, b.y - n.y * 15.5);
  };
  assert.ok(slide(10, 1) < 2, 'held: ' + slide(10, 1));
  assert.ok(slide(40, 0.1) > 40, 'slid: ' + slide(40, 0.1));
});

test('PH06 shapes meet as they are: circles, boxes turned, and polygons', () => {
  const w = createPhysicsWorld();
  const a = w.addBody({ kind: 'static', shape: box(20, 20), x: 0, y: 0, angle: 45 });
  const found = (shape, x, y, angle = 0) => {
    const p = w.addBody({ kind: 'static', shape, x, y, angle, sensor: true });
    const hit = w.queryRect({ x: x - 1e-6, y: y - 1e-6, width: 2e-6, height: 2e-6 }).includes(a);
    w.removeBody(p);
    return hit;
  };
  void found;
  // A box turned by 45 degrees reaches 14.14 along its axes, not 10.
  assert.deepEqual([w.queryPoint(13, 0).length, w.queryPoint(15, 0).length, w.queryPoint(9, 9).length], [1, 0, 0]);
  const tri = w.addBody({
    kind: 'static',
    shape: {
      kind: 'polygon',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 10 }
      ]
    },
    x: 100,
    y: 0
  });
  assert.deepEqual([w.queryPoint(102, 2).map(b => b.id), w.queryPoint(108, 8).length], [[tri.id], 0]);
  const ball = w.addBody({ kind: 'static', shape: circle(5), x: 200, y: 0 });
  assert.deepEqual([w.queryPoint(204, 0).map(b => b.id), w.queryPoint(204, 4).length], [[ball.id], 0]);
  assert.deepEqual(
    w.queryRect({ x: 96, y: -1, width: 200, height: 2 }).map(b => b.id),
    [tri.id, ball.id]
  );
  assert.deepEqual(w.queryRect({ x: -100, y: -100, width: 5, height: 5 }), []);
  // Bounds of a turned box.
  const bounds = a.bounds();
  near(bounds.width, Math.SQRT2 * 20, 'turned bounds', 1e-9);
  for (const bad of [
    () => w.queryPoint(NaN, 0),
    () => w.queryRect({ x: 0, y: 0, width: -1, height: 1 }),
    () => w.queryRect(null),
    () => w.queryPoint(0, 0, -1)
  ])
    assert.throws(bad, coded('PHYSICS_OPTIONS_INVALID'));
});

test('PH07 a ray meets the first solid body on its way, sensors left out', () => {
  const w = createPhysicsWorld();
  const wall = w.addBody({ kind: 'static', shape: box(10, 100), x: 50, y: 0 }),
    far = w.addBody({ kind: 'static', shape: circle(10), x: 100, y: 0 });
  w.addBody({ kind: 'static', shape: box(10, 10), x: 20, y: 0, sensor: true });
  const hit = w.raycast({ x: 0, y: 0 }, { x: 200, y: 0 });
  assert.deepEqual([hit.body, hit.point, hit.normal], [wall, { x: 45, y: 0 }, { x: -1, y: 0 }]);
  near(hit.fraction, 45 / 200, 'fraction');
  const round = w.raycast({ x: 100, y: -50 }, { x: 100, y: 50 });
  assert.deepEqual([round.body, round.point.y, round.normal], [far, -10, { x: 0, y: -1 }]);
  assert.equal(w.raycast({ x: 0, y: -200 }, { x: 200, y: -200 }), undefined);
  // Too short to reach, or starting inside, it meets nothing; a mask leaves a body out.
  assert.equal(w.raycast({ x: 0, y: 0 }, { x: 40, y: 0 }), undefined);
  assert.equal(w.raycast({ x: 50, y: 0 }, { x: 60, y: 0 }), undefined);
  wall.layer = 2;
  assert.equal(w.raycast({ x: 0, y: 0 }, { x: 200, y: 0 }, 1).body, far);
  for (const bad of [
    [{ x: 0 }, { x: 1, y: 1 }],
    [{ x: 0, y: 0 }, null]
  ])
    assert.throws(() => w.raycast(...bad), coded('PHYSICS_OPTIONS_INVALID'));
});

test('PH08 contacts are told when they begin and end, sensors too, and a body removed ends its contacts', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 200 } }),
    told = [];
  w.onContact(c => told.push([c.type, c.a.id, c.b.id, c.sensor, c.normal]));
  const ground = w.addBody({ kind: 'static', shape: box(200, 10), y: 50 }),
    zone = w.addBody({ kind: 'static', shape: box(40, 40), y: 0, sensor: true });
  const ball = w.addBody({ shape: circle(5), y: -40 });
  for (let i = 0; i < 60; i++) w.step(1 / 60);
  assert.deepEqual(
    told.map(t => t.slice(0, 4)),
    [
      ['begin', 2, 3, true],
      ['end', 2, 3, true],
      ['begin', 1, 3, false]
    ]
  );
  assert.deepEqual(told[2][4], { x: 0, y: -1 });
  assert.equal(w.snapshot().contacts, 1);
  w.removeBody(ball);
  assert.deepEqual(told.at(-1).slice(0, 4), ['end', 1, 3, false]);
  assert.deepEqual([ball.state, w.snapshot().contacts, w.bodies.length], ['removed', 0, 2]);
  assert.throws(() => w.removeBody(ball), coded('PHYSICS_BODY_INVALID'));
  void ground;
  void zone;
});

test('PH09 groups and masks decide what meets; a sensor pushes nothing', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 300 } });
  w.addBody({ kind: 'static', shape: box(200, 10), y: 50, layer: 2 });
  const ghost = w.addBody({ shape: circle(5), mask: 1 }),
    ball = w.addBody({ shape: circle(5), x: 30, mask: 2 }),
    sense = w.addBody({ shape: circle(5), x: -30, sensor: true });
  for (let i = 0; i < 90; i++) w.step(1 / 60);
  assert.ok(ghost.y > 100, 'the ghost fell through');
  assert.ok(ball.y < 45, 'the ball stopped');
  assert.ok(sense.y > 100, 'the sensor fell through');
});

test('PH10 a kinematic body moves by its speed alone and pushes what is dynamic', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 300 } });
  const lift = w.addBody({ kind: 'kinematic', shape: box(60, 10), x: 0, y: 100, vy: -30 });
  const crate = w.addBody({ shape: box(10, 10), x: 0, y: 85 });
  for (let i = 0; i < 60; i++) w.step(1 / 60);
  near(lift.y, 70, 'the lift', 1e-9);
  assert.ok(Math.abs(crate.y - (lift.y - 10)) < 1, 'the crate rides it: ' + crate.y);
  const wall = w.addBody({ kind: 'static', shape: box(10, 10), x: 100 });
  wall.vx = 50;
  w.step(1);
  assert.deepEqual([wall.x, wall.vx], [100, 0]);
});

test('PH11 a character slides along walls by moveAndSlide and is told what it slid along', () => {
  const w = createPhysicsWorld();
  w.addBody({ kind: 'static', shape: box(20, 200), x: 50, y: 0 });
  const hero = w.addBody({ kind: 'kinematic', shape: box(10, 10), x: 0, y: 0 });
  let moved = w.moveAndSlide(hero, 100, 30);
  near(moved.x, 35, 'stopped at the wall', 1e-9);
  near(moved.y, 30, 'slid down it', 1e-9);
  assert.deepEqual([moved.collided, moved.normals], [true, [{ x: -1, y: 0 }]]);
  moved = w.moveAndSlide(hero, 0, 10);
  assert.deepEqual([moved.collided, moved.y], [false, 40]);
  // A sensor and a dynamic body are no wall; a mask leaves a wall out.
  w.addBody({ kind: 'static', shape: box(10, 10), x: 35, y: 60, sensor: true });
  assert.equal(w.moveAndSlide(hero, 0, 20).collided, false);
  hero.mask = 2;
  assert.equal(w.moveAndSlide(hero, 20, 0).collided, false);
  const display = new DisplayObjectContainer(),
    runner = w.addBody({ kind: 'kinematic', shape: circle(5), display });
  w.moveAndSlide(runner, 3, 4);
  assert.deepEqual([display.x, display.y], [3, 4]);
  for (const bad of [() => w.moveAndSlide(hero, NaN, 0), () => w.moveAndSlide({}, 1, 1)]) assert.throws(bad);
});

test('PH12 the solid cells of a grid become as few static boxes as can be', () => {
  const w = createPhysicsWorld();
  // A frame of walls round a 6 by 5 room, and a block of 2 by 2 in it.
  const map = ['######', '#....#', '#.##.#', '#.##.#', '######'];
  const boxes = w.addTileColliders({
    columns: 6,
    rows: 5,
    tileWidth: 16,
    tileHeight: 16,
    solid: (c, r) => map[r][c] === '#',
    x: 100,
    y: 0,
    friction: 0.5,
    layer: 4
  });
  const rects = boxes
    .map(b => {
      const r = b.bounds();
      return [r.x, r.y, r.width, r.height];
    })
    .sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  assert.deepEqual(rects, [
    [100, 0, 96, 16],
    [100, 16, 16, 48],
    [180, 16, 16, 48],
    [132, 32, 32, 32],
    [100, 64, 96, 16]
  ]);
  assert.ok(boxes.every(b => b.kind === 'static' && b.friction === 0.5 && b.layer === 4));
  // Every solid cell is in a box and no empty one is.
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 6; c++)
      assert.equal(w.queryPoint(100 + c * 16 + 8, r * 16 + 8).length > 0, map[r][c] === '#', c + ',' + r);
  assert.deepEqual(w.addTileColliders({ columns: 0, rows: 0, tileWidth: 1, tileHeight: 1, solid: () => true }), []);
  for (const bad of [
    null,
    { columns: 1, rows: 1, tileWidth: 0, tileHeight: 1, solid: () => true },
    { columns: 1, rows: 1, tileWidth: 1, tileHeight: 1 },
    { columns: -1, rows: 1, tileWidth: 1, tileHeight: 1, solid: () => true },
    { columns: 1, rows: 1, tileWidth: 1, tileHeight: 1, solid: () => true, x: NaN }
  ])
    assert.throws(() => w.addTileColliders(bad), coded('PHYSICS_OPTIONS_INVALID'));
});

test('PH13 a display object follows its body after each step', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 60 } }),
    display = new DisplayObjectContainer();
  const b = w.addBody({ shape: circle(2), x: 5, angle: 30, display });
  w.step(1 / 60);
  assert.deepEqual([display.x, display.y, display.rotation], [b.x, b.y, 30]);
  near(display.y, 1 / 60, 'moved down');
});

test('PH14 a stack of boxes comes to rest without sinking into the ground', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 500 } });
  w.addBody({ kind: 'static', shape: box(400, 20), y: 100 });
  const stack = [0, 1, 2, 3, 4].map(i => w.addBody({ shape: box(20, 20), y: 80 - i * 21 }));
  for (let i = 0; i < 240; i++) w.step(1 / 60);
  // This solver has no memory between steps: a stack of five settles a little into itself, about a unit a box at most.
  stack.forEach((b, i) => near(b.y, 80 - i * 20, 'box ' + i, 1.5 * (i + 1)));
  near(stack[0].y, 80, 'the lowest on the ground', 1);
  for (let i = 1; i < 5; i++) assert.ok(stack[i].y < stack[i - 1].y - 18, 'box ' + i + ' above the one below');
  const still = stack.map(b => b.y);
  for (let i = 0; i < 60; i++) w.step(1 / 60);
  stack.forEach((b, i) => near(b.y, still[i], 'box ' + i + ' stays where it settled', 0.2));
});

test('PH15 listeners that throw are told of after the others; a disposed world takes no more', () => {
  const w = createPhysicsWorld(),
    seen = [];
  w.onContact(() => {
    throw new Error('first');
  });
  const off = w.onContact(c => seen.push(c.type));
  w.addBody({ kind: 'static', shape: box(10, 10) });
  w.addBody({ shape: box(10, 10), x: 5 });
  assert.throws(
    () => w.step(1 / 60),
    error => error.code === 'PHYSICS_LISTENER_FAILED' && error.cause.message === 'first'
  );
  assert.deepEqual(seen, ['begin']);
  off();
  off();
  assert.throws(() => w.onContact(7), coded('PHYSICS_OPTIONS_INVALID'));
  const body = w.bodies[0];
  // Disposing the world ends the contact: the listener throws again, and the world is gone all the same.
  assert.throws(
    () => w.dispose(),
    error => error.code === 'PHYSICS_LISTENER_FAILED' && error.cause.message === 'first'
  );
  w.dispose();
  assert.deepEqual([w.state, w.bodies, body.state, seen], ['closed', [], 'removed', ['begin']]);
  for (const call of [
    () => w.step(1),
    () => w.addBody({ shape: circle(1) }),
    () => w.onContact(() => {}),
    () => w.addTileColliders({ columns: 1, rows: 1, tileWidth: 1, tileHeight: 1, solid: () => true })
  ])
    assert.throws(call, coded('PHYSICS_CLOSED'));
});

test('PH16 a strict consumer compiles against the entry, and five misuses are refused; the entry has its factory alone', async () => {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/physics2d.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(Object.keys(await import('@egret/engine/physics2d')), ['createPhysicsWorld']);
  for (const entry of ['@egret/engine', '@egret/engine/world3d', '@egret/runtime'])
    assert.equal('createPhysicsWorld' in (await import(entry)), false, entry);
});

test('PH17 shapes are where they are put and turned as they are told: points, rectangles and bounds, edges included', () => {
  const w = createPhysicsWorld(),
    ids = list => list.map(b => b.id);
  const ball = w.addBody({ kind: 'static', shape: circle(10), x: 30, y: 40 });
  const bar = w.addBody({ kind: 'static', shape: box(20, 10), x: 100, y: 0, angle: 90, layer: 2 });
  const tri = w.addBody({
    kind: 'static',
    shape: {
      kind: 'polygon',
      points: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 0, y: 20 }
      ]
    },
    x: 200,
    y: 0,
    layer: 4
  });
  for (const [x, y, expected] of [
    [40, 40, [ball.id]],
    [30, 30, [ball.id]],
    [40.001, 40, []],
    [37, 47, [ball.id]],
    [37.1, 47.1, []],
    [104, 9, [bar.id]],
    [106, 0, []],
    [100, 11, []],
    [210, 10, [tri.id]],
    [205, 5, [tri.id]],
    [200, 0, [tri.id]],
    [211, 10, []],
    [199, 5, []]
  ])
    assert.deepEqual(ids(w.queryPoint(x, y)), expected, x + ',' + y);
  assert.deepEqual(ball.bounds(), { x: 20, y: 30, width: 20, height: 20 });
  assert.deepEqual(tri.bounds(), { x: 200, y: 0, width: 20, height: 20 });
  const turned = bar.bounds();
  near(turned.x, 95, 'turned x');
  near(turned.y, -10, 'turned y');
  near(turned.width, 10, 'turned width');
  near(turned.height, 20, 'turned height');
  // A rectangle that only touches a shape still meets it; one a hair away does not.
  assert.deepEqual(ids(w.queryRect({ x: 40, y: 39, width: 5, height: 2 })), [ball.id]);
  assert.deepEqual(ids(w.queryRect({ x: 40.01, y: 39, width: 5, height: 2 })), []);
  assert.deepEqual(ids(w.queryRect({ x: 220, y: 0, width: 5, height: 5 })), [tri.id]);
  assert.deepEqual(ids(w.queryRect({ x: 205, y: 5, width: 0, height: 0 })), [tri.id]);
  assert.deepEqual(ids(w.queryRect({ x: 0, y: -50, width: 300, height: 200 }, 6)), [bar.id, tri.id]);
  assert.deepEqual(ids(w.queryPoint(40, 40, 2)), []);
  const rect = { x: 0, y: 0, width: 1, height: 1 };
  for (const bad of [
    null,
    7,
    { ...rect, x: NaN },
    { ...rect, y: '0' },
    { ...rect, width: Infinity },
    { ...rect, height: undefined },
    { ...rect, width: -1 },
    { ...rect, height: -0.5 }
  ])
    assert.throws(() => w.queryRect(bad), coded('PHYSICS_OPTIONS_INVALID'), JSON.stringify(bad));
  assert.throws(() => w.queryRect(rect, 1.5), coded('PHYSICS_OPTIONS_INVALID'));
  assert.throws(() => w.queryPoint(NaN, 0), coded('PHYSICS_OPTIONS_INVALID'));
  assert.throws(() => w.queryPoint(0, 0, -1), coded('PHYSICS_OPTIONS_INVALID'));
});

test('PH18 a ray meets circles and polygons where they are, at their edges and ends exactly, and the nearest first', () => {
  const w = createPhysicsWorld();
  const ball = w.addBody({ kind: 'static', shape: circle(10), x: 30, y: 40 });
  const block = w.addBody({ kind: 'static', shape: box(20, 20), x: 100, y: 0, layer: 2 });
  const tri = w.addBody({
    kind: 'static',
    shape: {
      kind: 'polygon',
      points: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 0, y: 20 }
      ]
    },
    x: 200,
    y: 0,
    layer: 4
  });
  const hit = (from, to, mask) => {
    const h = w.raycast(from, to, mask);
    return h === undefined ? undefined : [h.body.id, h.point.x, h.point.y, h.normal.x, h.normal.y, h.fraction];
  };
  const close = (actual, expected, label) => {
    assert.ok(actual !== undefined, label + ': no hit');
    actual.forEach((v, i) => near(v, expected[i], label + ' ' + i, 1e-9));
  };
  close(hit({ x: -20, y: 40 }, { x: 80, y: 40 }, 1), [ball.id, 20, 40, -1, 0, 0.4], 'circle from the left');
  close(hit({ x: 30, y: -10 }, { x: 30, y: 90 }, 1), [ball.id, 30, 30, 0, -1, 0.4], 'circle from above');
  close(hit({ x: -20, y: 50 }, { x: 80, y: 50 }, 1), [ball.id, 30, 50, 0, 1, 0.5], 'circle grazed');
  assert.equal(hit({ x: -20, y: 50.5 }, { x: 80, y: 50.5 }, 1), undefined, 'circle missed');
  assert.equal(hit({ x: 30, y: 40 }, { x: 80, y: 40 }, 1), undefined, 'from inside the circle');
  close(hit({ x: 20, y: 40 }, { x: 80, y: 40 }, 1), [ball.id, 20, 40, -1, 0, 0], 'from its edge');
  assert.equal(hit({ x: -20, y: 40 }, { x: 10, y: 40 }, 1), undefined, 'short of the circle');
  close(hit({ x: -20, y: 40 }, { x: 20, y: 40 }, 1), [ball.id, 20, 40, -1, 0, 1], 'just to the circle');
  assert.equal(hit({ x: -20, y: 40 }, { x: -20, y: 40 }, 1), undefined, 'no length');
  close(hit({ x: 50, y: 0 }, { x: 150, y: 0 }, 2), [block.id, 90, 0, -1, 0, 0.4], 'box from the left');
  close(hit({ x: 100, y: -50 }, { x: 100, y: 50 }, 2), [block.id, 100, -10, 0, -1, 0.4], 'box from above');
  assert.equal(hit({ x: 100, y: 0 }, { x: 150, y: 0 }, 2), undefined, 'from inside the box');
  assert.equal(hit({ x: 50, y: 20 }, { x: 150, y: 20 }, 2), undefined, 'alongside the box');
  close(hit({ x: 50, y: 10 }, { x: 150, y: 10 }, 2), [block.id, 90, 10, -1, 0, 0.4], 'along its edge');
  assert.equal(hit({ x: 50, y: 0 }, { x: 85, y: 0 }, 2), undefined, 'short of the box');
  close(hit({ x: 50, y: 0 }, { x: 90, y: 0 }, 2), [block.id, 90, 0, -1, 0, 1], 'just to the box');
  close(
    hit({ x: 50, y: -50 }, { x: 150, y: 50 }, 2),
    [block.id, 90, -10, 0, -1, 0.4],
    'its corner, told by its first edge'
  );
  const s = Math.SQRT1_2;
  close(hit({ x: 230, y: 30 }, { x: 200, y: 0 }, 4), [tri.id, 210, 10, s, s, 2 / 3], 'the slope of the triangle');
  close(hit({ x: -20, y: 40 }, { x: 250, y: 40 }), [ball.id, 20, 40, -1, 0, 40 / 270], 'the nearest of all');
  // Two bodies as near: the first added is told.
  const twin = w.addBody({ kind: 'static', shape: box(20, 20), x: 100, y: 0, layer: 8 });
  close(hit({ x: 50, y: 0 }, { x: 150, y: 0 }, 10), [block.id, 90, 0, -1, 0, 0.4], 'the first of two');
  w.removeBody(block);
  close(hit({ x: 50, y: 0 }, { x: 150, y: 0 }, 10), [twin.id, 90, 0, -1, 0, 0.4], 'then the other');
  w.addBody({ kind: 'static', shape: box(20, 20), x: 60, y: 0, layer: 8, sensor: true });
  close(hit({ x: 0, y: 0 }, { x: 150, y: 0 }, 8), [twin.id, 90, 0, -1, 0, 0.6], 'past a sensor');
});

test('PH19 polygons weigh by their area, are checked for convexity up to 64 corners, and meet circles at their corners', () => {
  const w = createPhysicsWorld({ maxBodies: 1 });
  const quad = w.addBody({
    shape: {
      kind: 'polygon',
      points: [
        { x: 5, y: 5 },
        { x: 25, y: 5 },
        { x: 35, y: 15 },
        { x: 5, y: 15 }
      ]
    },
    density: 2
  });
  near(quad.mass, 500, 'the mass of a trapezoid');
  w.dispose();
  const ring = n =>
    Array.from({ length: n }, (_, i) => ({
      x: Math.cos((i * 2 * Math.PI) / n) * 50,
      y: Math.sin((i * 2 * Math.PI) / n) * 50
    }));
  const v = createPhysicsWorld();
  v.addBody({ shape: { kind: 'polygon', points: ring(64) } });
  v.addBody({ shape: { kind: 'polygon', points: ring(3) } });
  v.addBody({ shape: { kind: 'polygon', points: ring(3).reverse() } });
  assert.throws(() => v.addBody({ shape: { kind: 'polygon', points: ring(65) } }), coded('PHYSICS_OPTIONS_INVALID'));
  assert.throws(() => v.addBody({ shape: box(0, 1) }), coded('PHYSICS_OPTIONS_INVALID'));
  // Edges of the options that are allowed.
  for (const options of [
    { maxSteps: 1 },
    { maxSteps: 120 },
    { iterations: 1 },
    { iterations: 64 },
    { maxBodies: 1 },
    { maxBodies: 65536 },
    { fixedStep: 1 },
    { cellSize: 0.5 }
  ])
    createPhysicsWorld(options).dispose();
  for (const options of [
    { restitution: 0 },
    { restitution: 1 },
    { friction: 0 },
    { layer: 0 },
    { mask: 0xffffffff },
    { layer: 0xffffffff }
  ])
    v.addBody({ shape: circle(1), ...options });
  // A ball dropped on the corner of a ledge is pushed off it, away from the corner.
  const g = createPhysicsWorld({ gravity: { x: 0, y: 500 } });
  g.addBody({ kind: 'static', shape: box(400, 20), x: 0, y: 100 });
  const ball = g.addBody({ shape: circle(10), x: 205, y: 0 });
  for (let i = 0; i < 120; i++) g.step(1 / 60);
  assert.ok(ball.x > 210 && ball.y > 100, 'off the ledge at ' + ball.x + ',' + ball.y);
  // A triangle stands on its flat side.
  const t = createPhysicsWorld({ gravity: { x: 0, y: 500 } });
  t.addBody({ kind: 'static', shape: box(400, 20), x: 0, y: 100 });
  const tri = t.addBody({
    shape: {
      kind: 'polygon',
      points: [
        { x: -10, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: -20 }
      ]
    },
    y: 0
  });
  for (let i = 0; i < 180; i++) t.step(1 / 60);
  near(tri.y, 90, 'on its side', 0.05);
  near(tri.x, 0, 'where it fell', 1e-6);
});

test('PH20 who meets whom: circles that touch, a ball on a box, kinematic and static bodies, and contacts in the order of their ids', () => {
  const w = createPhysicsWorld(),
    told = [];
  w.onContact(c => told.push([c.type, c.a.id, c.b.id, c.normal.x, c.normal.y, c.sensor]));
  const a = w.addBody({ shape: circle(5), x: 20, y: 0 }),
    b = w.addBody({ shape: circle(5), x: 30, y: 0 });
  const c = w.addBody({ shape: circle(5), x: 100, y: 20 }),
    d = w.addBody({ shape: circle(5), x: 100, y: 30 });
  w.step(1 / 60);
  assert.deepEqual(told, [
    ['begin', a.id, b.id, 1, 0, false],
    ['begin', c.id, d.id, 0, 1, false]
  ]);
  // Two circles at one place are parted up and down.
  const e = w.addBody({ shape: circle(5), x: 300, y: 0 }),
    f = w.addBody({ shape: circle(5), x: 300, y: 0 });
  told.length = 0;
  w.step(1 / 60);
  assert.ok(f.y > e.y && e.x === 300 && f.x === 300, 'parted ' + e.y + ' ' + f.y);
  assert.deepEqual(
    told.filter(t => t[1] === e.id),
    [['begin', e.id, f.id, 0, 1, false]]
  );
  // Removing a body ends its own contacts and no others.
  told.length = 0;
  w.removeBody(a);
  assert.deepEqual(told, [['end', a.id, b.id, 1, 0, false]]);
  assert.equal(w.snapshot().contacts, 2);
  // A ball on a box: the normal points from the ball to the box.
  const g = createPhysicsWorld({ gravity: { x: 0, y: 100 } }),
    seen = [];
  const ball = g.addBody({ shape: circle(5), x: 0, y: 0 }),
    floor = g.addBody({ kind: 'static', shape: box(100, 10), x: 0, y: 10 });
  g.onContact(c => seen.push([c.a.id, c.b.id, c.normal.x, c.normal.y]));
  g.step(1 / 60);
  assert.deepEqual(seen, [[ball.id, floor.id, 0, 1]]);
  for (let i = 0; i < 60; i++) g.step(1 / 60);
  near(ball.y, 0, 'resting on it', 0.05);
  // A kinematic body passes through a static one untouched and untold, but a static sensor tells of it.
  const k = createPhysicsWorld(),
    heard = [];
  k.onContact(c => heard.push([c.a.id, c.b.id, c.sensor]));
  const wall = k.addBody({ kind: 'static', shape: box(10, 100), x: 50 }),
    mover = k.addBody({ kind: 'kinematic', shape: box(10, 10), x: 0, vx: 600 });
  for (let i = 0; i < 6; i++) k.step(1 / 60);
  near(mover.x, 60, 'through the wall');
  assert.deepEqual(heard, []);
  const zone = k.addBody({ kind: 'static', shape: box(10, 10), x: 70, sensor: true });
  k.step(1 / 60);
  assert.deepEqual(heard, [[mover.id, zone.id, true]]);
  // Contacts are told in the order of their ids, whatever the order they were found in.
  const o = createPhysicsWorld(),
    order = [];
  o.onContact(c => order.push([c.a.id, c.b.id]));
  const p1 = o.addBody({ shape: box(10, 10), x: 500 }),
    p2 = o.addBody({ shape: box(10, 10), x: 0 }),
    p3 = o.addBody({ shape: box(10, 10), x: 8 }),
    p4 = o.addBody({ shape: box(10, 10), x: 508 });
  o.step(1 / 60);
  assert.deepEqual(order, [
    [p1.id, p4.id],
    [p2.id, p3.id]
  ]);
});

test('PH21 bodies are plain to look at; forces and impulses move only dynamic bodies; a static body keeps no speed', () => {
  const w = createPhysicsWorld();
  const body = w.addBody({ shape: box(1, 1) }),
    still = w.addBody({ kind: 'static', shape: box(1, 1), x: 50 }),
    moving = w.addBody({ kind: 'kinematic', shape: box(1, 1), x: -50 });
  assert.deepEqual(
    Object.keys(body)
      .filter(key =>
        ['x', 'y', 'angle', 'vx', 'vy', 'layer', 'mask', 'restitution', 'friction', 'gravityScale'].includes(key)
      )
      .sort(),
    ['angle', 'friction', 'gravityScale', 'layer', 'mask', 'restitution', 'vx', 'vy', 'x', 'y']
  );
  assert.equal({ ...body }.restitution, 0);
  body.applyForce(60, 0);
  w.step(1 / 60);
  near(body.vx, 1, 'a force for one step');
  w.step(1 / 60);
  near(body.vx, 1, 'and no longer');
  body.applyImpulse(2, 0);
  near(body.vx, 3, 'an impulse');
  still.applyImpulse(5, 5);
  still.applyForce(5, 5);
  moving.applyImpulse(5, 5);
  moving.applyForce(500, 0);
  still.vx = 10;
  moving.vx = 10;
  w.step(1 / 60);
  assert.deepEqual([still.vx, still.vy, still.x, moving.vy], [0, 0, 50, 0]);
  near(moving.vx, 10, 'kinematic keeps its speed');
  body.restitution = 0;
  body.friction = 0;
  assert.equal(w.step(0), 0);
});

test('PH22 grid colliders: runs merged down while they match, offsets, groups and friction, and the grid asked only of its own cells', () => {
  const grid = (rows, options = {}) => {
    const asked = [],
      cells = rows.map(r => [...r].map(c => c === '#'));
    const g = {
      columns: rows[0].length,
      rows: rows.length,
      tileWidth: 10,
      tileHeight: 10,
      solid: (c, r) => {
        asked.push([c, r]);
        return cells[r]?.[c] ?? true;
      },
      ...options
    };
    const w = createPhysicsWorld(),
      made = w.addTileColliders(g);
    assert.ok(
      asked.every(([c, r]) => c >= 0 && c < g.columns && r >= 0 && r < g.rows),
      'asked out of the grid'
    );
    return made.map(b => {
      const box = b.bounds();
      return [box.x, box.y, box.width, box.height, b.layer, b.friction];
    });
  };
  assert.deepEqual(grid(['##..##', '##..##', '######']), [
    [0, 0, 20, 20, 1, 0.3],
    [40, 0, 20, 20, 1, 0.3],
    [0, 20, 60, 10, 1, 0.3]
  ]);
  assert.deepEqual(grid(['.##', '###'], { x: 100, y: 200, layer: 2, friction: 0.5 }), [
    [110, 200, 20, 10, 2, 0.5],
    [100, 210, 30, 10, 2, 0.5]
  ]);
  assert.deepEqual(grid(['##', '#.']), [
    [0, 0, 20, 10, 1, 0.3],
    [0, 10, 10, 10, 1, 0.3]
  ]);
  assert.deepEqual(grid(['#', '#', '#']), [[0, 0, 10, 30, 1, 0.3]]);
  assert.deepEqual(
    createPhysicsWorld().addTileColliders({ columns: 0, rows: 0, tileWidth: 1, tileHeight: 1, solid: () => true }),
    []
  );
  const ok = { columns: 1, rows: 1, tileWidth: 1, tileHeight: 1, solid: () => true },
    w = createPhysicsWorld();
  for (const bad of [
    null,
    7,
    { ...ok, columns: -1 },
    { ...ok, columns: 1.5 },
    { ...ok, rows: -1 },
    { ...ok, rows: '1' },
    { ...ok, tileWidth: 0 },
    { ...ok, tileWidth: NaN },
    { ...ok, tileHeight: 0 },
    { ...ok, tileHeight: Infinity },
    { ...ok, solid: true },
    { ...ok, x: NaN },
    { ...ok, y: '1' },
    { ...ok, layer: -1 },
    { ...ok, friction: -1 },
    { ...ok, friction: NaN },
    { ...ok, columns: 4097, rows: 4097 }
  ])
    assert.throws(() => w.addTileColliders(bad), coded('PHYSICS_OPTIONS_INVALID'), JSON.stringify(bad));
  // A character moving along a floor it sinks into a little is lifted out and goes on, told of the floor.
  const m = createPhysicsWorld();
  m.addBody({ kind: 'static', shape: box(400, 20), x: 0, y: 20 });
  const hero = m.addBody({ kind: 'kinematic', shape: box(10, 10), x: 0, y: 5.5 });
  const moved = m.moveAndSlide(hero, 30, 0);
  near(moved.x, 30, 'along');
  near(moved.y, 5, 'lifted');
  assert.deepEqual(moved.normals[0], { x: 0, y: -1 });
});

test('PH23 what meets slower than the bounce threshold does not bounce, so a bouncing ball comes to rest; a display is placed when its body is added', () => {
  const settle = options => {
    const w = createPhysicsWorld({ gravity: { x: 0, y: 600 }, ...options });
    w.addBody({ kind: 'static', shape: box(400, 20), x: 0, y: 100 });
    const ball = w.addBody({ shape: circle(10), y: 0, restitution: 0.8 });
    const speeds = [];
    for (let i = 0; i < 600; i++) {
      w.step(1 / 60);
      if (i >= 540) speeds.push(Math.abs(ball.vy));
    }
    return { ball, fastest: Math.max(...speeds) };
  };
  // By default the threshold is twice what gravity gives in a step: 20 here. The ball bounces, lower each time, then rests.
  const rested = settle({});
  assert.equal(rested.fastest, 0);
  near(rested.ball.y, 80, 'at rest', 0.02);
  // With no threshold the weight of each step is thrown back up a little, and the ball never quite rests.
  assert.ok(settle({ bounceThreshold: 0 }).fastest > 1, 'it keeps trembling');
  // A threshold above the speed it falls at: it does not bounce at all.
  const dead = settle({ bounceThreshold: 1e6 });
  assert.equal(dead.fastest, 0);
  for (const bounceThreshold of [-1, NaN, '1'])
    assert.throws(() => createPhysicsWorld({ bounceThreshold }), coded('PHYSICS_OPTIONS_INVALID'));
  const display = new DisplayObjectContainer(),
    w = createPhysicsWorld();
  w.addBody({ shape: circle(1), x: 12, y: 34, angle: 45, display });
  assert.deepEqual([display.x, display.y, display.rotation], [12, 34, 45]);
});

test('PH24 a body pinned to a point swings at its length; a rope lets it fall until it is taut, then holds it', () => {
  const world = createPhysicsWorld({ gravity: { x: 0, y: 600 } });
  // A pendulum: a bob 100 to the right of its pin, let go.
  const bob = world.addBody({ shape: circle(5), x: 100, y: 0 });
  const rod = world.addJoint({ kind: 'distance', a: bob, point: { x: 0, y: 0 } });
  near(rod.length, 100, 'the length is the distance when added');
  let leftmost = Infinity;
  for (let i = 0; i < 120; i++) {
    world.step(1 / 60);
    near(rod.distance(), 100, 'step ' + i, 0.5);
    leftmost = Math.min(leftmost, bob.x);
  }
  assert.ok(leftmost < -50, 'it swung through to the other side: ' + leftmost);
  // A rope of 80 from (300, 0): the weight hangs at 20 and falls freely until 80, where it stops.
  const weight = world.addBody({ shape: circle(5), x: 300, y: 20 });
  const rope = world.addJoint({ kind: 'rope', a: weight, point: { x: 300, y: 0 }, length: 80 });
  world.step(1 / 60);
  assert.ok(weight.vy > 0 && rope.distance() < 80, 'slack: it falls');
  for (let i = 0; i < 120; i++) world.step(1 / 60);
  near(weight.y, 80, 'it hangs at the length of the rope', 0.5);
  near(weight.x, 300, 'straight below', 1e-6);
  // A rope wound in lifts it.
  rope.length = 40;
  for (let i = 0; i < 120; i++) world.step(1 / 60);
  near(weight.y, 40, 'wound in', 0.5);
  // Cutting the rope lets it fall.
  world.removeJoint(rope);
  assert.equal(rope.state, 'removed');
  world.step(1 / 60);
  assert.ok(weight.vy > 0);
  assert.throws(() => world.removeJoint(rope), coded('PHYSICS_JOINT_INVALID'));
});

test('PH25 a rod between two bodies keeps its length; a joint goes with a body that is removed; joints are checked', () => {
  const world = createPhysicsWorld({ gravity: { x: 0, y: 600 } });
  const top = world.addBody({ kind: 'static', shape: box(10, 10), x: 0, y: 0 });
  const first = world.addBody({ shape: circle(4), x: 0, y: 50 }),
    second = world.addBody({ shape: circle(4), x: 30, y: 90 });
  world.addJoint({ kind: 'distance', a: top, b: first });
  const link = world.addJoint({ kind: 'distance', a: first, b: second });
  near(link.length, 50, 'from 0,50 to 30,90');
  for (let i = 0; i < 180; i++) world.step(1 / 60);
  near(link.distance(), 50, 'the chain held', 1);
  assert.equal(world.joints.length, 2);
  world.removeBody(first);
  assert.equal(world.joints.length, 0);
  assert.equal(link.state, 'removed');
  // Anchors are turned with the body.
  const plank = world.addBody({ kind: 'kinematic', shape: box(100, 10), x: 0, y: 200, angle: 90 });
  const end = world.addBody({ shape: circle(4), x: 0, y: 260 });
  const hold = world.addJoint({ kind: 'rope', a: plank, b: end, anchorA: { x: 50, y: 0 } });
  near(hold.length, 10, 'the anchor at (50, 0) turned 90 degrees is at (0, 250)', 1e-9);
  for (const bad of [
    { kind: 'spring', a: end, point: { x: 0, y: 0 } },
    { kind: 'rope', a: end },
    { kind: 'rope', a: end, b: plank, point: { x: 0, y: 0 } },
    { kind: 'rope', a: end, b: end },
    { kind: 'rope', a: end, point: { x: 0 } },
    { kind: 'rope', a: end, point: { x: 0, y: 0 }, length: -1 },
    { kind: 'distance', a: end, point: { x: 0, y: 0 }, stiffness: 0 },
    { kind: 'distance', a: end, point: { x: 0, y: 0 }, stiffness: 2 },
    { kind: 'rope', a: {}, point: { x: 0, y: 0 } }
  ])
    assert.throws(() => world.addJoint(bad), /PHYSICS_(OPTIONS|BODY)_INVALID/, JSON.stringify(Object.keys(bad)));
  assert.throws(() => (hold.length = NaN), coded('PHYSICS_OPTIONS_INVALID'));
  world.dispose();
  assert.equal(hold.state, 'removed');
});

test('PH26 a body changes kind in place, keeping its contacts; a contact listener may change the world but not step it', () => {
  const world = createPhysicsWorld({ gravity: { x: 0, y: 600 } });
  world.addBody({ kind: 'static', shape: box(400, 20), x: 0, y: 100 });
  const crate = world.addBody({ kind: 'kinematic', shape: box(20, 20), x: 0, y: 0, density: 2, data: 'crate' });
  assert.equal(crate.mass, Infinity);
  world.step(1 / 60);
  near(crate.y, 0, 'held up');
  crate.setKind('dynamic');
  assert.deepEqual([crate.kind, crate.mass, crate.data], ['dynamic', 800, 'crate']);
  for (let i = 0; i < 60; i++) world.step(1 / 60);
  near(crate.y, 80, 'it fell onto the floor', 0.5);
  // A pebble rests on the crate; the crate made static keeps the pebble on it, with no end and no new begin.
  const pebble = world.addBody({ shape: circle(4), x: 0, y: 60 });
  for (let i = 0; i < 30; i++) world.step(1 / 60);
  const told = [];
  const stop = world.onContact(contact => {
    if (contact.a === pebble || contact.b === pebble) told.push(contact.type);
  });
  crate.setKind('static');
  assert.deepEqual([crate.kind, crate.vx, crate.vy, crate.mass], ['static', 0, 0, Infinity]);
  for (let i = 0; i < 10; i++) world.step(1 / 60);
  assert.deepEqual(told, [], 'a change of kind keeps what it touches');
  near(pebble.y, 66, 'still resting on it', 0.5);
  stop();
  assert.throws(() => crate.setKind('ghost'), coded('PHYSICS_OPTIONS_INVALID'));
  crate.setKind('dynamic');
  // A listener breaks what it is told of, pushes another, and is refused a step.
  const ball = world.addBody({ shape: circle(5), x: 100, y: 60 }),
    other = world.addBody({ shape: circle(5), x: -100, y: 0 });
  const refused = [];
  world.onContact(contact => {
    if (contact.type !== 'begin' || (contact.a !== ball && contact.b !== ball)) return;
    try {
      world.step(1);
    } catch (error) {
      refused.push(error.code);
    }
    world.removeBody(ball);
    other.applyImpulse(0, -100000);
  });
  for (let i = 0; i < 60 && ball.state === 'active'; i++) world.step(1 / 60);
  assert.equal(ball.state, 'removed');
  assert.deepEqual(refused, ['PHYSICS_STEP_REENTRANT']);
  world.step(1 / 60);
  assert.ok(other.vy < 0, 'the push took effect');
  assert.throws(() => ball.setKind('static'), coded('PHYSICS_BODY_INVALID'));
});

/** The first contact of one step between two bodies that overlap where they are put, with nothing moving. */
function firstContact(bodies) {
  const w = createPhysicsWorld(),
    told = [];
  w.onContact(contact => told.push(contact));
  for (const options of bodies) w.addBody(options);
  w.step(1 / 60);
  return { w, told, contact: told[0] };
}
const byX = points => [...points].sort((p, q) => p.x - q.x).map(p => [p.x, p.y]);

test('PH27 a contact tells where the bodies touch: how many points and where they are in the world, halfway through the overlap', () => {
  // A box sunk one unit into the ground touches it along its bottom edge: two points, at its corners.
  const flat = firstContact([
    { kind: 'static', shape: box(200, 10), x: 1000, y: -450 },
    { shape: box(20, 10), x: 1000, y: -459 }
  ]).contact;
  assert.deepEqual([flat.type, flat.a.id, flat.b.id, flat.normal], ['begin', 1, 2, { x: 0, y: -1 }]);
  assert.equal(flat.pointCount, 2);
  assert.deepEqual(byX(flat.points), [
    [990, -454.5],
    [1010, -454.5]
  ]);
  assert.ok(Object.isFrozen(flat.points) && flat.points.every(Object.isFrozen));
  // A circle touches at one point, as does a box turned to stand on a corner.
  const ball = firstContact([
    { kind: 'static', shape: box(200, 10), y: 50 },
    { shape: circle(5), y: 41 }
  ]).contact;
  assert.equal(ball.pointCount, 1);
  assert.deepEqual(byX(ball.points), [[0, 45.5]]);
  const corner = firstContact([
    { kind: 'static', shape: box(200, 10), y: 50 },
    { shape: box(20, 20), angle: 45, y: 46 - 10 * Math.SQRT2 }
  ]).contact;
  assert.equal(corner.pointCount, 1);
  near(corner.points[0].x, 0, 'corner x');
  near(corner.points[0].y, 45.5, 'corner y');
  // Two circles touch halfway through what they share.
  const pair = firstContact([
    { kind: 'static', shape: circle(5) },
    { shape: circle(5), x: 8 }
  ]).contact;
  assert.deepEqual([pair.pointCount, byX(pair.points)], [1, [[4, 0]]]);
  // A sensor is told where it is entered, and an end tells where the bodies last touched.
  const { w, told } = firstContact([
    { kind: 'static', shape: box(200, 10), y: 50 },
    { kind: 'static', shape: box(40, 40), y: 40, sensor: true },
    { shape: box(20, 10), y: 41 }
  ]);
  const sensed = told.find(contact => contact.sensor);
  assert.ok(sensed.pointCount >= 1 && sensed.points.length === sensed.pointCount);
  for (let i = 0; i < 10; i++) w.step(1 / 60);
  w.removeBody(w.bodies[2]);
  const ended = told.filter(contact => contact.type === 'end' && !contact.sensor);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].pointCount, 2);
  for (const point of ended[0].points) near(point.y, 45, 'last touched', 0.5);
});

test('PH28 point and rectangle queries can tell each hit: the body, its shape, the point, and the shortest way out', () => {
  const w = createPhysicsWorld();
  const round = w.addBody({ kind: 'static', shape: circle(10) }),
    square = w.addBody({ kind: 'static', shape: box(20, 20), x: 30 }),
    zone = w.addBody({ kind: 'static', shape: circle(4), x: 2, sensor: true });
  // The queries that tell bodies alone tell what they told before.
  assert.deepEqual(w.queryPoint(3, 0), [round, zone]);
  assert.deepEqual(w.queryRect({ x: 18, y: -6, width: 4, height: 4 }), [square]);
  const atPoint = w.queryPointHits(3, 0);
  assert.deepEqual(
    atPoint.map(hit => hit.body),
    w.queryPoint(3, 0)
  );
  assert.deepEqual(
    atPoint.map(hit => [hit.shape === hit.body.shape, hit.point, hit.normal, hit.depth]),
    [
      [true, { x: 3, y: 0 }, { x: 1, y: 0 }, 7],
      [true, { x: 3, y: 0 }, { x: 1, y: 0 }, 3]
    ]
  );
  const inBox = w.queryPointHits(36, 2);
  assert.deepEqual(
    inBox.map(hit => [hit.body, hit.point, hit.normal, hit.depth]),
    [[square, { x: 36, y: 2 }, { x: 1, y: 0 }, 4]]
  );
  // A rectangle hit tells where it meets the shape, halfway through the overlap, and which way it leaves it.
  const overCircle = w.queryRectHits({ x: 8, y: -2, width: 4, height: 4 });
  assert.deepEqual(
    overCircle.map(hit => [hit.body, hit.point, hit.normal, hit.depth]),
    [[round, { x: 9, y: 0 }, { x: 1, y: 0 }, 2]]
  );
  const overBox = w.queryRectHits({ x: 18, y: -6, width: 4, height: 4 });
  assert.deepEqual(
    overBox.map(hit => [hit.body, hit.shape, hit.point, hit.normal, hit.depth]),
    [[square, square.shape, { x: 21, y: -4 }, { x: -1, y: 0 }, 2]]
  );
  for (const hits of [atPoint, inBox, overCircle, overBox]) {
    assert.ok(Object.isFrozen(hits));
    for (const hit of hits)
      assert.ok(Object.isFrozen(hit) && Object.isFrozen(hit.point) && Object.isFrozen(hit.normal));
  }
  // Masks choose as they do for the other queries.
  assert.deepEqual(w.queryPointHits(3, 0, 0), []);
  assert.deepEqual(w.queryRectHits({ x: 8, y: -2, width: 4, height: 4 }, 0), []);
  assert.deepEqual(w.queryRectHits({ x: -100, y: -100, width: 5, height: 5 }), []);
  for (const bad of [
    () => w.queryPointHits(NaN, 0),
    () => w.queryPointHits(0, 0, -1),
    () => w.queryRectHits(null),
    () => w.queryRectHits({ x: 0, y: 0, width: -1, height: 1 })
  ])
    assert.throws(bad, coded('PHYSICS_OPTIONS_INVALID'));
});

test('PH29 a contact listener that disposes the world stops the begins still to be told; what began ends, then nothing is told', () => {
  const name = contact => contact.type + ' ' + contact.a.id + ':' + contact.b.id;
  const w = createPhysicsWorld(),
    calls = [];
  w.onContact(contact => {
    calls.push('first ' + name(contact));
    w.dispose();
  });
  w.onContact(contact => calls.push('second ' + name(contact)));
  w.addBody({ kind: 'static', shape: box(10, 10) });
  w.addBody({ shape: box(10, 10), x: 5 });
  w.addBody({ shape: box(10, 10), x: -5 });
  assert.equal(w.step(1 / 60), 1);
  // The first listener was told that 1:2 began, and is told it ended; the second was told neither; 1:3 and 2:3 never began.
  assert.deepEqual(calls, ['first begin 1:2', 'first end 1:2']);
  assert.equal(w.state, 'closed');
  // Disposed while removeBody tells its ends: they are told to every listener, then the contacts still in progress end.
  const v = createPhysicsWorld(),
    heard = [];
  const ground = v.addBody({ kind: 'static', shape: box(10, 10) });
  v.addBody({ shape: box(10, 10), x: 5 });
  v.addBody({ shape: box(10, 10), x: -5 });
  v.step(1 / 60);
  v.onContact(contact => {
    heard.push('first ' + name(contact));
    v.dispose();
  });
  v.onContact(contact => heard.push('second ' + name(contact)));
  v.removeBody(ground);
  assert.deepEqual(heard, [
    'first end 1:2',
    'second end 1:2',
    'first end 1:3',
    'second end 1:3',
    'first end 2:3',
    'second end 2:3'
  ]);
  assert.equal(v.state, 'closed');
});

/** A listener that keeps what is in contact, as a game does: a begin adds the pair, an end takes it away. */
function keeper(world) {
  const open = new Set(),
    told = [];
  world.onContact(contact => {
    const key = contact.a.id + ':' + contact.b.id;
    if (contact.type === 'begin') open.add(key);
    else open.delete(key);
    told.push([contact.type, key, world.snapshot().steps]);
  });
  return { open, told };
}

test('PH30 disposing the world ends every contact in progress, in the order of the ids of its bodies, and then tells nothing', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 600 } });
  const before = [];
  w.onContact(contact => before.push(contact.type))();
  w.addBody({ kind: 'static', shape: box(400, 20), y: 100 });
  w.addBody({ shape: box(20, 20), x: -50, y: 80 });
  w.addBody({ shape: box(20, 20), x: 50, y: 80 });
  w.addBody({ kind: 'static', shape: box(200, 60), y: 60, sensor: true });
  const { open, told } = keeper(w),
    seen = [];
  w.onContact(contact => {
    seen.push([contact.type, w.state, contact.a.state, contact.b.state, contact.pointCount]);
    if (contact.type !== 'end') return;
    // Once the world is disposed it takes nothing more, and a second disposal tells nothing again.
    for (const call of [() => w.step(1), () => w.onContact(() => {}), () => w.addBody({ shape: circle(1) })])
      assert.throws(call, coded('PHYSICS_CLOSED'));
    w.dispose();
  });
  for (let i = 0; i < 10; i++) w.step(1 / 60);
  assert.deepEqual([...open].sort(), ['1:2', '1:3', '1:4', '2:4', '3:4']);
  told.length = 0;
  seen.length = 0;
  w.dispose();
  assert.deepEqual(
    told.map(([type, key]) => [type, key]),
    [
      ['end', '1:2'],
      ['end', '1:3'],
      ['end', '1:4'],
      ['end', '2:4'],
      ['end', '3:4']
    ]
  );
  assert.equal(open.size, 0, 'every contact that began has ended');
  // Told of a closed world: its bodies are removed, and each end tells where the two last touched.
  assert.deepEqual(seen[0], ['end', 'closed', 'removed', 'removed', 2]);
  assert.ok(seen.every(([, state, a, b]) => state === 'closed' && a === 'removed' && b === 'removed'));
  w.dispose();
  assert.equal(told.length, 5, 'nothing after the world is gone');
  assert.deepEqual(before, [], 'a listener that stopped is not told');
  // A listener that throws at the end: the others are told, the world is gone, and then the failure is thrown.
  const v = createPhysicsWorld(),
    heard = [];
  v.addBody({ kind: 'static', shape: box(10, 10) });
  v.addBody({ shape: box(10, 10), x: 5 });
  v.step(1 / 60);
  v.onContact(() => {
    throw new Error('at the end');
  });
  // Added while the contact was in progress: it is told the end, as it would be by removeBody.
  v.onContact(contact => heard.push(contact.type));
  assert.throws(
    () => v.dispose(),
    error =>
      error.code === 'PHYSICS_LISTENER_FAILED' &&
      error.cause.message === 'at the end' &&
      error.cleanupErrors.length === 0
  );
  assert.deepEqual([heard, v.state, v.bodies.length, v.snapshot().contacts], [['end'], 'closed', 0, 0]);
  v.dispose();
  assert.deepEqual(heard, ['end']);
});

test('PH31 a contact that ends while its begin is told is ended only for the listeners told it began', () => {
  // The first listener takes a coin as soon as it is touched; the second keeps what is in contact.
  const w = createPhysicsWorld();
  w.addBody({ kind: 'static', shape: box(10, 10) });
  const coin = w.addBody({ shape: box(10, 10), x: 5 }),
    first = [];
  w.onContact(contact => {
    first.push(contact.type);
    if (contact.type === 'begin') w.removeBody(coin);
  });
  const { open, told } = keeper(w);
  w.step(1 / 60);
  assert.deepEqual(first, ['begin', 'end']);
  assert.deepEqual(told, [], 'the second listener was told neither');
  assert.equal(open.size, 0);
});

test('PH32 a body whose display object is disposed leaves the world at the next step, and its contacts end', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 600 } });
  w.addBody({ kind: 'static', shape: box(400, 20), y: 100 });
  const layer = new DisplayObjectContainer(),
    view = new DisplayObjectContainer(),
    other = new DisplayObjectContainer();
  layer.addChild(view);
  layer.addChild(other);
  const crate = w.addBody({ shape: box(20, 20), y: 80, display: view }),
    ball = w.addBody({ shape: circle(10), x: 100, y: 80, display: other });
  const rope = w.addJoint({ kind: 'rope', a: crate, point: { x: 0, y: -1000 } });
  const { open, told } = keeper(w);
  for (let i = 0; i < 10; i++) w.step(1 / 60);
  assert.deepEqual([...open].sort(), ['1:2', '1:3']);
  view.dispose();
  assert.equal(crate.state, 'active', 'nothing is done until the world steps');
  // Even an update that takes no fixed step lets it go.
  assert.equal(w.step(0), 0);
  assert.deepEqual(
    [crate.state, rope.state, w.bodies.includes(crate), w.joints.length],
    ['removed', 'removed', false, 0]
  );
  assert.deepEqual(told.at(-1).slice(0, 2), ['end', '1:2']);
  assert.deepEqual([...open], ['1:3']);
  // A container disposed with its children takes their bodies with it.
  layer.dispose();
  w.step(1 / 60);
  assert.deepEqual([ball.state, open.size, w.bodies.length], ['removed', 0, 1]);
  // A display disposed by a contact listener: its body is gone before the next fixed step.
  const v = createPhysicsWorld(),
    coinView = new DisplayObjectContainer();
  v.addBody({ shape: circle(10), vx: 1 });
  const coin = v.addBody({ kind: 'static', shape: circle(5), x: 12, sensor: true, display: coinView });
  const kept = keeper(v);
  v.onContact(contact => {
    if (contact.type === 'begin') coinView.dispose();
  });
  assert.equal(v.step(3 / 60), 3);
  assert.deepEqual(kept.told, [
    ['begin', '1:2', 0],
    ['end', '1:2', 1]
  ]);
  assert.deepEqual([coin.state, kept.open.size], ['removed', 0]);
});

test('PH33 a contact listener that throws stops no step: every fixed step is taken, displays are placed, then the failures are thrown', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 600 }, maxSteps: 3 }),
    view = new DisplayObjectContainer();
  w.addBody({ kind: 'static', shape: box(400, 20), y: 100 });
  // The ball touches the ground at once; the puck reaches the wall in the second step.
  const ball = w.addBody({ shape: circle(10), y: 81, display: view });
  w.addBody({ shape: circle(5), x: 200, y: 0, vx: 60, gravityScale: 0 });
  w.addBody({ kind: 'static', shape: box(10, 10), x: 211.5, y: 0 });
  w.onContact(contact => {
    throw new Error(contact.type + ' ' + contact.a.id + ':' + contact.b.id + ' in step ' + (w.snapshot().steps + 1));
  });
  const heard = [];
  w.onContact(contact => heard.push(contact.type));
  assert.throws(
    () => w.step(5 / 60),
    error =>
      error.code === 'PHYSICS_LISTENER_FAILED' &&
      error.cause.message === 'begin 1:2 in step 1' &&
      error.cleanupErrors.length === 1 &&
      error.cleanupErrors[0].message === 'begin 3:4 in step 2'
  );
  assert.deepEqual(heard, ['begin', 'begin']);
  assert.equal(w.snapshot().steps, 3, 'the steps after the failure were taken');
  near(w.snapshot().pending, 1 / 60, 'and what was left beyond maxSteps let go', 1e-12);
  assert.deepEqual([view.x, view.y], [ball.x, ball.y], 'the display was placed');
  assert.ok(ball.y < 81, 'the ground pushed the ball up');
});

test('PH34 a body places its display in the units of its parent: a scaled parent shows the world scaled', () => {
  const w = createPhysicsWorld(),
    layer = new DisplayObjectContainer(),
    view = new DisplayObjectContainer();
  layer.scaleX = 2;
  layer.scaleY = 2;
  layer.addChild(view);
  w.addBody({ shape: circle(5), x: 10, y: 20, display: view });
  w.step(1 / 60);
  assert.deepEqual([view.x, view.y], [10, 20]);
  const shown = view.localToGlobal(0, 0);
  assert.deepEqual([shown.x, shown.y], [20, 40], 'shown twice as far from the origin');
  // Queries are in the world's units: a point on the stage is first brought into the parent.
  assert.equal(w.queryPoint(20, 40).length, 0);
  const local = layer.globalToLocal(20, 40);
  assert.equal(w.queryPoint(local.x, local.y).length, 1);
});

test('PH35 with interpolate, a display moves on every frame of a 144 Hz screen, a step behind its body; without, it stands still on some frames and jumps on others', () => {
  const frames = 288,
    run = options => {
      const w = createPhysicsWorld({ gravity: { x: 0, y: 600 }, ...options }),
        view = new DisplayObjectContainer(),
        b = w.addBody({ shape: circle(4), vx: 60, display: view }),
        rows = [];
      for (let i = 0; i < frames; i++) {
        const taken = w.step(1 / 144);
        rows.push([view.x, view.y, b.x, b.y, b.vy, taken]);
      }
      return rows;
    };
  const smooth = run({ interpolate: true }),
    plain = run({}),
    off = run({ interpolate: false });
  // The bodies are stepped alike, to the last bit, and in the same updates; only where they are shown differs.
  assert.deepEqual(
    smooth.map(row => row.slice(2)),
    plain.map(row => row.slice(2))
  );
  assert.deepEqual(off, plain, 'interpolate: false is the world as it was');
  assert.equal(
    plain.reduce((sum, row) => sum + row[5], 0),
    120,
    'two seconds of steps of 1/60'
  );
  // Without it, a display is where its body is: still on a frame that takes no step, a whole step on the others.
  let still = 0;
  for (let i = 1; i < frames; i++) {
    assert.deepEqual(plain[i].slice(0, 2), plain[i].slice(2, 4));
    const moved = plain[i][0] - plain[i - 1][0];
    if (plain[i][5] === 0) {
      assert.equal(moved, 0);
      still++;
    } else near(moved, 1, 'a whole step across', 1e-9);
  }
  assert.equal(still, 167, 'the frames after the first that took no step');
  // With it, from the first step on, the display is where the body was one step before: across, at 60 × (t - 1/60), so
  // that every frame moves it by 60/144; down, by more on each frame as the body falls faster, never less.
  const first = smooth.findIndex(row => row[5] > 0);
  assert.equal(first, 2, 'the first step is taken on the third frame');
  for (let i = first; i < frames; i++) {
    near(smooth[i][0], 60 * ((i + 1) / 144 - 1 / 60), 'across at frame ' + i, 1e-9);
    assert.ok(smooth[i][0] <= smooth[i][2] && smooth[i][1] <= smooth[i][3], 'never past the body');
    if (i === first) continue;
    near(smooth[i][0] - smooth[i - 1][0], 60 / 144, 'one frame across', 1e-9);
    const down = smooth[i][1] - smooth[i - 1][1],
      before = smooth[i - 1][1] - smooth[i - 2][1];
    assert.ok(down > 0 && down >= before - 1e-9, 'frame ' + i + ' moves down by ' + down + ' after ' + before);
  }
});

test('PH36 with interpolate, a place that is set is shown at once while the rest is still blended; moveAndSlide and bodies added are shown where they are', () => {
  const w = createPhysicsWorld({ gravity: { x: 0, y: 600 }, interpolate: true }),
    view = new DisplayObjectContainer(),
    b = w.addBody({ shape: circle(4), vx: 60, display: view });
  for (let i = 0; i < 10; i++) w.step(1 / 144);
  // Four steps and a sixth of a step left over: the display trails the body.
  assert.equal(w.snapshot().steps, 4);
  near(view.x, 3 + 1 / 6, 'a sixth of the way from the third step to the fourth', 1e-9);
  b.x = 500;
  b.angle = 350;
  assert.equal(w.step(1 / 144), 0);
  assert.deepEqual([view.x, view.rotation], [500, 350], 'shown where it was put, at once');
  const fourth = b.y;
  assert.ok(view.y < fourth && view.y > 0, 'still blended down: ' + view.y);
  b.angle = 10;
  w.step(1 / 144);
  assert.equal(view.rotation, 10, 'turned at once, not through the angles between');
  // From where it was put, it moves on as from anywhere: one step behind, from the fifth step on.
  for (let frame = 13; frame <= 18; frame++) {
    w.step(1 / 144);
    near(view.x, 500 + 60 * (frame / 144 - 5 / 60), 'frame ' + frame, 1e-9);
  }
  // A character moved by moveAndSlide on each frame is shown where it is on each frame.
  const heroView = new DisplayObjectContainer(),
    hero = w.addBody({ kind: 'kinematic', shape: box(8, 8), x: 0, y: -100, display: heroView });
  for (let i = 0; i < 20; i++) {
    w.moveAndSlide(hero, 140 / 144, 0);
    w.step(1 / 144);
    assert.deepEqual([heroView.x, heroView.y], [hero.x, hero.y], 'frame ' + i);
  }
  near(hero.x, (20 * 140) / 144, 'moved by the frames', 1e-9);
  // A body added between updates is shown where it was added until a step moves it.
  const lateView = new DisplayObjectContainer(),
    late = w.addBody({ shape: circle(2), x: -50, y: -300, vx: 60, display: lateView });
  w.step(0);
  assert.deepEqual([lateView.x, lateView.y], [-50, -300]);
  void late;
  // A body added by a contact listener during a step is shown where it is, not blended from anywhere.
  const v = createPhysicsWorld({ interpolate: true }),
    made = [];
  v.addBody({ kind: 'static', shape: box(10, 10), sensor: true });
  v.addBody({ shape: box(10, 10), x: 5, vx: 60 });
  v.onContact(contact => {
    if (contact.type !== 'begin') return;
    const display = new DisplayObjectContainer();
    made.push([display, v.addBody({ shape: circle(2), x: 300, y: 40, vx: 60, display })]);
  });
  assert.equal(v.step(1.5 / 60), 1);
  assert.equal(made.length, 1);
  const [[display, body]] = made;
  assert.deepEqual([display.x, display.y, body.x], [300, 40, 300]);
  // Then it is blended as every other body: a quarter of a step on from where the next step found it.
  assert.equal(v.step(0.75 / 60), 1);
  near(display.x, 300.25, 'a quarter of its next step', 1e-9);
  near(body.x, 301, 'and the body a whole step on', 1e-9);
});

test('PH37 with interpolate, contact listeners, queries, rays and the bodies themselves tell the places the steps gave, as without it', () => {
  const run = interpolate => {
    const w = createPhysicsWorld({ gravity: { x: 0, y: 600 }, interpolate }),
      told = [],
      seen = [],
      views = [];
    w.addBody({ kind: 'static', shape: box(400, 20), y: 100 });
    const balls = [0, 1, 2].map(i => {
      const display = new DisplayObjectContainer();
      views.push(display);
      return w.addBody({ shape: circle(6), x: -60 + 60 * i, y: -20 * i, vx: 30, restitution: 0.5, display });
    });
    w.onContact(c =>
      told.push([
        c.type,
        c.a.id,
        c.b.id,
        c.a.x,
        c.a.y,
        c.b.x,
        c.b.y,
        c.normal.x,
        c.normal.y,
        ...c.points.flatMap(p => [p.x, p.y])
      ])
    );
    let apart = 0;
    for (let i = 0; i < 216; i++) {
      w.step(1 / 144);
      const hit = w.raycast({ x: -100, y: -200 }, { x: 200, y: 300 });
      seen.push([
        balls.map(ball => [ball.x, ball.y, ball.vx, ball.vy, ball.bounds()]),
        w.queryRect({ x: -80, y: 60, width: 200, height: 30 }).map(found => found.id),
        w.queryPoint(balls[1].x, balls[1].y).map(found => found.id),
        hit === undefined ? undefined : [hit.body.id, hit.point.x, hit.point.y, hit.fraction]
      ]);
      balls.forEach((ball, k) => {
        if (views[k].x !== ball.x || views[k].y !== ball.y) apart++;
      });
    }
    return { told, seen, apart };
  };
  const smooth = run(true),
    plain = run(false);
  assert.ok(plain.told.length >= 3, 'the balls met the ground');
  assert.deepEqual(smooth.told, plain.told);
  assert.deepEqual(smooth.seen, plain.seen);
  assert.equal(plain.apart, 0);
  assert.ok(smooth.apart > 300, 'the displays were blended: ' + smooth.apart);
});

test('PH38 time let go beyond maxSteps is counted in seconds and in the steps it held, with or without interpolate', () => {
  for (const interpolate of [false, true]) {
    const w = createPhysicsWorld({ fixedStep: 0.25, maxSteps: 2, interpolate }),
      counts = () => {
        const { pending, dropped, droppedSteps } = w.snapshot();
        return [pending, dropped, droppedSteps];
      };
    assert.deepEqual(w.snapshot(), { bodies: 0, contacts: 0, steps: 0, pending: 0, dropped: 0, droppedSteps: 0 });
    assert.equal(w.step(0.75), 2);
    assert.deepEqual(counts(), [0.25, 0, 0], 'a step owed is kept, and nothing let go');
    assert.equal(w.step(1), 2);
    assert.deepEqual(counts(), [0.25, 0.5, 2], 'of 1.25, two steps are taken, one kept, two let go');
    assert.equal(w.step(0), 1, 'the step kept is taken');
    assert.equal(w.step(0.625), 2);
    assert.deepEqual(counts(), [0.125, 0.5, 2], 'an update within the budget lets nothing go');
    assert.equal(w.step(2.125), 2);
    assert.deepEqual(counts(), [0.25, 2, 8], 'and they add up');
  }
  const w = createPhysicsWorld({ interpolate: true }),
    view = new DisplayObjectContainer(),
    b = w.addBody({ shape: circle(4), vx: 60, display: view });
  // Of 0.6 seconds, 36 steps: 8 are taken, 1 is kept and 27 are let go, though the sums leave the seconds let go a
  // rounding error short of 27 steps.
  assert.equal(w.step(0.6), 8);
  const { pending, dropped, droppedSteps } = w.snapshot();
  near(pending, 1 / 60, 'one step kept', 1e-12);
  near(dropped, 0.45, 'the rest let go', 1e-12);
  assert.ok(dropped < 0.45);
  assert.equal(droppedSteps, 27);
  // A whole step left over: the display is where its body is.
  assert.deepEqual([view.x, view.y], [b.x, b.y]);
  for (const interpolate of [1, 'yes', null])
    assert.throws(() => createPhysicsWorld({ interpolate }), coded('PHYSICS_OPTIONS_INVALID'), String(interpolate));
});
