// SPDX-License-Identifier: Apache-2.0
// Tiled navigation meshes: local rebuilds against fresh ones, paths across tiles and
// connections, tiles that follow a player, the worker, the frame budget and the crowd.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MessageChannel, Worker } from 'node:worker_threads';
import {
  Geometry3D,
  Mesh3D,
  NavLink3D,
  Object3D,
  TiledNavMesh3D,
  World3DError,
  createBoxGeometry3D,
  createHeightField3D,
  createSphereGeometry3D,
  createTiledNavCrowd3D,
  createTiledNavMesh3D,
  serveNavigation3D
} from '@egret/engine/world3d';
import { middle } from '../../examples/open-world/navigation-world.mjs';

const code = value => error => error instanceof World3DError && error.code === value;
const close = (actual, expected, epsilon = 1e-3) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const raise = error => {
  throw error;
};
const make = (options = {}) => createTiledNavMesh3D({ onError: raise, ...options });
/** Build everything that is waiting, as behind a loading screen. */
function finish(mesh, focus) {
  do mesh.update(focus, 1e9);
  while (!mesh.settled);
}
/** A flat square of ground around the origin at a height. */
const square = (half, y = 0, x = 0, z = 0) => ({
  positions: [x - half, y, z - half, x - half, y, z + half, x + half, y, z + half, x + half, y, z - half],
  indices: [0, 1, 2, 0, 2, 3]
});
const flat = path =>
  path.points.reduce(
    (sum, p, i) => (i ? sum + Math.hypot(p[0] - path.points[i - 1][0], p[2] - path.points[i - 1][2]) : 0),
    0
  );
