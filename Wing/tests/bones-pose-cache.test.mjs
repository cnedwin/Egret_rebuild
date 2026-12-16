// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharedGeometry2D } from '../vendor/egret2d/egret2d.mjs';
import { createBonesPlayer, createBonesPoseCache, createBonesRig } from '../public/runtime/egret-bones.mjs';

function rig() {
  const wing = { width: 16, height: 16 };
  return createBonesRig(
    {
      format: 'egret.bones/1',
      skeleton: { width: 16, height: 16 },
      bones: [{ name: 'root' }, { name: 'tip', parent: 'root', x: 2 }],
      slots: [{ name: 'part', bone: 'tip', attachment: 'wing' }],
      skins: [
        { name: 'default', attachments: { part: { wing, other: { ...wing, path: 'wing', x: 3 } } } },
        { name: 'red', attachments: { part: { wing: { ...wing, color: 'ff0000ff' } } } }
      ],
      events: { tap: {} },
      expressions: { lean: { bones: { tip: { x: 4 } } } },
      animations: {
        lift: { bones: { root: { translatex: [{}, { time: 1, value: 16 }] } }, events: [{ time: 0.25, name: 'tap' }] },
        drop: { bones: { tip: { translatey: [{}, { time: 1, value: -16 }] } } }
      }
    },
    'wing.png\nsize: 16,16\nwing\nbounds:0,0,16,16\n'
  );
}

// A builder may retain neither mutable pose arrays nor an actor's texture lease.
function geometry(pose) {
  const draw = pose.draws[0];
  return createSharedGeometry2D({
    positions: draw.positions,
    uvs: draw.uvs,
    indices: draw.triangles,
    lightColors: new Float32Array(Array(4).fill(draw.color).flat()),
    darkColors: new Float32Array(12)
  });
}

test('only identical local sample times, clips, skins and output modes share a frame', () => {
  const compiled = rig();
  const a = createBonesPlayer(compiled),
    b = createBonesPlayer(compiled),
    gpu = createBonesPlayer(compiled, { gpu: true });
  const cache = createBonesPoseCache(compiled, geometry);
  for (const actor of [a, b, gpu]) actor.play('lift');
  assert.equal(a.update(1.25).length, 2);
  const first = cache.sample(a);
  assert.deepEqual(b.update(0.125), []);
  assert.notEqual(cache.sample(b), first);
  assert.equal(b.update(0.125).length, 1);
  assert.equal(cache.sample(b), first);
  assert.equal(a.time, 1.25);
  assert.equal(b.time, 0.25);
  assert.deepEqual(a.update(0), []);
  assert.deepEqual(b.update(0), []);
  const own = a.pose();
  own.bones[0].x = 99;
  own.draws[0].positions.fill(99);
  assert.deepEqual(geometry(b.pose()), first);
  assert.deepEqual(geometry(a.pose()), first);
  assert.ok(Object.isFrozen(first));
  assert.throws(() => {
    first.positions[0] = 99;
  }, TypeError);
  gpu.update(0.25);
  assert.notEqual(cache.sample(gpu), first);
  b.setSkin('red');
  const red = cache.sample(b);
  assert.notDeepEqual(red.lightColors, first.lightColors);
  b.setSkin('default');
  assert.equal(cache.sample(b), first);
  b.play('drop', { mix: 0 });
  b.update(0.25);
  assert.notDeepEqual(cache.sample(b).positions, first.positions);
  b.play('lift', { mix: 0 });
  b.update(0.25 + 2 ** -25);
  assert.notEqual(cache.sample(b), first);
  assert.equal(cache.sample(a), first);
  assert.throws(() => cache.sample(createBonesPlayer(rig())), TypeError);
  a.dispose();
  assert.throws(() => cache.sample(a), TypeError);
  b.play('lift', { mix: 0, restart: true });
  b.update(0.25);
  assert.equal(cache.sample(b), first);
});

test('fades, interruptions, timed expressions, wardrobe, masks, constraints and custom samplers bypass sharing', () => {
  const compiled = rig();
  let builds = 0;
  const cache = createBonesPoseCache(compiled, pose => {
    builds++;
    return geometry(pose);
  });
  const a = createBonesPlayer(compiled);
  a.play('lift');
  a.update(0.25);
  const first = cache.sample(a);
  function unshared(actor) {
    const expected = geometry(actor.pose());
    const before = builds;
    const actual = cache.sample(actor);
    assert.deepEqual(actual, expected);
    assert.notEqual(cache.sample(actor), actual);
    assert.equal(builds, before + 2);
  }
  assert.ok(a.setAttachment('part', 'other'));
  unshared(a);
  assert.ok(a.setAttachment('part', undefined));
  assert.equal(cache.sample(a), first);
  assert.ok(a.setLayers([{ animation: 'drop', time: 0.5, mask: ['tip'] }]));
  unshared(a);
  assert.ok(a.setLayers(null));
  assert.ok(
    a.setConstraints([
      { type: 'offset', bone: 'tip', x: 6 },
      { type: 'spring', bone: 'tip' }
    ])
  );
  unshared(a);
  assert.ok(a.setConstraints(null));
  assert.equal(cache.sample(a), first);
  assert.ok(a.setExpression('lean', 0.125));
  unshared(a);
  a.update(0.125);
  const next = cache.sample(a);
  assert.equal(cache.sample(a), next);
  a.play('drop', { mix: 0.5 });
  a.update(0.125);
  unshared(a);
  a.play('lift', { mix: 0.5 });
  a.update(0.25);
  unshared(a);
  a.update(0.25);
  assert.equal(cache.sample(a), cache.sample(a));
  let customCalls = 0;
  const custom = createBonesPlayer(compiled, {
    samplePose(r, options) {
      customCalls++;
      return r.pose({ ...options, skin: 'red' });
    }
  });
  custom.play('lift');
  custom.update(0.25);
  unshared(custom);
  assert.equal(customCalls, 3);
  assert.deepEqual(cache.stats(), { hits: 4, misses: 3, bypasses: 14, size: 3 });
});

