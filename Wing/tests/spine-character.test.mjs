// SPDX-License-Identifier: Apache-2.0
// The hero Wing animates is rigged by MotionForge: the clips the game plays, Spine 4.3, checked geometry, and a
// rig Wing's runtime plays with MotionForge's player.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { generateAgentSpineCharacter, WING_ACTIONS, wingClip } from '../server/spine-character.mjs';
import { createMotionForgeRig } from '../public/runtime/motionforge-player.mjs';

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-spine-character-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a hero gets the clips the game plays, as Spine 4.3 with its atlas, pages and preview', async t => {
  const dir = project(t);
  const result = await generateAgentSpineCharacter({
    projectId: 'demo',
    projectDir: dir,
    slotId: 'Hero',
    prompt: 'fire knight',
    actions: ['run', 'slash', 'hurt', 'die', 'dance']
  });
  assert.equal(result.format, 'spine-4.3');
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
  // The runtime's player reads the same files: the skeleton without Wing's own note, and the atlas.
  const { _wingSpineMeta, ...skeleton } = doc;
  const { rig, pages } = createMotionForgeRig(skeleton, fs.readFileSync(file(result.atlasUrl), 'utf8'));
  assert.deepEqual(
    pages.map(page => page.name),
    Object.keys(_wingSpineMeta.pageUrls)
  );
  const idle = rig.pose({ animation: 'idle', time: 0 });
  assert.ok(idle.draws.length >= 8);
  assert.deepEqual(
    rig.events({ animation: 'slash', from: -1, to: 1 }).map(event => event.name),
    ['hit']
  );
  // A fall holds its last pose: it does not return to rest.
  const fallen = rig.pose({ animation: 'die', time: 1 }).bones.find(bone => bone.name === 'torso');
  assert.ok(Math.abs(fallen.rotation) > 45);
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
