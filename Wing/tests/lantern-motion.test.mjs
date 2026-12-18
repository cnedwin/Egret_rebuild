// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readRetroRig, exportBonesZip } from '../server/retro-project.mjs';
import { createBonesRig, createBonesPlayer } from '../public/runtime/egret-bones.mjs';
import { strFromU8, unzipSync } from 'fflate';
import { reviewMotion } from '../server/retro-motion-review.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

test('Azhao is editable, playable and exportable from the same joint atlas', () => {
  const project = { id: 'five-lanterns', dir: fileURLToPath(new URL('../games/five-lanterns/', import.meta.url)) };
  const source = readRetroRig(project, 'actor-keeper');
  const rig = createBonesRig(source.document, source.atlasText);
  assert.deepEqual(Object.keys(source.pages), ['actor-joints.png']);
  for (const name of ['idle', 'attack', 'hurt', 'block', 'cheer', 'die'])
    assert.ok(
      rig.animations.some(clip => clip.name === name && clip.duration > 0),
      name
    );
  const actor = createBonesPlayer(rig);
  actor.play('attack', { loop: false });
  assert.deepEqual(actor.update(0.23), []);
  assert.deepEqual(
    actor.update(0.38).map(e => e.name),
    ['ignite', 'settled']
  );
  assert.deepEqual(actor.update(1), []);
  assert.equal(actor.complete, true);
  actor.dispose();

  const pose = time => {
    const { bones, draws } = rig.pose({ animation: 'attack', time });
    assert.equal(draws.length, 8);
    return Object.fromEntries(bones.map(b => [b.name, b]));
  };
  const rest = pose(0);
  for (const time of [0.24, 0.26, 0.28]) {
    const { wrist, head, lantern, hip } = pose(time);
    assert.ok(wrist.worldY > rest.wrist.worldY + 8);
    assert.ok(lantern.worldX > head.worldX + 55);
    assert.equal(hip.worldY, rest.hip.worldY);
  }
  const end = pose(0.56);
  assert.ok(Math.abs(end.arm.rotation - rest.arm.rotation) < 0.01);
  const files = unzipSync(exportBonesZip(project, source.slotId, source.version));
  const standalone = createBonesRig(
    JSON.parse(strFromU8(files['character.bones.json'])),
    strFromU8(files['character.atlas'])
  );
  assert.deepEqual(standalone.animations, rig.animations);
  assert.equal(standalone.pose({ animation: 'attack', time: 0.24 }).draws.length, 8);
  const page = standalone.pages[0].name;
  assert.equal('data:image/png;base64,' + Buffer.from(files[page]).toString('base64'), source.pages[page]);
  assert.equal(Object.keys(files).filter(f => f.endsWith('.png')).length, 1);
});

test('the lamp gesture holds its spark across a frame without hidden joint snaps or full transparent tiles', () => {
  const project = { id: 'five-lanterns', dir: fileURLToPath(new URL('../games/five-lanterns/', import.meta.url)) };
  const source = readRetroRig(project, 'actor-keeper');
  const { document, atlasText } = source;
  const report = reviewMotion(source, document.animations.attack, 'default', 'arm');
  assert.ok(report.complete);
  assert.deepEqual(report.issues, []);
  assert.ok(report.direction.marks.some(m => m.kind === 'event' && m.time === Math.fround(0.24)));
  const rig = createBonesRig(document, atlasText);
  for (const time of [0.24 - 1 / 60, 0.24, 0.28]) {
    const pose = rig.pose({ animation: 'attack', time });
    const bone = name => pose.bones.find(b => b.name === name);
    assert.ok(bone('lantern').worldX - bone('head').worldX > 55);
  }
  const area = rig
    .pose()
    .draws.reduce(
      (sum, { positions: p }) => sum + Math.abs((p[2] - p[0]) * (p[5] - p[1]) - (p[3] - p[1]) * (p[4] - p[0])),
      0
    );
  assert.ok(area < 8 * 128 * 128 * 0.5);
});
