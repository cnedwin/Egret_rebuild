// SPDX-License-Identifier: Apache-2.0
// Replay editor operations through the same rig evaluator used by packaged games.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { selectArtwork } from '../src/retro-rig-import.ts';
import { editRig } from '../server/retro-rig-edit.mjs';
import { bakeMix, moveVertex, solveIK, slotSnippet } from '../src/retro-rig-actions.ts';
import { applyPose, editTrack, nativeRig, readableRig, sampleTime } from '../src/retro-rig-model.ts';

const atlas = 'stage.png\nsize: 32,32\nmark\nbounds: 0,0,32,32\n';
function character(weighted = true) {
  const shape = {
    type: 'mesh',
    path: 'mark',
    uvs: [0, 0, 1, 0, 0, 1],
    triangles: [0, 1, 2],
    vertices: weighted ? [2, 0, 1, 2, 0.4, 1, 2, 3, 0.6, 1, 0, 8, 2, 1, 1, 1, 0, 10, 1] : [1, 2, 8, 2, 1, 10]
  };
  return {
    format: 'egret.bones/1',
    skeleton: { width: 32, height: 32, fps: 30 },
    bones: [
      { name: '根骨', rotation: 30 },
      { name: '翅膀', parent: '根骨', x: 2, rotation: -80, scaleX: 2, scaleY: 0.5 }
    ],
    slots: [{ name: '翅尖', bone: '翅膀', attachment: '布' }],
    skins: [
      { name: 'default', attachments: { 翅尖: { 布: shape } } },
      { name: '朱红', attachments: { 翅尖: { 布: { ...shape, color: 'ff0000ff' } } } }
    ],
    events: { 挥动: {} },
    animations: {
      站立: { events: [{ name: '挥动', time: 1 }] },
      展翅: {
        bones: {
          翅膀: {
            rotate: [
              { time: 0.1, value: 15, curve: 'stepped' },
              { time: 1, value: 32 }
            ],
            scalex: [{ value: 1.5 }]
          }
        }
      }
    }
  };
}

test('native editor starts on an event-only clip and round-trips Chinese names at a stepped key', () => {
  const doc = character();
  assert.ok(readableRig(doc));
  assert.ok(nativeRig(doc));
  assert.equal(nativeRig({ skeleton: { spine: '4.3.13' } }), false);
  const cursor = { clip: '站立', bone: '翅膀', channel: 'rotate', time: 0.1 };
  const animations = applyPose(doc.animations, cursor, { rotate: 25, y: -6 });
  const stepped = editTrack(animations, { ...cursor, time: 0.2 }, { type: 'set', value: 2 });
  const edited = editTrack(stepped, cursor, { type: 'curve', mode: 'stepped' });
  const saved = JSON.parse(JSON.stringify({ ...doc, animations: edited }));
  const rig = createBonesRig(saved, atlas);
  assert.equal(rig.pose({ animation: '站立', time: sampleTime(0.1) }).bones[1].rotation, -55);
  assert.equal(rig.pose({ animation: '站立', time: sampleTime(0.16) }).bones[1].rotation, -55);
  assert.equal(rig.pose({ animation: '站立', time: sampleTime(0.2) }).bones[1].rotation, -78);
  assert.deepEqual(
    rig.events({ animation: '站立', from: 0, to: 1 }).map(e => e.name),
    ['挥动']
  );
  assert.deepEqual(saved.animations.展翅, doc.animations.展翅);
  assert.equal(doc.animations.站立.bones, undefined);
});

test('baking a blended pose preserves untouched channels, events and the source action', () => {
  const doc = character(),
    clip = '站立',
    other = '展翅',
    time = 0.5;
  const pose = createBonesRig(doc, atlas).pose({ animation: clip, time, mix: { animation: other, time, alpha: 0.4 } });
  const joints = pose.bones.map((b, i) => ({
    name: doc.bones[i].name,
    values: { rotate: b.rotation - doc.bones[i].rotation, scalex: b.scaleX / (doc.bones[i].scaleX ?? 1) }
  }));
  const cursor = { clip, bone: '根骨', channel: 'rotate', time };
  const mixed = bakeMix(doc.animations, cursor, other, joints);
  assert.deepEqual(mixed.站立.bones, { 翅膀: { rotate: [{ time, value: 6 }], scalex: [{ time, value: 1.2 }] } });
  assert.equal(mixed.展翅, doc.animations.展翅);
  assert.equal(mixed.站立.events, doc.animations.站立.events);
  assert.throws(() => bakeMix(doc.animations, cursor, other, [{ ...joints[1], values: { rotate: 12, scalex: 200 } }]));
  assert.throws(() => bakeMix(doc.animations, cursor, clip, joints));
  const after = createBonesRig({ ...doc, animations: mixed }, atlas).pose({ animation: clip, time });
  assert.deepEqual(after.draws[0].positions, pose.draws[0].positions);
});

