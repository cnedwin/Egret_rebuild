// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';

function actor() {
  const root = new W.Object3D(),
    hand = root.addChild(new W.Bone3D()),
    head = root.addChild(new W.Bone3D());
  hand.name = 'hand';
  head.name = 'head';
  const rig = new W.Skeleton3D([hand, head]);
  const clothes = W.createCharacterAssembly3D(root, rig);
  return { root, hand, head, rig, clothes };
}
const part = (options = {}) => ({ node: new W.Object3D(), ...options });
function coat() {
  const g = new W.Geometry3D();
  g.setAttribute('position', new W.Attribute3D(new Float32Array(9), 3));
  g.setAttribute('joints', new W.Attribute3D(new Uint16Array([0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0]), 4));
  g.setAttribute('weights', new W.Attribute3D(new Float32Array([0.8, 0.2, 0, 0, 1, 0, 0, 0, 0.4, 0.6, 0, 0]), 4));
  return { node: new W.Mesh3D(g), skin: true, jointNames: ['hand', 'head'] };
}
test('Wardrobe keeps a live pose and the original binding across swaps', async () => {
  const { rig, clothes, root, hand } = actor();
  hand.setPosition(1, 2, 3);
  root.updateWorldMatrices();
  rig.update(7);
  const pose = rig.boneMatrices.slice(),
    robe = coat(),
    blade = part({ joint: 'hand' });
  const original = new W.Skeleton3D([new W.Bone3D()]);
  robe.node.bind(original);
  const bind = robe.node.bindMatrix.slice();
  bind[12] = 5;
  assert.equal(await clothes.apply({ robe: { ...robe, bindMatrix: bind }, blade }), true);
  assert.equal(robe.node.parent, root);
  assert.equal(robe.node.skeleton, rig);
  assert.equal(robe.node.bindMatrix[12], 5);
  assert.equal(blade.node.parent, hand);
  assert.deepEqual(rig.boneMatrices, pose);
  assert.equal(rig.version, 1);
  hand.setPosition(4, 5, 6);
  root.updateWorldMatrices();
  rig.update(8);
  assert.equal(blade.node.matrixWorld[12], 4);
  assert.equal(robe.node.skeleton.boneMatrices[12], 4);
  await clothes.equip('robe', null);
  assert.equal(robe.node.parent, undefined);
  assert.equal(robe.node.bindMatrix[12], 0);
  assert.equal(robe.node.skeleton, original);
  assert.equal(clothes.get('blade'), blade.node);
  clothes.dispose();
  assert.equal(blade.node.parent, undefined);
});
test('Layer coverage follows replacements, overlaps and concealed layers without visibility leaks', async () => {
  const { clothes } = actor();
  const base = part(),
    a = part({ hide: ['base'] }),
    b = part({ hide: ['base'] });
  await clothes.apply({ base, a, b });
  assert.equal(base.node.visible, false);
  const next = part();
  await clothes.equip('base', next);
  assert.equal(next.node.visible, false);
  assert.equal(base.node.visible, true);
  await clothes.equip('a', null);
  assert.equal(next.node.visible, false);
  await clothes.equip('c', part({ hide: ['b'] }));
  assert.equal(next.node.visible, true);
  assert.equal(b.node.visible, false);
  await assert.rejects(clothes.equip('base', part({ hide: ['c'] })), W.World3DError);
  assert.equal(clothes.get('base'), next.node);
  const dark = part({ hide: ['base'] });
  dark.node.visible = false;
  await clothes.apply({ b: null, c: null, dark });
  assert.equal(next.node.visible, true);
  clothes.dispose();
  assert.equal(dark.node.visible, false);
});
test('Broken rig order, weights, joints and attachment targets never displace a working outfit', async () => {
  const { clothes, root, head } = actor();
  const old = part();
  await clothes.equip('outer', old);
  const bad = coat();
  bad.node.geometry.getAttribute('joints').data[1] = 2;
  const empty = coat();
  empty.node.geometry.getAttribute('weights').data.fill(0);
  const taken = actor().hand;
  for (const invalid of [
    bad,
    empty,
    { ...coat(), jointNames: ['head', 'hand'] },
    { ...coat(), joint: 'head' },
    { ...coat(), bindMatrix: [1] },
    part({ skin: true }),
    part({ joint: 'unknown' }),
    { node: taken },
    { node: root },
    { node: head }
  ]) {
    await assert.rejects(clothes.equip('outer', invalid), W.World3DError);
    assert.equal(clothes.get('outer'), old.node);
    assert.equal(old.node.parent, root);
  }
  assert.ok(taken.parent);
  assert.throws(() => W.createCharacterAssembly3D(root, actor().rig), W.World3DError);
  head.name = 'hand';
  await assert.rejects(clothes.equip('outer', part({ joint: 'hand' })), W.World3DError);
});
test('A staged outfit never publishes a half-loaded or stale set, independent slots can finish', async () => {
  const { clothes } = actor();
  const old = part();
  await clothes.equip('hat', old);
  const gate = Promise.withResolvers(),
    disposed = [];
  let check;
  const pending = clothes.apply({
    hat: async ({ cancelled, slot }) => {
      assert.equal(slot, 'hat');
      check = cancelled;
      await gate.promise;
      return part({ release: () => disposed.push(1) });
    },
    shoe: part({ release: () => disposed.push(2) })
  });
  await clothes.equip('hand', part({ joint: 'hand' }));
  assert.equal(check(), false);
  assert.equal(clothes.get('hat'), old.node);
  assert.equal(clothes.get('shoe'), undefined);
  const next = part();
  await clothes.equip('shoe', next);
  assert.equal(check(), true);
  assert.equal(await pending, false);
  assert.deepEqual(disposed, [2]);
  gate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(disposed.sort(), [1, 2]);
  assert.equal(clothes.get('shoe'), next.node);
  assert.equal(clothes.get('hat'), old.node);
  await assert.rejects(
    clothes.apply({
      hat: () => {
        throw Error('decode');
      },
      shoe: async () => part({ release: () => disposed.push(3) })
    }),
    /decode/
  );
  assert.deepEqual(disposed, [1, 2, 3]);
  assert.equal(clothes.get('hat'), old.node);
});
test('Disposal invalidates late arrivals and releases each owned part exactly once', async () => {
  const { clothes } = actor();
  const gate = Promise.withResolvers();
  let releases = 0;
  const make = () => part({ release: () => releases++ });
  const hat = make();
  await clothes.equip('hat', hat);
  await assert.rejects(clothes.equip('shoe', hat), W.World3DError);
  assert.equal(releases, 0);
  const copy = make();
  await assert.rejects(clothes.apply({ a: copy, b: copy }), W.World3DError);
  assert.equal(releases, 1);
  const pending = clothes.equip('hat', () => gate.promise);
  clothes.dispose();
  clothes.dispose();
  assert.equal(releases, 2);
  assert.equal(clothes.get('hat'), undefined);
  gate.resolve(make());
  assert.equal(await pending, false);
  assert.equal(releases, 3);
  await assert.rejects(clothes.equip('hat', part()), W.World3DError);
});
test('Failed graph edits roll back previous attachments and restore the incoming skin', async () => {
  const { clothes, head } = actor(),
    robe = coat(),
    prev = part();
  await clothes.equip('robe', prev);
  head.addChild = () => {
    throw Error('no room');
  };
  await assert.rejects(clothes.apply({ robe, hat: part({ joint: 'head' }) }), /no room/);
  assert.equal(robe.node.skeleton, undefined);
  assert.equal(robe.node.parent, undefined);
  assert.equal(clothes.get('robe'), prev.node);
  assert.ok(prev.node.parent);
});
test('A second load cannot publish an already returned part or double-return it', async () => {
  const { clothes } = actor();
  let releases = 0;
  const same = part({
    release() {
      releases++;
    }
  });
  const [a, b] = await Promise.allSettled([clothes.equip('a', same), clothes.equip('a', same)]);
  assert.equal(a.value, false);
  assert.equal(b.status, 'rejected');
  assert.equal(clothes.get('a'), undefined);
  assert.equal(releases, 1);
  clothes.dispose();
  assert.equal(releases, 1);
});
test('Cancellation returns ready pieces without waiting for a loader that never settles', {
  timeout: 2500
}, async () => {
  const { clothes } = actor();
  const slow = Promise.withResolvers();
  let count = 0;
  const item = () =>
    part({
      release() {
        count++;
      }
    });
  const change = clothes.apply({ coat: item(), hat: () => slow.promise });
  await clothes.equip('coat', null);
  assert.equal(await change, false);
  assert.equal(count, 1);
  slow.resolve(item());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(count, 2);
  const late = Promise.withResolvers();
  const failure = clothes.apply({ coat: () => Promise.reject(Error('fetch')), hat: () => late.promise });
  await assert.rejects(failure, /fetch/);
  late.resolve(item());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(count, 3);
});
test('Disposal while attaching a prop aborts the whole transaction', async () => {
  const { clothes, hand } = actor(),
    blade = part({ joint: 'hand' }),
    attach = hand.addChild.bind(hand);
  hand.addChild = node => {
    clothes.dispose();
    return attach(node);
  };
  assert.equal(await clothes.equip('blade', blade), false);
  assert.equal(clothes.get('blade'), undefined);
  assert.equal(blade.node.parent, undefined);
});
test('A failing release hook cannot suppress cleanup or make a committed batch look failed', async () => {
  const { clothes } = actor();
  let count = 0;
  const fail = Error('return to pool');
  await clothes.apply({
    a: part({
      release() {
        throw fail;
      }
    }),
    b: part({
      release() {
        count++;
      }
    })
  });
  assert.equal(await clothes.apply({ a: null, b: null }), true);
  assert.equal(clothes.lastReleaseError, fail);
  assert.equal(count, 1);
});
test('Reject malformed slot records and disposed or incompatible vertex buffers', async () => {
  const { clothes, rig } = actor();
  await assert.rejects(clothes.equip(null, part()), W.World3DError);
  await assert.rejects(clothes.apply(''), W.World3DError);
  await assert.rejects(
    clothes.apply(Object.fromEntries(Array.from({ length: 129 }, (_, i) => [i, null]))),
    W.World3DError
  );
  await assert.rejects(clothes.equip('x'.repeat(257), part()), W.World3DError);
  const dead = coat();
  dead.node.geometry.dispose();
  await assert.rejects(clothes.equip('robe', dead), W.World3DError);
  for (const [Type, max] of [
    [Int8Array, 127],
    [Int16Array, 32767],
    [Uint8Array, 255],
    [Uint16Array, 65535],
    [Uint32Array, 4294967295]
  ]) {
    const robe = coat(),
      data = new Type(12);
    const weights = new W.Attribute3D(data, 4, true);
    robe.node.geometry.setAttribute('weights', weights);
    data[0] = data[4] = data[8] = 1;
    await assert.rejects(clothes.equip('robe', robe), W.World3DError);
    data[0] = data[4] = data[8] = max;
    assert.equal(await clothes.equip('robe', robe), true);
  }
  rig.inverseBindMatrices[0] = NaN;
  await assert.rejects(clothes.equip('robe', coat()), W.World3DError);
});
