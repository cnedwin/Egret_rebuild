// SPDX-License-Identifier: Apache-2.0
// Paths and crowds that come out alike to the last bit, however fast the mesh gets on and wherever its work is done.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MessageChannel, Worker } from 'node:worker_threads';
import * as World3D from '@egret/engine/world3d';
import { AT_ONCE, playCrowd, playPaths, seeded, uneven } from './navigation-replay-run.mjs';

const { createHeightField3D, createTiledNavMesh3D, serveNavigation3D } = World3D;
const SMALL = { tileSize: 16, cellSize: 0.5, agentRadius: 0.5 };
const make = (options = {}) =>
  createTiledNavMesh3D({
    ...SMALL,
    replayable: true,
    onError: error => {
      throw error;
    },
    ...options
  });
const finish = (mesh, focus) => {
  mesh.update(focus, Infinity);
  assert.equal(mesh.settled, true);
};
const square = (half, x = 0, z = 0) => ({
  positions: [x - half, 0, z - half, x - half, 0, z + half, x + half, 0, z + half, x + half, 0, z - half],
  indices: [0, 1, 2, 0, 2, 3]
});

/**
 * A port that holds messages back for a while, as a busy worker does. Like any port it keeps them in order; answers to
 * paths, which stand for themselves, may be let past the others.
 */
function late(port, seed, overtake) {
  const random = seeded(seed),
    listeners = new Map(),
    line = () => {
      let last = Promise.resolve();
      return send => {
        const ms = random() < 0.25 ? random() * 6 : 0;
        last = last.then(async () => {
          if (ms > 0) await new Promise(resolve => setTimeout(resolve, ms));
          send();
        });
      };
    },
    out = line(),
    back = line();
  return {
    postMessage: message => out(() => port.postMessage(message)),
    addEventListener(type, listener) {
      const wrapped = ({ data }) => (overtake && data.t === 'path' ? line() : back)(() => listener({ data }));
      listeners.set(listener, wrapped);
      port.addEventListener(type, wrapped);
    },
    removeEventListener: (type, listener) => port.removeEventListener(type, listeners.get(listener)),
    start: () => port.start()
  };
}
async function across(serve, seed, overtake, play) {
  const { port1, port2 } = new MessageChannel(),
    end = serve(port1),
    mesh = make({ loadRadius: 40, port: late(port2, seed, overtake) });
  try {
    const log = await play(mesh);
    assert.equal(mesh.stats.mode, 'worker');
    return log;
  } finally {
    mesh.dispose();
    port2.close();
    await end?.();
  }
}
const inWorker = port => {
  const worker = new Worker(
    `import { workerData } from 'node:worker_threads';
     import { serveNavigation3D } from '${import.meta.resolve('@egret/engine/world3d')}';
     serveNavigation3D(workerData);`,
    { eval: true, workerData: port, transferList: [port], execArgv: ['--input-type=module'] }
  );
  return () => worker.terminate();
};
const same = (log, first, name) => {
  assert.equal(log.length, first.length, name);
  // One line at a time: a whole record is too long to read when it differs.
  for (let i = 0; i < log.length; i++) if (log[i] !== first[i]) assert.equal(log[i], first[i], `${name}, line ${i}`);
};

test('paths are the same to the last bit at any speed, in a worker and with late answers', async () => {
  const local = pace => playPaths(World3D, make({ loadRadius: 40 }), pace),
    first = await local(AT_ONCE),
    paths = first.map(line => JSON.parse(line));
  // The script has something of everything: jumps, ways that lead out of the loaded ground, and ways around.
  assert.equal(paths.length, 180);
  assert.ok(paths.filter(([, , , used]) => used?.length > 0).length > 40);
  assert.ok(paths.filter(([, , found]) => found[1] === true).length > 0);
  assert.ok(paths.every(([, , , used]) => !used?.some(([, link]) => link === 'lost')));
  for (const seed of [1, 2]) same(await local(uneven(seed)), first, 'uneven ' + seed);
  same(await local(uneven(3, () => 0.01)), first, 'one step a frame');
  same(
    await playPaths(World3D, make({ loadRadius: 40 }), uneven(4), { quiet: true }),
    first,
    'waiting for each answer'
  );
  for (const seed of [5, 6])
    same(
      await across(serveNavigation3D, seed, true, mesh => playPaths(World3D, mesh, uneven(seed))),
      first,
      'late answers ' + seed
    );
  same(await across(inWorker, 7, false, mesh => playPaths(World3D, mesh, uneven(7))), first, 'worker');
});

