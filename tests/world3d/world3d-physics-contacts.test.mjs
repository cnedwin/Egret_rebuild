// SPDX-License-Identifier: Apache-2.0
// Contact events of the World3D physics world when a listener changes the world it is told about: every beginning is
// followed by exactly one end, whether a body is removed, added again, put to sleep or kept from colliding, inside a
// callback or between steps. Checked through the public entry without a renderer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPhysicsWorld3D } from '@egret/engine/world3d';

const run = (world, steps) => {
  for (let i = 0; i < steps; i++) world.step(1 / 60);
};
const named = body => String(body.userData);
const pairOf = (a, b) => [named(a), named(b)].sort().join('+');

/**
 * Keeps what a game keeps from the two listeners: the pairs in contact. It notes every beginning told twice, every end
 * told without a beginning, everything told about a body after `removeBody` returned, and every contact a removal left
 * begun.
 */
function ledger(world) {
  const open = new Set(),
    gone = new Set(),
    log = [],
    faults = [];
  world.onContactBegin = (a, b) => {
    const pair = pairOf(a, b);
    log.push('begin ' + pair);
    if (open.has(pair)) faults.push('begun twice: ' + pair);
    if (gone.has(a) || gone.has(b)) faults.push('begun after removal: ' + pair);
    open.add(pair);
  };
  world.onContactEnd = (a, b) => {
    const pair = pairOf(a, b);
    log.push('end ' + pair);
    if (!open.delete(pair)) faults.push('ended without a beginning: ' + pair);
    if (gone.has(a) || gone.has(b)) faults.push('ended after removal: ' + pair);
  };
  return {
    open,
    gone,
    log,
    faults,
    /** The two listeners as installed, for a test that wraps one of them. */
    begin: world.onContactBegin,
    end: world.onContactEnd,
    remove(body) {
      world.removeBody(body);
      // A listener may have added the body again while its contacts were ended.
      if (!body.world) gone.add(body);
      const name = named(body);
      for (const pair of open) if (pair.split('+').includes(name)) faults.push('left begun by removal: ' + pair);
    },
    add(body) {
      gone.delete(body);
      world.addBody(body);
    },
    count(kind) {
      return log.filter(row => row.startsWith(kind + ' ')).length;
    }
  };
}

const slab = { type: 'box', halfExtents: [10, 0.5, 10] };
const ball = (world, name, x, y = 0.25, z = 0) =>
  world.createBody({ shape: { type: 'sphere', radius: 0.25 }, position: [x, y, z], userData: name });
/** A floor, a thin trigger plate lying on it, and a ball that falls on both: it meets the plate a few steps first. */
function pressurePlate() {
  const world = createPhysicsWorld3D();
  world.createBody({ type: 'static', shape: slab, position: [0, -0.5, 0], userData: 'ground' });
  world.createBody({
    type: 'static',
    shape: { type: 'box', halfExtents: [1, 0.05, 1] },
    position: [0, 0.05, 0],
    isTrigger: true,
    userData: 'plate'
  });
  return { world, ball: ball(world, 'ball', 0, 1) };
}
/** A trigger zone with three movers inside it and no gravity: three contacts begin, and can end, in one step. */
function gate() {
  const world = createPhysicsWorld3D({ gravity: [0, 0, 0] });
  world.createBody({
    type: 'static',
    shape: { type: 'box', halfExtents: [1, 1, 1] },
    isTrigger: true,
    userData: 'zone'
  });
  const movers = [-0.5, 0, 0.5].map((x, i) =>
    world.createBody({
      type: 'kinematic',
      shape: { type: 'sphere', radius: 0.2 },
      position: [x, 0, 0],
      userData: 'mover' + i
    })
  );
  return { world, movers };
}
/** A floor with three balls at rest on it. */
function yard() {
  const world = createPhysicsWorld3D();
  const ground = world.createBody({ type: 'static', shape: slab, position: [0, -0.5, 0], userData: 'ground' });
  const balls = [-2, 0, 2].map((x, i) => ball(world, 'ball' + i, x));
  return { world, ground, balls };
}

