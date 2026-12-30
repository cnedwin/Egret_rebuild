// SPDX-License-Identifier: Apache-2.0
// Verify the public snapshot independently from the optional Windows executable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '@egret/engine/world3d';
import { encodeRayQueries, readRayHits, mirrorRays, mirrorPixels } from '../../tools/lib/world3d-rays.mjs';
import { createBakeScene3D } from '../../examples/open-world/kit/stone-court.mjs';

test('ray snapshots retain the closest surface on both sides and own the CPU geometry', () => {
  const root = new W.Scene3D();
  const surface = new W.Mesh3D(
    W.createPlaneGeometry3D({ width: 4, height: 3 }),
    W.createStandardMaterial3D({ color: 0xff0000 })
  );
  surface.setPosition(0, 0, -2);
  root.addChild(surface);
  const snapshot = W.captureRayScene3D(root);
  const front = [0.54, 0.1, 0],
    dir = [0, 0, -1];
  const hit = snapshot.intersect(front, dir, 10);
  assert.equal(hit.distance, 2);
  assert.equal(snapshot.albedo[3 * hit.triangle], Math.fround(0.95)); // Diffuse transport clamps albedo.
  assert.equal(snapshot.intersect(front, dir, 1), undefined);
  assert.equal(snapshot.intersect(front, [1, 0, 0], 30), undefined);
  assert.equal(snapshot.intersect([0.54, 0, -3], [0, 0, 1], 10).distance, 1);
  assert.throws(() => snapshot.intersect(front, [0, 0, -2], 3), /WORLD3D_INPUT_INVALID/);
  assert.throws(() => snapshot.intersect(front, dir, NaN), /WORLD3D_INPUT_INVALID/);
  surface.setPosition(0, 0, -6);
  snapshot.positions.fill(0);
  assert.deepEqual(snapshot.intersect(front, dir, 10), hit);
  assert.equal(W.captureRayScene3D(root).intersect(front, dir, 10).distance, 6);
});

test('a fixed mirror sees the rear gate without screen-space inputs', () => {
  const set = createBakeScene3D(W);
  const snap = W.captureRayScene3D(set.root);
  const rays = mirrorRays({ ...set.mirror, columns: 64, rows: 36 });
  const hits = [];
  for (let i = 0; i < rays.length; i += 8) {
    hits.push(snap.intersect(rays.subarray(i, i + 3), rays.subarray(i + 4, i + 7), rays[i + 7]));
  }
  const image = mirrorPixels(snap, rays, hits, set.mirror.camera[2]);
  assert.ok(image.behind > 100 && image.count > image.behind && image.count < hits.length);
  assert.throws(() => mirrorRays({ ...set.mirror, columns: 0 }));
});

test('bound native ray and hit packets, reject partial, mismatched and non-finite responses', () => {
  const tri = [0, 0, -1, 1, 0, -1, 0, 1, -1],
    ray = [0, 0, 0, 0.001, 0, 0, -1, 10];
  const frame = encodeRayQueries(tri, ray);
  assert.equal(frame.length, 84);
  assert.equal(frame.toString('ascii', 0, 4), 'EGR1');
  assert.equal(frame.readFloatLE(24), -1);
  assert.throws(() => encodeRayQueries(tri, []));
  assert.throws(() =>
    encodeRayQueries(
      tri,
      ray.map(() => 0)
    )
  );
  assert.throws(() => encodeRayQueries(tri, ray.with(1, Infinity)));
  const bytes = Buffer.alloc(32);
  bytes.write('EGH1');
  bytes.writeUInt32LE(1, 4);
  bytes.writeUInt32LE(1, 8);
  bytes.writeUInt32LE(0xffffffff, 16);
  assert.deepEqual(readRayHits(bytes, 1, ray), [undefined]);
  bytes.writeFloatLE(1, 20);
  assert.throws(() => readRayHits(bytes, 1, ray));
  bytes.writeUInt32LE(0, 16);
  assert.equal(readRayHits(bytes, 1, ray)[0].distance, 1);
  assert.throws(() => readRayHits(bytes.subarray(0, 29), 1, ray));
  assert.throws(() => readRayHits(bytes, 2, ray));
  bytes.writeFloatLE(NaN, 24);
  assert.throws(() => readRayHits(bytes, 1, ray));
});
