// SPDX-License-Identifier: Apache-2.0
// 2D trails on a real Engine with a leased texture: where points are laid and when they die, the ribbon they make as a
// mesh and as plain shapes, a display object followed, and what is let go on disposal.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';
import { createTrail2D } from '@egret/engine/particles';
import { spawnSync } from 'node:child_process';
import { host } from '../helpers/engine.mjs';
import { captureDrawn } from '../helpers/drawn-frame.mjs';

const coded = code => error => error?.code === code;
const round = values => Array.from(values, value => Math.round(value * 1e9) / 1e9);
let id = 0;
async function fixture(run) {
  const engine = await egret.createEngine({ host: host().adapter });
  const key = ++id,
    type = egret.createAssetType('trail-literal-' + key, () => true),
    value = egret.createTexture(egret.createImageData2D({ width: 4, height: 4, pixels: new Uint8Array(64) }));
  engine.assets.register(type, { load: async () => value, dispose: () => value.dispose() });
  const texture = await engine.assets.acquire(egret.createAssetRef(type, 'streak'));
  const made = [];
  const make = options => {
    const trail = createTrail2D(options);
    made.push(trail);
    engine.stage.addChild(trail.display);
    return trail;
  };
  try {
    await run({ engine, texture, make });
  } finally {
    for (const trail of made) trail.dispose();
    texture.release();
    await engine.dispose();
  }
}
const ribbonOf = trail => (trail.display.numChildren ? trail.display.getChildAt(0) : undefined);

test('TR01 points are laid as the head moves past the least distance, age, die, and the oldest makes way', async () =>
  fixture(({ make }) => {
    const trail = make({ lifetime: 1, minDistance: 4, maxPoints: 3 });
    assert.deepEqual([trail.x, trail.y, trail.emitting, trail.state], [0, 0, true, 'active']);
    trail.moveTo(0, 0);
    trail.moveTo(3, 0);
    assert.equal(trail.points().length, 1, 'three units is not four');
    trail.moveTo(4, 0);
    trail.update(0.25);
    assert.deepEqual(trail.points(), [
      { x: 4, y: 0, age: 0.25 },
      { x: 0, y: 0, age: 0.25 }
    ]);
    trail.moveTo(10, 0);
    trail.moveTo(20, 0);
    assert.deepEqual(
      trail.points().map(point => point.x),
      [20, 10, 4],
      'the fourth point lets the oldest go'
    );
    assert.deepEqual(trail.snapshot(), { points: 3, laid: 4, emitting: true, time: 0.25 });
    trail.update(0.5);
    trail.update(0.3);
    assert.deepEqual(
      trail.points().map(point => [point.x, Math.round(point.age * 100) / 100]),
      [
        [20, 0.8],
        [10, 0.8]
      ],
      'the point that reached its lifetime died'
    );
    trail.stop();
    trail.moveTo(40, 0);
    assert.deepEqual([trail.x, trail.points().length], [40, 2], 'a stopped trail moves its head and lays nothing');
    trail.update(0.5);
    assert.equal(trail.points().length, 0);
    trail.start();
    trail.moveTo(41, 0);
    assert.equal(trail.points().length, 1);
    trail.clear();
    assert.deepEqual([trail.points().length, trail.snapshot().laid], [0, 5]);
  }));