test('a body removed while its contacts are reported has the contacts that had begun ended, and none begun', () => {
  const { world, ball: fallen } = pressurePlate();
  const book = ledger(world),
    reports = [];
  world.onContact = contact => {
    reports.push(pairOf(contact.a, contact.b));
    book.remove(fallen);
  };
  run(world, 120);
  // The plate had begun; the ground, pressed for the first time in the step of the removal, never does.
  assert.deepEqual(book.log, ['begin ball+plate', 'end ball+plate']);
  assert.deepEqual(reports, ['ball+ground']);
  assert.deepEqual(book.faults, []);
  assert.equal(book.open.size, 0);

  // Three balls resting on a floor are reported in one step, in order along x. The first report takes the middle
  // ball away: its contact ends at once, it is not reported again, and the ball after it still is.
  const { world: yardWorld, balls } = yard();
  const notes = ledger(yardWorld);
  run(yardWorld, 3);
  assert.equal(notes.count('begin'), 3);
  const told = [];
  yardWorld.onContact = contact => {
    told.push(pairOf(contact.a, contact.b));
    if (balls[1].world) notes.remove(balls[1]);
  };
  run(yardWorld, 1);
  assert.deepEqual(told, ['ball0+ground', 'ball2+ground']);
  assert.deepEqual(notes.log.slice(3), ['end ball1+ground']);
  assert.deepEqual(notes.faults, []);
  assert.deepEqual([...notes.open].sort(), ['ball0+ground', 'ball2+ground']);
});

test('a body removed as a contact begins is told the end of every contact it had begun, at once', () => {
  const { world, ball: fallen } = pressurePlate();
  const book = ledger(world);
  world.onContactBegin = (a, b) => {
    book.begin(a, b);
    book.remove(fallen);
  };
  run(world, 120);
  assert.deepEqual(book.log, ['begin ball+plate', 'end ball+plate']);
  assert.deepEqual(book.faults, []);

  // Three contacts begin in one step. At the second, the listener removes the two other movers: the one whose
  // contact had just begun is told its end, and the one not yet told never begins.
  const { world: hall, movers } = gate();
  const notes = ledger(hall);
  let begun = 0;
  hall.onContactBegin = (a, b) => {
    notes.begin(a, b);
    if (++begun !== 2) return;
    for (const mover of movers) if (mover !== a && mover !== b) notes.remove(mover);
  };
  run(hall, 3);
  assert.equal(notes.log.length, 3, notes.log.join(', '));
  assert.equal(notes.log[2], notes.log[0].replace('begin', 'end'));
  assert.deepEqual([...notes.open], [notes.log[1].replace('begin ', '')]);
  assert.deepEqual(notes.faults, []);
  assert.equal(hall.bodies.length, 2);
});

test('a body removed as a contact ends is told each of its ends once', () => {
  const { world, movers } = gate();
  const book = ledger(world);
  run(world, 2);
  assert.equal(book.count('begin'), 3);
  // All three leave in one step. At the second end, the listener removes the two other movers: the one whose end
  // was already told is not told it again, and the one not yet told is told once, by the removal.
  movers.forEach((mover, i) => mover.setPosition(20 + i * 5, 0, 0));
  let ended = 0;
  world.onContactEnd = (a, b) => {
    book.end(a, b);
    if (++ended !== 2) return;
    for (const mover of movers) if (mover !== a && mover !== b) book.remove(mover);
  };
  run(world, 3);
  assert.equal(book.count('end'), 3, book.log.join(', '));
  assert.deepEqual(book.faults, []);
  assert.equal(book.open.size, 0);
  assert.equal(world.bodies.length, 2);
});

