// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { previewRetarget, readRetroRig, saveRetroRig } from '../server/retro-project.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { editRig } from '../server/retro-rig-edit.mjs';
import { motionforgePreviewPage } from '../server/spine-character.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

test('a slot sharing a MotionForge document gets a private animation on first save', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-shared-rig-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = { id: 'shared', dir };
  const workspace = { requireProject: () => project, ensureWritableTarget: () => project };
  const save = body => saveRetroRig(workspace, project.id, body, () => false);
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: project.id }));
  const slotsPath = path.join(dir, 'slots.json');
  fs.writeFileSync(slotsPath, JSON.stringify({ slots: [{ id: 'hero', kind: 'spine2d' }] }));
  const source = await save({ create: true, slotId: 'hero' });
  const slots = JSON.parse(fs.readFileSync(slotsPath));
  slots.slots.push({ ...slots.slots[0], id: 'friend' });
  fs.writeFileSync(slotsPath, JSON.stringify(slots));
  const before = readRetroRig(project, 'friend');
  const copy = { type: 'clip', name: '新攻击', source: 'attack' };
  const animations = editRig(structuredClone(source.document), copy).animations;
  animations.idle.bones.head.rotate[0].value = 53;
  await save({ slotId: 'hero', version: source.version, animations, commands: [copy] });
  const [hero, friend] = JSON.parse(fs.readFileSync(slotsPath)).slots;
  assert.deepEqual(readRetroRig(project, 'friend'), before);
  assert.deepEqual(hero.spineMeta.animations, Object.keys(animations));
  assert.deepEqual(friend.spineMeta.animations, Object.keys(source.document.animations));
  assert.notEqual(hero.url, friend.url);
  assert.notEqual(hero.spineMeta.preview, friend.spineMeta.preview);
  assert.ok(motionforgePreviewPage(dir, path.basename(hero.spineMeta.preview, '.html')));
  const edited = readRetroRig(project, 'hero');
  assert.equal(edited.document.animations.idle.bones.head.rotate[0].value, 53);
  assert.deepEqual(edited.pages, before.pages);

  const commands = [
    { type: 'add', name: 'helper', parent: 'head', x: 12, y: 5 },
    { type: 'rename', bone: 'helper', name: 'face' },
    { type: 'bind', slot: 'head', attachment: 'head', child: 'face' },
    { type: 'event', name: 'blink', time: 0.1, clip: 'idle' }
  ];
  const draft = commands.reduce((doc, command) => editRig(doc, command), edited.document);
  draft.animations.idle.bones.face = { rotate: [{ time: 0.1, value: 20 }] };
  await save({ slotId: 'hero', version: edited.version, commands, animations: draft.animations });
  const reloaded = readRetroRig(project, 'hero');
  assert.deepEqual(reloaded.document, draft);
  const after = JSON.parse(fs.readFileSync(slotsPath)).slots;
  assert.equal(after[0].spineMeta.boneCount, draft.bones.length);
  assert.equal(after[0].url, hero.url);
  assert.deepEqual(after[1], friend);
  assert.deepEqual(readRetroRig(project, 'friend'), before);
  const rig = createBonesRig(reloaded.document, reloaded.atlasText);
  assert.ok(rig.events({ animation: 'idle', from: 0, to: 0.11 }).some(e => e.name === 'blink'));
  const pose = rig.pose({ animation: 'idle', time: 0.11 });
  assert.equal(pose.bones.at(-1).rotation, 20);
  assert.ok(pose.draws.length && pose.draws.every(draw => draw.positions.every(Number.isFinite)));
  await assert.rejects(
    save({
      slotId: 'hero',
      version: reloaded.version,
      commands: [{ type: 'rename', bone: 'face', name: 'head' }],
      animations: draft.animations
    })
  );
  assert.deepEqual(readRetroRig(project, 'hero'), reloaded);
});

async function localCharacter(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-rig-meta-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = { id: 'meta', dir };
  const workspace = { requireProject: () => project, ensureWritableTarget: () => project };
  const save = body => saveRetroRig(workspace, project.id, body, () => false);
  const slotsPath = path.join(dir, 'slots.json');
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: project.id }));
  fs.writeFileSync(slotsPath, JSON.stringify({ slots: [{ id: 'hero', kind: 'spine2d' }] }));
  const source = await save({ create: true, slotId: 'hero' });
  return { dir, project, save, slotsPath, source };
}

test('new and retargeted animations update the asset list, preserving slot extensions and subsequent versions', async t => {
  const { project, save, slotsPath } = await localCharacter(t);
  const other = await save({ create: true });
  const slots = JSON.parse(fs.readFileSync(slotsPath));
  const [hero, friend] = slots.slots;
  hero.spineMeta.custom = { note: 'keep' };
  fs.writeFileSync(slotsPath, JSON.stringify(slots));
  const old = readRetroRig(project, 'hero');
  const command = { type: 'clip', name: '发呆' };
  const animations = editRig(old.document, command).animations;
  const added = await save({ slotId: 'hero', version: old.version, commands: [command], animations });
  assert.deepEqual(JSON.parse(fs.readFileSync(slotsPath)).slots[0].spineMeta.animations, Object.keys(animations));
  assert.equal(readRetroRig(project, 'hero').version, added.version);
  const preview = previewRetarget(project, {
    slotId: 'hero',
    version: added.version,
    sourceSlotId: other.slotId,
    sourceClip: 'attack',
    name: '出招'
  });
  const result = await save({
    slotId: 'hero',
    version: added.version,
    commands: [preview.command],
    animations: preview.animations
  });
  const latest = JSON.parse(fs.readFileSync(slotsPath)).slots;
  assert.deepEqual(latest[0], {
    ...hero,
    spineMeta: { ...hero.spineMeta, animations: Object.keys(preview.animations) }
  });
  assert.deepEqual(latest[1], friend);
  assert.equal(result.version, readRetroRig(project, 'hero').version);
  assert.ok(latest[0].spineMeta.animations.includes('出招'));
});

test('a failed slot metadata write preserves exact rig bytes and leaves no detached copies', {
  skip: process.platform === 'win32' || process.getuid?.() === 0
}, async t => {
  const { dir, project, save, slotsPath, source } = await localCharacter(t);
  const slots = JSON.parse(fs.readFileSync(slotsPath));
  const assets = path.join(dir, 'assets');
  const rigFile = path.join(assets, path.basename(slots.slots[0].url));
  const bytes = Buffer.from(JSON.stringify(source.document));
  fs.writeFileSync(rigFile, bytes);
  const command = { type: 'clip', name: 'rest' };
  const animations = editRig(source.document, command).animations;
  const files = fs.readdirSync(assets);
  for (const shared of [false, true]) {
    if (shared) slots.slots.push({ ...slots.slots[0], id: 'friend' });
    const initial = JSON.stringify(slots);
    fs.writeFileSync(slotsPath, initial);
    const { version } = readRetroRig(project, 'hero');
    const mode = fs.statSync(dir).mode;
    fs.chmodSync(dir, 0o555);
    try {
      await assert.rejects(save({ slotId: 'hero', version, animations, commands: [command] }));
    } finally {
      fs.chmodSync(dir, mode);
    }
    assert.deepEqual(fs.readFileSync(rigFile), bytes);
    assert.deepEqual(fs.readdirSync(assets), files);
    assert.equal(fs.readFileSync(slotsPath, 'utf8'), initial);
    assert.equal(readRetroRig(project, 'hero').version, version);
  }
});