test('TR02 a textured ribbon is one mesh: its edges, widths, image and tint run from the head to the tail', async () =>
  fixture(({ texture, make }) => {
    const trail = make({
      texture,
      lifetime: 1,
      startWidth: 10,
      endWidth: 0,
      startAlpha: 1,
      endAlpha: 0,
      startColor: 0xffffff,
      endColor: 0x000000,
      minDistance: 4
    });
    trail.moveTo(0, 0);
    trail.update(0.25);
    assert.equal(ribbonOf(trail), undefined, 'one point is no ribbon');
    trail.moveTo(10, 0);
    trail.update(0.25);
    const mesh = ribbonOf(trail),
      g = mesh.geometry;
    assert.equal(mesh.textureLease, texture);
    // The head point is a quarter through its life, the tail half: widths 7.5 and 5, across the direction it runs.
    assert.deepEqual(round(g.positions), [10, 3.75, 10, -3.75, 0, 2.5, 0, -2.5]);
    assert.deepEqual(Array.from(g.uvs), [0, 0, 0, 1, 1, 0, 1, 1]);
    assert.deepEqual(Array.from(g.indices), [0, 1, 3, 0, 3, 2]);
    const linear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
      head = linear(Math.round(255 * 0.75) / 255),
      tail = linear(Math.round(255 * 0.5) / 255);
    assert.deepEqual(
      round(g.lightColors),
      round([head, head, head, 0.75, head, head, head, 0.75, tail, tail, tail, 0.5, tail, tail, tail, 0.5])
    );
    // The head between points is drawn where it is, new.
    trail.moveTo(12, 0);
    trail.update(0);
    assert.equal(ribbonOf(trail), mesh, 'the same mesh is given its new content');
    assert.deepEqual(round(mesh.geometry.positions.slice(0, 4)), [12, 5, 12, -5]);
    assert.deepEqual(
      round(mesh.geometry.uvs.filter((_, index) => index % 2 === 0)),
      round([0, 0, 2 / 12, 2 / 12, 1, 1])
    );
    assert.equal(mesh.geometry.indexCount, 12);
    // When its points have died the mesh is hidden, and shows again with the next two.
    trail.stop();
    trail.update(1);
    assert.equal(mesh.visible, false);
    trail.start();
    trail.moveTo(0, 10);
    trail.moveTo(0, 20);
    trail.update(0);
    assert.deepEqual([mesh.visible, ribbonOf(trail) === mesh], [true, true]);
    // Turned a quarter, the edges turn with it.
    assert.deepEqual(round(mesh.geometry.positions), [-5, 20, 5, 20, -5, 10, 5, 10]);
  }));

test('TR03 the image is stretched once along the ribbon by distance, whatever the spacing of the points', async () =>
  fixture(({ texture, make }) => {
    const trail = make({ texture, minDistance: 1 });
    for (const x of [0, 2, 12]) trail.moveTo(x, 0);
    trail.update(0);
    assert.deepEqual(
      round(Array.from(ribbonOf(trail).geometry.uvs).filter((_, index) => index % 2 === 0)),
      round([0, 0, 10 / 12, 10 / 12, 1, 1])
    );
  }));

test('TR04 without a texture the ribbon is plain shapes in the tint, hidden while it has fewer than two points', async () =>
  fixture(({ make }) => {
    const trail = make({ lifetime: 1, startWidth: 10, endWidth: 0, startColor: 0xff0000 });
    trail.moveTo(0, 0);
    trail.update(0);
    assert.equal(ribbonOf(trail), undefined);
    trail.moveTo(10, 0);
    trail.update(0.5);
    const shape = ribbonOf(trail);
    assert.ok(shape instanceof egret.Sprite);
    assert.equal(shape.visible, true);
    const bounds = shape.getBounds();
    assert.deepEqual(round([bounds.x, bounds.y, bounds.width, bounds.height]), [0, -2.5, 10, 5]);
    trail.update(0.6);
    assert.deepEqual([trail.points().length, shape.visible], [0, false]);
  }));

test('TR05 a target is followed in the coordinates of the trail, and one that is disposed no longer is', async () =>
  fixture(({ engine, make }) => {
    const target = new egret.Sprite();
    engine.stage.addChild(target);
    target.x = 50;
    target.y = 20;
    const trail = make({ target, minDistance: 1 });
    trail.display.x = 10;
    trail.update(0);
    target.x = 70;
    trail.update(0.1);
    assert.deepEqual(
      trail.points().map(point => [point.x, point.y]),
      [
        [60, 20],
        [40, 20]
      ]
    );
    target.dispose();
    trail.update(0.1);
    assert.deepEqual([trail.x, trail.y, trail.points().length], [60, 20, 2]);
  }));