/** Distance from a ground position to an upright box, 0 inside it. */
function toBox(x, z, box) {
  const cos = Math.cos(box.yaw),
    sin = Math.sin(box.yaw),
    dx = x - box.position[0],
    dz = z - box.position[2];
  return Math.hypot(
    Math.max(Math.abs(dx * cos - dz * sin) - box.size[0] / 2, 0),
    Math.max(Math.abs(dx * sin + dz * cos) - box.size[2] / 2, 0)
  );
}
function* along(path, step = 0.05) {
  for (let i = 0; i + 1 < path.points.length; i++) {
    const [a, b] = [path.points[i], path.points[i + 1]],
      n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / step) || 1;
    for (let k = 0; k <= n; k++) yield [a[0] + ((b[0] - a[0]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n];
  }
}

const hills = createHeightField3D({
  columns: 65,
  rows: 65,
  width: 64,
  depth: 64,
  sample: (x, z) => 3 * Math.sin(x / 9) * Math.cos(z / 7)
});
const cube = createBoxGeometry3D({ width: 2, height: 2, depth: 2 });
/** Things of every kind at random places on the hills. */
function thing(random) {
  const x = random() * 60 - 30,
    z = random() * 60 - 30,
    y = hills.heightAt(x, z),
    yaw = random() * 6,
    kind = random();
  const placed = (sx, sy, sz, height) => {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    return { matrix: [c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, height, z, 1] };
  };
  if (kind < 0.4)
    return {
      shape: 'box',
      position: [x, y + 1, z],
      size: [random() * 8 + 0.3, 3 + random() * 2, random() * 8 + 0.3],
      yaw,
      walkable: random() < 0.3
    };
  if (kind < 0.7)
    return {
      shape: 'cylinder',
      position: [x, y + random(), z],
      radius: random() * 3 + 0.2,
      height: random() * 4 + 0.2
    };
  // A block standing on the ground, or a slab overhead that may leave room to pass under it.
  if (kind < 0.9) return placed(random() * 3 + 0.2, random() + 0.1, random() * 3 + 0.2, y);
  return placed(4 + random() * 3, 0.1, 4 + random() * 3, y + 4 + random() * 3);
}
const put = (mesh, what) => (what.shape ? mesh.addObstacle(what) : mesh.addGeometry(cube, what));

test('tiles rebuilt around changes match a mesh built at once, whatever the order and the tile size', () => {
  const random = seeded(11);
  let walkable = 0;
  for (let round = 0; round < 3; round++) {
    const live = make(),
      things = new Map();
    live.addHeightField(hills);
    finish(live);
    for (let i = 0; i < 40; i++) {
      const what = thing(random);
      things.set(i, { what, handle: put(live, what) });
      if (random() < 0.3) finish(live);
      if (random() < 0.35) {
        const keys = [...things.keys()],
          key = keys[Math.floor(random() * keys.length)],
          entry = things.get(key);
        if (entry.what.shape && random() < 0.5) {
          const x = random() * 60 - 30,
            z = random() * 60 - 30,
            position = [x, hills.heightAt(x, z) + 1, z],
            yaw = random() * 3;
          entry.handle.move(...position, yaw);
          entry.what = { ...entry.what, position, yaw };
        } else {
          entry.handle.remove();
          things.delete(key);
        }
      }
    }
    finish(live);
    const order = [...things.values()].reverse(),
      others = [32, 16, 64].map(tileSize => {
        const mesh = make({ tileSize });
        for (const { what } of order.slice(0, 5)) put(mesh, what);
        mesh.addHeightField(hills);
        for (const { what } of order.slice(5)) put(mesh, what);
        finish(mesh);
        return mesh;
      });
    for (let gx = -128; gx < 128; gx += 1)
      for (let gz = -128; gz < 128; gz += 1) {
        const x = (gx + 0.5) * 0.25,
          z = (gz + 0.5) * 0.25;
        for (let y = -4; y < 11; y++) {
          const open = live.isWalkable([x, y, z]);
          if (open) walkable++;
          for (const mesh of others) {
            if (mesh.isWalkable([x, y, z]) !== open) assert.fail(`round ${round}: ${x}, ${y}, ${z} differs`);
            if (!open) continue;
            // The same steps to the cells beside it, across tile borders too.
            for (const [dx, dz] of [
              [0.25, 0],
              [0, 0.25]
            ])
              if (live.raycast([x, y, z], x + dx, z + dz) >= 1 !== mesh.raycast([x, y, z], x + dx, z + dz) >= 1)
                assert.fail(`round ${round}: the step from ${x}, ${y}, ${z} differs`);
          }
        }
      }
    for (let i = 0; i < 40; i++) {
      const place = () => {
        for (;;) {
          const x = random() * 62 - 31,
            z = random() * 62 - 31,
            found = live.findNearest([x, hills.heightAt(x, z), z], 0.3);
          if (found) return found;
        }
      };
      const [a, b] = [place(), place()],
        paths = [live, ...others].map(mesh => mesh.findPath(a, b));
      assert.deepEqual(paths[1].points, paths[0].points);
      for (const path of paths) assert.equal(path.complete, paths[0].complete);
      assert.equal(live.isPathClear(paths[0]), true);
    }
  }
  assert.ok(walkable > 100000);
});

test('paths are no longer than the way over single cells, and reach whatever can be reached', () => {
  const random = seeded(5),
    mesh = make({ tileSize: 16 }),
    boxes = [];
  mesh.addGeometry(square(20));
  for (let i = 0; i < 28; i++) {
    const box = {
      shape: 'box',
      position: [random() * 40 - 20, 1, random() * 40 - 20],
      size: [random() * 9 + 0.5, 2, random() * 2 + 0.5],
      yaw: random() * 3
    };
    boxes.push(box);
    mesh.addObstacle(box);
  }
  finish(mesh);
  const cells = 160,
    open = new Uint8Array(cells * cells),
    at = i => (i + 0.5) * 0.25 - 20;
  for (let z = 0; z < cells; z++)
    for (let x = 0; x < cells; x++) open[z * cells + x] = mesh.isWalkable([at(x), 0, at(z)]);
  let reached = 0;
  for (let n = 0; n < 24; n++) {
    const pick = () => {
      for (;;) {
        const i = Math.floor(random() * open.length);
        if (open[i]) return i;
      }
    };
    const start = pick(),
      goal = pick(),
      cost = new Float64Array(open.length).fill(Infinity),
      buckets = [[start]];
    cost[start] = 0;
    // Cheapest way over the eight cells around each, never across a closed corner, in buckets a tenth of a cell wide.
    for (let b = 0; b < buckets.length; b++)
      for (const i of buckets[b] ?? [])
        for (let dz = -1; dz < 2; dz++)
          for (let dx = -1; dx < 2; dx++) {
            const x = (i % cells) + dx,
              z = Math.floor(i / cells) + dz,
              j = z * cells + x;
            if (x < 0 || z < 0 || x >= cells || z >= cells || !open[j] || !open[i + dx] || !open[i + dz * cells])
              continue;
            const next = cost[i] + Math.hypot(dx, dz);
            if (next >= cost[j] - 1e-9) continue;
            cost[j] = next;
            (buckets[Math.floor(next * 10)] ??= []).push(j);
          }
    const spot = i => [at(i % cells), 0, at(Math.floor(i / cells))],
      path = mesh.findPath(spot(start), spot(goal));
    assert.equal(path.complete, cost[goal] < Infinity);
    for (const [x, z] of along(path)) for (const box of boxes) assert.ok(toBox(x, z, box) > 0.35, `${x}, ${z}`);
    if (!path.complete) continue;
    reached++;
    assert.ok(flat(path) <= cost[goal] * 0.25 * 1.03 + 1e-6, `${flat(path)} against ${cost[goal] * 0.25}`);
  }
  assert.ok(reached > 12);
});

test('an obstacle rebuilds only the tiles it touches, and paths go around it at once', async () => {
  const mesh = make();
  mesh.addGeometry(square(64));
  finish(mesh);
  assert.equal(mesh.stats.tiles, 36); // sixteen with ground, and the ring its border reaches into
  const straight = mesh.findPath([-20, 0, 8], [20, 0, 8]);
  assert.deepEqual([straight.points.length, straight.complete], [2, true]);
  const before = mesh.revision;
  // In the middle of one tile, then across the border of two.
  const box = { shape: 'box', position: [16, 1, 8], size: [2, 2, 12], yaw: 0 },
    wall = mesh.addObstacle(box);
  const asked = mesh.requestPath([-20, 0, 8], [20, 0, 8]),
    applied = mesh.whenChangesApplied();
  finish(mesh);
  await applied;
  assert.equal(mesh.revision - before, 1);
  assert.equal(mesh.isPathClear(straight), false);
  const around = await asked;
  assert.equal(around.complete, true);
  assert.ok(around.length > straight.length + 1);
  for (const [x, z] of along(around)) assert.ok(toBox(x, z, box) >= 0.4 - 1e-6);
  assert.ok(mesh.raycast([-20, 0, 8], 20, 8) < 0.9);
  wall.move(0, 1, 8);
  finish(mesh);
  assert.equal(mesh.revision - before, 3); // the two it reached, of which one is also the tile it left
  assert.equal(mesh.isWalkable([16, 0, 8]), true);
  wall.remove();
  wall.remove();
  finish(mesh);
  assert.equal(mesh.revision - before, 5);
  assert.equal(mesh.isPathClear(straight), true);
  assert.throws(() => wall.move(0, 0, 0), code('WORLD3D_INPUT_INVALID'));
});

test('steps, slopes, headroom and closed shapes decide where a body can stand', () => {
  const mesh = make({ agentRadius: 0.25 });
  mesh.addGeometry(square(16));
  const block = (x, y, z, sx, sy, sz) =>
    mesh.addGeometry(cube, { matrix: [sx / 2, 0, 0, 0, 0, sy / 2, 0, 0, 0, 0, sz / 2, 0, x, y, z, 1] });
  block(-8, 0.15, -8, 4, 0.3, 4); // a low step
  block(0, 0.5, -8, 4, 1, 4); // a block too high to step on
  block(8, 1.6, -8, 4, 0.2, 4); // a table too low to stand under
  block(-8, 2.4, 8, 4, 0.2, 4); // a roof with room under it
  // A ramp of 30 degrees, and one of 50 degrees, whose rise from cell to cell is still no more than a step.
  const ramp = (x, degrees) => {
    const rise = 4 * Math.tan((degrees * Math.PI) / 180);
    mesh.addGeometry({ positions: [x, 0, 6, x, rise, 10, x + 3, rise, 10, x + 3, 0, 6], indices: [0, 1, 2, 0, 2, 3] });
  };
  ramp(0, 30);
  ramp(8, 50);
  finish(mesh);
  assert.equal(mesh.isWalkable([-8, 0.3, -8], 0.05), true);
  assert.equal(mesh.raycast([-12, 0, -8], -8, -8), 1);
  close(mesh.moveAlong([-12, 0, -8], -8, -8)[1], 0.3, 0.01);
  assert.equal(mesh.isWalkable([0, 1, -8], 0.05), true);
  assert.ok(mesh.raycast([-4, 0, -8], 0, -8) < 1);
  assert.equal(mesh.isWalkable([0, 0, -8], 0.4), false); // inside the block
  assert.equal(mesh.isWalkable([8, 0, -8], 0.4), false);
  assert.equal(mesh.isWalkable([-8, 0, 8], 0.4), true);
  assert.equal(mesh.isWalkable([1.5, Math.tan(Math.PI / 6) * 2, 8], 0.1), true);
  close(mesh.findNearest([1.5, 1.1, 8])[1], Math.tan(Math.PI / 6) * 2, 0.05);
  assert.equal(mesh.isWalkable([9.5, Math.tan((50 * Math.PI) / 180) * 2, 8], 0.5), false);
  // Cells the edge of a high top runs through count as a drop: a body stays its whole radius from the real edge.
  block(0.1, 0.5, 0, 4, 1, 4);
  finish(mesh);
  assert.equal(mesh.isWalkable([1.7, 1, 0], 0.1), true);
  assert.equal(mesh.isWalkable([1.9, 1, 0], 0.1), false);
  // Trees are only in the way: nothing on top of one can be stood on.
  mesh.addGeometry(cube, { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 12, 0, 2, 1], walkable: false });
  finish(mesh);
  assert.equal(mesh.isWalkable([12, 1, 2], 0.1), false);
});

