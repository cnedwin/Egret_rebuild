// SPDX-License-Identifier: Apache-2.0
// Particle emitters on a real Engine with a leased texture: who is born, how they move and fade, and the mesh they make.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';
import { createParticleEmitter } from '@egret/engine/particles';
import { host } from '../helpers/engine.mjs';

const coded = code => error => error?.code === code;
const near = (actual, expected, label, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, label + ': ' + actual + ' is not ' + expected);
let id = 0;
async function fixture(run) {
  const engine = await egret.createEngine({ host: host().adapter });
  const key = ++id,
    type = egret.createAssetType('particle-literal-' + key, () => true),
    value = egret.createTexture(egret.createImageData2D({ width: 4, height: 4, pixels: new Uint8Array(64) }));
  engine.assets.register(type, { load: async () => value, dispose: () => value.dispose() });
  const texture = await engine.assets.acquire(egret.createAssetRef(type, 'dot'));
  const made = [];
  const make = options => {
    const emitter = createParticleEmitter({ texture, ...options });
    made.push(emitter);
    engine.stage.addChild(emitter.display);
    return emitter;
  };
  try {
    await run({ engine, texture, make });
  } finally {
    for (const emitter of made) emitter.dispose();
    texture.release();
    await engine.dispose();
  }
}
const meshOf = emitter => (emitter.display.numChildren ? emitter.display.getChildAt(0) : undefined);

test('PA01 options are checked', async () =>
  fixture(({ texture, make }) => {
    const bad = [
      { maxParticles: 0 },
      { maxParticles: 16385 },
      { maxParticles: 1.5 },
      { rate: -1 },
      { rate: NaN },
      { drag: -1 },
      { seed: 1.5 },
      { running: 1 },
      { duration: 0 },
      { duration: NaN },
      { lifetime: 0 },
      { lifetime: [2, 1] },
      { lifetime: [1] },
      { lifetime: '1' },
      { speed: [1, NaN] },
      { startScale: -1 },
      { endScale: [-1, 1] },
      { startAlpha: 1.1 },
      { endAlpha: -0.1 },
      { startColor: 0x1000000 },
      { endColor: -1 },
      { startColor: 1.5 },
      { gravity: { x: 1 } },
      { gravity: 7 },
      { size: 0 },
      { size: { width: 1, height: 0 } },
      { size: '8' },
      { shape: { kind: 'triangle' } },
      { shape: { kind: 'rectangle', width: -1, height: 1 } },
      { shape: { kind: 'circle', radius: -1 } },
      { shape: { kind: 'circle', radius: 1, edge: 1 } },
      { shape: 7 }
    ];
    for (const options of bad)
      assert.throws(
        () => createParticleEmitter({ texture, ...options }),
        coded('PARTICLE_OPTIONS_INVALID'),
        JSON.stringify(options)
      );
    assert.throws(() => createParticleEmitter(null), coded('PARTICLE_OPTIONS_INVALID'));
    for (const options of [
      { maxParticles: 1 },
      { maxParticles: 16384 },
      { rate: 0 },
      { lifetime: [0.1, 2] },
      { startAlpha: 0, endAlpha: 1 },
      { startColor: 0, endColor: 0xffffff },
      { shape: { kind: 'rectangle', width: 0, height: 0 } },
      { shape: { kind: 'circle', radius: 0, edge: true } },
      { size: { width: 2, height: 3 } },
      { duration: 1 }
    ]) {
      const emitter = make(options);
      assert.equal(emitter.state, 'active');
    }
    const emitter = make({});
    assert.ok(Object.isFrozen(emitter));
    for (const value of [NaN, '1', Infinity])
      assert.throws(() => {
        emitter.x = value;
      }, coded('PARTICLE_OPTIONS_INVALID'));
    for (const bad of [
      () => emitter.update(-1),
      () => emitter.update(NaN),
      () => emitter.burst(-1),
      () => emitter.burst(1.5)
    ])
      assert.throws(bad, coded('PARTICLE_OPTIONS_INVALID'));
  }));

test('PA02 a running emitter gives the rate in particles each second, carrying what is left of one to the next update', async () =>
  fixture(({ make }) => {
    const emitter = make({ rate: 10, lifetime: 100 });
    emitter.update(0.25);
    assert.equal(emitter.alive, 2);
    emitter.update(0.25);
    assert.equal(emitter.alive, 5);
    for (let i = 0; i < 10; i++) emitter.update(0.01);
    assert.equal(emitter.alive, 6);
    const at = emitter.snapshot();
    assert.deepEqual([at.alive, at.born, at.refused, at.running], [6, 6, 0, true]);
    near(at.time, 0.6, 'time', 1e-12);
    emitter.stop();
    emitter.update(1);
    assert.deepEqual([emitter.alive, emitter.running], [6, false]);
    emitter.start();
    emitter.update(0.1);
    assert.equal(emitter.alive, 7);
    // Stopped from the start it gives nothing until it is started or burst.
    const quiet = make({ running: false, lifetime: 100 });
    quiet.update(5);
    assert.equal(quiet.alive, 0);
    quiet.burst(30);
    assert.equal(quiet.alive, 30);
  }));

test('PA03 a particle lives its lifetime and is gone; one that dies gives its place to the last', async () =>
  fixture(({ make }) => {
    const emitter = make({ running: false, lifetime: [1, 3], seed: 5 });
    emitter.burst(40);
    const lives = emitter.particles().map(p => p);
    emitter.update(0.999);
    assert.equal(emitter.alive, 40);
    emitter.update(1);
    const after1 = emitter.alive;
    assert.ok(after1 < 40 && after1 > 0, String(after1));
    emitter.update(2);
    assert.equal(emitter.alive, 0);
    void lives;
    // Exactly at the end of its life a particle is gone.
    const exact = make({ running: false, lifetime: 0.5 });
    exact.burst(3);
    exact.update(0.25);
    exact.update(0.25);
    assert.equal(exact.alive, 0);
  }));

test('PA04 no more than the most are alive; the rest are counted as refused', async () =>
  fixture(({ make }) => {
    const emitter = make({ maxParticles: 10, rate: 100, lifetime: 5 });
    emitter.update(0.5);
    assert.deepEqual(emitter.snapshot(), { alive: 10, born: 10, refused: 40, running: true, time: 0.5 });
    emitter.burst(3);
    assert.equal(emitter.snapshot().refused, 43);
    emitter.clear();
    assert.equal(emitter.alive, 0);
    emitter.update(0.05);
    assert.equal(emitter.alive, 5);
  }));

test('PA05 a particle sets off at its angle and speed, falls under gravity and is slowed by drag', async () =>
  fixture(({ make }) => {
    const straight = make({ running: false, speed: 100, angle: 90, lifetime: 10 });
    straight.x = 10;
    straight.y = 20;
    straight.burst(1);
    straight.update(0.5);
    const p = straight.particles()[0];
    near(p.x, 10, 'x', 1e-9);
    near(p.y, 70, 'y');
    near(p.vy, 100, 'vy');
    // Gravity changes the speed before the step that uses it.
    const falling = make({ running: false, speed: 0, lifetime: 10, gravity: { x: 0, y: 100 } });
    falling.burst(1);
    falling.update(0.1);
    falling.update(0.1);
    near(falling.particles()[0].y, 0.1 * 10 + 0.1 * 20, 'fallen');
    near(falling.particles()[0].vy, 20, 'its speed');
    // Drag takes away its share of the speed each second, whatever the steps.
    const slowed = steps => {
      const e = make({ running: false, speed: 100, angle: 0, lifetime: 10, drag: 2 });
      e.burst(1);
      for (let i = 0; i < steps; i++) e.update(1 / steps);
      return e.particles()[0].vx;
    };
    near(slowed(1), 100 * Math.exp(-2), 'one step');
    near(slowed(50), 100 * Math.exp(-2), 'fifty steps', 1e-9);
    const across = make({
      running: false,
      speed: [50, 50],
      angle: [180, 180],
      lifetime: 10,
      gravity: { x: -10, y: 0 }
    });
    across.burst(1);
    across.update(1);
    near(across.particles()[0].vx, -60, 'across with gravity');
  }));

