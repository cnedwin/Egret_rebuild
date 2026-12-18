// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { previewRetarget, readRetroRig, saveRetroRig } from '../server/retro-project.mjs';
import { editRig } from '../server/retro-rig-edit.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { prepareSpring, bakeSpring } from '../src/retro-rig-spring-model.ts';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

test('a named mapping and a baked spring survive command replay, while stale and ambiguous sources cannot overwrite the target', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retarget-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const project = { id: 'cast', dir };
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: project.id }));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  const workspace = { requireProject: () => project, ensureWritableTarget: () => project };
  const save = body => saveRetroRig(workspace, project.id, body, () => false);
  const hero = await save({ create: true });
  const source = await save({ create: true });
  const rename = { type: 'rename', bone: 'head', name: '看向敌方' };
  const updated = editRig(hero.document, rename);
  const target = await save({
    slotId: hero.slotId,
    version: hero.version,
    commands: [rename],
    animations: updated.animations
  });
  const request = {
    sourceSlotId: source.slotId,
    sourceVersion: source.version,
    slotId: hero.slotId,
    version: target.version,
    sourceClip: 'idle',
    name: '接收'
  };
  assert.throws(() => previewRetarget(project, request), /对应骨骼/);
  assert.throws(() => previewRetarget(project, { ...request, sourceVersion: 'stale' }), { status: 409 });
  const preview = previewRetarget(project, { ...request, boneMap: { head: '看向敌方' } });
  assert.equal(preview.command.boneMap.head, '看向敌方');
  assert.ok(preview.animations['接收'].bones['看向敌方']);
  const samples = prepareSpring(
    target.document,
    preview.animations,
    '接收',
    '看向敌方',
    target.atlasText,
    createBonesRig
  );
  const baked = bakeSpring(samples, { frequency: 3, damping: 0.65, strength: 1, limit: 20 });
  assert.ok(baked.peak > 0);
  const transaction = {
    slotId: target.slotId,
    version: target.version,
    commands: [preview.command],
    animations: baked.animations
  };
  const cmd = { type: 'clip', name: '新增' };
  await save({
    slotId: source.slotId,
    version: source.version,
    commands: [cmd],
    animations: editRig(source.document, cmd).animations
  });
  await assert.rejects(save(transaction), { status: 409 });
  assert.deepEqual(readRetroRig(project, target.slotId).document, target.document);
  const refreshed = previewRetarget(project, {
    ...request,
    sourceVersion: readRetroRig(project, source.slotId).version,
    boneMap: { head: '看向敌方' }
  });
  await save({ ...transaction, commands: [refreshed.command] });
  const final = readRetroRig(project, target.slotId);
  assert.deepEqual(final.document.animations, baked.animations);
  const rig = createBonesRig(final.document, final.atlasText);
  assert.ok(rig.pose({ animation: '接收', time: 0.3 }).draws.length);
});