test('meshes are added from a scene where they stand, and water is left out of a height field', () => {
  const root = new Object3D(),
    arm = new Object3D(),
    slab = new Mesh3D(createBoxGeometry3D({ width: 6, height: 1, depth: 6 }));
  root.addChild(arm);
  arm.addChild(slab);
  arm.position.set([40, 0, -40]);
  arm.markTransformDirty();
  slab.position.set([1, 2, 0]);
  slab.markTransformDirty();
  const mesh = make();
  const handles = mesh.addObject(root);
  assert.equal(handles.length, 1);
  mesh.addHeightField(createHeightField3D({ columns: 33, rows: 33, width: 32, depth: 32, sample: x => x / 8 }), {
    position: [0, 10, 0],
    minHeight: 10
  });
  finish(mesh);
  assert.equal(mesh.isWalkable([41, 2.5, -40], 0.01), true);
  assert.equal(mesh.isWalkable([8, 11, 0], 0.05), true);
  assert.equal(mesh.isWalkable([-8, 9, 0], 0.5), false);
  handles[0].remove();
  finish(mesh);
  assert.equal(mesh.isWalkable([41, 2.5, -40]), false);
});

test('paths take jumps, ladders and teleports the body can use, and say where', () => {
  const mesh = make();
  mesh.addGeometry(square(8, 0, -10, 0));
  mesh.addGeometry(square(8, 0, 10, 0)); // a gap of four between them
  mesh.addGeometry(square(6, 5, 40, 40));
  finish(mesh);
  const ask = (a, b, options) => mesh.findPath(a, b, options);
  const stopped = ask([-10, 0, 0], [10, 0, 0]);
  assert.deepEqual([stopped.complete, stopped.beyond, stopped.links.length], [false, false, 0]);
  close(stopped.points.at(-1)[0], -2.5, 0.3);
  const jump = mesh.addLink({ from: [-2.5, 0, 0], to: [2.5, 0, 0], type: 'jump', userData: 'gap' });
  assert.ok(jump instanceof NavLink3D);
  assert.deepEqual([jump.attached, jump.cost, jump.ability], [true, 5, 'jump']);
  const over = ask([-10, 0, 0], [10, 0, 0]);
  assert.equal(over.complete, true);
  assert.equal(over.links.length, 1);
  const { at, link, reversed } = over.links[0];
  assert.deepEqual([link, reversed], [jump, false]);
  close(over.points[at][0], -2.5, 0.3);
  close(over.points[at + 1][0], 2.5, 0.3);
  close(over.length, 15, 0.6);
  close(over.cost, 20, 0.6);
  assert.equal(mesh.isPathClear(over), true);
  // One way only; for those who can jump only; and only while it is open.
  assert.equal(ask([10, 0, 0], [-10, 0, 0]).complete, false);
  assert.equal(ask([-10, 0, 0], [10, 0, 0], { abilities: [] }).complete, false);
  assert.equal(ask([-10, 0, 0], [10, 0, 0], { abilities: ['jump'] }).complete, true);
  jump.enabled = false;
  assert.equal(ask([-10, 0, 0], [10, 0, 0]).complete, false);
  assert.equal(mesh.isPathClear(over), false);
  jump.enabled = true;
  // A ladder both ways to the upper floor, and a dear and a cheap way across.
  const ladder = mesh.addLink({ from: [15, 0, 5], to: [35, 5, 38], type: 'ladder', bidirectional: true });
  const down = ask([42, 5, 42], [-10, 0, 0]);
  assert.equal(down.complete, false);
  const back = ask([42, 5, 42], [10, 0, 0]);
  assert.deepEqual([back.complete, back.links[0].link, back.links[0].reversed], [true, ladder, true]);
  jump.cost = 100;
  const portal = mesh.addLink({ from: [-16, 0, 6], to: [14, 0, -6], type: 'teleport', cost: 0 });
  const quick = ask([-10, 0, 0], [40, 5, 40]);
  assert.deepEqual(
    quick.links.map(use => use.link),
    [portal, ladder]
  );
  // An obstacle on the landing closes the way, and taking it away opens it again.
  const rock = mesh.addObstacle({ shape: 'cylinder', position: [14, 1, -6], radius: 2.5, height: 2 });
  finish(mesh);
  assert.equal(portal.attached, false);
  assert.deepEqual(
    ask([-10, 0, 0], [40, 5, 40]).links.map(use => use.link),
    [jump, ladder]
  );
  rock.remove();
  finish(mesh);
  assert.equal(portal.attached, true);
  portal.remove();
  portal.remove();
  assert.equal([...mesh.links].length, 2);
  assert.throws(() => mesh.addLink({ from: [0, 0, 0], to: [1, 0, 0] }), code('WORLD3D_INPUT_INVALID'));
  assert.throws(
    () => mesh.addLink({ from: [0, 0, 0], to: [1, 0, 0], type: 'jump', cost: -1 }),
    code('WORLD3D_INPUT_INVALID')
  );
});

test('the cheapest way is found when several cheap connections lead on from one another', () => {
  const mesh = make({ tileSize: 16 });
  mesh.addGeometry(square(60));
  finish(mesh);
  // Away from the goal first, then by three portals to its side: 6 to walk against 100.
  const at = [
    [-52, 0, 50],
    [50, 0, -50],
    [52, 0, -50],
    [-50, 0, -50],
    [-52, 0, -50],
    [48, 0, 50]
  ];
  for (let i = 0; i < 6; i += 2) mesh.addLink({ from: at[i], to: at[i + 1], type: 'teleport', cost: 0.5 });
  const path = mesh.findPath([-50, 0, 50], [50, 0, 50]);
  assert.equal(path.links.length, 3);
  close(path.cost, 2 + 2 + 2 + 2 + 1.5, 0.05);
});

test('tiles follow the player, and a path to ground that is not loaded leads toward it', () => {
  const field = createHeightField3D({
      columns: 513,
      rows: 513,
      width: 2048,
      depth: 2048,
      sample: x => Math.sin(x / 50) * 4
    }),
    mesh = make({ loadRadius: 80 });
  mesh.addHeightField(field);
  finish(mesh, [-900, 0, 0]);
  const start = mesh.stats.tiles;
  assert.ok(start >= 25 && start <= 45, String(start));
  assert.equal(mesh.isWalkable([-900, field.heightAt(-900, 0), 0]), true);
  assert.equal(mesh.isWalkable([0, field.heightAt(0, 0), 0]), false);
  const far = mesh.findPath([-900, field.heightAt(-900, 0), 0], [900, field.heightAt(900, 0), 0]);
  assert.deepEqual([far.complete, far.beyond], [false, true]);
  assert.ok(far.points.at(-1)[0] > -830 && Math.abs(far.points.at(-1)[2]) < 5, String(far.points.at(-1)));
  let most = 0;
  for (let x = -900; x <= 900; x += 8) {
    finish(mesh, [x, 0, 0]);
    most = Math.max(most, mesh.stats.tiles);
    assert.equal(mesh.isWalkable([x + 60, field.heightAt(x + 60, 0), 0]), true);
  }
  // A tile's width is kept behind, so a few more than at the start, and never more than that.
  assert.ok(most <= 70, String(most));
  assert.equal(mesh.isWalkable([-900, field.heightAt(-900, 0), 0]), false);
  // Two players far apart each have their own ground.
  finish(mesh, [
    [-900, 0, 0],
    [900, 0, 0]
  ]);
  assert.equal(mesh.isWalkable([-900, field.heightAt(-900, 0), 0]), true);
  assert.equal(mesh.isWalkable([900, field.heightAt(900, 0), 0]), true);
  // More ground than may be held: the nearest is kept and the rest is counted.
  const small = make({ maxTiles: 20 });
  small.addHeightField(field);
  finish(small, [100, 0, 100]);
  assert.equal(small.stats.tiles, 20);
  assert.ok(small.stats.skippedTiles > 0);
  assert.equal(small.isWalkable([100, field.heightAt(100, 100), 100]), true);
  // Without a place to be near, the middle of the world is kept.
  const lost = make({ maxTiles: 20 });
  lost.addHeightField(field);
  finish(lost);
  for (const [x, z] of [
    [40, 0],
    [-40, 0],
    [0, 40],
    [0, -40]
  ])
    assert.equal(lost.isWalkable([x, field.heightAt(x, z), z]), true);
});

