// SPDX-License-Identifier: Apache-2.0
// Exercise the published CPU entry, including a real instance and a ray hit, without a renderer.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';

const rock = { kind: 'granite', size: [2, 2, 2], spacingCm: 150, weight: 1 };
const soil = { heightCm: -150, density: 1000 };
const options = { seed: 0, layer: 'oak', version: 'v1', cellCm: 275, rocks: [rock], sample: () => soil };
const compare = (a, b) => a.j - b.j || a.i - b.i;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' vs ' + b);
const invalid = e => e instanceof W.World3DError && e.code === 'WORLD3D_INPUT_INVALID';
const fit = { x: -3.2, z: 1.8, size: [3.7, 0.75, 0.44], yaw: 1.27, burial: 0.24 };

test('the rotated non-uniform footprint sits on a plane at the requested burial', () => {
  const heightAt = (x, z) => -4 + 0.27 * x - 0.17 * z;
  const { position, rotation } = W.fitRock3D({ ...fit, heightAt });
  const normal = W.vec3TransformQuat([], [0, 1, 0], rotation);
  close(Math.hypot(...rotation), 1);
  close(normal[0] / normal[1], -0.27);
  close(normal[2] / normal[1], 0.17);
  close(position[0], fit.x);
  close(position[2], fit.z);
  close((position[1] - heightAt(fit.x, fit.z)) * normal[1], (0.5 - fit.burial) * fit.size[1]);
  const flat = W.fitRock3D({ ...fit, heightAt: () => -1.65 });
  close(flat.position[1], -1.65 + (0.5 - fit.burial) * fit.size[1]);
});

test('limiting tilt on uneven terrain still seats the downhill side', () => {
  const heightAt = (x, z) => Math.sin(x * 0.45) + z * 0.7;
  for (const maxTilt of [0, 0.14]) {
    const { position, rotation } = W.fitRock3D({ ...fit, heightAt, maxTilt });
    close(W.vec3TransformQuat([], [0, 1, 0], rotation)[1], Math.cos(maxTilt));
    let least = Infinity;
    for (const [i, j] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ]) {
      const seat = [(i * fit.size[0]) / 4, (fit.burial - 0.5) * fit.size[1], (j * fit.size[2]) / 4];
      const [x, y, z] = W.vec3TransformQuat([], seat, rotation);
      const depth = heightAt(position[0] + x, position[2] + z) - (position[1] + y);
      assert.ok(depth >= -1e-10);
      least = Math.min(least, depth);
    }
    close(least, 0);
  }
});

test('100 seeds give identical records across non-aligned tiles in either order', () => {
  const rocks = [
    rock,
    { ...rock, kind: 'basalt', size: [1, 2.4, 1], spacingCm: 320, habitat: { ledge: [0, 1, 1] } },
    { ...rock, kind: 'cobble', size: [0.25, 0.1, 0.18], spacingCm: 40 },
    { ...rock, kind: 'sandstone', size: [2.4, 0.75, 1], spacingCm: 250 }
  ];
  const sample = (x, z) => ({ heightCm: Math.round((x + z) / 10), density: 850, ledge: +(x > z) });
  const tiles = [
    [-1, -1],
    [0, -1],
    [-1, 0],
    [0, 0]
  ];
  const kinds = new Set();
  let count = 0;
  for (let seed = 0; seed < 100; seed++) {
    const plan = W.createRockPlan3D({ ...options, seed, rocks, sample });
    const all = plan.region(-17, -17, 34, 34);
    count += all.length;
    const shuffled = W.createRockPlan3D({ ...options, seed, rocks: [...rocks].reverse(), sample });
    assert.deepEqual(shuffled.region(-17, -17, 34, 34), all);
    for (const order of [tiles, [...tiles].reverse()]) {
      const parts = order.flatMap(([i, j]) => plan.tile(i, j, 17));
      assert.deepEqual(parts.sort(compare), all, 'seed ' + seed);
    }
    assert.equal(new Set(all.map(p => p.id)).size, all.length);
    assert.deepEqual(plan.at(all[0].id), all[0]);
    assert.deepEqual(
      plan.query(0, 0, 12),
      all.filter(({ position: [x, , z] }) => x * x + z * z <= 144)
    );
    for (const p of all) {
      kinds.add(p.kind);
      if (p.kind === 'basalt') assert.ok(p.position[0] > p.position[2]);
    }
  }
  assert.equal(count, 7082);
  assert.deepEqual(kinds, new Set(rocks.map(r => r.kind)));
});

