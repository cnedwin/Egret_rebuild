// SPDX-License-Identifier: Apache-2.0
// Use the author's public module and the same loader as the desktop and browser samples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import * as W from '@egret/engine/world3d';
import { createBakeScene3D } from '../../examples/open-world/kit/stone-court.mjs';
import { viewBakedCourt3D } from '../../examples/open-world/kit/baked-court.mjs';
import { exportLighting } from '../../tools/bake-world3d.mjs';

test('court light maps round trip, use independent channels and keep the source intact', t => {
  const temp = mkdtempSync(join(tmpdir(), 'egret-court-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = join(temp, 'out');
  const set = createBakeScene3D(W);
  set.options.rays = 1;
  const original = set.receivers.map(r => r.mesh.geometry);
  const manifest = exportLighting(set, path);
  assert.deepEqual(JSON.parse(readFileSync(join(path, 'manifest.json'), 'utf8')), manifest);
  assert.equal(manifest.mirror.status, 'not-requested');
  assert.ok(manifest.mirror.behindCamera > 0);
  assert.equal(manifest.maps.length, 6);
  const load = f => readFileSync(join(path, f));
  for (const [index, m] of manifest.maps.entries()) {
    assert.equal(set.receivers[index].mesh.geometry, original[index]);
    assert.ok(m.coveredTexels > 0 && m.rayCount >= m.coveredTexels);
    assert.equal(m.bytes, 128 * 128 * 8);
    assert.equal(createHash('sha256').update(load(m.file)).digest('hex'), m.sha256);
  }
  const preview = viewBakedCourt3D(W, manifest, load);
  preview.select(false, 'cpu');
  preview.select(true, 'cpu');
  assert.throws(() => preview.select(true, 'dxr'), /no hardware/);
  assert.throws(() => viewBakedCourt3D(W, manifest, () => new Uint8Array(4)), /wrong size/);
  assert.throws(() => exportLighting(set, path), /EEXIST/);
  set.receivers[0].id = '../escape';
  assert.throws(() => exportLighting(set, join(temp, 'rejected')), /receiver identity/);
});