test('a crowd in fixed steps walks the same way at any speed once each step waits for the mesh', async () => {
  const local = pace => playCrowd(World3D, make({ loadRadius: 40 }), pace),
    first = await local(AT_ONCE),
    [start, end] = [first[0], first.at(-1)].map(line => JSON.parse(line)[1]);
  assert.ok(start.filter(([p], i) => Math.hypot(p[0] - end[i][0][0], p[2] - end[i][0][2]) > 5).length > 12);
  for (const seed of [1, 2]) same(await local(uneven(seed)), first, 'uneven ' + seed);
  same(await local(uneven(3, () => 0.02)), first, 'one step a frame');
  same(await across(serveNavigation3D, 4, false, mesh => playCrowd(World3D, mesh, uneven(4))), first, 'late answers');
  same(await across(inWorker, 5, false, mesh => playCrowd(World3D, mesh, uneven(5))), first, 'worker');
});

test('a replayable path holds to the moment it was asked for, and `pendingPaths` counts those on their way', async () => {
  const mesh = make(),
    from = [-10.2, 0, 0.2],
    to = [10.2, 0, 0.2];
  mesh.addGeometry(square(24));
  finish(mesh);
  const before = mesh.requestPath(from, to),
    wall = mesh.addObstacle({ shape: 'box', position: [0, 1, 0], size: [1, 3, 80] }),
    shut = mesh.requestPath(from, to),
    jump = mesh.addLink({ from: [-2, 0, 0], to: [2, 0, 0], type: 'jump' }),
    over = mesh.requestPath(from, to);
  jump.remove();
  const after = mesh.requestPath(from, to);
  wall.remove();
  assert.equal(mesh.pendingPaths, 4);
  assert.equal(mesh.settled, false);
  finish(mesh);
  assert.equal(mesh.pendingPaths, 0);
  assert.deepEqual((await before).points, [from, to]);
  assert.equal((await shut).complete, false);
  const used = await over;
  assert.equal(used.complete, true);
  assert.equal(used.links[0].link, jump); // gone by now, and still what the path was found with
  assert.equal((await after).complete, false);
  assert.deepEqual(mesh.findPath(from, to).points, [from, to]);
  mesh.dispose();
});

test('what is loaded follows from the place alone, so a saved game goes on as the first one did', async () => {
  const random = seeded(9),
    lived = make({ loadRadius: 24 }),
    fresh = make({ loadRadius: 24 }),
    boxes = Array.from({ length: 40 }, () => ({
      shape: 'box',
      position: [random() * 120 - 60, 1, random() * 120 - 60],
      size: [random() * 6 + 1, 3, random() * 6 + 1],
      yaw: random() * 3
    }));
  lived.addGeometry(square(80));
  const moved = boxes.map(box => lived.addObstacle({ ...box, position: [0, 1, 0] }));
  // Out, across a border and back again, before the place both games are compared at.
  for (const x of [0, 15, 17, 40, 15, 33, 31]) {
    lived.update([x, 0, 5], 0);
    if (x !== 40) finish(lived);
  }
  moved.forEach((handle, i) => handle.move(...boxes[i].position, boxes[i].yaw));
  finish(lived, [20, 0, 2]);
  for (const box of boxes) fresh.addObstacle(box);
  fresh.addGeometry(square(80));
  finish(fresh, [30, 0, 14]);
  assert.equal(lived.stats.tiles, fresh.stats.tiles);
  let ways = 0;
  for (let i = 0; i < 60; i++) {
    const a = [random() * 70 - 15, 0, random() * 70 - 27],
      b = [random() * 110 - 35, 0, random() * 110 - 47],
      asked = [lived, fresh].map(mesh => mesh.requestPath(a, b, { snapDistance: 6 }));
    finish(lived);
    finish(fresh);
    const [one, two] = await Promise.all(asked);
    assert.deepEqual(one, two);
    // At once from the tiles in place it is the same path.
    assert.deepEqual(lived.findPath(a, b, { snapDistance: 6 }), one);
    if (one?.points.length > 2) ways++;
  }
  assert.ok(ways > 10);
});