/** A mesh whose work is done at the other end of a message channel, and a way to wait for it. */
function remote(serve, options = {}) {
  const channel = new MessageChannel(),
    end = serve(channel.port1);
  const mesh = make({ ...options, port: channel.port2 });
  const until = async done => {
    for (let i = 0; i < 4000; i++) {
      mesh.update();
      if (done()) return;
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    assert.fail('the worker took too long');
  };
  return {
    mesh,
    until,
    end: async () => {
      mesh.dispose();
      channel.port2.close();
      await end?.();
    }
  };
}
const inWorker = port => {
  const worker = new Worker(
    `import { workerData } from 'node:worker_threads';
     import { serveNavigation3D } from '@egret/engine/world3d';
     serveNavigation3D(workerData);`.replace('@egret/engine/world3d', import.meta.resolve('@egret/engine/world3d')),
    { eval: true, workerData: port, transferList: [port], execArgv: ['--input-type=module'] }
  );
  return () => worker.terminate();
};

test('a worker gives the same tiles and paths as slices on the page', { timeout: 60000 }, async () => {
  const random = seeded(3),
    things = Array.from({ length: 30 }, () => thing(random)),
    local = make();
  const { mesh, until, end } = remote(inWorker);
  try {
    for (const target of [local, mesh]) {
      target.addHeightField(hills);
      for (const what of things) put(target, what);
      target.addLink({ from: [-20, 0, -20], to: [20, 0, 20], type: 'teleport', cost: 1, snapDistance: 8 });
    }
    // Slices as small as they come, against a thread that never stops.
    let frames = 0;
    do {
      local.update(undefined, 1e-6);
      frames++;
    } while (!local.settled);
    assert.ok(frames > 1000, String(frames));
    let loaded = false;
    mesh.whenLoaded().then(() => (loaded = true));
    await until(() => loaded);
    assert.equal(mesh.stats.mode, 'worker');
    assert.deepEqual([mesh.stats.tiles, mesh.stats.polygons], [local.stats.tiles, local.stats.polygons]);
    for (let i = 0; i < 20; i++) {
      const a = [random() * 60 - 30, 0, random() * 60 - 30],
        b = [random() * 60 - 30, 0, random() * 60 - 30],
        options = { snapDistance: 6, followSurface: i % 2 === 0 };
      let answer;
      mesh.requestPath(a, b, options).then(path => (answer = path ?? null));
      await until(() => answer !== undefined);
      const here = local.findPath(a, b, options);
      assert.deepEqual(answer?.points, here?.points);
      assert.equal(answer?.links.length, here?.links.length);
      assert.deepEqual(mesh.findPath(a, b, options)?.points, here?.points);
    }
    // A path asked for right after an obstacle was put down goes around it.
    const box = { shape: 'box', position: [0, 0, 0], size: [3, 12, 3], yaw: 0 };
    mesh.addObstacle(box);
    let path;
    mesh
      .requestPath([-6, hills.heightAt(-6, 0), 0], [6, hills.heightAt(6, 0), 0], { snapDistance: 6 })
      .then(p => (path = p));
    await until(() => path);
    for (const [x, z] of along(path)) assert.ok(toBox(x, z, box) > 0.35);
    assert.ok(mesh.stats.changeMs < 1000);
  } finally {
    await end();
  }
});

test('without an answer from its worker the mesh does the work itself', async () => {
  const errors = [],
    { mesh, until, end } = remote(() => undefined, { portTimeoutMs: 30, onError: error => errors.push(error) });
  mesh.addGeometry(square(10));
  await until(() => mesh.settled);
  assert.equal(mesh.stats.mode, 'main');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'WORLD3D_RESOURCE_FAILED');
  assert.equal(mesh.findPath([-8, 0, 0], [8, 0, 0]).complete, true);
  await end();
});

test('work goes on within the budget, and closing the mesh answers everything that waits', async () => {
  const mesh = make({ frameBudgetMs: 0.01 });
  mesh.addGeometry(square(64));
  mesh.update();
  assert.ok(mesh.stats.tiles < 36);
  const waiting = [mesh.requestPath([0, 0, 0], [9, 0, 9]), mesh.whenLoaded(), mesh.whenChangesApplied()];
  mesh.dispose();
  mesh.dispose();
  assert.deepEqual(await Promise.all(waiting), [undefined, undefined, undefined]);
  assert.throws(() => mesh.update(), code('WORLD3D_DISPOSED'));
  assert.throws(() => mesh.addGeometry(square(1)), code('WORLD3D_DISPOSED'));
});

test('wrong options and wrong ground are refused with a reason', () => {
  const refuse = (call, value = 'WORLD3D_INPUT_INVALID') => assert.throws(call, code(value));
  refuse(() => createTiledNavMesh3D({ tileSize: 10, cellSize: 0.3 }));
  refuse(() => createTiledNavMesh3D({ tileSize: 32, cellSize: 0.1 }));
  refuse(() => createTiledNavMesh3D({ agentHeight: 0.7 }));
  refuse(() => createTiledNavMesh3D({ maxTiles: 1e6 }), 'WORLD3D_BUDGET');
  refuse(() => createTiledNavMesh3D({ port: {} }));
  const mesh = make();
  refuse(() => mesh.addGeometry({ positions: [0, 0, 0, 1, 0] }));
  refuse(() => mesh.addGeometry({ positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], indices: [0, 1, 7] }));
  refuse(() => mesh.addGeometry({ positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], indices: [0, 1, 2.9] }));
  refuse(() => mesh.addGeometry({ positions: [0, 0, 0, 1, NaN, 0, 0, 0, 1] }));
  refuse(() => mesh.addGeometry(cube, { matrix: [1, 2] }));
  refuse(() => mesh.addObstacle({ shape: 'sphere', position: [0, 0, 0] }));
  refuse(() => mesh.addObstacle({ shape: 'box', position: [0, 0, 0] }));
  refuse(() => mesh.addObstacle({ shape: 'cylinder', position: [0, 0, 0], radius: 0, height: 1 }));
  refuse(() => mesh.addObstacle({ shape: 'cylinder', position: [1e9, 0, 0], radius: 1, height: 1 }));
  refuse(() => mesh.findPath([0, 0], [1, 0, 0]));
  refuse(() => mesh.findPath([0, 0, 0], [1, 0, 0], { abilities: 'jump' }));
  refuse(() => createTiledNavCrowd3D({}));
  refuse(() => serveNavigation3D({}));
  assert.ok(mesh instanceof TiledNavMesh3D);
  // Nothing refused is left behind.
  finish(mesh);
  assert.equal(mesh.stats.tiles, 0);
  assert.equal(mesh.findPath([0, 0, 0], [1, 0, 0])?.complete ?? false, false);
});

