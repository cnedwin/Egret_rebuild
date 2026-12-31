// SPDX-License-Identifier: Apache-2.0
// The public CPU entry is enough to query a world before any terrain tile or camera exists.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGrovePlan3D, GROVE3D_LIMITS, GroveTerrainUnavailable3D, World3DError } from '@egret/engine/world3d';

const tree = { kind: 'elm', spacingCm: 610, weight: 1, ages: [{ age: 25, weight: 1 }] };
const soil = { heightCm: -150, density: 1000 };
const base = { seed: 0, layer: 'oak', version: 'v1', cellCm: 275, species: [tree], sample: () => soil };
const order = (a, b) => a.j - b.j || a.i - b.i;
const invalid = error => error instanceof World3DError && error.code === 'WORLD3D_INPUT_INVALID';

test('fixed channels and neighbour priority include a candidate that itself loses', () => {
  // A and C are far enough apart. B beats A and loses to C. A greedy pass that first removes B would admit A.
  const three = new Map([
    [-231, -200],
    [328, 196],
    [650, 192]
  ]);
  const plan = createGrovePlan3D({
    ...base,
    species: [{ ...tree, spacingCm: 700 }],
    sample: (x, z) => (three.get(x) === z ? soil : null)
  });
  const c = {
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
  };
  assert.equal(plan.prefix, '0:v1:oak:');
  assert.deepEqual(plan.region(-4, -4, 12, 8), [c]);
  assert.deepEqual(plan.at(c.id), c);
  assert.equal(plan.at(plan.prefix + '-1:-1:0'), undefined);
  assert.equal(plan.at(plan.prefix + '1:0:0'), undefined);
  assert.deepEqual(plan.region(-2.31, -2, 0.01, 0.01), []);
  assert.deepEqual(plan.query(6.47, 1.88, 0.05), [c]);
  assert.deepEqual(plan.query(6.47, 1.88, 0.04), []);
  assert.deepEqual(plan.query(6.5, 1.92, 0), [c]);
  assert.deepEqual(plan.region(6.5, 1.92, 0.01, 0.01), [c]);
  assert.deepEqual(plan.region(5.5, 1.92, 1, 1), []);
  assert.deepEqual(plan.region(6.5, 0.92, 1, 1), []);
});

test('negative non-aligned tiles agree with the whole region and unloaded-area queries', () => {
  const plan = createGrovePlan3D({
    ...base,
    species: [
      tree,
      {
        ...tree,
        kind: 'ash',
        weight: 2,
        spacingCm: 315,
        ages: [
          { age: 7, weight: 2 },
          { age: 40, weight: 1 }
        ]
      }
    ]
  });
  const before = plan.query(-6, -19, 40);
  const parts = [
    [0, 0],
    [-1, 0],
    [0, -1],
    [-1, -1]
  ].flatMap(([i, j]) => plan.tile(i, j, 64));
  const whole = plan.region(-64, -64, 128, 128);
  assert.deepEqual(parts.sort(order), whole);
  assert.equal(new Set(parts.map(p => p.id)).size, whole.length);
  assert.deepEqual(new Set(parts.map(p => p.age)), new Set([7, 25, 40]));
  assert.deepEqual(
    before,
    whole.filter(p => (p.x + 600) ** 2 + (p.z + 1900) ** 2 <= 4000 ** 2)
  );
  for (let i = 0; i < whole.length; i++) {
    const a = whole[i];
    assert.deepEqual(plan.at(a.id), a);
    for (let j = 0; j < i; j++) {
      const b = whole[j];
      assert.ok((a.x - b.x) ** 2 + (a.z - b.z) ** 2 >= Math.max(a.spacing, b.spacing) ** 2);
    }
  }
});

test('an unknown neighbour prevents publication, bare ground does not, and retry is stateless', () => {
  let ready = false;
  const incomplete = createGrovePlan3D({ ...base, sample: (x, z) => (x < 0 && !ready ? undefined : soil) });
  const missing = error =>
    error instanceof GroveTerrainUnavailable3D &&
    error instanceof World3DError &&
    error.code === 'WORLD3D_RESOURCE_FAILED' &&
    error.x < 0 &&
    Number.isInteger(error.z);
  assert.throws(() => incomplete.tile(0, 0, 64), missing);
  assert.throws(() => incomplete.query(0, 0, 0), missing);
  assert.throws(() => incomplete.at('0:v1:oak:0:0:0'), missing);
  const known = createGrovePlan3D(base);
  assert.deepEqual(incomplete.query(30, 30, 2), known.query(30, 30, 2));
  ready = true;
  assert.deepEqual(incomplete.tile(0, 0, 64), known.tile(0, 0, 64));
  assert.deepEqual(createGrovePlan3D({ ...base, sample: () => null }).tile(-1, 0), []);
  assert.deepEqual(createGrovePlan3D({ ...base, sample: () => ({ ...soil, density: 0 }) }).tile(0, 0), []);
});

