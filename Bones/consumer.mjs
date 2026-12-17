// SPDX-License-Identifier: Apache-2.0
// Copy this file to an empty consumer after installing only the tarball.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBonesPlayer, createBonesPoseCache, createBonesRig } from '@egret/bones';
import { prepareBones, mountBones } from '@egret/bones/egret';
import { skeleton, atlasText, sampleKite } from '@egret/bones/examples/kite';

assert.throws(() => import.meta.resolve('@egret/engine'), { code: 'ERR_MODULE_NOT_FOUND' });
assert.throws(() => import.meta.resolve('@egret/wing'), { code: 'ERR_MODULE_NOT_FOUND' });
assert.match(readFileSync(new URL(import.meta.resolve('@egret/bones/llms.txt')), 'utf8'), /guide\/playback/);
assert.deepEqual(sampleKite(), { y: 12, events: ['crest'] });
const rig = createBonesRig(skeleton, atlasText);
assert.throws(
  () => rig.events({ animation: 'rise', loop: true, from: 2 ** 54, to: 2 ** 54 + 4 }),
  /safe integer range/
);
assert.equal(rig.events({ animation: 'rise', loop: true, from: 2000000, to: 2000001 }).length, 1);
const a = createBonesPlayer(rig);
const b = createBonesPlayer(rig);
a.play('rise', { loop: false });
b.play('rise');
// Matching poses can share immutable geometry without sharing player clocks.
const cache = createBonesPoseCache(rig, pose => {
  const positions = Object.freeze(Array.from(pose.draws[0].positions));
  return Object.freeze({ positions, logicalByteLength: positions.length * Float64Array.BYTES_PER_ELEMENT });
});
const first = cache.sample(a);
assert.equal(cache.sample(b), first);
assert.equal(cache.stats().hits, 1);
cache.clear();
assert.equal(cache.stats().size, 0);
const bound = rig.renderPose({ animation: 'rise', time: 0.5 }, { regionBindings: true }).draws[0];
assert.equal(bound.binding.buffers().triangles.length, 6);
assert.deepEqual(Array.from(bound.positions), Array.from(rig.pose({ animation: 'rise', time: 0.5 }).draws[0].positions));
assert.deepEqual(
  a.update(1.5).map(e => [e.clip, e.name, e.time]),
  [['rise', 'crest', 0.5]]
);
assert.equal(a.complete, true);
assert.equal(b.time, 0);
assert.equal(b.update(0.5).length, 1);
const draw = b.pose().draws[0];
assert.equal(draw.page, 0);
assert.equal(draw.triangles.length, 6);
assert.equal(draw.positions[1], 4);
assert.equal(b.setAttachment('paper', null), true);
assert.equal(b.pose().draws.length, 0);
assert.equal(b.setAttachment('paper'), true);
assert.equal(b.pose().draws.length, 1);
assert.equal(b.setConstraints([{ type: 'offset', bone: 'tip', x: 3 }]), true);
assert.ok(Math.abs(b.pose().bones[1].worldX - 3) < 1e-9);
a.dispose();
b.dispose();
assert.deepEqual(b.update(1), []);
const mount = prepareBones(skeleton, atlasText);
assert.equal(typeof mount, 'function');
assert.equal(mount.idleBounds(), null);
const resting = prepareBones({ ...skeleton, animations: { idle: skeleton.animations.rise } }, atlasText);
const box = resting.idleBounds();
assert.deepEqual(box, { x: -8, y: -8, width: 16, height: 16 });
assert.ok(Object.isFrozen(box));
assert.equal(resting.idleBounds(), box);
await assert.rejects(mountBones({ skeleton: { format: 'egret.bones/2' }, atlasText }), /egret.bones\/1/);
console.log(
  'Verified shared poses, region bindings, independent playback, markers, overrides, idle bounds, adapter resolution and teardown.'
);