/** Step a mesh and its crowd together as a game does. */
function play(mesh, crowd, frames, each = () => {}) {
  for (let i = 0; i < frames; i++) {
    mesh.update(undefined, 1e9);
    crowd.update(1 / 60);
    if (each(i) === true) return i;
  }
  return frames;
}

test('coordinates outside the tile grid cannot wrap onto loaded ground', () => {
  const mesh = make({ tileSize: 8, loadRadius: 10 });
  mesh.addGeometry(square(3));
  const near = [1, 0, 1],
    far = [mesh.tileSize * 32000 - 3, 0, -mesh.tileSize * 32000 + 3];
  mesh.addGeometry(square(3, 0, far[0], far[2]));
  finish(mesh, near);
  assert.ok(mesh.isWalkable(near));
  // A carry from the low 16 bits of the tile key would put these points on the same tile.
  for (const direction of [-1, 1]) {
    const outside = [1 - direction * mesh.tileSize, 0, 1 + direction * mesh.tileSize * 65536];
    assert.equal(mesh.isWalkable(outside), false);
    assert.equal(mesh.findNearest(outside), undefined);
    finish(mesh, outside);
    assert.equal(mesh.stats.tiles, 0);
    finish(mesh, near);
  }
  finish(mesh, far);
  assert.ok(mesh.isWalkable(far));
  assert.ok(mesh.findNearest(far));
  mesh.dispose();
});

test('small tiles keep default searches and crowd targets within the two-tile snap limit', async () => {
  const mesh = make({ tileSize: 0.5, cellSize: 1 / 16, agentRadius: 0.06 });
  mesh.addGeometry(square(1));
  finish(mesh);
  const start = [-0.3, 0, 0],
    end = [0.3, 0, 0];
  assert.ok(mesh.findNearest(start));
  assert.equal(mesh.findPath(start, end)?.complete, true);
  const pending = mesh.requestPath(start, end);
  finish(mesh);
  assert.deepEqual(await pending, mesh.findPath(start, end, { snapDistance: 1 }));
  assert.throws(() => mesh.findNearest(start, 1.1), code('WORLD3D_INPUT_INVALID'));
  assert.throws(() => mesh.findPath(start, end, { snapDistance: 1.1 }), code('WORLD3D_INPUT_INVALID'));

  const crowd = createTiledNavCrowd3D(mesh),
    agent = crowd.addAgent({ position: start, radius: mesh.agentRadius });
  agent.setTarget(end);
  play(mesh, crowd, 120);
  assert.ok(agent.grounded && agent.arrived && agent.reachable);
  assert.ok(agent.position[0] > 0.2);
  crowd.dispose();
  mesh.dispose();
});

test('agents walk around an obstacle put down in front of them and never through it', () => {
  const mesh = make();
  mesh.addGeometry(square(40));
  finish(mesh);
  const crowd = createTiledNavCrowd3D(mesh),
    node = new Object3D(),
    agents = Array.from({ length: 12 }, (_, i) =>
      crowd.addAgent({ position: [-30, 0, i - 6], ...(i === 0 ? { node, turnSpeed: Infinity } : {}) })
    );
  for (const [i, agent] of agents.entries()) agent.setTarget([30, 0, i - 6]);
  let box;
  const frames = play(mesh, crowd, 3000, i => {
    if (i === 200) {
      const x = agents[0].position[0] + 4;
      box = { shape: 'box', position: [x, 1, 0], size: [2, 2, 18], yaw: 0.3 };
      mesh.addObstacle(box);
      // One more on top of an agent: it walks out of it, and only there may it be inside.
      return;
    }
    if (box && i > 201) for (const { position: p } of agents) assert.ok(toBox(p[0], p[2], box) > 0.3, `${i}: ${p}`);
    return agents.every(agent => agent.arrived);
  });
  assert.ok(frames < 2500, String(frames));
  for (const [i, agent] of agents.entries()) {
    assert.equal(agent.reachable, true);
    assert.ok(Math.hypot(agent.position[0] - 30, agent.position[2] - (i - 6)) < 1.5);
  }
  close(node.position[0], agents[0].position[0]);
  // Put down on an agent, an obstacle sends it to the nearest ground beside it.
  const [x, , z] = agents[3].position;
  mesh.addObstacle({ shape: 'cylinder', position: [x, 1, z], radius: 1, height: 2 });
  play(mesh, crowd, 120);
  assert.ok(Math.hypot(agents[3].position[0] - x, agents[3].position[2] - z) > 1.3);
  crowd.removeAgent(agents[3]);
  assert.equal(crowd.agents.length, 11);
  crowd.dispose();
});

test('an agent takes a new way as soon as something lands on its path far ahead', () => {
  const mesh = make();
  mesh.addGeometry(square(40));
  finish(mesh);
  const crowd = createTiledNavCrowd3D(mesh),
    agent = crowd.addAgent({ position: [-30, 0, 0] });
  agent.setTarget([30, 0, 0]);
  play(mesh, crowd, 30);
  assert.equal(agent.remaining.length, 1);
  mesh.addObstacle({ shape: 'box', position: [12, 1, 0], size: [2, 2, 14], yaw: 0 });
  play(mesh, crowd, 5);
  assert.ok(agent.position[0] < -20);
  assert.ok(agent.remaining.length > 1 && agent.remaining.some(point => Math.abs(point[2]) > 7));
});

test('agents that meet at a corner from both sides do not hold each other there', () => {
  // Without a way out, a pair in each of these two rounds pushes each other back and forth for ever.
  for (const skip of [18, 37]) {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < skip * 97; i++) random();
    const mesh = make();
    mesh.addGeometry(square(40));
    finish(mesh);
    const crowd = createTiledNavCrowd3D(mesh);
    for (let i = 0; i < 20; i++)
      crowd.addAgent({ position: [-35, 0, random() * 30 - 15] }).setTarget([35, 0, random() * 60 - 30]);
    const frames = play(mesh, crowd, 4000, i => {
      if (i % 60 === 30 && i < 900)
        mesh.addObstacle({
          shape: 'box',
          position: [random() * 50 - 25, 1, random() * 60 - 30],
          size: [1 + random() * 2, 2, random() * 18],
          yaw: random() * 3
        });
      return crowd.agents.every(agent => agent.arrived);
    });
    assert.ok(frames < 4000, `round ${skip}`);
  }
});

for (const event of ['onLinkStart', 'onLinkEnd']) {
  test(event + ' can remove agents without skipping their neighbours or advancing a newcomer', () => {
    const mesh = make();
    mesh.addGeometry(square(8, 0, -10, 0));
    mesh.addGeometry(square(8, 0, 10, 0));
    const from = [-2.5, 0, 0],
      to = [2.5, 0, 0];
    mesh.addLink({ from, to, type: 'teleport' });
    finish(mesh);
    const crowd = createTiledNavCrowd3D(mesh),
      seen = [];
    crowd.separation = 0;
    const agents = [0, 1, 2, 3].map(userData => {
      const agent = crowd.addAgent({ position: from, userData });
      agent.setTarget(to);
      return agent;
    });
    let newcomer;
    crowd[event] = agent => {
      seen.push(agent.userData);
      if (agent === agents[event === 'onLinkStart' ? 0 : 1]) {
        crowd.removeAgent(agents[0]);
        crowd.removeAgent(agents[2]);
        newcomer = crowd.addAgent({ position: [-8, 0, 0] });
        newcomer.velocity[0] = 2;
      }
    };
    try {
      play(mesh, crowd, 10, () => seen.length > 0);
      assert.deepEqual(seen, [0, 1, 3]);
      assert.deepEqual(crowd.agents, [agents[1], agents[3], newcomer]);
      assert.equal(newcomer.velocity[0], 2);
      play(mesh, crowd, 1);
      assert.ok(newcomer.velocity[0] < 2);
      assert.deepEqual(seen, [0, 1, 3]);
    } finally {
      crowd.dispose();
      mesh.dispose();
    }
  });
}