test('the order tiles arrive in decides nothing: neither which of two equal jumps, nor the height one starts at', () => {
  const field = createHeightField3D({ columns: 65, rows: 65, width: 64, depth: 64, sample: x => x * 0.4 });
  const found = [-40, 60].map(place => {
    // Replayable or not.
    const mesh = make({ replayable: false });
    mesh.addGeometry(square(32));
    mesh.addObstacle({ shape: 'box', position: [8, 1, 0], size: [1, 3, 80] });
    const jumps = [1.25, 5.25].map(z => mesh.addLink({ from: [6.25, 0, z], to: [10.25, 0, z], type: 'jump' }));
    finish(mesh, [8, 0, place]);
    const path = mesh.findPath([2.25, 0, 3.25], [14.25, 0, 3.25]);
    return [jumps.indexOf(path.links[0].link), path.points];
  });
  assert.equal(found[0][0], 0);
  assert.deepEqual(found[1], found[0]);
  const heights = [-40, 60].map(place => {
    const mesh = make({ replayable: false });
    mesh.addHeightField(field);
    mesh.addLink({ from: [15.9, 6.36, 3], to: [4.25, 1.7, 3], type: 'teleport', cost: 0, snapDistance: 0.08 });
    finish(mesh, [place, 0, 3]);
    const path = mesh.findPath([15.25, 6.1, 4.25], [4.25, 1.7, 4.25]);
    return path.points[path.links[0].at];
  });
  assert.ok(Math.abs(heights[0][1] - 6.36) < 0.01);
  assert.deepEqual(heights[1], heights[0]);
});

test('all ground within the radius is held wherever in its tile the place is', () => {
  const mesh = make({ loadRadius: 20 });
  mesh.addGeometry(square(80));
  for (const place of [
    [0.1, 0.1],
    [15.9, 15.9],
    [0.1, 15.9],
    [8, 0.1]
  ]) {
    finish(mesh, [place[0], 0, place[1]]);
    for (let turn = 0; turn < 64; turn++) {
      const angle = (turn / 32) * Math.PI;
      assert.equal(
        mesh.isWalkable([place[0] + Math.cos(angle) * 19.9, 0, place[1] + Math.sin(angle) * 19.9]),
        true,
        `${place} toward ${turn}`
      );
    }
  }
});

test('an agent looks for a new way for the same reasons at any speed', async () => {
  // Its goal lies past the loaded ground, so it looks again whenever something changed. Between two of its steps the
  // place it is held around leaves and comes back, or ground appears beside it and goes again.
  const run = async (mesh, patient) => {
    const crowd = World3D.createTiledNavCrowd3D(mesh),
      log = [],
      ready = async () => {
        while (!mesh.settled || mesh.pendingPaths > 0) {
          mesh.update();
          await new Promise(setImmediate);
        }
      };
    let asks = 0,
      last;
    mesh.addGeometry(square(80, 0, 75));
    mesh.update([0, 0, 0], 0);
    await ready();
    const agent = crowd.addAgent({ position: [0, 0, 0.3], speed: 2 });
    agent.setTarget([70, 0, 9]);
    let aside;
    const events = [
      [() => mesh.update([200, 0, 200], 0), () => mesh.update([0, 0, 0], 0)],
      [() => (aside = mesh.addGeometry(square(1, 8, -20))), () => aside.remove()]
    ];
    for (let step = 0; step < 240; step++) {
      crowd.update(1 / 20);
      if (step % 4 === 0)
        for (const event of events[step < 120 ? 0 : 1]) {
          event();
          if (patient) await ready();
        }
      await ready();
      if (agent.path !== last) asks++;
      last = agent.path;
      log.push(JSON.stringify([asks, agent.position, agent.velocity, agent.stalled, agent.stale]));
    }
    mesh.dispose();
    return log;
  };
  const first = await run(make({ loadRadius: 24 }), true),
    asked = step => JSON.parse(first[step])[0];
  // It did look again, for both reasons.
  assert.ok(asked(119) > 5);
  assert.ok(asked(239) > asked(119) + 2);
  same(await run(make({ loadRadius: 24 }), false), first, 'on this thread');
  const { port1, port2 } = new MessageChannel();
  serveNavigation3D(port1);
  try {
    same(await run(make({ loadRadius: 24, port: port2 }), false), first, 'across a port');
  } finally {
    port1.close();
    port2.close();
  }
});

test('ground given before a silent worker is given up on is the ground as it was given', async () => {
  const { port1, port2 } = new MessageChannel(),
    mesh = make({ port: port2, portTimeoutMs: 1, onError: undefined }),
    field = createHeightField3D({ columns: 9, rows: 9, width: 32, depth: 32, sample: () => 1 });
  try {
    mesh.addHeightField(field);
    field.heights.fill(9);
    while (mesh.stats.mode === 'worker') {
      mesh.update();
      await new Promise(resolve => setTimeout(resolve, 2));
    }
    finish(mesh);
    assert.equal(mesh.findNearest([0, 1, 0])?.[1], 1);
  } finally {
    mesh.dispose();
    port1.close();
    port2.close();
  }
});