test('PA06 scale, alpha, colour and turn go from what a particle is born with to what it dies with', async () =>
  fixture(({ make }) => {
    const emitter = make({
      running: false,
      speed: 0,
      lifetime: 2,
      startScale: 2,
      endScale: 0,
      startAlpha: 1,
      endAlpha: 0.5,
      startColor: 0xff0000,
      endColor: 0x0000ff,
      rotation: 10,
      spin: 90
    });
    emitter.burst(1);
    let p = emitter.particles()[0];
    assert.deepEqual([p.age, p.scale, p.alpha, p.color, p.rotation], [0, 2, 1, 0xff0000, 10]);
    emitter.update(1);
    p = emitter.particles()[0];
    assert.deepEqual([p.age, p.scale, p.alpha, p.color, p.rotation], [0.5, 1, 0.75, 0x800080, 100]);
    assert.ok(Object.isFrozen(p) && Object.isFrozen(emitter.particles()));
  }));

test('PA07 the mesh is one quad a particle, turned and scaled about its place, tinted and faded', async () =>
  fixture(({ make, texture }) => {
    const emitter = make({
      running: false,
      speed: 0,
      lifetime: 2,
      size: { width: 10, height: 4 },
      startScale: 2,
      endScale: 2,
      rotation: 90,
      startColor: 0x336699,
      startAlpha: 0.5,
      endAlpha: 0.5,
      endColor: 0x336699
    });
    assert.equal(meshOf(emitter), undefined);
    emitter.x = 100;
    emitter.y = 50;
    emitter.burst(2);
    const mesh = meshOf(emitter),
      g = mesh.geometry;
    assert.equal(mesh.textureLease, texture);
    assert.deepEqual([g.indexCount, Array.from(g.indices.slice(6, 12))], [12, [4, 5, 6, 4, 6, 7]]);
    // Twenty by eight, turned a quarter: its corners about (100, 50).
    const corners = Array.from(g.positions.slice(0, 8)).map(v => Math.round(v * 1e9) / 1e9);
    assert.deepEqual(corners, [104, 40, 104, 60, 96, 60, 96, 40]);
    assert.deepEqual(Array.from(g.uvs.slice(0, 8)), [0, 0, 1, 0, 1, 1, 0, 1]);
    // The colour as it is seen, in the linear light the renderer multiplies by; the alpha as it is.
    const linear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    assert.deepEqual(Array.from(g.lightColors.slice(0, 4)), [
      linear(0x33 / 255),
      linear(0x66 / 255),
      linear(0x99 / 255),
      0.5
    ]);
    // With none alive the mesh is hidden; it shows again with the next.
    emitter.update(3);
    assert.equal(mesh.visible, false);
    emitter.burst(1);
    assert.deepEqual([mesh.visible, meshOf(emitter) === mesh, mesh.geometry.indexCount], [true, true, 6]);
  }));

test('PA08 particles are born where the emitter is, over its shape, and stay where they were born when it moves', async () =>
  fixture(({ make }) => {
    const box = make({ running: false, speed: 0, lifetime: 10, shape: { kind: 'rectangle', width: 20, height: 10 } });
    box.x = 50;
    box.y = 50;
    box.burst(200);
    for (const p of box.particles()) assert.ok(p.x >= 40 && p.x <= 60 && p.y >= 45 && p.y <= 55);
    const xs = box.particles().map(p => p.x);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 15, 'they spread over the box');
    box.x = 500;
    box.update(1);
    assert.ok(box.particles().every(p => p.x <= 60));
    const ring = make({ running: false, speed: 0, lifetime: 10, shape: { kind: 'circle', radius: 10, edge: true } });
    ring.burst(50);
    for (const p of ring.particles()) near(Math.hypot(p.x, p.y), 10, 'on the edge', 1e-9);
    const disc = make({ running: false, speed: 0, lifetime: 10, shape: { kind: 'circle', radius: 10 } });
    disc.burst(400);
    const inside = disc.particles().map(p => Math.hypot(p.x, p.y));
    assert.ok(inside.every(r => r <= 10 + 1e-9));
    // Even over the area: about a quarter within half the radius.
    const near5 = inside.filter(r => r <= 5).length / inside.length;
    assert.ok(near5 > 0.15 && near5 < 0.35, String(near5));
    const point = make({ running: false, speed: 0, lifetime: 10 });
    point.x = 3;
    point.y = 4;
    point.burst(5);
    assert.ok(point.particles().every(p => p.x === 3 && p.y === 4));
  }));

test('PA09 the same seed gives the same particles, another seed others; ranges are picked evenly between their ends', async () =>
  fixture(({ make }) => {
    const run = seed => {
      const e = make({ seed, rate: 30, speed: [10, 200], angle: [0, 360], lifetime: [0.5, 2] });
      for (let i = 0; i < 30; i++) e.update(1 / 30);
      return e.particles().map(p => [p.x, p.y, p.scale]);
    };
    assert.deepEqual(run(3), run(3));
    assert.notDeepEqual(run(3), run(4));
    const spread = make({ running: false, speed: [10, 20], angle: 0, lifetime: 10 });
    spread.burst(500);
    const speeds = spread.particles().map(p => p.vx);
    assert.ok(speeds.every(v => v >= 10 && v <= 20));
    assert.ok(Math.min(...speeds) < 10.5 && Math.max(...speeds) > 19.5);
  }));

test('PA10 a run with a duration emits for that time and then stops by itself', async () =>
  fixture(({ make }) => {
    const emitter = make({ rate: 10, duration: 1, lifetime: 100 });
    emitter.update(0.6);
    emitter.update(0.6);
    assert.deepEqual([emitter.alive, emitter.running], [10, false]);
    emitter.update(1);
    assert.equal(emitter.alive, 10);
    // Started again, it does not emit past its duration.
    emitter.start();
    emitter.update(1);
    assert.deepEqual([emitter.alive, emitter.running], [10, false]);
  }));

test('PA11 a disposed emitter has let go of its mesh and takes no more', async () =>
  fixture(({ make }) => {
    const emitter = make({ rate: 10, lifetime: 10 });
    emitter.update(1);
    const mesh = meshOf(emitter);
    emitter.dispose();
    emitter.dispose();
    assert.deepEqual(
      [emitter.state, emitter.alive, emitter.running, mesh.isDisposed, emitter.display.isDisposed],
      ['closed', 0, false, true, true]
    );
    for (const call of [() => emitter.update(1), () => emitter.burst(1), () => emitter.start(), () => emitter.clear()])
      assert.throws(call, coded('PARTICLE_CLOSED'));
    emitter.stop();
  }));

test('PA12 a strict consumer compiles against the entry, and eight misuses are refused; the entry has its factory alone', async () => {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/particles.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(Object.keys(await import('@egret/engine/particles')), ['createParticleEmitter', 'createTrail2D']);
  for (const entry of ['@egret/engine', '@egret/engine/camera', '@egret/runtime'])
    assert.equal('createParticleEmitter' in (await import(entry)), false, entry);
});

test('PA13 the edges that are allowed, and options wrong in one part only', async () =>
  fixture(({ texture, make }) => {
    for (const options of [
      { gravity: { x: NaN, y: 0 } },
      { gravity: { x: 0, y: NaN } },
      { size: { width: 0, height: 1 } },
      { size: { width: NaN, height: 1 } },
      { size: { width: 1, height: NaN } },
      { size: -1 },
      { lifetime: [1, 2, 3] },
      { speed: [] }
    ])
      assert.throws(
        () => createParticleEmitter({ texture, ...options }),
        coded('PARTICLE_OPTIONS_INVALID'),
        JSON.stringify(options)
      );
    const emitter = make({ rate: 10, duration: 0.5, lifetime: 100 });
    emitter.burst(0);
    emitter.update(0);
    assert.deepEqual([emitter.alive, emitter.running], [0, true]);
    // Exactly at the end of its duration it stops.
    emitter.update(0.5);
    assert.deepEqual([emitter.alive, emitter.running], [5, false]);
  }));