test('an agent hands over to the game at a connection and walks on when it is done', () => {
  const mesh = make();
  mesh.addGeometry(square(8, 0, -10, 0));
  mesh.addGeometry(square(8, 0, 10, 0));
  const jump = mesh.addLink({ from: [-2.5, 0, 0], to: [2.5, 0, 0], type: 'jump' }),
    portal = mesh.addLink({ from: [2.5, 0, 0], to: [16, 0, 6], type: 'teleport', cost: 0 });
  finish(mesh);
  const crowd = createTiledNavCrowd3D(mesh),
    agent = crowd.addAgent({ position: [-10, 0, 0] }),
    seen = [];
  let taken = 0;
  crowd.onLinkStart = (who, use) => {
    seen.push(use.link);
    assert.equal(who.link, use);
    return use.link === jump;
  };
  crowd.onLinkEnd = (who, use) => seen.push('end ' + use.link.type);
  agent.setTarget([16, 0, 7]);
  play(mesh, crowd, 2000, () => {
    if (agent.link?.link === jump) {
      // The game's own arc, half a second long; the crowd must leave the agent alone meanwhile.
      const t = ++taken / 30,
        { from, to } = agent.link;
      if (taken > 1) assert.equal(agent.position[1], Math.sin(((taken - 1) / 30) * Math.PI));
      agent.position[0] = from[0] + (to[0] - from[0]) * t;
      agent.position[1] = Math.sin(t * Math.PI);
      if (taken === 30) {
        agent.finishLink();
        close(agent.position[0], 2.5, 0.3);
        assert.equal(agent.link, undefined);
      }
    }
    return agent.arrived;
  });
  // The second connection leaves from where the first one lands.
  assert.deepEqual(seen, [jump, portal, 'end teleport']);
  assert.equal(taken, 30);
  close(agent.position[2], 7, 0.2);
  // Left to the crowd, an agent crosses at its own speed; one that cannot jump stays.
  jump.enabled = true;
  crowd.onLinkStart = undefined;
  const able = crowd.addAgent({ position: [-10, 0, 3], abilities: ['jump'] }),
    unable = crowd.addAgent({ position: [-10, 0, -3], abilities: ['ladder'] });
  able.setTarget([8, 0, 0]);
  unable.setTarget([8, 0, 0]);
  let crossing = 0,
    width = 0;
  play(mesh, crowd, 1500, () => {
    if (able.link) {
      crossing++;
      width = able.link.to[0] - able.link.from[0];
    }
    return able.arrived && unable.arrived;
  });
  close(crossing, (width / 3.5) * 60, 2);
  assert.deepEqual([able.reachable, unable.reachable], [true, false]);
  assert.ok(able.position[0] > 7 && unable.position[0] < -2);
});

test('an agent bound for ground that is not loaded walks on as it is loaded', () => {
  const mesh = make({ loadRadius: 40, tileSize: 16 });
  mesh.addGeometry(square(200));
  finish(mesh, [-150, 0, 0]);
  const crowd = createTiledNavCrowd3D(mesh),
    agent = crowd.addAgent({ position: [-150, 0, 0], speed: 12 }),
    early = crowd.addAgent({ position: [150, 0, 3] });
  assert.equal(early.grounded, false);
  agent.setTarget([150, 0, 0]);
  for (let i = 0; i < 4000 && !agent.arrived; i++) {
    mesh.update(agent.position, 1e9);
    crowd.update(1 / 60);
  }
  assert.equal(agent.reachable, true);
  close(agent.position[0], 150, 0.5);
  assert.equal(early.grounded, true);
});

test('a cart that moves every frame keeps neither paths nor new ground waiting', async () => {
  const mesh = make({ loadRadius: 60 });
  mesh.addGeometry(square(300));
  const cart = mesh.addObstacle({ shape: 'box', position: [0, 1, 0], size: [2, 2, 2] });
  finish(mesh, [0, 0, 0]);
  let answered = 0;
  for (let i = 0; i < 1500; i++) {
    cart.move(Math.sin(i / 30), 1, Math.sin(i / 20));
    if (i === 100) mesh.requestPath([-50, 0, -50], [50, 0, -50]).then(() => answered++);
    // New ground at the far side while the cart still moves and paths are asked for without pause.
    if (i >= 700) mesh.requestPath([-20, 0, -20], [20, 0, -20]);
    mesh.update([i < 700 ? 0 : 100, 0, 0]);
    await undefined;
    if (i === 699) assert.equal(answered, 1);
  }
  assert.equal(mesh.isWalkable([150, 0, 0]), true);
  // Nor does a long row of paths keep an obstacle waiting.
  let left = 2000,
    applied = -1;
  for (let i = 0; i < 2000; i++) mesh.requestPath([90, 0, i % 20], [120, 0, 9]).then(() => left--);
  mesh.addObstacle({ shape: 'box', position: [100, 1, 0], size: [2, 2, 2] });
  mesh.whenChangesApplied().then(() => (applied = left));
  while (left > 0) {
    mesh.update();
    await undefined;
  }
  assert.ok(applied > 1000, String(applied));
});

test('ground is held as far as asked from the place itself, wherever in its tile that is', () => {
  const near = make({ loadRadius: 20 });
  near.addGeometry(square(200));
  finish(near, [0.1, 0, 16]);
  for (let x = 0.1; x < 100; x += 0.7) {
    finish(near, [x, 0, 16]);
    assert.equal(near.isWalkable([x + 19.9, 0, 16]), true, String(x));
  }
  // A world far longer than it is wide fills the limit too, and counts what it leaves out.
  const strip = make({ maxTiles: 256 });
  strip.addGeometry({
    positions: [0, 0, 0, 0, 0, 60, 32000, 0, 60, 32000, 0, 0],
    indices: [0, 1, 2, 0, 2, 3]
  });
  finish(strip, [16000, 0, 30]);
  assert.equal(strip.stats.tiles, 256);
  assert.ok(strip.stats.skippedTiles > 0);
  // Every place given counts, not only the first.
  const two = make({ maxTiles: 100 });
  two.addGeometry(square(4000));
  finish(two, [
    [-3000, 0, 0],
    [3000, 0, 0]
  ]);
  assert.deepEqual([two.isWalkable([-3000, 0, 0]), two.isWalkable([3000, 0, 0])], [true, true]);
});

