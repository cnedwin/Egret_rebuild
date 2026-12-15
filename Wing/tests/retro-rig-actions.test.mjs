// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { drivesArtwork, editRig, weightedVertices } from '../server/retro-rig-edit.mjs';
import { copyKeys, pasteKeys, poseContext, slotSnippet, solveIK } from '../src/retro-rig-actions.ts';

const arm = {
  rotate: [
    { time: 0, value: 2, curve: [0.12, 5, 0.2, 9] },
    { time: 0.3, value: 10 }
  ],
  translatex: [
    { time: 0.1, value: 3 },
    { time: 0.3, value: 5 }
  ]
};
const initial = {
  bones: [{ name: 'root' }, { name: 'arm', parent: 'root' }, { name: 'hand', parent: 'arm' }],
  slots: [{ name: 'wrist', bone: 'arm', attachment: 'a' }],
  skins: [
    {
      name: 'default',
      bones: ['arm'],
      attachments: {
        wrist: {
          a: { type: 'mesh', vertices: [2, 0, 0, 0, 0.25, 1, 2, 2, 0.75], uvs: [0, 0] },
          b: { type: 'region' }
        }
      }
    }
  ],
  animations: { idle: { bones: { arm } }, move: {} }
};

test('motion draft hints follow the setup skin, descendants and nonzero mesh weights', () => {
  const rig = structuredClone(initial);
  rig.bones.push({ name: 'helper', parent: 'root' });
  assert.equal(drivesArtwork(rig, 'helper'), false);
  assert.equal(drivesArtwork(rig, 'root'), true);
  assert.equal(drivesArtwork(rig, 'hand'), false);
  const mesh = { type: 'mesh', vertices: [2, 2, 0, 0, 1, 3, 0, 0, 0], uvs: [0, 0] };
  rig.skins.push({ name: 'glove', attachments: { wrist: { a: mesh } } }, { name: 'snow' });
  assert.equal(drivesArtwork(rig, 'hand', 'glove'), true);
  assert.equal(drivesArtwork(rig, 'arm', 'glove'), true);
  assert.equal(drivesArtwork(rig, 'helper', 'glove'), false);
  assert.equal(drivesArtwork(rig, 'hand', 'snow'), false);
  assert.equal(drivesArtwork(rig, 'arm', 'snow'), true);
  rig.slots[0].attachment = 'b';
  rig.slots[0].bone = 'hand';
  assert.equal(drivesArtwork(rig, 'arm', 'glove'), true);
  assert.equal(drivesArtwork(rig, 'hand', 'glove'), true);
  rig.slots[0].attachment = null;
  assert.equal(drivesArtwork(rig, 'hand', 'glove'), false);
});

test('hierarchy commands update all references without changing mesh indices, and reject unsafe edits', () => {
  const added = editRig(initial, { type: 'add', name: 'finger', parent: 'hand', x: 5, y: 4 });
  const renamed = editRig(added, { type: 'rename', bone: 'arm', name: 'forearm' });
  assert.equal(renamed.bones[2].parent, 'forearm');
  assert.equal(renamed.slots[0].bone, 'forearm');
  assert.deepEqual(renamed.skins[0].bones, ['forearm']);
  assert.deepEqual(renamed.skins[0].attachments, initial.skins[0].attachments);
  assert.deepEqual(renamed.animations.idle.bones, { forearm: arm });
  assert.deepEqual(renamed.bones.at(-1), { name: 'finger', parent: 'hand', x: 5, y: 4 });
  assert.equal(initial.bones.length, 3);
  for (const command of [
    { type: 'rename', bone: 'arm', name: 'hand' },
    { type: 'rename', bone: 'arm', name: '__proto__' },
    { type: 'add', name: 'extra', parent: 'absent', x: 1, y: 1 },
    { type: 'event', clip: 'idle', name: 'step', time: 0, audio: 'url' },
    { type: 'attachment', slot: 'wrist', attachment: 'unknown' },
    { type: 'rename', bone: 'arm', name: 'elbow', slots: [] }
  ])
    assert.throws(() => editRig(initial, command));
  assert.throws(() => editRig({ ...initial, ik: [{}] }, { type: 'rename', bone: 'arm', name: 'elbow' }));
});

test('events, outfit and normalized weight changes preserve unrelated fields', () => {
  const event = { type: 'event', name: 'step', clip: 'idle', time: 0.25 };
  const withEvent = editRig(initial, event);
  assert.deepEqual(withEvent.events, { step: {} });
  assert.throws(() => editRig(withEvent, event));
  const removed = editRig(withEvent, { type: 'removeEvent', clip: 'idle', index: 0 });
  assert.deepEqual(removed.animations, initial.animations);
  const swap = editRig(removed, { type: 'attachment', slot: 'wrist', attachment: 'b' });
  assert.equal(swap.slots[0].attachment, 'b');
  const weight = { type: 'weight', slot: 'wrist', attachment: 'a', vertex: 0, influence: 0, weight: 0.5 };
  const adjusted = editRig(swap, weight);
  assert.deepEqual(
    weightedVertices(adjusted, 'wrist', 'a')[0].map(x => x.weight),
    [0.5, 0.5]
  );
  assert.deepEqual(adjusted.skins[0].attachments.wrist.a.vertices, [2, 0, 0, 0, 0.5, 1, 2, 2, 0.5]);
  assert.throws(() => editRig(swap, { ...weight, weight: 1.01 }));
  assert.throws(() => editRig(swap, { ...weight, vertex: 1 }));
});