test('a world emptied inside a callback or between steps ends every contact that had begun', () => {
  // The 3D world has no disposal of its own: taking every body out is how a game ends it.
  for (const where of ['onContact', 'onContactBegin', 'onContactEnd', 'between steps']) {
    const { world, balls } = yard();
    const zone = world.createBody({
      type: 'static',
      shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] },
      position: [2, 0.25, 0],
      isTrigger: true,
      userData: 'zone'
    });
    const book = ledger(world);
    run(world, 3);
    assert.deepEqual([...book.open].sort(), ['ball0+ground', 'ball1+ground', 'ball2+ground', 'ball2+zone'], where);
    let emptied = false;
    const empty = () => {
      if (emptied) return;
      emptied = true;
      for (const body of [...world.bodies]) book.remove(body);
    };
    if (where === 'onContact') world.onContact = contact => contact.began && empty();
    if (where === 'onContactBegin')
      world.onContactBegin = (a, b) => {
        book.begin(a, b);
        empty();
      };
    if (where === 'onContactEnd')
      world.onContactEnd = (a, b) => {
        book.end(a, b);
        empty();
      };
    if (where === 'onContactEnd') balls[0].setPosition(-2, 30, 0);
    else if (where === 'between steps') empty();
    else ball(world, 'late', 4);
    run(world, 3);
    assert.ok(emptied, where);
    assert.equal(world.bodies.length, 0, where);
    assert.deepEqual(book.faults, [], where);
    assert.equal(book.open.size, 0, where + ': ' + book.log.join(', '));
    assert.equal(book.count('begin'), book.count('end'), where);
    // Nothing is told of an empty world, and the bodies can be used again.
    const told = book.log.length;
    run(world, 3);
    assert.equal(book.log.length, told, where);
    assert.equal(zone.world, undefined);
    book.add(zone);
    book.add(balls[2]);
    run(world, 1);
    assert.deepEqual([...book.open], ['ball2+zone'], where);
    assert.deepEqual(book.faults, [], where);
  }
});

test('a body removed and added again inside a callback ends its contacts and begins them anew', () => {
  const world = createPhysicsWorld3D();
  world.createBody({ type: 'static', shape: slab, position: [0, -0.5, 0], userData: 'ground' });
  const one = ball(world, 'ball', 0),
    book = ledger(world);
  let swapped = false;
  world.onContactBegin = (a, b) => {
    book.begin(a, b);
    if (swapped) return;
    swapped = true;
    book.remove(one);
    book.add(one);
  };
  run(world, 3);
  assert.deepEqual(book.log, ['begin ball+ground', 'end ball+ground', 'begin ball+ground']);
  one.setPosition(0, 30, 0);
  run(world, 1);
  assert.deepEqual(book.log, ['begin ball+ground', 'end ball+ground', 'begin ball+ground', 'end ball+ground']);
  assert.deepEqual(book.faults, []);
});

test('a contact stays begun while a body sleeps, whoever put it to sleep, and ends when the body leaves', () => {
  // Put to sleep by the world, on the ground.
  const world = createPhysicsWorld3D();
  const ground = world.createBody({ type: 'static', shape: slab, position: [0, -0.5, 0], userData: 'ground' });
  const rested = ball(world, 'ball', 0),
    book = ledger(world);
  run(world, 120);
  assert.ok(rested.isSleeping);
  assert.deepEqual(book.log, ['begin ball+ground']);
  book.remove(ground);
  assert.deepEqual(book.log, ['begin ball+ground', 'end ball+ground']);
  assert.ok(!rested.isSleeping, 'what rested on a removed body wakes');

  // Put to sleep by the game as it enters a trigger in the air: it hangs there, in contact, until woken.
  const air = createPhysicsWorld3D();
  air.createBody({
    type: 'static',
    shape: { type: 'box', halfExtents: [1, 0.5, 1] },
    isTrigger: true,
    userData: 'zone'
  });
  const held = ball(air, 'ball', 0, 2),
    notes = ledger(air);
  air.onContactBegin = (a, b) => {
    notes.begin(a, b);
    held.isSleeping = true;
  };
  run(air, 120);
  const height = held.position[1];
  assert.deepEqual(notes.log, ['begin ball+zone']);
  run(air, 60);
  assert.equal(held.position[1], height);
  assert.deepEqual(notes.log, ['begin ball+zone']);
  held.wake();
  run(air, 60);
  assert.deepEqual(notes.log, ['begin ball+zone', 'end ball+zone']);
  assert.deepEqual(notes.faults, []);

  // Put to sleep by the game in the report of its first touch, pressing into the floor: the contact still begins,
  // once, and stays begun while the ball sleeps.
  const floor = createPhysicsWorld3D();
  floor.createBody({ type: 'static', shape: slab, position: [0, -0.5, 0], userData: 'ground' });
  const pressed = ball(floor, 'ball', 0, 0.245),
    record = ledger(floor);
  floor.onContact = contact => {
    if (contact.began) pressed.isSleeping = true;
  };
  run(floor, 120);
  assert.ok(pressed.isSleeping);
  assert.deepEqual(record.log, ['begin ball+ground']);
  record.remove(pressed);
  assert.deepEqual(record.log, ['begin ball+ground', 'end ball+ground']);
  assert.deepEqual(record.faults, []);
});

