// SPDX-License-Identifier: Apache-2.0
// Egret Wing carries MotionForge's library, and the official Spine runtime its games play Spine characters with; each
// copy must be its source, byte for byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { SPINE_CORE, wingDifferences, wingFiles } from '../../tools/motionforge/sync-wing.mjs';

test('Wing carries the current MotionForge library and the official Spine Core', () => {
  assert.deepEqual(wingDifferences(), [], 'run node tools/motionforge/sync-wing.mjs');
});

test('the Spine runtime Wing carries is the pinned spine-core 4.3.13 release, unmodified', () => {
  const core = path.resolve(path.dirname(createRequire(import.meta.url).resolve('@esotericsoftware/spine-core')), '..');
  assert.equal(JSON.parse(fs.readFileSync(path.join(core, 'package.json'), 'utf8')).version, '4.3.13');
  const files = new Map(wingFiles());
  assert.ok(files.get(SPINE_CORE).equals(fs.readFileSync(path.join(core, 'dist/esm/spine-core.min.mjs'))));
  // Its licence, which Wing carries beside it, is the repository's reviewed copy of the release's own.
  const reviewed = new URL('../../third-party/spine-core-4.3.13.LICENSE', import.meta.url);
  assert.ok(fs.readFileSync(reviewed).equals(fs.readFileSync(path.join(core, 'LICENSE'))));
  // MotionForge's own player is not among them: Wing's games play with the official runtime.
  assert.equal(
    [...files.keys()].some(file => /motionforge-player|player\.mjs$/.test(file)),
    false
  );
});