test('PA14 blendMode is an option: it sets the blend of the display, and a name that is not a blend is refused', async () =>
  fixture(({ texture, make }) => {
    assert.equal(make({}).display.blendMode, 'normal');
    for (const mode of ['normal', 'add', 'multiply', 'screen', 'erase']) {
      const emitter = make({ blendMode: mode });
      assert.equal(emitter.display.blendMode, mode);
      emitter.burst(3);
      emitter.update(0.1);
      // The mesh made later draws under that blend: it has no material of its own.
      assert.equal(emitter.display.numChildren, 1);
      assert.equal(emitter.display.getChildAt(0).blendMode, 'normal');
    }
    for (const blendMode of ['lighten', 7, null, ''])
      assert.throws(
        () => createParticleEmitter({ texture, blendMode }),
        coded('PARTICLE_OPTIONS_INVALID'),
        String(blendMode)
      );
  }));

function emittedPayload(emitter) {
  const mesh = meshOf(emitter);
  if (!mesh) return undefined;
  const geometry = mesh.geometry;
  return {
    visible: mesh.visible,
    positions: geometry.positions,
    uvs: geometry.uvs,
    lightColors: geometry.lightColors,
    indices: geometry.indices
  };
}
function burstSequentially(emitter, sites) {
  for (const site of sites) {
    emitter.x = site.x;
    emitter.y = site.y;
    emitter.burst(site.count);
  }
}
function assertSameEmission(a, b) {
  assert.deepEqual([a.x, a.y, a.snapshot(), a.particles()], [b.x, b.y, b.snapshot(), b.particles()]);
  assert.deepEqual(emittedPayload(a), emittedPayload(b));
}

test('PA15 a 48-site batch preserves capped particles and RNG, publishing one synchronous mesh payload', async () =>
  fixture(({ make }) => {
    const options = {
      running: false,
      maxParticles: 200,
      lifetime: [0.3, 0.6],
      speed: [30, 150],
      angle: [180, 360],
      gravity: { x: 0, y: -60 },
      drag: 2,
      size: 26,
      startScale: [0.5, 1],
      endScale: 1.8,
      startColor: 0x6a4424,
      endColor: 0x6a4424,
      startAlpha: 0.34,
      endAlpha: 0,
      shape: { kind: 'rectangle', width: 30, height: 4 },
      rotation: [0, 360],
      spin: [-80, 80],
      seed: 59
    };
    const a = make(options),
      b = make(options);
    for (const emitter of [a, b]) {
      emitter.x = 50;
      emitter.y = 100;
      emitter.burst(20);
      emitter.update(0.12);
    }
    assertSameEmission(a, b);
    const sites = Array.from({ length: 48 }, (_, i) => ({ x: 10 + i * 0.5, y: 150 - i * 2, count: 4 }));
    const aMesh = meshOf(a),
      bMesh = meshOf(b),
      bSet = bMesh.setContent;
    let publications = 0;
    bMesh.setContent = function (...args) {
      publications++;
      return bSet.apply(this, args);
    };
    try {
      burstSequentially(a, sites);
      b.burstAtMany(sites);
      assert.equal(publications, 1);
      assert.equal(meshOf(a), aMesh);
      assert.equal(meshOf(b), bMesh);
      assert.equal(a.alive, 200);
      assert.deepEqual(a.snapshot(), { alive: 200, born: 200, refused: 12, running: false, time: 0.12 });
      assertSameEmission(a, b);
      assert.equal(bMesh.geometry.indexCount, 200 * 6);
    } finally {
      delete bMesh.setContent;
    }
    // Lifetimes, motion and subsequent emission still use exactly the same random sequence.
    for (const emitter of [a, b]) emitter.update(0.39);
    assert.ok(a.alive < 200);
    assertSameEmission(a, b);
    const next = [
      { x: 40, y: 60, count: 6 },
      { x: -0, y: 75, count: 0 }
    ];
    burstSequentially(a, next);
    b.burstAtMany(next);
    assertSameEmission(a, b);
    assert.equal(Object.is(b.x, -0), true);
    for (const emitter of [a, b]) emitter.clear();
    a.burst(3);
    b.burst(3);
    assertSameEmission(a, b);
  }));

test('PA16 the entire burstAtMany input is checked before any position, particle or mesh is changed', async () =>
  fixture(({ make }) => {
    const a = make({ running: false, seed: 72, speed: [1, 99], maxParticles: 16 }),
      b = make({ running: false, seed: 72, speed: [1, 99], maxParticles: 16 });
    for (const emitter of [a, b]) {
      emitter.x = -10;
      emitter.y = 20;
      emitter.burst(2);
    }
    const site = { x: 2, y: 4, count: 3 },
      mesh = meshOf(a),
      previous = mesh.geometry;
    for (const invalid of [
      undefined,
      null,
      {},
      [site, null],
      [site, []],
      [site, , site],
      [site, { ...site, x: NaN }],
      [site, { ...site, y: Infinity }],
      [site, { ...site, x: '1' }],
      [site, { ...site, count: -1 }],
      [site, { ...site, count: 1.5 }],
      [site, { ...site, count: Infinity }],
      [site, { ...site, count: NaN }],
      [site, { ...site, count: Number.MAX_SAFE_INTEGER + 1 }],
      [site, { ...site, count: 1048574 }],
      Array(16385).fill({ x: 0, y: 0, count: 0 })
    ]) {
      assert.throws(() => a.burstAtMany(invalid), coded('PARTICLE_OPTIONS_INVALID'));
      assertSameEmission(a, b);
      assert.equal(mesh.geometry, previous);
    }
    // A valid request after all those refusals has neither changed the seed nor the live mesh.
    a.burstAtMany([site]);
    burstSequentially(b, [site]);
    assertSameEmission(a, b);
    a.dispose();
    for (const sites of [[], [site]]) assert.throws(() => a.burstAtMany(sites), coded('PARTICLE_CLOSED'));
    assert.throws(() => a.burstAtMany([null]), coded('PARTICLE_OPTIONS_INVALID'));
  }));

test('PA17 empty batches are no-ops; zero-count sites set the place and valid boundary counts remain bounded', async () =>
  fixture(({ make }) => {
    const a = make({ running: false, maxParticles: 1, speed: [0, 1] });
    a.burstAtMany([]);
    assert.equal(meshOf(a), undefined);
    a.burstAtMany([{ x: 10, y: 2, count: 0 }]);
    assert.deepEqual([a.x, a.y, a.alive, meshOf(a)], [10, 2, 0, undefined]);

    // Site properties are read once into the validated input, not fetched again during spawning.
    let reads = 0;
    const site = {
      get x() {
        return ++reads;
      },
      y: 4,
      count: 1048576
    };
    a.burstAtMany([site]);
    assert.equal(reads, 1);
    assert.deepEqual([a.x, a.y, a.alive, a.snapshot().refused], [1, 4, 1, 1048575]);
    assert.deepEqual([a.particles()[0].x, a.particles()[0].y], [1, 4]);
    const mesh = meshOf(a),
      before = mesh.geometry;
    a.burstAtMany([]);
    assert.equal(mesh.geometry, before);
    a.burstAtMany(Array(16384).fill({ x: 5, y: 10, count: 0 }));
    assert.deepEqual([a.x, a.y, a.alive, mesh.geometry.indexCount], [5, 10, 1, 6]);
  }));