test('a previously published grove seed keeps its channels and the rock has its own stable ID', () => {
  // Match the existing three-candidate grove fixture. Zero density keeps support heights available.
  const three = new Map([
    [-231, -200],
    [328, 196],
    [650, 192]
  ]);
  const sample = (x, z) => (three.get(x) === z ? soil : { ...soil, density: 0 });
  const rules = { ...options, sample, rocks: [{ ...rock, spacingCm: 700 }] };
  const plan = W.createRockPlan3D(rules);
  const points = plan.region(-4, -4, 12, 8);
  assert.equal(points.length, 1);
  const [p] = points;
  assert.equal(p.id, 'rock:0:v1:oak:2:0:0');
  assert.equal(p.variant, 690140575);
  assert.equal(p.scale, 0.964);
  assert.deepEqual(p.tint, [0.977, 0.977, 0.977]);
  close(p.rotation[1], Math.sin((2429 * Math.PI) / 3600));
  close(p.position[1], -1.5 + 0.4 * p.scale);
  assert.deepEqual(plan.query(6.5, 1.92, 0), points);
  assert.deepEqual(plan.at(p.id), p);
  assert.equal(plan.at('0:v1:oak:2:0:0'), undefined);
  assert.equal(plan.at(p.id + '0'), undefined);
  assert.equal(W.createRockPlan3D({ ...rules, version: 'v2' }).at(p.id), undefined);
  const grove = W.createGrovePlan3D({
    ...options,
    sample,
    species: [{ kind: 'elm', spacingCm: 700, weight: 1, ages: [{ age: 25, weight: 1 }] }]
  });
  assert.deepEqual(grove.region(-4, -4, 12, 8), [
    {
      id: '0:v1:oak:2:0:0',
      i: 2,
      j: 0,
      x: 650,
      y: -150,
      z: 192,
      rank: 3868384384,
      spacing: 700,
      kind: 'elm',
      age: 25,
      heading: 2429,
      scale: 964,
      tint: 977,
      variant: 690140575
    }
  ]);
});

test('unknown neighbours and missing supports defer publication, bare ground excludes placement', () => {
  const reference = W.createRockPlan3D(options).tile(0, 0, 16);
  const anchor = reference[0];
  const [x, , z] = anchor.position;
  const missing = e => e instanceof W.RockTerrainUnavailable3D && e.code === 'WORLD3D_RESOURCE_FAILED';
  assert.throws(() => W.fitRock3D({ ...fit, heightAt: () => undefined }), missing);
  const halo = W.createRockPlan3D({ ...options, sample: x => (x < 0 ? undefined : soil) });
  assert.throws(() => halo.tile(0, 0, 16), missing);
  assert.deepEqual(W.createRockPlan3D({ ...options, sample: () => null }).tile(0, 0, 16), []);

  // Pick a support away from the anchor and every neighbouring grid candidate.
  const samples = [];
  const survey = W.createRockPlan3D({
    ...options,
    sample: (a, b) => {
      samples.push([a, b]);
      return soil;
    }
  });
  assert.deepEqual(survey.at(anchor.id), anchor);
  const [u, v] = samples.at(-1);
  assert.ok(u !== Math.round(x * 100) || v !== Math.round(z * 100));
  assert.equal(samples.filter(([a, b]) => a === u && b === v).length, 1);
  let patch;
  const plan = W.createRockPlan3D({ ...options, sample: (a, b) => (a === u && b === v ? patch : soil) });
  assert.throws(
    () => plan.tile(0, 0, 16),
    e => missing(e) && e.x === u / 100 && e.z === v / 100
  );
  patch = null;
  assert.equal(plan.at(anchor.id), undefined);
  patch = soil;
  assert.deepEqual(plan.tile(0, 0, 16), reference);
});