test('TR06 disposal lets go of the ribbon and its display but not of the lease, and closes the trail', async () =>
  fixture(({ texture, make }) => {
    const trail = make({ texture, blendMode: 'add' });
    assert.equal(trail.display.blendMode, 'add');
    trail.moveTo(0, 0);
    trail.moveTo(10, 0);
    trail.update(0);
    const mesh = ribbonOf(trail);
    trail.dispose();
    trail.dispose();
    assert.deepEqual(
      [trail.state, mesh.isDisposed, trail.display.isDisposed, trail.emitting],
      ['closed', true, true, false]
    );
    assert.equal(texture.value !== undefined, true, 'the lease is still the caller’s to release');
    for (const call of [() => trail.update(1), () => trail.moveTo(1, 1), () => trail.start(), () => trail.clear()])
      assert.throws(call, coded('PARTICLE_CLOSED'));
    trail.stop();
  }));

test('TR07 options and arguments that are not sound are refused', async () =>
  fixture(({ make }) => {
    for (const options of [
      null,
      [],
      { lifetime: 0 },
      { lifetime: Number.NaN },
      { startWidth: -1 },
      { endWidth: '1' },
      { startAlpha: 1.5 },
      { endAlpha: -0.1 },
      { startColor: 0x1000000 },
      { endColor: 1.5 },
      { minDistance: -1 },
      { maxPoints: 1 },
      { maxPoints: 4097 },
      { maxPoints: 2.5 },
      { emitting: 1 },
      { texture: null },
      { texture: 1 },
      { target: {} },
      { blendMode: 'glow' }
    ])
      assert.throws(() => createTrail2D(options), coded('PARTICLE_OPTIONS_INVALID'), JSON.stringify(options));
    const trail = make({ maxPoints: 2 });
    for (const call of [
      () => trail.moveTo(Number.NaN, 0),
      () => trail.moveTo(0, Infinity),
      () => trail.update(-1),
      () => trail.update(Number.NaN)
    ])
      assert.throws(call, coded('PARTICLE_OPTIONS_INVALID'));
    const plain = createTrail2D();
    assert.equal(plain.state, 'active');
    plain.dispose();
  }));

test('TR09 a frame captured through the public Engine draws the textured ribbon as a mesh and the plain one as shapes', async () =>
  fixture(({ engine, texture, make }) => {
    const textured = make({ texture, lifetime: 10 }),
      plain = make({ lifetime: 10, startColor: 0x3366ff, endAlpha: 1 });
    plain.display.y = 40;
    for (const trail of [textured, plain]) {
      trail.moveTo(10, 10);
      trail.moveTo(60, 10);
      trail.moveTo(90, 30);
      trail.update(1);
    }
    const frame = captureDrawn(engine, { width: 120, height: 120 });
    // The plain ribbon's shapes are filled as a mesh of their own, over no image of the trail's.
    const meshes = frame.commands.filter(row => row.kind === 'mesh');
    assert.equal(meshes.length, 2, 'one draw for each trail');
    const ribbon = frame.geometries[meshes[0].geometryIndex];
    assert.equal(ribbon.indexCount, 12, 'three points, two stretches, four triangles');
    assert.equal(frame.images[meshes[0].imageIndex].width, 4, 'over the leased texture');
  }));

test('TR08 a strict consumer compiles against the trail, and five misuses are refused; no other entry has it', async () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/trail2d.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const entry of ['@egret/engine', '@egret/engine/camera', '@egret/runtime', '@egret/engine/world3d'])
    assert.equal('createTrail2D' in (await import(entry)), false, entry);
});