test('PA18 alignToDirection turns each particle to the way it sets off, with rotation added as an offset', async () =>
  fixture(({ make }) => {
    // Straight down, with an offset of 15 degrees.
    const down = make({ running: false, speed: 10, angle: 90, rotation: 15, lifetime: 10, alignToDirection: true });
    down.burst(1);
    assert.equal(down.particles()[0].rotation, 105);
    // A negative speed sets off the other way, and the particle faces that way.
    const back = make({ running: false, speed: -10, angle: 90, rotation: 15, lifetime: 10, alignToDirection: true });
    back.burst(1);
    assert.equal(back.particles()[0].rotation, 285);
    // Spin still turns it from there; without the option the offset is the whole turn, as before.
    const spun = make({ running: false, speed: 10, angle: 90, spin: 30, lifetime: 10, alignToDirection: true });
    spun.burst(1);
    spun.update(0.5);
    assert.equal(spun.particles()[0].rotation, 105);
    const plain = make({ running: false, speed: 10, angle: 90, rotation: 15, lifetime: 10, alignToDirection: false });
    plain.burst(1);
    assert.equal(plain.particles()[0].rotation, 15);
    // Over a spread of directions each particle faces its own velocity, and alignment draws no other random numbers.
    const options = { running: false, speed: [20, 40], angle: [0, 360], rotation: [-5, 5], lifetime: 10, seed: 7 };
    const aligned = make({ ...options, alignToDirection: true }),
      unaligned = make(options);
    aligned.burst(64);
    unaligned.burst(64);
    const turned = aligned.particles(),
      kept = unaligned.particles();
    assert.equal(turned.length, 64);
    for (let i = 0; i < turned.length; i++) {
      const p = turned[i],
        q = kept[i];
      assert.deepEqual([p.x, p.y, p.vx, p.vy, p.scale], [q.x, q.y, q.vx, q.vy, q.scale]);
      const heading = (Math.atan2(p.vy, p.vx) * 180) / Math.PI,
        difference = ((((p.rotation - q.rotation - heading) % 360) + 540) % 360) - 180;
      near(difference, 0, 'particle ' + i, 1e-9);
    }
    // The quad is drawn turned by that rotation: a corner of a 4-unit particle facing down.
    const quad = make({ running: false, speed: 10, angle: 90, lifetime: 10, size: 4, alignToDirection: true });
    quad.burst(1);
    const corner = Array.from(meshOf(quad).geometry.positions.slice(0, 2)).map(v => Math.round(v * 1e9) / 1e9);
    assert.deepEqual(corner, [2, -2]);
    assert.throws(() => make({ alignToDirection: 'yes' }), coded('PARTICLE_OPTIONS_INVALID'));
  }));

// The emitter's own clock in these cases: what is due at a time and how old it is then.
const sortedBy = (list, key) => [...list].sort((a, b) => a[key] - b[key]);
/** The largest gap between the empirical distributions of two samples (two-sample Kolmogorov-Smirnov distance). */
function distance(a, b) {
  const x = [...a].sort((p, q) => p - q),
    y = [...b].sort((p, q) => p - q);
  let i = 0,
    j = 0,
    most = 0;
  while (i < x.length && j < y.length) {
    const v = Math.min(x[i], y[j]);
    while (i < x.length && x[i] <= v) i++;
    while (j < y.length && y[j] <= v) j++;
    most = Math.max(most, Math.abs(i / x.length - j / y.length));
  }
  return most;
}
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;

test('PA19 an update spreads what it emits over its step: at 10 and 60 updates a second the ages and places are the same', async () =>
  fixture(({ make }) => {
    // A rate whose particles never fall due exactly at the end of a step of either length.
    const rate = 43.7,
      options = {
        rate,
        lifetime: 2,
        speed: [20, 80],
        angle: [0, 360],
        shape: { kind: 'circle', radius: 5 },
        maxParticles: 4096,
        seed: 19
      };
    const run = (steps, seconds) => {
      const emitter = make(options);
      emitter.x = 100;
      emitter.y = 50;
      for (let i = 0; i < steps; i++) emitter.update(seconds);
      return sortedBy(
        emitter.particles().map(p => ({ age: p.age * 2, x: p.x, y: p.y, vx: p.vx, vy: p.vy })),
        'age'
      );
    };
    const slow = run(25, 0.1),
      fast = run(150, 1 / 60);
    // The k-th particle is due k / rate seconds in, and is 2.5 - k / rate seconds old at 2.5; those of 2 and more died.
    const due = [];
    for (let k = Math.floor(2.5 * rate); k / rate > 0.5; k--) due.push(2.5 - k / rate);
    assert.equal(slow.length, due.length);
    assert.equal(fast.length, due.length);
    for (let i = 0; i < due.length; i++) {
      near(slow[i].age, due[i], 'age at 10 a second, particle ' + i, 1e-9);
      near(fast[i].age, due[i], 'age at 60 a second, particle ' + i, 1e-9);
      // The same seed picks the same for the k-th particle whatever the steps; with no force it moves straight on.
      for (const key of ['x', 'y', 'vx', 'vy']) near(slow[i][key], fast[i][key], key + ' of particle ' + i, 1e-9);
    }
    // No two are born at the same moment, so none share a place: the step leaves no clumps.
    const places = new Set(slow.map(p => Math.round(p.x * 1e6) + ':' + Math.round(p.y * 1e6)));
    assert.equal(places.size, slow.length);
  }));

test('PA20 under gravity and drag, 10 and 60 updates a second give the same ages and the same spread of places', async () =>
  fixture(({ make }) => {
    // At one speed, the particles of one moment lie on one ring about the emitter: born together at the end of each long
    // step, they would make rings a step apart.
    const options = {
      rate: 317.3,
      lifetime: 1.2,
      speed: 80,
      angle: [0, 360],
      gravity: { x: 0, y: 30 },
      drag: 0.5,
      maxParticles: 4096,
      seed: 20
    };
    const run = (steps, seconds) => {
      const emitter = make(options);
      for (let i = 0; i < steps; i++) emitter.update(seconds);
      return emitter.particles();
    };
    const slow = run(30, 0.1),
      fast = run(180, 1 / 60);
    assert.ok(slow.length > 300, String(slow.length));
    assert.equal(slow.length, fast.length);
    // Each is born at the same moment whatever the steps, so the ages are the same, one by one.
    const ages = list => list.map(p => p.age * 1.2).sort((a, b) => a - b),
      slowAges = ages(slow),
      fastAges = ages(fast);
    for (let i = 0; i < slowAges.length; i++) near(slowAges[i], fastAges[i], 'age ' + i, 1e-9);
    assert.equal(new Set(slowAges).size, slowAges.length, 'no two share an age');
    // The places are spread alike: how far they are from the emitter is distributed alike, and no gap opens between
    // rings. What differs is how finely their motion was stepped, as for any particle already alive.
    const reach = list => list.map(p => Math.hypot(p.x, p.y)),
      widest = values => {
        const sorted = [...values].sort((a, b) => a - b);
        let most = 0;
        for (let i = 1; i < sorted.length; i++) most = Math.max(most, sorted[i] - sorted[i - 1]);
        return most;
      };
    assert.ok(distance(reach(slow), reach(fast)) < 0.055, 'reach ' + distance(reach(slow), reach(fast)));
    near(mean(reach(slow)), mean(reach(fast)), 'mean reach', 1.5);
    assert.ok(
      widest(reach(slow)) < 1.25 * widest(reach(fast)),
      'widest gap ' + widest(reach(slow)) + ' and ' + widest(reach(fast))
    );
  }));

test('PA21 a moving emitter lays what it emits along its path; the first update after it is made, started or cleared has none', async () =>
  fixture(({ make }) => {
    // From 0.1 seconds in, the emitter moves 100 across and 50 down a second; particles keep the place they are born at.
    const run = (steps, seconds) => {
      const emitter = make({ rate: 20, lifetime: 10, speed: 0, maxParticles: 1000 });
      emitter.update(0.1);
      for (let i = 1; i <= steps; i++) {
        emitter.x = (100 * i * 1) / (steps / 1);
        emitter.y = (50 * i) / steps;
        emitter.update(seconds);
      }
      return sortedBy(
        emitter.particles().map(p => ({ age: p.age * 10, x: p.x, y: p.y })),
        'age'
      );
    };
    for (const [steps, seconds] of [
      [10, 0.1],
      [60, 1 / 60]
    ]) {
      const laid = run(steps, seconds);
      // The k-th is due at k / 20 seconds and was laid where the emitter was then.
      assert.equal(laid.length, 22);
      for (let i = 0; i < laid.length; i++) {
        const k = 22 - i,
          moved = Math.max(0, k / 20 - 0.1);
        near(laid[i].age, 1.1 - k / 20, 'age of ' + k, 1e-9);
        near(laid[i].x, 100 * moved, 'x of ' + k + ' at ' + steps, 1e-9);
        near(laid[i].y, 50 * moved, 'y of ' + k + ' at ' + steps, 1e-9);
      }
    }
    // Put somewhere before its first update, it does not lay particles from where it was made.
    const placed = make({ rate: 20, lifetime: 10, speed: 0 });
    placed.x = 500;
    placed.update(0.5);
    assert.ok(placed.particles().every(p => p.x === 500 && p.y === 0));
    // Cleared, it forgets where it was; stopped and started, likewise.
    placed.x = 900;
    placed.clear();
    placed.update(0.5);
    assert.ok(placed.particles().every(p => p.x === 900));
    placed.stop();
    placed.update(0.2);
    placed.x = 1300;
    placed.start();
    placed.update(0.5);
    assert.deepEqual([...new Set(placed.particles().map(p => p.x))], [900, 1300], 'stopped, it laid none on its way');
    // Moved while it runs, it lays particles all along the way.
    placed.x = 1400;
    placed.update(0.5);
    const along = placed.particles().filter(p => p.x > 1300);
    assert.equal(along.length, 10);
    assert.ok(along.every(p => p.x <= 1400 && p.x > 1300));
  }));