test('agents far from loaded ground cost next to nothing', () => {
  const mesh = make({ loadRadius: 40 });
  mesh.addGeometry(square(300));
  mesh.addObstacle({ shape: 'box', position: [0, 1, 0], size: [40, 2, 40] });
  finish(mesh, [0, 0, 0]);
  const crowd = createTiledNavCrowd3D(mesh);
  for (let i = 0; i < 20; i++) crowd.addAgent({ position: [250, 0, i * 2] });
  crowd.update(1 / 60);
  let looks = 0;
  const { findNearest } = mesh;
  mesh.findNearest = (...input) => (looks++, findNearest.apply(mesh, input));
  for (let i = 0; i < 10; i++) crowd.update(1 / 60);
  assert.equal(looks, 0);
  finish(mesh, [250, 0, 20]);
  crowd.update(1 / 60);
  assert.ok(crowd.agents.every(agent => agent.grounded));
  // Looking where nothing is loaded ends at once; over loaded ground that is closed every cell is looked at.
  finish(mesh, [0, 0, 0]);
  const time = place => {
    let best = Infinity;
    for (let n = 0; n < 8; n++) {
      const start = performance.now();
      for (let i = 0; i < 100; i++) assert.equal(findNearest.call(mesh, place, 8), undefined);
      best = Math.min(best, performance.now() - start);
    }
    return best;
  };
  assert.ok(time([250, 0, 0]) < time([0, 0, 0]) / 3);
});

test('thousands of cheap connections neither hold up a frame nor hide the cheapest way', () => {
  const random = seeded(8),
    mesh = make();
  mesh.addGeometry(square(100));
  for (let i = 0; i < 3000; i++) {
    const spot = () => [random() * 190 - 95, 0, random() * 190 - 95];
    mesh.addLink({ from: spot(), to: spot(), type: 'far', cost: 60 });
  }
  const at = [
    [-88, 0, -90],
    [0, 0, 0],
    [2, 0, 0],
    [88, 0, 90]
  ];
  mesh.addLink({ from: at[0], to: at[1], type: 'portal', cost: 1 });
  mesh.addLink({ from: at[2], to: at[3], type: 'portal', cost: 1 });
  finish(mesh);
  const path = mesh.findPath([-90, 0, -90], [90, 0, 90]);
  assert.deepEqual(
    path.links.map(use => use.link.type),
    ['portal', 'portal']
  );
  close(path.cost, 8, 0.05);
  mesh.requestPath([-90, 0, -90], [90, 0, 90]);
  let worst = 0;
  for (let i = 0; i < 40; i++) {
    mesh.update();
    worst = Math.max(worst, mesh.stats.updateMs);
  }
  assert.ok(worst < 100, String(worst));
});

test('a path arrives although a connection changes in every frame', async () => {
  const random = seeded(4),
    mesh = make({ cellSize: 0.5, agentHeight: 2.4 });
  mesh.addGeometry(square(200));
  for (let i = 0; i < 800; i++)
    mesh.addObstacle({
      shape: 'box',
      position: [random() * 400 - 200, 1, random() * 400 - 200],
      size: [1 + random() * 20, 2, 1 + random() * 3],
      yaw: random() * 3
    });
  const lift = mesh.addLink({ from: [0, 0, 0], to: [10, 0, 0], type: 'lift', snapDistance: 8 }),
    gone = mesh.addLink({ from: [-190, 0, -186], to: [190, 0, 186], type: 'portal', cost: 0, snapDistance: 8 });
  finish(mesh);
  let path;
  mesh.requestPath([-190, 0, -190], [190, 0, 190], { snapDistance: 8 }).then(found => (path = found));
  mesh.update(undefined, 0);
  gone.remove();
  for (let i = 0; i < 3000 && !path; i++) {
    lift.cost = 10 + (i % 5);
    mesh.update(undefined, 0.02);
    await undefined;
  }
  // The connection that was taken away meanwhile is not on it.
  assert.deepEqual([path?.complete, path?.links.some(use => use.link === gone)], [true, false]);
});

/** Both ends of a port in this thread; what the worker sends arrives when `pump` lets it. */
function pair() {
  const heard = { page: new Set(), worker: new Set() },
    queue = [],
    sent = [];
  const side = (own, other) => ({
    postMessage: message => {
      if (own === 'page') sent.push(message.t);
      queue.push([other, structuredClone(message)]);
    },
    addEventListener: (_, listener) => heard[own].add(listener),
    removeEventListener: (_, listener) => heard[own].delete(listener)
  });
  const deliver = to => {
    for (const [target, data] of queue.splice(0)) {
      if (to && target !== to) queue.push([target, data]);
      else for (const listener of heard[target]) listener({ data });
    }
  };
  return { page: side('page', 'worker'), worker: side('worker', 'page'), deliver, sent, queue };
}
const turn = () => new Promise(resolve => setImmediate(resolve));

test('a worker serves one mesh at a time, and the next one after it', async () => {
  const port = pair();
  serveNavigation3D(port.worker);
  const first = make({ port: port.page });
  assert.throws(() => make({ port: port.page }), code('WORLD3D_INPUT_INVALID'));
  first.addGeometry(square(16));
  port.deliver('worker');
  for (let i = 0; i < 20; i++) await turn();
  // Its tiles are on their way when it is closed and the worker is given to another.
  assert.ok(port.queue.some(([to, data]) => to === 'page' && data.t === 'tile'));
  first.dispose();
  const second = make({ port: port.page });
  second.addGeometry(square(16, 0, 500, 0));
  for (let i = 0; i < 200 && !(second.stats.tiles > 0 && second.settled); i++) {
    port.deliver();
    second.update();
    await turn();
  }
  assert.deepEqual([second.isWalkable([500, 0, 0]), second.isWalkable([0, 0, 0])], [true, false]);
  assert.equal(second.stats.mode, 'worker');
  // Ground that is refused leaves nothing in the worker.
  const at = port.sent.length;
  const faraway = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1e9, 0, 0, 1];
  assert.throws(() => second.addGeometry(cube, { matrix: faraway }), code('WORLD3D_INPUT_INVALID'));
  assert.deepEqual(port.sent.slice(at), ['geometry', 'forget']);
  second.dispose();
});

