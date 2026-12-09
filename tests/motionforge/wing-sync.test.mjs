// SPDX-License-Identifier: Apache-2.0
// Egret Wing carries MotionForge with it; its copy must be the source, byte for byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playerModule, wingDifferences } from '../../tools/motionforge/sync-wing.mjs';

test('Wing carries the current MotionForge library and player', () => {
  assert.deepEqual(wingDifferences(), [], 'run node tools/motionforge/sync-wing.mjs');
});

test('the browser player shares one module scope and exports only the player API', async () => {
  const source = playerModule();
  assert.doesNotMatch(source, /^import /m, 'the player module stands alone');
  const exported = [...source.matchAll(/^export (?:async )?function (\w+)/gm)].map(match => match[1]);
  assert.deepEqual(exported, ['createMotionForgeRig', 'mountMotionForgeRig']);
  const module = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  assert.equal(typeof module.createMotionForgeRig, 'function');
});
