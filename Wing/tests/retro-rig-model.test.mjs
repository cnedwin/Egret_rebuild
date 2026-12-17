// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as spine from '../public/vendor/spine/spine-core-4.3.13.min.mjs';
import { applyPose, at, editTrack, localDelta, readableRig, sampleTime, tracksOf } from '../src/retro-rig-model.ts';

import { inspectStrike } from '../src/retro-strike-check.ts';

const cursor = { clip: 'idle', bone: 'arm', channel: 'rotate', time: 0.5 };
const bones = [{ name: 'root' }, { name: 'arm', parent: 'root', rotation: 5, x: 10, scaleX: 2 }];

test('damaged project timelines fail before the editor renders, unrelated timelines stay opaque', () => {
  const project = { bones, animations: { idle: { events: [{ value: 'greet' }] } } };
  assert.ok(readableRig(project));
  assert.ok(!readableRig({ ...project, bones: [null] }));
  assert.ok(!readableRig({ ...project, bones: [bones[0], bones[0]] }));
  for (const rotate of [{}, [null], [{ time: '0' }]]) {
    assert.ok(!readableRig({ bones, animations: { idle: { bones: { arm: { rotate } } } } }));
  }
});

function pose(animations, time) {
  const loader = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(new spine.TextureAtlas('')));
  const source = JSON.parse(JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, animations }));
  const data = loader.readSkeletonData(source);
  const skeleton = new spine.Skeleton(data);
  skeleton.setupPose();
  data
    .findAnimation('idle')
    .apply(skeleton, -1, sampleTime(time), false, [], 1, spine.MixFrom.setup, false, false, false);
  skeleton.updateWorldTransform(spine.Physics.none);
  return skeleton.bones[1].pose;
}

test('pose suggestions update setup-relative transforms as one immutable edit, playable by Spine', () => {
  const initial = { idle: {}, jump: {} };
  const edits = applyPose(initial, cursor, { x: 10, y: -4, rotate: 28, scalex: 2, clip: 'jump', key: true });
  assert.deepEqual(initial, { idle: {}, jump: {} });
  assert.equal(initial.jump, edits.jump);
  assert.deepEqual(Object.keys(tracksOf(edits, cursor)).sort(), ['rotate', 'translatex', 'translatey']);
  const scaled = editTrack(edits, { ...cursor, channel: 'scalex' }, { type: 'set', value: 1.5 });
  assert.equal(pose(scaled, 0).rotation, 5);
  const atKey = pose(scaled, 0.5);
  assert.deepEqual([atKey.rotation, atKey.x, atKey.y, atKey.scaleX], [33, 20, -4, 3]);
  assert.equal(applyPose(initial, cursor, { x: '8', y: Infinity, rotate: 100001 }), initial);
});

test('retime by source time, reject collisions and remove a final key without deleting sibling data', () => {
  const source = {
    idle: {
      events: [{ time: 0.1 }],
      bones: {
        arm: {
          rotate: [{ value: 2 }, { time: 0.3, value: 4 }],
          shear: [{ x: 1, y: 1 }]
        }
      }
    }
  };
  const take = data => tracksOf(data, cursor).rotate;
  const start = { ...cursor, time: 0 };
  assert.equal(editTrack(source, start, { type: 'move', time: 0.3 }), source);
  assert.equal(editTrack(source, start, { type: 'move', time: -1 }), source);
  const moved = editTrack(source, start, { type: 'move', time: 0.5 });
  assert.deepEqual(take(moved).map(at), [0.3, 0.5]);
  assert.deepEqual(take(source).map(at), [0, 0.3]);
  const first = editTrack(moved, cursor, { type: 'remove' });
  const last = editTrack(first, { ...cursor, time: 0.3 }, { type: 'remove' });
  assert.deepEqual(tracksOf(last, cursor), { shear: [{ x: 1, y: 1 }] });
  assert.equal(last.idle.events, source.idle.events);
});

