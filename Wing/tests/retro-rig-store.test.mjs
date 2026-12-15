// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readRetroRig, saveRetroRig } from '../server/retro-project.mjs';
import * as spine from '../public/vendor/spine/spine-core-4.3.13.min.mjs';
import { editRig } from '../server/retro-rig-edit.mjs';
import { motionforgePreviewPage } from '../server/spine-character.mjs';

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
  const animations = structuredClone(source.document.animations);
  animations.idle.bones.head.rotate[0].value = 53;
  await save({ slotId: 'hero', version: source.version, animations });
  const [hero, friend] = JSON.parse(fs.readFileSync(slotsPath)).slots;
  assert.deepEqual(readRetroRig(project, 'friend'), before);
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
  assert.deepEqual(readRetroRig(project, 'friend'), before);
  const atlas = new spine.TextureAtlas(reloaded.atlasText);
  for (const page of atlas.pages) {
    const texture = new spine.Texture({ width: page.width, height: page.height });
    Object.assign(texture, { setWraps() {}, setFilters() {}, dispose() {} });
    page.setTexture(texture);
  }
  const loader = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas));
  const skeleton = new spine.Skeleton(loader.readSkeletonData(reloaded.document));
  skeleton.setupPose();
  const events = [];
  skeleton.data
    .findAnimation('idle')
    .apply(skeleton, -1, 0.11, false, events, 1, spine.MixFrom.setup, false, false, false);
  skeleton.updateWorldTransform(spine.Physics.none);
  assert.ok(events.some(e => e.data.name === 'blink'));
  assert.equal(skeleton.bones.at(-1).pose.rotation, 20);
  const draw = new spine.SkeletonRendererCore().render(skeleton, false, undefined, 2);
  assert.ok(draw.numVertices > 0 && draw.positions.every(Number.isFinite));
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