test('a pair kept from colliding by its layers or by a joint ends, and begins again when it may collide', () => {
  const { world, movers } = gate();
  const [mover] = movers,
    book = ledger(world);
  world.removeBody(movers[1]);
  world.removeBody(movers[2]);
  // Its mask is cleared as its contact begins.
  world.onContactBegin = (a, b) => {
    book.begin(a, b);
    if (book.count('begin') === 1) mover.mask = 0;
  };
  run(world, 3);
  assert.deepEqual(book.log, ['begin mover0+zone', 'end mover0+zone']);
  mover.mask = -1;
  run(world, 3);
  assert.deepEqual(book.log, ['begin mover0+zone', 'end mover0+zone', 'begin mover0+zone']);
  book.remove(mover);
  assert.equal(book.count('end'), 2);
  assert.deepEqual(book.faults, []);

  // A ball welded to the floor it lies on no longer collides with it; cut loose, it does again.
  const yardWorld = createPhysicsWorld3D();
  const ground = yardWorld.createBody({ type: 'static', shape: slab, position: [0, -0.5, 0], userData: 'ground' });
  const stuck = ball(yardWorld, 'ball', 0),
    notes = ledger(yardWorld);
  let weld;
  yardWorld.onContactBegin = (a, b) => {
    notes.begin(a, b);
    if (notes.count('begin') === 1) weld = yardWorld.createJoint({ type: 'fixed', bodyA: stuck, bodyB: ground });
  };
  run(yardWorld, 3);
  assert.deepEqual(notes.log, ['begin ball+ground', 'end ball+ground']);
  yardWorld.removeJoint(weld);
  run(yardWorld, 3);
  assert.deepEqual(notes.log, ['begin ball+ground', 'end ball+ground', 'begin ball+ground']);
  notes.remove(ground);
  assert.equal(notes.count('end'), 2);
  assert.deepEqual(notes.faults, []);
});

test('a listener that takes itself away or is replaced inside its callback does not stop the step', () => {
  // Three contacts begin in one step; the listener is gone after the first.
  const { world, movers } = gate();
  let begun = 0,
    ended = 0,
    later = 0;
  world.onContactBegin = () => {
    begun++;
    world.onContactBegin = undefined;
  };
  run(world, 2);
  assert.equal(begun, 1);
  // Three end in one step; the listener gives its place to another after the first.
  movers.forEach((mover, i) => mover.setPosition(20 + i * 5, 0, 0));
  world.onContactEnd = () => {
    ended++;
    world.onContactEnd = () => later++;
  };
  run(world, 2);
  assert.deepEqual([ended, later], [1, 2]);

  // Three pairs are reported in one step; the listener is gone after the first.
  const { world: field } = yard();
  let reported = 0;
  field.onContact = () => {
    reported++;
    field.onContact = undefined;
  };
  run(field, 2);
  assert.equal(reported, 1);
});

test('a listener that throws is not told the same beginning again, and the contacts it missed still begin and end', () => {
  const { world, movers } = gate();
  const book = ledger(world);
  let thrown = false;
  world.onContactBegin = (a, b) => {
    book.begin(a, b);
    if (thrown) return;
    thrown = true;
    throw new Error('listener failed');
  };
  assert.throws(() => world.step(1 / 60), /listener failed/);
  assert.equal(book.count('begin'), 1);
  run(world, 2);
  assert.equal(book.count('begin'), 3);
  assert.deepEqual(book.faults, []);
  for (const mover of movers) book.remove(mover);
  assert.equal(book.count('end'), 3);
  assert.deepEqual(book.faults, []);
  assert.equal(book.open.size, 0);
});