test('integer habitat bands, age and species order, and caller mutations cannot shift later queries', () => {
  const ages = [
    { age: 3, weight: 1 },
    { age: 20, weight: 4 }
  ];
  const habitat = { wet: [0, 400, 900], rise: [-10, 0, 10] };
  const a = { ...tree, weight: 90, habitat, ages };
  const b = { ...tree, kind: 'pine', weight: 30, habitat: { wet: [500, 700, 1000] } };
  const sample = (x, z) => ({ heightCm: z, density: 868, wet: x > 0 ? 700 : 400, rise: -3 });
  const first = createGrovePlan3D({ ...base, sample, species: [b, a] });
  const previous = first.region(-50, -50, 100, 100);
  assert.deepEqual(new Set(previous.map(p => p.kind)), new Set(['elm', 'pine']));
  assert.ok(previous.every(p => p.y === p.z && (p.x > 0 || p.kind === 'elm')));
  const other = createGrovePlan3D({
    ...base,
    sample,
    species: [{ ...a, ages: [...ages].reverse(), habitat: { rise: habitat.rise, wet: habitat.wet } }, b]
  });
  a.kind = 'ignored';
  habitat.rise[0] = 2;
  ages[0].age = 99;
  const edited = first.region(-50, -50, 100, 100);
  edited[0].x = 0;
  edited.pop();
  assert.deepEqual(first.region(-50, -50, 100, 100), previous);
  assert.deepEqual(other.region(-50, -50, 100, 100), previous);
});

test('stable IDs survive rebuild and caller removals do not admit other candidates', () => {
  const plan = createGrovePlan3D(base);
  const original = plan.query(0, 0, 45);
  const id = original[0].id;
  const removed = new Set([id]);
  const rebuilt = createGrovePlan3D(base);
  const visible = () => rebuilt.query(0, 0, 45).filter(p => !removed.has(p.id));
  assert.deepEqual(visible(), original.slice(1));
  assert.deepEqual(rebuilt.at(id), original[0]);
  removed.delete(id);
  assert.deepEqual(visible(), original);
  for (const other of [{ seed: 1 }, { layer: 'other' }, { version: 'v2' }])
    assert.equal(createGrovePlan3D({ ...base, ...other }).at(id), undefined);
  const never = createGrovePlan3D({ ...base, sample: () => assert.fail('invalid ID reached a sampler') });
  for (const suffix of ['01:0:0', '-0:0:0', '0:0:1', '0:0:0x', '1e2:0:0', '0:1.2:0', '9000000:0:0', ':'])
    assert.equal(never.at(never.prefix + suffix), undefined);
});

test('world limits apply to the search ring, and a query is budgeted before sampling', () => {
  const limit = GROVE3D_LIMITS.maxCoordinateCm;
  let calls = 0;
  const plan = createGrovePlan3D({
    ...base,
    species: [{ ...tree, spacingCm: 1 }],
    sample(x, z) {
      calls++;
      assert.ok(Number.isInteger(x) && Number.isInteger(z) && Math.abs(x) <= limit && Math.abs(z) <= limit);
      return soil;
    }
  });
  assert.throws(
    () => plan.region(0, 0, 511 * 2.75, 511 * 2.75),
    error => error instanceof World3DError && error.code === 'WORLD3D_BUDGET'
  );
  assert.equal(calls, 0);
  for (const x of [-limit / 100, limit / 100 - 10]) {
    const points = plan.region(x, 0, 10, 10);
    assert.ok(points.length > 0);
    for (const p of points) assert.deepEqual(plan.at(p.id), p);
  }
  const full = createGrovePlan3D({
    ...base,
    cellCm: 100,
    species: [{ ...tree, spacingCm: 400 }],
    sample: () => {
      calls++;
      return null;
    }
  });
  calls = 0;
  assert.deepEqual(full.tile(0, 0, 1), []);
  assert.equal(calls, 81);
});

test('a one-centimetre tile can cover the last included point on either axis', () => {
  const plan = createGrovePlan3D({ ...base, cellCm: 10, species: [{ ...tree, spacingCm: 1 }] });
  const edge = GROVE3D_LIMITS.maxCoordinateCm;
  for (const [x, z, i, j] of [
    [edge, 229, 10000000, 22],
    [28, edge, 2, 10000000]
  ]) {
    const point = plan.at(plan.prefix + i + ':' + j + ':0');
    assert.equal(point.x, x);
    assert.equal(point.z, z);
    assert.deepEqual(plan.query(x / 100, z / 100, 0), [point]);
    assert.deepEqual(plan.region(x / 100, z / 100, 0.01, 0.01), [point]);
    assert.deepEqual(plan.tile(x, z, 0.01), [point]);
    assert.deepEqual(plan.region((x - 1) / 100, (z - 1) / 100, 0.01, 0.01), []);
    assert.throws(() => plan.region(x / 100, z / 100, 0.02, 0.02), invalid);
    assert.throws(() => plan.tile(x + 1, z + 1, 0.01), invalid);
  }
});

test('invalid grids, sample data and non-integral indices are rejected', () => {
  for (const patch of [
    { seed: -1 },
    { seed: 2 ** 32 },
    { version: 'bad:name' },
    { layer: '' },
    { sample: null },
    { cellCm: 150 },
    { species: [] },
    { species: [tree, tree] },
    { species: [{ ...tree, weight: 0 }] },
    { species: [{ ...tree, ages: [tree.ages[0], tree.ages[0]] }] },
    { species: [{ ...tree, habitat: { x: [3, 2, 1] } }] },
    { species: [{ ...tree, habitat: { x: [0, , 2] } }] }
  ])
    assert.throws(() => createGrovePlan3D({ ...base, ...patch }), invalid);
  const plan = createGrovePlan3D(base);
  for (const call of [
    () => plan.tile(0.5, 1),
    () => plan.tile(0, 0, 0),
    () => plan.query(0, 0, -0.001),
    () => plan.region(0, 0, 0.001, 1),
    () => plan.query(NaN, 0, 1),
    () => plan.region(0, 0, 1, Infinity),
    () => plan.region(999999, 1, 2, 1)
  ])
    assert.throws(call, invalid);
  for (const sample of [() => ({ ...soil, density: 1001 }), () => ({ ...soil, heightCm: 0.5 })])
    assert.throws(() => createGrovePlan3D({ ...base, sample }).query(0, 0, 1), invalid);
});