test('history is bounded, retains no failed build, mutable pose or oversized result, and can be cleared', () => {
  const compiled = rig();
  const a = createBonesPlayer(compiled);
  a.play('lift');
  for (const capacity of [0, 1.5, 33, NaN, Infinity])
    assert.throws(() => createBonesPoseCache(compiled, geometry, { capacity }), RangeError);
  assert.throws(() => createBonesPoseCache(compiled), TypeError);
  for (const build of [pose => pose, pose => Object.freeze(pose), () => Object.freeze({ logicalByteLength: 131073 })]) {
    const cache = createBonesPoseCache(compiled, build);
    assert.notEqual(cache.sample(a), cache.sample(a));
    assert.equal(cache.stats().size, 0);
  }
  let fail = true;
  const cache = createBonesPoseCache(
    compiled,
    pose => {
      if (fail) throw new Error('rejected geometry');
      return geometry(pose);
    },
    { capacity: 2 }
  );
  assert.throws(() => cache.sample(a), /rejected geometry/);
  assert.equal(cache.stats().size, 0);
  fail = false;
  const first = cache.sample(a);
  assert.equal(cache.sample(a), first);
  for (let i = 0; i < 2; i++) {
    a.update(0.25);
    cache.sample(a);
  }
  assert.equal(cache.stats().size, 2);
  a.update(0.5);
  const fresh = cache.sample(a);
  assert.notEqual(fresh, first);
  assert.deepEqual(fresh, first);
  cache.clear();
  assert.deepEqual(cache.stats(), { hits: 0, misses: 0, bypasses: 0, size: 0 });
  assert.notEqual(cache.sample(a), fresh);
});

test('24 players one tick apart retain the exact earlier sample across wraps and evictions', () => {
  const compiled = rig();
  const cache = createBonesPoseCache(compiled, geometry);
  const actors = Array.from({ length: 24 }, (_, i) => {
    const actor = createBonesPlayer(compiled);
    actor.play('lift');
    actor.update(i / 64);
    return actor;
  });
  for (let tick = 1; tick <= 48; tick++)
    for (const actor of actors) {
      actor.update(1 / 64);
      assert.deepEqual(cache.sample(actor), geometry(actor.pose()));
    }
  const misses = actors.length + 47;
  assert.deepEqual(cache.stats(), { hits: actors.length * 48 - misses, misses, bypasses: 0, size: 32 });
});

test('setup lookups, skin fallback and separate RGB and alpha tracks never share writable draw arrays', () => {
  const compiled = createBonesRig(
    {
      format: 'egret.bones/1',
      skeleton: {},
      bones: [{ name: 'root' }],
      slots: [{ name: 'part', bone: 'root', attachment: 'wing' }],
      skins: [
        {
          name: 'default',
          attachments: {
            part: { wing: { width: 16, height: 16 }, other: { path: 'wing', width: 16, height: 16, x: 2 } }
          }
        },
        { name: 'red', attachments: { part: { wing: { width: 16, height: 16, color: 'ff0000ff' } } } }
      ],
      animations: {
        tint: {
          slots: {
            part: {
              rgb: [{ time: 0.25, color: '00ff00' }],
              alpha: [{ time: 0.5, value: 0.25 }],
              attachment: [
                { time: 0.25, name: 'other' },
                { time: 0.75, name: null }
              ]
            }
          }
        }
      }
    },
    'wing.png\nsize: 16,16\nwing\nbounds:0,0,16,16\n'
  );
  const sample = (time, skin = 'default') => compiled.pose({ animation: 'tint', time, skin }).draws[0];
  const initial = sample(0);
  assert.deepEqual(initial.color, [1, 1, 1, 1]);
  assert.deepEqual(sample(0, 'red').color, [1, 0, 0, 1]);
  assert.deepEqual(sample(0.25, 'red').color, [0, 1, 0, 1]);
  const painted = sample(0.5);
  assert.equal(painted.attachment, 'other');
  assert.deepEqual(painted.color, [0, 1, 0, 0.25]);
  assert.equal(sample(0.75), undefined);
  for (const d of [initial, painted]) for (const field of ['color', 'positions', 'uvs', 'triangles']) d[field].fill(99);
  assert.deepEqual(sample(0).color, [1, 1, 1, 1]);
  assert.deepEqual(sample(0.5, 'red').color, [0, 1, 0, 0.25]);
  for (const t of [0, 0.5])
    for (const field of ['positions', 'uvs', 'triangles']) assert.ok(!sample(t)[field].includes(99));
});