/** The ribbon's vertices as the mesh should hold them, worked out from the head and `points()`. */
function ribbonFrom(trail, o) {
  const linear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
    mix = (a, b, t) => a + (b - a) * t,
    byte = (rgb, shift) => (rgb >> shift) & 255;
  const points = trail.points(),
    samples = [];
  if (points.length > 0 && trail.emitting && (points[0].x !== trail.x || points[0].y !== trail.y))
    samples.push({ x: trail.x, y: trail.y, age: 0 });
  samples.push(...points);
  const n = samples.length,
    positions = [],
    uvs = [],
    lightColors = [],
    indices = [],
    along = [0];
  for (let i = 1; i < n; i++)
    along.push(along[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y));
  let nx = 0,
    ny = 1;
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)],
      b = samples[Math.min(n - 1, i + 1)],
      length = Math.hypot(a.x - b.x, a.y - b.y);
    if (length > 0) {
      nx = -(a.y - b.y) / length;
      ny = (a.x - b.x) / length;
    }
    const { x, y, age } = samples[i],
      half = mix(o.startWidth, o.endWidth, age) / 2;
    positions.push(x + nx * half, y + ny * half, x - nx * half, y - ny * half);
    const u = along[n - 1] > 0 ? along[i] / along[n - 1] : 0;
    uvs.push(u, 0, u, 1);
    const tint = [16, 8, 0].map(shift =>
        linear(Math.round(mix(byte(o.startColor, shift), byte(o.endColor, shift), age)) / 255)
      ),
      alpha = mix(o.startAlpha, o.endAlpha, age);
    lightColors.push(...tint, alpha, ...tint, alpha);
  }
  for (let i = 0; i + 1 < n; i++) indices.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
  return { n, positions, uvs, lightColors, indices };
}

test('TR10 the ribbon is made again at each update from its points as their count rises and falls; one given earlier keeps its values', async () =>
  fixture(({ texture, make }) => {
    const o = {
        lifetime: 2,
        startWidth: 12,
        endWidth: 2,
        startAlpha: 1,
        endAlpha: 0.2,
        startColor: 0xff8800,
        endColor: 0x0044ff,
        minDistance: 3,
        maxPoints: 40
      },
      trail = make({ texture, ...o });
    const counts = [];
    let kept,
      keptValues,
      turn = 0;
    for (let frame = 0; frame < 260; frame++) {
      // A head that circles at a speed that rises and falls, rests, stops laying points for a while, and is cleared once.
      turn += frame % 80 < 50 ? 0.045 * (1 + (frame % 7)) : 0;
      if (frame === 100) trail.stop();
      if (frame === 170) trail.start();
      if (frame === 230) trail.clear();
      trail.moveTo(60 + 40 * Math.cos(turn), 60 + 40 * Math.sin(turn));
      trail.update(1 / 30);
      const expected = ribbonFrom(trail, o),
        mesh = ribbonOf(trail),
        label = 'frame ' + frame + ' with ' + expected.n;
      counts.push(expected.n);
      if (expected.n < 2) {
        assert.equal(mesh?.visible ?? false, false, label);
        continue;
      }
      const g = mesh.geometry;
      assert.equal(mesh.visible, true, label);
      assert.equal(g.vertexCount, expected.n * 2, label);
      assert.deepEqual(round(g.positions), round(expected.positions), label + ' positions');
      assert.deepEqual(round(g.uvs), round(expected.uvs), label + ' image');
      assert.deepEqual(round(g.lightColors), round(expected.lightColors), label + ' colours');
      assert.deepEqual(Array.from(g.indices), expected.indices, label + ' indices');
      if (kept === undefined && expected.n > 20) {
        kept = g;
        keptValues = [g.positions, g.uvs, g.lightColors, g.indices].map(list => Array.from(list));
      }
    }
    assert.ok(counts.includes(0) && counts.includes(41), counts.join(' '));
    assert.ok(new Set(counts).size > 15, counts.join(' '));
    assert.deepEqual(
      [kept.positions, kept.uvs, kept.lightColors, kept.indices].map(list => Array.from(list)),
      keptValues,
      'a ribbon published earlier does not change with later updates'
    );
  }));
