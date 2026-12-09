// SPDX-License-Identifier: Apache-2.0
// The hero Wing animates is rigged by MotionForge: the clips the game plays, Spine 4.3, checked by the official Spine
// runtime the game plays it with, and previewed in the workbench by MotionForge's own player.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  generateAgentSpineCharacter,
  motionforgePreviewPage,
  WING_ACTIONS,
  wingClip
} from '../server/spine-character.mjs';
import { projectUsesSpine, SPINE_CORE_FILE, spineRuntimeFiles } from '../server/spine-runtime.mjs';
import * as spine from '../public/vendor/spine/spine-core-4.3.13.min.mjs';
import { playsSpineData, SPINE_RUNTIME } from '../public/runtime/spine-player.mjs';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-spine-character-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The skeleton as the game's player loads it: the official runtime, the atlas and the export without Wing's note. */
function loadOfficially(skeleton, atlasText) {
  const atlas = new spine.TextureAtlas(atlasText);
  atlas.pages.forEach((page, index) =>
    page.setTexture(
      new (class extends spine.Texture {
        setFilters() {}
        setWraps() {}
        dispose() {}
      })({ width: page.width, height: page.height, index })
    )
  );
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(skeleton);
  return { atlas, data };
}

test('a hero gets the clips the game plays, as Spine 4.3 the official runtime plays', async t => {
  const dir = project(t);
  const result = await generateAgentSpineCharacter({
    projectId: 'demo',
    projectDir: dir,
    slotId: 'Hero',
    prompt: 'fire knight',
    actions: ['run', 'slash', 'hurt', 'die', 'dance']
  });
  assert.equal(result.format, 'spine-4.3');
  assert.equal(result.runtime, 'Spine Core 4.3.13');
  assert.deepEqual(result.animations, ['idle', 'run', 'slash', 'hurt', 'die', 'dance']);
  assert.ok(result.boneCount >= 8);
  const assets = path.join(dir, 'assets');
  const file = url => path.join(assets, path.basename(url));
  for (const url of [result.url, result.atlasUrl, result.textureUrl, result.previewUrl])
    assert.ok(fs.existsSync(file(url)), url);
  const doc = JSON.parse(fs.readFileSync(file(result.url), 'utf8'));
  assert.equal(doc.skeleton.spine, '4.3.13');
  assert.equal(doc._wingSpineMeta.generator, 'motionforge');
  assert.deepEqual(Object.keys(doc.animations), result.animations);
  assert.ok(playsSpineData(doc));
  assert.equal(SPINE_RUNTIME, '4.3.13');

  // The game's player reads the same files with the official runtime.
  const { _wingSpineMeta, ...skeletonJson } = doc;
  const { atlas, data } = loadOfficially(skeletonJson, fs.readFileSync(file(result.atlasUrl), 'utf8'));
  assert.deepEqual(
    atlas.pages.map(page => page.name),
    Object.keys(_wingSpineMeta.pageUrls)
  );
  const skeleton = new spine.Skeleton(data);
  skeleton.setupPose();
  skeleton.updateWorldTransform(spine.Physics.reset);
  let commands = 0;
  for (
    let command = new spine.SkeletonRendererCore().render(skeleton, false, undefined, 2);
    command;
    command = command.next
  )
    commands++;
  assert.ok(commands >= 1, 'the runtime makes draw commands');

  const state = new spine.AnimationState(new spine.AnimationStateData(data));
  const events = [];
  state.addListener({ event: (_entry, event) => events.push(event.data.name) });
  state.setAnimation(0, 'slash', false);
  for (let i = 0; i < 60; i++) {
    state.update(1 / 60);
    state.apply(skeleton);
  }
  assert.deepEqual(events, ['hit']);

  // A fall turns the figure about its feet and holds its last pose: it does not return to rest.
  skeleton.setupPose();
  const rest = skeleton.findBone('root').appliedPose.rotation;
  state.setAnimation(0, 'die', false);
  state.update(1);
  state.apply(skeleton);
  assert.ok(Math.abs(skeleton.findBone('root').appliedPose.rotation - rest) > 45);

  // The game then carries the official runtime and its licence.
  assert.equal(projectUsesSpine(dir), true);
  const carried = spineRuntimeFiles(publicDir);
  assert.deepEqual(Object.keys(carried).sort(), ['runtime/spine-player.mjs', 'vendor/spine/LICENSE', SPINE_CORE_FILE]);
  assert.match(carried['vendor/spine/LICENSE'].toString('utf8'), /^Spine Runtimes License Agreement/);
});

test('the workbench previews a MotionForge hero with MotionForge’s own player, outside the game’s assets', async t => {
  const dir = project(t);
  const result = await generateAgentSpineCharacter({ projectId: 'demo', projectDir: dir, slotId: 'hero' });
  const stem = path.basename(result.motionforgePreview, '.html');
  assert.equal(result.motionforgePreview, '/games-live/demo/motionforge/' + stem + '.html');
  const page = motionforgePreviewPage(dir, stem);
  assert.match(page, /MotionForge preview/);
  assert.match(page, /MotionForgePose/);
  assert.equal(
    fs.readdirSync(path.join(dir, 'assets')).some(name => name.endsWith('.html')),
    false
  );
  assert.equal(motionforgePreviewPage(dir, '../' + stem), undefined);
  assert.equal(motionforgePreviewPage(dir, 'missing'), undefined);
});

test('a game without a Spine 4.3 character carries no Spine runtime', t => {
  const dir = project(t);
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'old.spine.json'), JSON.stringify({ skeleton: { spine: '3.8.99' } }));
  assert.equal(projectUsesSpine(dir), false);
  assert.equal(playsSpineData({ skeleton: { spine: '4.1.24' } }), false);
});

test('without actions a hero gets what the runtime picks, and names map to kinds of motion', async t => {
  const result = await generateAgentSpineCharacter({ projectId: 'demo', projectDir: project(t), slotId: 'hero' });
  assert.deepEqual(result.animations, WING_ACTIONS);
  assert.equal(wingClip('sprint').loop, true);
  assert.equal(
    wingClip('strike_heavy').keys.some(key => key.events?.includes('hit')),
    true
  );
  assert.equal(wingClip('defeat').settle, false);
  assert.equal(wingClip('wave').name, 'wave');
});