test('PA22 a particle emitted inside a step is aged and moved for the rest of it, and one whose life ends there is never alive', async () =>
  fixture(({ make }) => {
    // Due half a second into a one-second update, it is where a particle burst then would be after half a second.
    const options = {
      lifetime: 10,
      speed: [40, 90],
      angle: [0, 360],
      gravity: { x: 5, y: 120 },
      drag: 0.7,
      rotation: [0, 90],
      spin: 30,
      startScale: 1,
      endScale: 3,
      seed: 8
    };
    const emitted = make({ ...options, rate: 2 }),
      burst = make({ ...options, running: false });
    emitted.x = burst.x = 30;
    emitted.y = burst.y = -20;
    emitted.update(1);
    burst.burst(1);
    burst.update(0.5);
    burst.burst(1);
    assert.deepEqual(emitted.particles(), burst.particles());
    near(emitted.particles()[0].age, 0.05, 'half a second of ten');
    // Ten are due in one second; those born more than a quarter of a second before its end have died by then.
    const brief = make({ rate: 10, lifetime: 0.25, speed: 0 });
    brief.update(1);
    assert.deepEqual([brief.snapshot().alive, brief.snapshot().born, brief.snapshot().refused], [3, 10, 0]);
    assert.deepEqual(
      sortedBy(brief.particles(), 'age').map(p => Math.round(p.age * 1e6) / 1e6),
      [0, 0.4, 0.8]
    );
    // A duration that ends inside the step emits only before it ends.
    const timed = make({ rate: 10, duration: 0.5, lifetime: 100, speed: 0 });
    timed.update(1);
    assert.deepEqual(
      sortedBy(timed.particles(), 'age').map(p => Math.round(p.age * 100 * 1e6) / 1e6),
      [0.5, 0.6, 0.7, 0.8, 0.9]
    );
    assert.equal(timed.running, false);
    // With room for three, the first three of the step are kept, and the rest refused.
    const full = make({ rate: 10, lifetime: 100, speed: 0, maxParticles: 3 });
    full.update(1);
    assert.deepEqual(
      sortedBy(full.particles(), 'age').map(p => Math.round(p.age * 100 * 1e6) / 1e6),
      [0.7, 0.8, 0.9]
    );
    assert.equal(full.snapshot().refused, 7);
  }));

/** Each particle's quad as the mesh should hold it, worked out from what `particles()` reports. */
function quadsOf(particles, width, height) {
  const linear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const positions = [],
    uvs = [],
    lightColors = [],
    indices = [];
  particles.forEach((p, i) => {
    const hw = (width * p.scale) / 2,
      hh = (height * p.scale) / 2,
      a = (p.rotation * Math.PI) / 180,
      cos = Math.cos(a),
      sin = Math.sin(a);
    for (const [cx, cy] of [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh]
    ])
      positions.push(p.x + cx * cos - cy * sin, p.y + cx * sin + cy * cos);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    const tint = [(p.color >> 16) & 255, (p.color >> 8) & 255, p.color & 255].map(c => linear(c / 255));
    for (let k = 0; k < 4; k++) lightColors.push(...tint, p.alpha);
    indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  return { positions, uvs, lightColors, indices };
}
function assertClose(actual, expected, label, tolerance) {
  assert.equal(actual.length, expected.length, label + ' length');
  for (let i = 0; i < expected.length; i++)
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= tolerance,
      label + '[' + i + ']: ' + actual[i] + ' is not ' + expected[i]
    );
}

test('PA23 the mesh is made again at each update from the particles alive as their count rises and falls; one given earlier keeps its values', async () =>
  fixture(({ make }) => {
    const width = 6,
      height = 3,
      emitter = make({
        rate: 180,
        lifetime: [0.05, 0.6],
        speed: [10, 60],
        gravity: { x: 0, y: 40 },
        maxParticles: 300,
        size: { width, height },
        startScale: [0.5, 1.5],
        endScale: [0, 2],
        rotation: [0, 360],
        spin: [-90, 90],
        startColor: 0x20c0f0,
        endColor: 0xf02040,
        startAlpha: 0.9,
        endAlpha: 0.1,
        seed: 23
      });
    const mesh = () => meshOf(emitter);
    const check = label => {
      const g = mesh().geometry,
        expected = quadsOf(emitter.particles(), width, height);
      assert.equal(g.vertexCount, emitter.alive * 4, label + ' vertices');
      assertClose(g.positions, expected.positions, label + ' positions', 1e-9);
      assert.deepEqual(Array.from(g.uvs), expected.uvs, label + ' uvs');
      assertClose(g.lightColors, expected.lightColors, label + ' colours', 1e-12);
      assert.deepEqual(Array.from(g.indices), expected.indices, label + ' indices');
    };
    const counts = [];
    let kept, keptValues;
    const steps = [0.016, 0.016, 0.1, 0.25, 0.005, 0.033, 0.6, 0.016, 0.2, 0.05];
    for (let round = 0; round < 4; round++)
      for (let i = 0; i < steps.length; i++) {
        if (i === 3) {
          // A burst builds the mesh at once, here up to the most alive.
          emitter.burst(round === 2 ? 400 : 120 + round * 30);
          counts.push(emitter.alive);
          check('round ' + round + ' burst with ' + emitter.alive);
        }
        if (i === 6 && round === 1) emitter.stop();
        if (i === 2 && round === 2) emitter.start();
        if (i === 8 && round === 3) emitter.clear();
        emitter.update(steps[i]);
        counts.push(emitter.alive);
        const label = 'round ' + round + ' step ' + i + ' with ' + emitter.alive;
        if (emitter.alive === 0) assert.equal(mesh()?.visible ?? false, false, label);
        else {
          assert.equal(mesh().visible, true, label);
          check(label);
        }
        if (kept === undefined && emitter.alive > 100) {
          kept = mesh().geometry;
          keptValues = [kept.positions, kept.uvs, kept.lightColors, kept.indices].map(list => Array.from(list));
        }
      }
    // The counts went up and down, to none and to the most, so the mesh was made at many sizes.
    assert.ok(counts.includes(0) && counts.includes(300), counts.join(' '));
    assert.ok(new Set(counts).size > 15, counts.join(' '));
    assert.deepEqual(
      [kept.positions, kept.uvs, kept.lightColors, kept.indices].map(list => Array.from(list)),
      keptValues,
      'a mesh published earlier does not change with later updates'
    );
  }));