test('a level that takes long to make does not lose the worker, and a silent one is told to stop', async () => {
  const port = pair(),
    errors = [];
  serveNavigation3D(port.worker);
  const mesh = make({ port: port.page, portTimeoutMs: 150, onError: error => errors.push(error) });
  mesh.addGeometry(square(8));
  for (const start = performance.now(); performance.now() - start < 250; );
  mesh.update();
  for (let i = 0; i < 100 && !mesh.stats.tiles; i++) {
    port.deliver();
    mesh.update();
    await turn();
  }
  assert.deepEqual([mesh.stats.mode, errors.length], ['worker', 0]);
  mesh.dispose();
  const silent = pair(),
    left = make({ port: silent.page, portTimeoutMs: 5, onError: error => errors.push(error) });
  for (let i = 0; i < 10; i++) {
    left.update();
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  assert.deepEqual([left.stats.mode, errors.length, silent.sent.at(-1)], ['main', 1, 'close']);
});

test('a path that arrives while an agent is on a connection does not lead it back', async () => {
  const port = pair();
  serveNavigation3D(port.worker);
  const mesh = make({ port: port.page });
  mesh.addGeometry(square(30));
  const portal = mesh.addLink({ from: [-20, 0, 0], to: [10, 0, 0], type: 'portal', cost: 0, bidirectional: true });
  const work = async () => {
    for (let i = 0; i < 6; i++) {
      port.deliver();
      await turn();
    }
    mesh.update();
  };
  while (!mesh.settled || !portal.attached) await work();
  const crowd = createTiledNavCrowd3D(mesh),
    agent = crowd.addAgent({ position: [-25, 0, 0] });
  crowd.onLinkStart = () => true;
  agent.setTarget([20, 0, 0]);
  for (let i = 0; i < 600 && !(agent.position[0] > -21); i++) {
    await work();
    crowd.update(1 / 60);
  }
  // Asked for just before the portal, the way to the new place comes while the game plays the crossing.
  agent.setTarget([20, 0, 1]);
  for (let i = 0; i < 200 && !agent.link; i++) crowd.update(1 / 60);
  // It walked up to the portal, although nothing stands between the two ends of it.
  close(agent.position[0], -20, 0.15);
  assert.ok(agent.link);
  await work();
  crowd.update(1 / 60);
  agent.finishLink();
  let least = Infinity;
  for (let i = 0; i < 900 && !agent.arrived; i++) {
    await work();
    crowd.update(1 / 60);
    least = Math.min(least, agent.position[0]);
  }
  assert.ok(agent.arrived && least > 9.5, String(least));
  mesh.dispose();
});

test('a scene is added whole or not at all, and meshes without triangles are passed over', () => {
  const root = new Object3D(),
    mesh = make();
  root.addChild(new Mesh3D(cube));
  root.addChild(new Mesh3D(new Geometry3D()));
  assert.equal(mesh.addObject(root).length, 1);
  const far = new Mesh3D(cube);
  far.setPosition(1e9, 0, 0);
  root.setPosition(50, 0, 0);
  root.addChild(far);
  assert.throws(() => mesh.addObject(root), code('WORLD3D_INPUT_INVALID'));
  finish(mesh);
  assert.deepEqual([mesh.isWalkable([0, 1, 0]), mesh.isWalkable([50, 1, 0])], [true, false]);
});

test('a goal past the end of the world is out of reach, and one past what is loaded is not', () => {
  const mesh = make({ loadRadius: 60 });
  mesh.addGeometry(square(100));
  finish(mesh, [0, 0, 0]);
  assert.equal(mesh.findPath([0, 0, 0], [300, 0, 0]).beyond, true);
  finish(mesh, [90, 0, 0]);
  const last = mesh.findPath([90, 0, 0], [300, 0, 0]);
  // North and south the ground still goes on into tiles that are not loaded; from an island it does not.
  assert.equal(last.beyond, true);
  const island = make({ loadRadius: 60 });
  island.addGeometry(square(20));
  island.addGeometry(square(20, 0, 300, 0));
  finish(island, [0, 0, 0]);
  const shore = island.findPath([0, 0, 0], [300, 0, 0]);
  assert.deepEqual([shore.complete, shore.beyond], [false, false]);
  close(shore.points.at(-1)[0], 19.4, 0.3);
  const crowd = createTiledNavCrowd3D(island),
    agent = crowd.addAgent({ position: [0, 0, 0], speed: 10 });
  agent.setTarget([300, 0, 0]);
  for (let i = 0; i < 600 && !agent.arrived; i++) {
    island.update([0, 0, 0], 1e9);
    crowd.update(1 / 60);
  }
  assert.deepEqual([agent.arrived, agent.reachable], [true, false]);
  // A ferry to the other island leads on, for those who can take it.
  island.addLink({ from: [18, 0, 0], to: [290, 0, 0], type: 'ferry' });
  assert.equal(island.findPath([0, 0, 0], [300, 0, 0]).beyond, true);
  assert.equal(island.findPath([0, 0, 0], [300, 0, 0], { abilities: [] }).beyond, false);
});

test('a body keeps its radius from corners too, within a tenth', () => {
  const random = seeded(2);
  for (const options of [{}, { cellSize: 0.5, tileSize: 16, agentHeight: 2.4 }, { agentRadius: 1 }]) {
    const mesh = make(options),
      boxes = [];
    mesh.addGeometry(square(30));
    for (let i = 0; i < 25; i++) {
      const box = {
        shape: 'box',
        position: [random() * 50 - 25, 1.5, random() * 50 - 25],
        size: [0.05 + random() * 6, 3, 0.05 + random() * 3],
        yaw: random() * 3
      };
      boxes.push(box);
      mesh.addObstacle(box);
    }
    finish(mesh);
    const cell = mesh.cellSize,
      hair = 1e-6;
    for (let x = -28; x < 28; x += cell)
      for (let z = -28; z < 28; z += cell) {
        if (!mesh.isWalkable([x + cell / 2, 0, z + cell / 2])) continue;
        for (const box of boxes)
          for (const [cx, cz] of [
            [hair, hair],
            [cell - hair, hair],
            [hair, cell - hair],
            [cell - hair, cell - hair]
          ])
            assert.ok(toBox(x + cx, z + cz, box) > mesh.agentRadius * 0.89, `${x}, ${z}`);
      }
  }
});

test('a path that follows the ground along the edge of a wall stays on it', () => {
  let followed = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const random = seeded(seed),
      mesh = make(),
      spot = () => {
        const x = random() * 56 - 28,
          z = random() * 56 - 28;
        return [x, hills.heightAt(x, z), z];
      };
    mesh.addHeightField(hills);
    for (let i = 0; i < 24; i++) {
      const position = spot();
      mesh.addObstacle({
        shape: 'box',
        position,
        size: [random() * 9 + 0.3, 5, random() * 4 + 0.3],
        yaw: random() * 3
      });
    }
    finish(mesh);
    for (let i = 0; i < 40; i++) {
      const path = mesh.findPath(spot(), spot(), { followSurface: true, snapDistance: 6 });
      if (!path) continue;
      followed++;
      for (const p of path.points) {
        assert.equal(mesh.isWalkable(p), true, `${seed}, ${i}: ${p}`);
        close(p[1], hills.heightAt(p[0], p[2]), 0.2);
      }
      assert.equal(mesh.isPathClear(path), true, `${seed}, ${i}`);
    }
  }
  assert.ok(followed > 300);
});

test('detailed models all over the world are not each kept in a table', () => {
  const rock = createSphereGeometry3D({ radius: 1, widthSegments: 24, heightSegments: 16 }),
    mesh = make({ loadRadius: 40 });
  mesh.addGeometry(square(400));
  const before = process.memoryUsage().arrayBuffers;
  for (let i = 0; i < 6000; i++)
    mesh.addGeometry(rock, {
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (i % 77) * 10 - 380, 0, Math.floor(i / 77) * 10 - 380, 1]
    });
  finish(mesh, [0, 0, 0]);
  const grown = process.memoryUsage().arrayBuffers - before;
  assert.ok(grown < 12e6, String(grown));
  assert.equal(mesh.isWalkable([0, 0, 0]), false);
});

test('numbers that would end in a hang or in no place at all are refused', () => {
  const mesh = make();
  mesh.addGeometry(square(8));
  finish(mesh);
  const refuse = call => assert.throws(call, code('WORLD3D_INPUT_INVALID'));
  refuse(() => mesh.addLink({ from: [0, 0, 0], to: [90, 0, 0], type: 'x', snapDistance: 100 }));
  refuse(() => mesh.moveAlong([0, 0, 0], NaN, 0));
  refuse(() => mesh.raycast([0, 0, 0], 0, Infinity));
  refuse(() => mesh.update(undefined, NaN));
});

test('the example goes on showing its median after thousands of frames', () => {
  assert.equal(middle([]), 0);
  assert.equal(middle([3, 1, 2]), 2);
  assert.equal(middle(new Array(5000).fill(0.5)), 0.5);
});