// A small generator with a seed, so that a run that fails can be run again.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('whatever listeners do at random, each pair is told to begin and to end in turn, and reports agree', () => {
  let begun = 0,
    removedInStep = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const random = seeded(seed),
      world = createPhysicsWorld3D(),
      book = ledger(world),
      bodies = [],
      joints = [];
    let stepping = false;
    const make = options => bodies.push(world.createBody(options));
    make({ shape: { type: 'plane' }, position: [0, -12, 0], userData: 'plane' });
    make({
      type: 'static',
      shape: { type: 'box', halfExtents: [5, 0.5, 5] },
      position: [0, -0.5, 0],
      userData: 'ground'
    });
    make({
      type: 'static',
      shape: { type: 'box', halfExtents: [1.5, 1, 1.5] },
      position: [0, 1, 0],
      isTrigger: true,
      userData: 'zone'
    });
    make({
      type: 'kinematic',
      shape: { type: 'sphere', radius: 0.8 },
      position: [-3, 0.6, 0],
      isTrigger: true,
      userData: 'sweeper'
    });
    bodies.at(-1).setLinearVelocity(1.5, 0, 0);
    make({
      type: 'kinematic',
      shape: { type: 'box', halfExtents: [0.8, 0.1, 0.8] },
      position: [2, 0.3, 0],
      userData: 'lift'
    });
    bodies.at(-1).setLinearVelocity(0, 0.4, 0);
    for (let i = 0; i < 8; i++)
      make({
        shape: i % 2 ? { type: 'box', halfExtents: [0.25, 0.25, 0.25] } : { type: 'sphere', radius: 0.3 },
        position: [random() * 4 - 2, 0.4 + i * 0.5, random() * 2 - 1],
        userData: 'body' + i
      });
    const pick = () => bodies[Math.floor(random() * bodies.length)];
    const act = () => {
      const body = pick(),
        roll = random();
      if (roll < 0.3) {
        if (!body.world) book.add(body);
        else {
          // Inside a step only a listener runs.
          if (stepping) removedInStep++;
          book.remove(body);
        }
      } else if (roll < 0.45) {
        if (body.type === 'dynamic') body.isSleeping = !body.isSleeping;
      } else if (roll < 0.6) body.mask = body.mask === 0 ? -1 : 0;
      else if (roll < 0.7) body.isTrigger = !body.isTrigger;
      else if (roll < 0.85) {
        if (body.type !== 'static' || body.shape.type !== 'plane')
          body.setPosition(random() * 4 - 2, random() * 2.5, random() * 2 - 1);
      } else if (joints.length > 0 && random() < 0.5) world.removeJoint(joints.pop());
      else {
        const other = pick();
        if (body !== other && body.type === 'dynamic' && body.world === world && other.world === world)
          joints.push(world.createJoint({ type: random() < 0.5 ? 'fixed' : 'distance', bodyA: body, bodyB: other }));
      }
    };
    world.onContactBegin = (a, b) => {
      book.begin(a, b);
      if (random() < 0.15) act();
    };
    world.onContactEnd = (a, b) => {
      book.end(a, b);
      if (random() < 0.15) act();
    };
    world.onContact = contact => {
      const pair = pairOf(contact.a, contact.b);
      if (book.gone.has(contact.a) || book.gone.has(contact.b)) book.faults.push('reported after removal: ' + pair);
      if (contact.began === book.open.has(pair)) book.faults.push('report and events disagree on began: ' + pair);
      if (random() < 0.05) act();
    };
    for (let step = 0; step < 240; step++) {
      stepping = true;
      world.step(1 / 60);
      stepping = false;
      if (random() < 0.25) act();
      // A contact in progress is between two bodies of the world.
      for (const pair of book.open)
        for (const name of pair.split('+'))
          if (!bodies.find(body => named(body) === name).world) book.faults.push('begun without a body: ' + pair);
    }
    for (const body of [...world.bodies]) book.remove(body);
    assert.deepEqual(book.faults.slice(0, 5), [], 'seed ' + seed);
    assert.equal(book.open.size, 0, 'seed ' + seed);
    assert.equal(book.count('begin'), book.count('end'), 'seed ' + seed);
    begun += book.count('begin');
  }
  // The runs met many contacts, and listeners took many bodies away while a step told its events.
  assert.ok(begun >= 200, begun + ' beginnings');
  assert.ok(removedInStep >= 20, removedInStep + ' bodies removed by a listener');
});
