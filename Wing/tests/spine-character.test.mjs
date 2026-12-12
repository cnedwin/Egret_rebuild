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
  // Case-insensitive Spine animation naming (e.g. 'Idle', 'Walk', 'RUN', 'Attack_Heavy')
  assert.equal(wingClip('Idle').loop, true);
  assert.equal(wingClip('Walk').loop, true);
  assert.equal(wingClip('RUN').loop, true);
  assert.equal(
    wingClip('Attack_Heavy').keys.some(key => key.events?.includes('hit')),
    true
  );
});

test('local asset importer preserves multi-page Spine atlases, >12 rotated TP frames, and audio slot kinds', async t => {
  const { importLocalDroppedAssets } = await import('../server/asset-pipeline.mjs');
  const { encodeRgbaToPng, decodePngToRgba } = await import('../server/atlas-baker.mjs');
  const { projectSlots } = await import('../server/play-preview.mjs');

  const dir = project(t);
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'demo3d', mode: '3d' }));

  // 1. Multi-page Spine bundle
  const page1Png = encodeRgbaToPng(4, 4, Buffer.alloc(64, 200));
  const page2Png = encodeRgbaToPng(4, 4, Buffer.alloc(64, 120));
  const multiAtlas = [
    'hero.png',
    'size: 4, 4',
    'head',
    '  bounds: 0, 0, 2, 2',
    '',
    'hero2.png',
    'size: 4, 4',
    'cape',
    '  bounds: 0, 0, 2, 2',
    ''
  ].join('\n');
  const skelJson = { skeleton: { spine: '4.3.13' }, bones: [{ name: 'root' }], animations: { Idle: {} } };
  const spineRes = importLocalDroppedAssets({
    projectId: 'demo3d',
    projectDir: dir,
    files: [
      { name: 'hero.atlas', dataBase64: Buffer.from(multiAtlas, 'utf8').toString('base64') },
      { name: 'hero.json', dataBase64: Buffer.from(JSON.stringify(skelJson), 'utf8').toString('base64') },
      { name: 'hero.png', dataBase64: page1Png.toString('base64') },
      { name: 'hero2.png', dataBase64: page2Png.toString('base64') }
    ]
  });
  assert.equal(spineRes.importedItems[0].type, 'spine');
  const savedSpineFile = path.basename(spineRes.importedItems[0].slot.url);
  const savedSpineDoc = JSON.parse(fs.readFileSync(path.join(dir, 'assets', savedSpineFile), 'utf8'));
  assert.ok(savedSpineDoc._wingSpineMeta.pageUrls['hero.png']);
  assert.ok(savedSpineDoc._wingSpineMeta.pageUrls['hero2.png']);
  assert.notEqual(
    savedSpineDoc._wingSpineMeta.pageUrls['hero.png'],
    savedSpineDoc._wingSpineMeta.pageUrls['hero2.png']
  );

  // 2. TexturePacker >12 frames + rotated: true (upright 2x1 packed clockwise as 1x2: top pixel red, bottom pixel blue -> upright left red, right blue)
  const atlasRgba = Buffer.alloc(4 * 4 * 4, 0);
  // Put packed 1x2 at (0,0): (0,0) = blue (bottom-left of upright? Wait: upright (0,0)=red -> rotated CW90 goes to (fh-1-0, 0) = (0,0) when fh=1! And upright (1,0)=blue -> rotated CW90 goes to (fh-1-0, 1) = (0,1)!)
  atlasRgba.set([255, 0, 0, 255], (0 * 4 + 0) * 4);
  atlasRgba.set([0, 0, 255, 255], (1 * 4 + 0) * 4);
  const tpAtlasPng = encodeRgbaToPng(4, 4, atlasRgba);
  const tpFrames = {};
  for (let i = 0; i < 16; i++) {
    tpFrames[`run_${i}.png`] = { frame: { x: 0, y: 0, w: 2, h: 1 }, rotated: true };
  }
  const tpRes = importLocalDroppedAssets({
    projectId: 'demo3d',
    projectDir: dir,
    files: [
      { name: 'runner.json', dataBase64: Buffer.from(JSON.stringify({ frames: tpFrames }), 'utf8').toString('base64') },
      { name: 'runner.png', dataBase64: tpAtlasPng.toString('base64') }
    ]
  });
  assert.equal(tpRes.importedItems[0].frameCount, 16);
  const firstFrameFile = path.basename(tpRes.importedItems[0].slot.previewUrl);
  const decodedFirst = decodePngToRgba(fs.readFileSync(path.join(dir, 'assets', firstFrameFile)));
  assert.deepEqual([decodedFirst.width, decodedFirst.height], [2, 1]);
  assert.deepEqual([...decodedFirst.rgba.subarray(0, 8)], [255, 0, 0, 255, 0, 0, 255, 255]);

  // 3. Audio import with custom targetSlotId must stay audio_sfx in 3D projectSlots() instead of turning into model3d
  importLocalDroppedAssets({
    projectId: 'demo3d',
    projectDir: dir,
    targetSlotId: 'cannon-blast',
    files: [{ name: 'blast.mp3', dataBase64: Buffer.alloc(64, 1).toString('base64') }]
  });
  const normalized = projectSlots(dir, 'demo3d').slots.find(s => s.id === 'cannon-blast');
  assert.equal(normalized.kind, 'audio_sfx');
});