// Forces about the centre of each particle: the place of the emitter when it was born.
/** (dx, dy) turned by this many degrees toward a greater angle, the way `angle` and `spin` count. */
function rotated(dx, dy, degrees) {
  const a = (degrees * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  return [dx * cos - dy * sin, dx * sin + dy * cos];
}
/**
 * One step of a particle as the emitter documents it: its way out from the centre where it is at the start of the step
 * (the way it moves when it is at the centre, none when it is also at rest), the accelerations change its speed, drag
 * takes its share, and it moves at the speed it then has.
 */
function forcedStep(p, centre, forces, seconds) {
  const r = Math.hypot(p.x - centre.x, p.y - centre.y),
    s = Math.hypot(p.vx, p.vy);
  const [ux, uy] = r > 0 ? [(p.x - centre.x) / r, (p.y - centre.y) / r] : s > 0 ? [p.vx / s, p.vy / s] : [0, 0];
  const ax = forces.gravity.x + forces.radial * ux - forces.tangential * uy,
    ay = forces.gravity.y + forces.radial * uy + forces.tangential * ux,
    damp = Math.exp(-forces.drag * seconds),
    vx = (p.vx + ax * seconds) * damp,
    vy = (p.vy + ay * seconds) * damp;
  return { x: p.x + vx * seconds, y: p.y + vy * seconds, vx, vy };
}

test('PA24 radialAcceleration pushes a particle out from where the emitter was at its birth, and a negative one pulls it in', async () =>
  fixture(({ make }) => {
    // Born at the place of the emitter and moving right, its way out is the way it moves: it is pushed on along it, its
    // speed growing by the acceleration each second.
    const out = make({ running: false, speed: 30, angle: 0, lifetime: 10, radialAcceleration: 100 });
    out.x = 10;
    out.y = 20;
    out.burst(1);
    let x = 10;
    for (let i = 1; i <= 5; i++) {
      out.update(0.1);
      x += (30 + 10 * i) * 0.1;
      const p = out.particles()[0];
      near(p.vx, 30 + 10 * i, 'speed after ' + i + ' steps');
      near(p.x, x, 'x after ' + i + ' steps');
      near(p.vy, 0, 'no speed across', 0);
      near(p.y, 20, 'on its way', 0);
    }
    // At rest on a ring about the emitter, a negative value pulls each particle straight in along its own radius.
    const ring = make({
      running: false,
      speed: 0,
      lifetime: 10,
      shape: { kind: 'circle', radius: 50, edge: true },
      radialAcceleration: -200,
      seed: 4
    });
    ring.x = -30;
    ring.y = 40;
    ring.burst(12);
    const before = ring.particles();
    ring.update(0.1);
    ring.update(0.1);
    ring.particles().forEach((p, i) => {
      const dx = before[i].x + 30,
        dy = before[i].y - 40;
      // 50 - 200 × (0.1 × 0.1 + 0.1 × 0.2) from the centre, moving in at 200 × 0.2.
      near(Math.hypot(p.x + 30, p.y - 40), 44, 'distance of ' + i);
      near(p.vx, (-40 * dx) / 50, 'vx of ' + i);
      near(p.vy, (-40 * dy) / 50, 'vy of ' + i);
    });
    // Each particle picks its own between the two ends.
    const picked = make({
      running: false,
      speed: 10,
      angle: [0, 360],
      lifetime: 10,
      radialAcceleration: [50, 150],
      seed: 6
    });
    picked.burst(400);
    picked.update(1);
    const gained = picked.particles().map(p => Math.hypot(p.vx, p.vy) - 10);
    assert.ok(gained.every(a => a >= 50 - 1e-9 && a <= 150 + 1e-9));
    assert.ok(Math.min(...gained) < 55 && Math.max(...gained) > 145, Math.min(...gained) + ' ' + Math.max(...gained));
    // The centre is where the emitter was when the particle was born: the emitter moved leaves it there, and each site of
    // a batch is the centre of its own particles.
    const moved = make({
      running: false,
      speed: 0,
      lifetime: 10,
      shape: { kind: 'circle', radius: 50, edge: true },
      radialAcceleration: -200
    });
    moved.burst(8);
    moved.x = 500;
    moved.burst(8);
    moved.burstAtMany([
      { x: -300, y: 0, count: 8 },
      { x: 0, y: 300, count: 8 }
    ]);
    moved.update(0.1);
    const centres = [
      [0, 0],
      [500, 0],
      [-300, 0],
      [0, 300]
    ];
    moved.particles().forEach((p, i) => {
      const [cx, cy] = centres[Math.floor(i / 8)];
      near(Math.hypot(p.x - cx, p.y - cy), 48, 'particle ' + i + ' about its centre');
    });
  }));

test('PA25 tangentialAcceleration pushes a particle across its way out, toward a greater angle when positive', async () =>
  fixture(({ make }) => {
    // Moving right from the place of the emitter, a positive value pushes it down: toward a greater angle, the way
    // `angle` and `spin` count, which with y down is clockwise on the screen. A negative value pushes it up.
    const run = tangential => {
      const emitter = make({ running: false, speed: 40, angle: 0, lifetime: 10, tangentialAcceleration: tangential });
      emitter.x = 5;
      emitter.y = 5;
      emitter.burst(1);
      const states = [emitter.particles()[0]];
      for (let i = 0; i < 6; i++) {
        emitter.update(0.1);
        states.push(emitter.particles()[0]);
      }
      return states;
    };
    const down = run(60),
      up = run(-60);
    near(down[1].vx, 40, 'across, vx');
    near(down[1].vy, 6, 'across, vy');
    near(down[1].x, 9, 'across, x');
    near(down[1].y, 5.6, 'across, y');
    near(up[1].vy, -6, 'the other way, vy');
    near(up[1].y, 4.4, 'the other way, y');
    for (const [states, sign] of [
      [down, 1],
      [up, -1]
    ])
      for (let i = 1; i < states.length; i++) {
        const a = states[i - 1],
          b = states[i];
        // The way out at the start of the step (at the centre, the way it moves), and the speed the step added: 60 × 0.1,
        // across that way, to the side of a greater angle or a smaller one.
        const r = Math.hypot(a.x - 5, a.y - 5),
          [ux, uy] = r > 0 ? [(a.x - 5) / r, (a.y - 5) / r] : [1, 0],
          dvx = b.vx - a.vx,
          dvy = b.vy - a.vy;
        near(dvx * ux + dvy * uy, 0, 'across, step ' + i);
        near(Math.hypot(dvx, dvy), 6, 'by 6, step ' + i);
        near(ux * dvy - uy * dvx, 6 * sign, 'to its side, step ' + i);
        // So its angle about the centre grows, or shrinks.
        if (i > 1)
          assert.ok(
            sign * (Math.atan2(b.y - 5, b.x - 5) - Math.atan2(a.y - 5, a.x - 5)) > 0,
            'turning ' + sign + ' at step ' + i
          );
      }
    // With the other forces, over steps of several lengths, each particle as the step is documented.
    const forces = { radial: 30, tangential: -50, gravity: { x: 5, y: 40 }, drag: 0.3 };
    const both = make({
      running: false,
      speed: [10, 40],
      angle: [0, 360],
      lifetime: 10,
      shape: { kind: 'circle', radius: 20 },
      radialAcceleration: forces.radial,
      tangentialAcceleration: forces.tangential,
      gravity: forces.gravity,
      drag: forces.drag,
      seed: 12
    });
    both.x = 70;
    both.y = -30;
    both.burst(24);
    let expected = both.particles().map(p => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy }));
    for (const seconds of [0.05, 0.1, 1 / 60, 0.2, 0.033]) {
      both.update(seconds);
      expected = expected.map(p => forcedStep(p, { x: 70, y: -30 }, forces, seconds));
      both.particles().forEach((p, i) => {
        for (const key of ['x', 'y', 'vx', 'vy'])
          near(p[key], expected[i][key], key + ' of ' + i + ' after ' + seconds);
      });
    }
  }));