for (const weighted of [false, true])
  test(
    'mesh drag follows the pointer through rotated ' + (weighted ? 'weighted' : 'single-bone') + ' transforms',
    () => {
      const doc = character(weighted);
      const original = structuredClone(doc);
      const options = { animation: '展翅', time: 0.35 };
      const pose = createBonesRig(doc, atlas).pose(options);
      const joints = pose.bones.map(b => ({ name: b.name, basis: b }));
      const mesh = pose.draws[0];
      const action = moveVertex(doc, mesh, 0, joints, { x: 5, y: -7 });
      assert.equal(action.offsets.length, weighted ? 2 : 1);
      const edited = editRig(doc, action);
      assert.deepEqual(doc, original);
      const rig = createBonesRig(JSON.parse(JSON.stringify(edited)), atlas);
      const changed = rig.pose(options).draws[0];
      assert.ok(Math.abs(changed.positions[0] - mesh.positions[0] - 5) < 1e-5);
      assert.ok(Math.abs(changed.positions[1] - mesh.positions[1] + 7) < 1e-5);
      assert.deepEqual(changed.positions.slice(2), mesh.positions.slice(2));
      const second = rig.pose({ ...options, skin: '朱红' }).draws[0];
      assert.deepEqual(second.positions, mesh.positions);
      assert.deepEqual(second.color, [1, 0, 0, 1]);
      assert.throws(() => editRig(doc, { ...action, offsets: [] }));
      assert.throws(() =>
        moveVertex(doc, mesh, 0, [joints[0], { ...joints[1], basis: { a: 0, b: 0, c: 0, d: 0 } }], { x: 2, y: -2 })
      );
    }
  );

test('opposite IK bends reach the same hand target', () => {
  const joints = ['肩', '肘', '手'].map((name, i, names) => ({
    name,
    parent: names[i - 1],
    x: 10 * i,
    y: 0,
    basis: { a: 1, b: 0, c: 0, d: 1 },
    values: { rotate: 0 }
  }));
  const target = { x: -10, y: -10 };
  const a = solveIK(joints, joints[2], target);
  const b = solveIK(joints, joints[2], target, true);
  assert.equal(a[1].value, -b[1].value);
  for (const result of [a, b]) {
    const angle = (result[0].value * Math.PI) / 180,
      end = angle + (result[1].value * Math.PI) / 180;
    assert.ok(Math.abs(10 * Math.cos(angle) + 10 * Math.cos(end) - 10) < 1e-6);
    assert.ok(Math.abs(10 * Math.sin(angle) + 10 * Math.sin(end) - 10) < 1e-6);
  }
});

test('work folder selection retains exact relative artwork paths without unrelated files or oversized jobs', () => {
  const file = (name, size = 50) => ({ webkitRelativePath: '小白/' + name, size });
  const base = [file('source/character.png'), file('parts/manifest.json')];
  const items = selectArtwork([
    ...base,
    file('parts/Arm.png'),
    file('parts/arm.png'),
    file('parts/.capture.png'),
    file('overlay.png'),
    file('notes.json'),
    file('../source/character.png')
  ]);
  assert.deepEqual(
    [...items.keys()],
    ['source/character.png', 'parts/manifest.json', 'parts/Arm.png', 'parts/arm.png']
  );
  assert.equal(selectArtwork([base[0], file('cut-plan.json')]).size, 2);
  assert.throws(() => selectArtwork([base[0], file('misc.json')]));
  assert.throws(() => selectArtwork([...base, file('parts/arm.png', 14 * 1024 * 1024)]));
  assert.throws(() => selectArtwork([...base, ...Array.from({ length: 95 }, (_, i) => file('parts/' + i + '.png'))]));
  assert.throws(() => selectArtwork([...base, { webkitRelativePath: '另一个项目/parts/arm.png', size: 50 }]));
});

test('scene insertion quotes the currently selected outfit and keeps event logging opt-in', () => {
  const snippet = slotSnippet('hero', '龙舟"节', true);
  assert.match(snippet, /wing\.onAnimationEvent\(actor_hero,/);
  assert.ok(snippet.includes('wing.setSkin(actor_hero, ' + JSON.stringify('龙舟"节') + ');'));
  assert.doesNotMatch(slotSnippet('hero', 'default'), /setSkin|onAnimationEvent/);
});
