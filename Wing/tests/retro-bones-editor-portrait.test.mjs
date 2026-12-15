// SPDX-License-Identifier: Apache-2.0
// Exercise the single-image input and correction path without loading a project.
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodePng } from '../server/motionforge/lib/png.mjs';
import { portraitHeader, portraitArtwork, readEstimate, moveJoint, nudgeJoint } from '../src/retro-rig-portrait.ts';

const size = { width: 120, height: 200 };
const joints = {
  head: [60, 32],
  body: [60, 102],
  arm: [82, 40],
  back_arm: [38, 40],
  leg: [72, 116],
  back_leg: [48, 116]
};
const source = { ...size, joints };

test('a single PNG is checked before preview, regardless of its MIME label', async () => {
  const bytes = encodePng({ ...size, data: new Uint8Array(size.width * size.height * 4) });
  const png = new File([bytes], '原画.png');
  assert.deepEqual(await portraitHeader([png]), size);
  await assert.rejects(portraitHeader([]));
  await assert.rejects(portraitHeader([png, png]));
  await assert.rejects(portraitHeader([new File(['not a PNG'], '角色.png', { type: 'image/png' })]));
  await assert.rejects(portraitHeader([new File([bytes.subarray(0, 22)], 'broken.png')]));
  await assert.rejects(portraitHeader([{ name: 'oversize.png', size: 12 * 1024 * 1024 + 1 }]));
  for (const [width, height] of [
    [23, 64],
    [4097, 90],
    [2048, 2049]
  ]) {
    const oversized = bytes.slice(0, 33);
    const view = new DataView(oversized.buffer, oversized.byteOffset);
    view.setUint32(16, width);
    view.setUint32(20, height);
    await assert.rejects(portraitHeader([new File([oversized], 'large.png')]));
  }
});

test('preview results must fit the current image, with complete anchor pairs and optional limbs', () => {
  assert.deepEqual(readEstimate(source, size), joints);
  const full = { ...joints, knee: [73, 155], elbow: [96, 67] };
  assert.deepEqual(readEstimate({ ...size, joints: full }, size), full);
  for (const result of [
    null,
    { ...source, width: 119 },
    { ...source, joints: {} },
    ...[
      { head: [1, NaN] },
      { arm: [-1, 10] },
      { leg: [122, 140] },
      { body: [20] },
      { knee: [8, 20, 42] },
      { elbow: null }
    ].map(change => ({ ...size, joints: { ...joints, ...change } }))
  ])
    assert.throws(() => readEstimate(result, size));
});

test('drag deltas reflect displayed size and the arrow keys clamp to native pixels', () => {
  const original = structuredClone(joints);
  const viewport = { width: 60, height: 100 };
  assert.deepEqual(moveJoint(joints.head, 10, -8, size, viewport), [80, 16]);
  assert.deepEqual(moveJoint(joints.head, -300, 600, size, viewport), [0, 199]);
  assert.deepEqual(nudgeJoint(joints.arm, 'ArrowUp', false, size), [82, 39]);
  assert.deepEqual(nudgeJoint(joints.arm, 'ArrowRight', true, size), [92, 40]);
  assert.deepEqual(nudgeJoint([119, 0], 'ArrowRight', false, size), [119, 0]);
  assert.equal(nudgeJoint(joints.arm, 'Enter', false, size), null);
  assert.deepEqual(joints, original);
});

test('preview sends only the image, publication adds a separate exact joint document', () => {
  const png = 'AQIDBA==';
  const single = [{ path: 'source/character.png', data: png }];
  assert.deepEqual(portraitArtwork(png), single);
  const changed = { ...joints, head: [58, 39] };
  const result = portraitArtwork(png, changed);
  assert.deepEqual(result, [
    ...single,
    { path: 'joints.json', data: Buffer.from(JSON.stringify({ joints: changed })).toString('base64') }
  ]);
  assert.deepEqual(portraitArtwork(png, joints)[0], single[0]);
});