test('copy a timed pose across channels with handles and refuse a partial overwrite', () => {
  const cursor = { clip: 'idle', bone: 'arm', channel: 'rotate', time: 0.3 };
  const group = copyKeys(initial.animations, cursor, 0);
  assert.equal(group.length, 4);
  const pasting = { ...cursor, clip: 'move', time: 0.4 };
  const pasted = pasteKeys(initial.animations, pasting, group);
  assert.deepEqual(pasted.move.bones.arm.rotate[0], { time: 0.4, value: 2, curve: [0.52, 5, 0.6, 9] });
  assert.equal(pasted.move.bones.arm.translatex[0].time, 0.5);
  assert.equal(pasteKeys(pasted, { ...pasting, time: 0.1 }, group), pasted);
  assert.equal(initial.animations.move.bones, undefined);
});

test('two-link IK keys are local rotations on the two parents, radial reach is bounded', () => {
  const joint = (name, parent, x, y) => ({
    name,
    parent,
    x,
    y,
    basis: { a: 1, b: 0, c: 0, d: 1 },
    values: { rotate: 0 }
  });
  const tip = joint('hand', 'elbow', 20, 0);
  const joints = [joint('shoulder', undefined, 0, 0), joint('elbow', 'shoulder', 10, 0), tip];
  const pose = solveIK(joints, tip, { x: -10, y: -10 });
  assert.equal(pose[0].bone, 'shoulder');
  assert.ok(Math.abs(pose[0].value) < 1e-6);
  assert.equal(pose[1].value, 90);
  assert.equal(solveIK(joints, tip, { x: 100, y: 0 })[1].value, 0);
  assert.equal(solveIK(joints, joints[0], { x: 10, y: 0 }), null);
});

test('optional AI context only contains the local chain and previous/next values, scene code quotes the slot ID', () => {
  const data = poseContext(initial, initial.animations, { clip: 'idle', bone: 'arm', time: 0.2, channel: 'rotate' });
  assert.deepEqual(data.chain, ['root', 'arm']);
  assert.deepEqual(
    data.nearby.map(p => p.time),
    [0, 0.3, 0.1, 0.3]
  );
  assert.deepEqual(Object.keys(data), ['chain', 'nearby']);
  assert.ok(!JSON.stringify(data).includes('attachments'));
  assert.match(slotSnippet('hero-"x'), /^const actor_hero__x = wing\.slot2d\("hero-\\"x",/);
});

test('a translated child can drive a weighted mesh without moving setup vertices', () => {
  const branch = editRig(initial, { type: 'add', parent: 'arm', name: 'wrist-control', x: 9, y: -3 });
  const command = { type: 'bind', child: 'wrist-control', slot: 'wrist', attachment: 'a' };
  const bound = editRig(branch, command);
  assert.deepEqual(bound.skins[0].attachments.wrist.a.vertices, [2, 0, 0, 0, 0.25, 3, -7, 5, 0.75]);
  assert.throws(() => editRig(bound, command));
  assert.throws(() => editRig(branch, { ...command, child: 'root' }));
  branch.bones[3].rotation = 20;
  assert.throws(() => editRig(branch, command));
});

test('mesh drag edits every influence of just one vertex and leaves the undo source intact', () => {
  const command = {
    type: 'vertex',
    slot: 'wrist',
    attachment: 'a',
    vertex: 0,
    offsets: [
      { x: 1, y: 2 },
      { x: -3, y: 4 }
    ]
  };
  const points = doc => doc.skins[0].attachments.wrist.a.vertices;
  const next = editRig(initial, command);
  assert.deepEqual(points(next), [2, 0, 1, 2, 0.25, 1, -1, 6, 0.75]);
  assert.deepEqual(points(initial), [2, 0, 0, 0, 0.25, 1, 2, 2, 0.75]);
  assert.throws(() => editRig(initial, { ...command, offsets: [{ x: 0, y: 1 }] }));
  assert.throws(() =>
    editRig(initial, {
      ...command,
      offsets: [
        { x: 0, y: 1 },
        { x: Infinity, y: 2 }
      ]
    })
  );
  const simple = structuredClone(initial);
  simple.skins[0].attachments.wrist.a.vertices = [1, 2];
  assert.deepEqual(points(editRig(simple, { ...command, offsets: [{ x: 2, y: -1 }] })), [3, 1]);
  assert.throws(() => editRig(simple, { ...command, vertex: 2, offsets: [{ x: 2, y: -1 }] }));
});

test('an empty clip begins in the setup pose, duplicated curves and events remain independent', () => {
  const blank = editRig(initial, { type: 'clip', name: '起身' });
  assert.deepEqual(blank.animations.起身.bones.root.rotate, [
    { time: 0, value: 0 },
    { time: 1, value: 0 }
  ]);
  const original = editRig(blank, { type: 'event', name: 'go', clip: 'idle', time: 0.2 });
  const copy = editRig(original, { type: 'clip', source: 'idle', name: '待机' });
  assert.deepEqual(copy.animations.待机, original.animations.idle);
  assert.notEqual(copy.animations.待机.bones.arm, original.animations.idle.bones.arm);
  assert.ok(!Object.hasOwn(original.animations, '待机'));
  for (const name of ['__proto__', 'idle', '', 'constructor'])
    assert.throws(() => editRig(initial, { type: 'clip', name }));
  assert.throws(() => editRig(initial, { type: 'clip', source: 'absent', name: 'new' }));
});