test('inserting and retiming keys preserve the Bezier motion, and stepped segments stay stepped', () => {
  const keys = [
    { value: 0, curve: [0.25, 1, 0.75, 2] },
    { time: 1, value: 3 }
  ];
  const initial = { idle: { bones: { arm: { rotate: keys } } } };
  const start = { ...cursor, time: 0 };
  const take = data => tracksOf(data, cursor).rotate;
  const split = editTrack(initial, cursor, { type: 'set', value: 1.5 });
  assert.ok(
    take(split)
      .slice(0, 2)
      .every(k => Array.isArray(k.curve))
  );
  assert.deepEqual(keys[0].curve, [0.25, 1, 0.75, 2]);
  for (let i = 0; i < 20; i++) {
    const t = i / 20;
    // Spine approximates each cubic with line segments, independently on either side of a key.
    assert.ok(Math.abs(pose(initial, t).rotation - pose(split, t).rotation) < 0.015);
  }
  const moved = editTrack(split, cursor, { type: 'move', time: 0.125 });
  assert.ok(take(moved)[0].curve[2] < 0.125 && take(moved)[1].curve[0] > 0.125);
  assert.equal(pose(moved, 0.125).rotation, 6.5);
  const stepped = editTrack(initial, start, { type: 'curve', mode: 'stepped' });
  const held = editTrack(stepped, cursor, { type: 'set', value: 2 });
  assert.equal(pose(held, 0.25).rotation, 5);
  assert.equal(pose(held, 0.75).rotation, 7);
  const linear = editTrack(held, start, { type: 'curve', mode: 'linear' });
  assert.equal(pose(linear, 0.25).rotation, 6);
  const ease = editTrack(linear, start, { type: 'curve', mode: 'ease' });
  assert.ok(pose(ease, 0.1).rotation < pose(linear, 0.1).rotation);
});

test('locked combined tracks, invalid scales and out-of-range times leave the document untouched', () => {
  const source = { idle: { bones: { arm: { translate: [{ x: 4, y: 2 }] } } } };
  const set = { type: 'set', value: 5 };
  for (const channel of ['translatex', 'translatey']) {
    assert.equal(editTrack(source, { ...cursor, channel }, set), source);
  }
  assert.equal(editTrack(source, { ...cursor, channel: 'scaley' }, { ...set, value: 101 }), source);
  assert.equal(editTrack(source, { ...cursor, time: 3601 }, set), source);
});

test('motion is mapped into the rotated and scaled parent frame, singular transforms reject drags', () => {
  assert.deepEqual(localDelta(undefined, 8, -3), { x: 8, y: -3 });
  assert.deepEqual(localDelta({ a: 0, b: -2, c: 3, d: 0 }, 8, -3), { x: -1, y: -4 });
  assert.equal(localDelta({ a: 0, b: 0, c: 0, d: 1 }, 8, -3), null);
});

test('first and stepped keys are visible at their exact decimal frame in Spine', () => {
  for (let frame = 1; frame <= 17; frame++) {
    const time = Math.round((frame / 30) * 1e6) / 1e6;
    const key = { time, value: 47 };
    for (const rotate of [[key], [{ value: 1, curve: 'stepped' }, key]]) {
      assert.equal(pose({ idle: { bones: { arm: { rotate } } } }, time).rotation, 52, 'frame ' + frame);
    }
  }
});

test('deleting an inserted key restores the original attack curve, even across a JSON round-trip', () => {
  const original = {
    idle: {
      bones: {
        arm: {
          rotate: [
            { time: 0, value: 0, curve: [0.021, 78, 0.105, 130] },
            { time: 0.21, value: 130 }
          ]
        }
      }
    }
  };
  const target = { ...cursor, time: 0.1 };
  const added = editTrack(original, target, { type: 'set', value: pose(original, target.time).rotation - 5 });
  for (const data of [added, JSON.parse(JSON.stringify(added))]) {
    const restored = editTrack(data, target, { type: 'remove' });
    for (let frame = 0; frame <= 6; frame++) {
      const t = frame / 30;
      assert.ok(Math.abs(pose(original, t).rotation - pose(restored, t).rotation) < 1e-4);
    }
  }
});

test('ground contact hints follow deformed mesh edges and remain advisory', () => {
  function player(gap) {
    return {
      animations: [{ name: 'attack', duration: 2 }],
      pose({ time }) {
        const y = gap + 80 * Math.abs(time - 1);
        return {
          draws: [
            { slot: 'foreleg_l', positions: new Float32Array([10, 0, 10, 150]) },
            { slot: 'claw_r', positions: new Float32Array([0, y, 100, y + 25]) }
          ]
        };
      }
    };
  }
  assert.equal(inspectStrike(player(32)).at, 0.5);
  assert.equal(inspectStrike(player(0)), undefined);
  assert.equal(inspectStrike({ animations: [] }), undefined);
  assert.match(inspectStrike({ ...player(0), pose: () => ({ draws: [] }) }).note, /手动/);
});