test('a real rock geometry is picked by its mass slot and can be hidden', () => {
  const geometry = W.createRockGeometry3D({ kind: rock.kind, detail: 1 });
  const material = W.createStandardMaterial3D({});
  try {
    const scene = new W.Scene3D();
    const [p] = W.createRockPlan3D(options).tile(0, 0, 16);
    const mass = W.createMassInstances3D({ levels: [{ geometry, material }], capacity: 1 });
    mass.setInstance(0, p.position, p.rotation, p.scale, p.tint);
    scene.addChild(mass);
    const [x, y, z] = p.position;
    const ray = new W.Raycaster3D().set([x, y + 4, z], [0, -1, 0]);
    const hits = () => ray.intersect(scene, { firstHitOnly: true });
    assert.equal(hits()[0].instanceId, 0);
    mass.setVisible(0, false);
    assert.equal(hits().length, 0);
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

test('all four rock families straddle a sloping seabed at every detail level', () => {
  const heightAt = (x, z) => 0.19 * x - 0.23 * z - 1.65;
  for (const kind of ['granite', 'basalt', 'sandstone', 'cobble']) {
    for (const seed of [0, 1, 431, 0xffffffff]) {
      const size = kind === 'cobble' ? [0.23, 0.07, 0.14] : [3.45, 1.25, 1.05];
      const { position, rotation } = W.fitRock3D({ x: 4.7, z: -1.3, yaw: seed % 5, size, heightAt });
      for (const detail of [0, 1, 2, 3]) {
        const model = W.createRockGeometry3D({ kind, seed, detail });
        try {
          const vertices = model.getAttribute('position').data;
          const offset = [0, 0, 0];
          let below = false,
            above = false;
          for (let i = 0; i < vertices.length; i += 3) {
            for (let j = 0; j < 3; j++) offset[j] = (vertices[i + j] * size[j]) / 2;
            W.vec3TransformQuat(offset, offset, rotation);
            const base = heightAt(position[0] + offset[0], position[2] + offset[2]);
            const clearance = position[1] + offset[1] - base;
            if (clearance < 0) below = true;
            if (clearance > 0) above = true;
          }
          assert.ok(above && below, [kind, seed, detail].join('/'));
        } finally {
          model.dispose();
        }
      }
    }
  }
});

test('the plan snapshots dimensions and selection rules, and bounds work before sampling', () => {
  const size = [...rock.size];
  const rule = { ...rock, size };
  let calls = 0;
  const sample = () => {
    calls++;
    return soil;
  };
  const plan = W.createRockPlan3D({ ...options, sample, rocks: [rule] });
  assert.throws(
    () => plan.region(0, 0, 10000, 10000),
    e => e.code === 'WORLD3D_BUDGET'
  );
  assert.equal(calls, 0);
  const before = plan.region(-13, -15, 37, 37);
  size[1] = 71;
  rule.kind = 'cobble';
  rule.weight = 0;
  assert.deepEqual(plan.region(-13, -15, 37, 37), before);
  for (let n = 0; n < before.length; n++) {
    const [x, , z] = before[n].position;
    for (let i = 0; i < n; i++) {
      const [u, , v] = before[i].position;
      assert.ok(Math.hypot(x - u, z - v) >= rock.spacingCm / 100 - 1e-10);
    }
  }
});

test('invalid dimensions, angles, heights and habitat rules are rejected before use', () => {
  for (const change of [
    { size: [1, 0, 1] },
    { maxTilt: -1 },
    { yaw: NaN },
    { burial: 1.1 },
    { heightAt: () => Infinity }
  ])
    assert.throws(() => W.fitRock3D({ ...fit, heightAt: () => 0, ...change }), invalid);
  for (const rocks of [[rock, rock], [{ ...rock, kind: 'clay' }], [{ ...rock, spacingCm: 9999 }], []])
    assert.throws(() => W.createRockPlan3D({ ...options, rocks }), invalid);
});