test('PA26 vortex turns each particle and its velocity about where the emitter was at its birth, less farther out with a radius', async () =>
  fixture(({ make }) => {
    const ring = (radius, vortex, count = 16, seed = 3) => {
      const emitter = make({
        running: false,
        speed: 0,
        lifetime: 10,
        shape: { kind: 'circle', radius, edge: true },
        vortex,
        seed
      });
      emitter.x = 30;
      emitter.y = 40;
      emitter.burst(count);
      return emitter;
    };
    const turnedBy = (emitter, start, degrees, label) =>
      emitter.particles().forEach((p, i) => {
        const [x, y] = rotated(start[i].x - 30, start[i].y - 40, degrees);
        near(p.x, 30 + x, label + ' x of ' + i);
        near(p.y, 40 + y, label + ' y of ' + i);
        near(p.vx, 0, label + ' vx of ' + i, 0);
        near(p.vy, 0, label + ' vy of ' + i, 0);
      });
    // At rest on a ring, 90 degrees a second: a second later each is a quarter turn on, toward a greater angle.
    const quarter = ring(50, { strength: 90 }),
      quarterStart = quarter.particles();
    for (let i = 0; i < 4; i++) quarter.update(0.25);
    turnedBy(quarter, quarterStart, 90, 'a quarter');
    // A negative strength turns the other way.
    const back = ring(50, { strength: -90 }),
      backStart = back.particles();
    back.update(1);
    turnedBy(back, backStart, -90, 'back');
    // With a radius it turns by less the farther out: half as fast halfway, and not at all from the radius on.
    const half = ring(50, { strength: 90, radius: 100 }),
      halfStart = half.particles();
    half.update(0.5);
    half.update(0.5);
    turnedBy(half, halfStart, 45, 'halfway');
    for (const radius of [100, 120]) {
      const still = ring(radius, { strength: 90, radius: 100 }),
        stillStart = still.particles();
      still.update(1);
      turnedBy(still, stillStart, 0, 'at ' + radius);
    }
    // Moving out from the centre, a particle is carried round with its velocity: at 90 degrees a second, one sent right
    // at 20 is 20 below the centre a second later, moving down, and 40 left of it a second after that, moving left, at
    // 10 and at 60 updates a second alike.
    for (const steps of [10, 60]) {
      const emitter = make({ running: false, speed: 20, angle: 0, lifetime: 10, vortex: { strength: 90 } });
      emitter.x = -5;
      emitter.y = 15;
      emitter.burst(1);
      for (let i = 0; i < steps; i++) emitter.update(1 / steps);
      let p = emitter.particles()[0];
      near(p.x, -5, 'a second at ' + steps + ', x');
      near(p.y, 35, 'a second at ' + steps + ', y');
      near(p.vx, 0, 'a second at ' + steps + ', vx');
      near(p.vy, 20, 'a second at ' + steps + ', vy');
      for (let i = 0; i < steps; i++) emitter.update(1 / steps);
      p = emitter.particles()[0];
      near(p.x, -45, 'two seconds at ' + steps + ', x');
      near(p.y, 15, 'two seconds at ' + steps + ', y');
      near(p.vx, -20, 'two seconds at ' + steps + ', vx');
      near(p.vy, 0, 'two seconds at ' + steps + ', vy');
    }
    // Each particle picks its own strength between the two ends.
    const spread = ring(50, { strength: [-90, 90] }, 300, 9),
      spreadStart = spread.particles();
    spread.update(1);
    const turns = spread.particles().map((p, i) => {
      const ax = spreadStart[i].x - 30,
        ay = spreadStart[i].y - 40,
        bx = p.x - 30,
        by = p.y - 40;
      return (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI;
    });
    assert.ok(turns.every(t => t >= -90 - 1e-9 && t <= 90 + 1e-9));
    assert.ok(Math.min(...turns) < -80 && Math.max(...turns) > 80, Math.min(...turns) + ' ' + Math.max(...turns));
  }));

test('PA27 under forces 10 and 60 updates a second give the same particles: exactly with a vortex, within the step otherwise', async () =>
  fixture(({ make }) => {
    const base = { rate: 43.7, lifetime: 2, speed: [20, 80], angle: [0, 360], maxParticles: 4096, seed: 27 };
    const run = (options, steps, seconds) => {
      const emitter = make({ ...base, ...options });
      emitter.x = 100;
      emitter.y = 50;
      for (let i = 0; i < steps; i++) emitter.update(seconds);
      return sortedBy(
        emitter.particles().map(p => ({ age: p.age * 2, x: p.x - 100, y: p.y - 50, vx: p.vx, vy: p.vy })),
        'age'
      );
    };
    const rates = options => [
      [run(options, 25, 0.1), 0.1],
      [run(options, 150, 1 / 60), 1 / 60]
    ];
    const circle = { shape: { kind: 'circle', radius: 5 } };
    // A vortex alone carries each particle round exactly: at either rate it is the particle the same seed gives without
    // it, turned by 90 degrees for each second of its age, its place about the emitter and its velocity alike.
    const plain = run(circle, 25, 0.1);
    for (const [list, seconds] of rates({ ...circle, vortex: { strength: 90 } })) {
      assert.equal(list.length, plain.length);
      list.forEach((p, i) => {
        const q = plain[i],
          [x, y] = rotated(q.x, q.y, 90 * q.age),
          [vx, vy] = rotated(q.vx, q.vy, 90 * q.age),
          label = ' of ' + i + ' at steps of ' + seconds;
        near(p.age, q.age, 'age' + label);
        near(p.x, x, 'x' + label);
        near(p.y, y, 'y' + label);
        near(p.vx, vx, 'vx' + label);
        near(p.vy, vy, 'vy' + label);
      });
    }
    // A radial acceleration alone keeps each particle from a point on its way out, and adds to its speed exactly. It is
    // farther out than the smooth path by at most half the acceleration times its age times the step, as under gravity.
    const point = run({}, 25, 0.1);
    for (const [list, seconds] of rates({ radialAcceleration: 150 })) {
      assert.equal(list.length, point.length);
      list.forEach((p, i) => {
        const q = point[i],
          speed = Math.hypot(q.vx, q.vy),
          reach = Math.hypot(p.x, p.y),
          smooth = speed * q.age + (150 * q.age * q.age) / 2,
          label = ' of ' + i + ' at steps of ' + seconds;
        near(Math.hypot(p.vx, p.vy), speed + 150 * q.age, 'speed' + label);
        near((p.vx * q.vy - p.vy * q.vx) / speed, 0, 'on its way' + label);
        near((p.x * q.y - p.y * q.x) / Math.max(reach, 1), 0, 'along its way' + label);
        assert.ok(reach >= smooth - 1e-9 && reach <= smooth + (150 * q.age * seconds) / 2 + 1e-9, 'reach' + label);
      });
    }
    // All of them with gravity and drag: born at the same moments at either rate, and the places spread alike. Each force
    // is applied once a step, as gravity is, so a particle whose way out turns fast may end some way from its twin.
    const all = {
      ...circle,
      radialAcceleration: [40, 120],
      tangentialAcceleration: [-60, 60],
      vortex: { strength: [30, 90], radius: 150 },
      gravity: { x: 0, y: 30 },
      drag: 0.4
    };
    const [[slow], [fast]] = rates(all);
    assert.equal(slow.length, fast.length);
    assert.ok(slow.length > 60, String(slow.length));
    const apart = [];
    for (let i = 0; i < slow.length; i++) {
      near(slow[i].age, fast[i].age, 'age ' + i);
      for (const key of ['x', 'y', 'vx', 'vy'])
        assert.ok(Number.isFinite(slow[i][key]) && Number.isFinite(fast[i][key]));
      apart.push(
        Math.hypot(slow[i].x - fast[i].x, slow[i].y - fast[i].y) / Math.max(1, Math.hypot(fast[i].x, fast[i].y))
      );
    }
    // How far they are from the emitter is distributed alike, and half of them lie within an eighth of that distance of
    // their twins.
    const reach = list => list.map(p => Math.hypot(p.x, p.y));
    assert.ok(distance(reach(slow), reach(fast)) < 0.1, 'reach ' + distance(reach(slow), reach(fast)));
    near(mean(reach(slow)), mean(reach(fast)), 'mean reach', 0.03 * mean(reach(fast)));
    const middle = [...apart].sort((a, b) => a - b)[apart.length >> 1];
    assert.ok(middle < 0.125, 'half within ' + middle);
    // A particle due inside a step is moved under the forces for the rest of it, as one burst then and updated.
    const options = {
      lifetime: 10,
      speed: [40, 90],
      angle: [0, 360],
      radialAcceleration: [10, 60],
      tangentialAcceleration: [-40, 40],
      vortex: { strength: [-120, 120], radius: 200 },
      gravity: { x: 5, y: 20 },
      drag: 0.5,
      seed: 8
    };
    const emitted = make({ ...options, rate: 2 }),
      burst = make({ ...options, running: false });
    emitted.x = burst.x = 30;
    emitted.y = burst.y = -20;
    emitted.update(1);
    burst.burst(1);
    burst.update(0.5);
    burst.burst(1);
    assert.deepEqual(emitted.particles(), burst.particles());
  }));

test('PA28 forces left out or of nothing change nothing; ranged forces pick from a sequence of their own and leave the rest', async () =>
  fixture(({ texture, make }) => {
    const options = {
      rate: 120,
      lifetime: [0.2, 0.9],
      speed: [10, 90],
      angle: [180, 360],
      gravity: { x: 3, y: 50 },
      drag: 0.6,
      shape: { kind: 'rectangle', width: 30, height: 8 },
      startScale: [0.5, 2],
      endScale: [0, 1],
      startColor: 0xffaa00,
      endColor: 0x2040ff,
      rotation: [0, 360],
      spin: [-90, 90],
      alignToDirection: true,
      maxParticles: 200,
      seed: 28
    };
    const drive = emitter => {
      for (const seconds of [0.016, 0.1, 0.033, 0.25, 0.016]) emitter.update(seconds);
      emitter.x = 40;
      emitter.burst(30);
      emitter.burstAtMany([
        { x: -10, y: 5, count: 7 },
        { x: 60, y: -5, count: 3 }
      ]);
      for (const seconds of [0.05, 0.4, 0.016]) emitter.update(seconds);
    };
    // Forces of nothing give what no forces give, to the last bit of the mesh.
    const plain = make(options),
      none = make({
        ...options,
        radialAcceleration: 0,
        tangentialAcceleration: [0, 0],
        vortex: { strength: 0, radius: 40 }
      });
    drive(plain);
    drive(none);
    assertSameEmission(plain, none);
    // Forces with ranges change how the particles move, not what they are born with, nor when they are born and die.
    const ranged = {
      radialAcceleration: [-50, 50],
      tangentialAcceleration: [-80, 80],
      vortex: { strength: [-180, 180], radius: 60 }
    };
    const still = { ...options, running: false },
      bare = make(still),
      forced = make({ ...still, ...ranged }),
      twin = make({ ...still, ...ranged });
    for (const emitter of [bare, forced, twin]) emitter.burst(64);
    assert.deepEqual(forced.particles(), bare.particles());
    const unmoved = list => list.map(p => [p.age, p.scale, p.alpha, p.color, p.rotation]);
    for (const seconds of [0.05, 0.1, 0.2]) {
      for (const emitter of [bare, forced, twin]) emitter.update(seconds);
      assert.deepEqual(unmoved(forced.particles()), unmoved(bare.particles()), 'after ' + seconds);
    }
    assert.ok(
      forced.particles().some((p, i) => Math.abs(p.x - bare.particles()[i].x) > 1),
      'the forces moved the particles'
    );
    // The same seed, the same particles. Where nothing else is picked, another seed picks other forces alone.
    assert.deepEqual(twin.particles(), forced.particles());
    const fixed = { running: false, lifetime: 5, speed: 50, angle: 270, ...ranged },
      other = make({ ...fixed, seed: 29 }),
      same = make({ ...fixed, seed: 28 }),
      kin = make({ ...fixed, seed: 28 });
    for (const emitter of [other, same, kin]) {
      emitter.burst(8);
      emitter.update(0.5);
    }
    assert.deepEqual(same.particles(), kin.particles());
    assert.notDeepEqual(other.particles(), same.particles());
    // Running, they are born and die alike, with forces or without.
    const flowing = make(options),
      pushed = make({ ...options, ...ranged });
    for (let i = 0; i < 40; i++) {
      flowing.update(0.03);
      pushed.update(0.03);
    }
    assert.deepEqual(pushed.snapshot(), flowing.snapshot());
    assert.deepEqual(unmoved(sortedBy(pushed.particles(), 'age')), unmoved(sortedBy(flowing.particles(), 'age')));
    // What is refused, and what is allowed.
    for (const bad of [
      { radialAcceleration: NaN },
      { radialAcceleration: [2, 1] },
      { radialAcceleration: '1' },
      { radialAcceleration: [1] },
      { tangentialAcceleration: [NaN, 1] },
      { tangentialAcceleration: Infinity },
      { vortex: 7 },
      { vortex: null },
      { vortex: [90] },
      { vortex: {} },
      { vortex: { strength: NaN } },
      { vortex: { strength: [1, 0] } },
      { vortex: { strength: 1, radius: 0 } },
      { vortex: { strength: 1, radius: -1 } },
      { vortex: { strength: 1, radius: Infinity } },
      { vortex: { strength: 1, radius: '5' } }
    ])
      assert.throws(
        () => createParticleEmitter({ texture, ...bad }),
        coded('PARTICLE_OPTIONS_INVALID'),
        JSON.stringify(bad)
      );
    for (const good of [
      { radialAcceleration: -1e6 },
      { tangentialAcceleration: [-5, 5] },
      { vortex: { strength: -720 } },
      { vortex: { strength: [0, 0], radius: 1e-6 } }
    ])
      assert.equal(make(good).state, 'active', JSON.stringify(good));
  }));

test('PA29 at the centre a particle takes the way it moves as its way out; at rest there no force moves it', async () =>
  fixture(({ make }) => {
    // At rest where it was born, no force has a way to push it: it stays, and nothing is not a number.
    const rest = make({
      running: false,
      speed: 0,
      lifetime: 100,
      radialAcceleration: 100,
      tangentialAcceleration: 100,
      vortex: { strength: 90, radius: 50 }
    });
    rest.x = 7;
    rest.y = -3;
    rest.burst(3);
    for (let i = 0; i < 20; i++) rest.update(0.1);
    for (const p of rest.particles()) {
      near(p.x, 7, 'x', 0);
      near(p.y, -3, 'y', 0);
      near(p.vx, 0, 'vx', 0);
      near(p.vy, 0, 'vy', 0);
    }
    assert.ok(Array.from(meshOf(rest).geometry.positions).every(Number.isFinite));
    // Pulled back through the centre: in steps of an eighth of a second every value is exact. Each time it is at the
    // centre its way out is the way it moves, so the pull goes on through it; it comes to rest at the centre and stays.
    const swing = make({ running: false, speed: 64, angle: 0, lifetime: 100, radialAcceleration: -128 });
    swing.x = 16;
    swing.y = -8;
    swing.burst(1);
    const places = [],
      speeds = [];
    for (let i = 0; i < 20; i++) {
      swing.update(0.125);
      const p = swing.particles()[0];
      places.push(p.x - 16);
      speeds.push(p.vx);
      near(p.y, -8, 'y at step ' + i, 0);
      near(p.vy, 0, 'vy at step ' + i, 0);
    }
    assert.deepEqual(places, [6, 10, 12, 12, 10, 6, 0, -4, -6, -6, -4, 0, 2, 2, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(speeds, [48, 32, 16, 0, -16, -32, -48, -32, -16, 0, 16, 32, 16, 0, -16, 0, 0, 0, 0, 0]);
    // Many born at the centre and moving, under all the forces at once: every value stays a number.
    const busy = make({
      rate: 200,
      speed: [0, 60],
      angle: [0, 360],
      lifetime: 3,
      radialAcceleration: [-300, 300],
      tangentialAcceleration: [-300, 300],
      vortex: { strength: [-360, 360], radius: 30 },
      seed: 29
    });
    for (let i = 0; i < 90; i++) busy.update(i % 3 === 0 ? 0.1 : 1 / 60);
    assert.ok(busy.alive > 100);
    for (const p of busy.particles()) for (const key of ['x', 'y', 'vx', 'vy']) assert.ok(Number.isFinite(p[key]), key);
    assert.ok(Array.from(meshOf(busy).geometry.positions).every(Number.isFinite));
  }));
