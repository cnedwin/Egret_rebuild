// SPDX-License-Identifier: Apache-2.0
// Exercise the actual folder decoder and publication boundary with temporary project files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { generateArtworkCharacter, previewArtwork } from '../server/bones-artwork.mjs';
import { generateAgentBonesCharacter } from '../server/bones-character.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { silhouettePlan } from '../server/bones-silhouette.mjs';
import { decodePng, encodePng } from '../server/motionforge/lib/png.mjs';
import { alphaComposite, createRaster } from '../server/motionforge/lib/raster.mjs';

function project(t) {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-art-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  return { projectDir, projectId: 'demo', slotId: 'hero' };
}

function item(path, data) {
  const bytes = Buffer.from(typeof data === 'object' && !(data instanceof Uint8Array) ? JSON.stringify(data) : data);
  return { path, data: bytes.toString('base64') };
}

function art() {
  function solid(size, rgba) {
    const image = createRaster(size, size);
    for (let i = 0; i < image.data.length; i += 4) image.data.set(rgba, i);
    return image;
  }
  const source = createRaster(32, 32),
    body = solid(16, [40, 80, 255, 255]),
    head = solid(12, [255, 50, 100, 255]);
  alphaComposite(source, body, 8, 12);
  alphaComposite(source, head, 10, 4);
  const manifest = {
    width: 32,
    height: 32,
    parts: [
      { name: 'body', file: 'shirt.png', left: 8, top: 12, width: 16, height: 16, pivot: [16, 20] },
      { name: 'head', parent: 'body', file: 'face.png', left: 10, top: 4, width: 12, height: 12 }
    ]
  };
  const cutPlan = {
    size: [32, 32],
    drawOrder: ['body', 'head'],
    parts: [
      { name: 'body', pivot: [16, 20] },
      { name: 'head', parent: 'body', pivot: [16, 14], rectangles: [[10, 4, 22, 16]] }
    ]
  };
  const original = item('source/character.png', encodePng(source));
  return {
    original,
    manifest,
    cutPlan,
    files: [
      original,
      item('parts/manifest.json', manifest),
      item('parts/shirt.png', encodePng(body)),
      item('parts/face.png', encodePng(head))
    ]
  };
}

function load(options, result) {
  const text = url => fs.readFileSync(path.join(options.projectDir, 'assets', path.basename(url)), 'utf8');
  return createBonesRig(JSON.parse(text(result.url)), text(result.atlasUrl));
}

test('separated layers infer a pivot from overlapping alpha, preserve art and accept authored key poses', async t => {
  const options = project(t),
    { files } = art();
  files.push(
    item('job.json', {
      version: 2,
      name: 'friend',
      art: 'source/character.png',
      partsManifest: 'parts/manifest.json',
      motion: 'motion-brief.json',
      idle: 'idle',
      scale: 1,
      spine: '4.3'
    })
  );
  files.push(
    item('motion-brief.json', {
      clips: [
        { name: 'idle', preset: 'idle' },
        { name: 'nod', keys: [{ at: 0.5, pose: { head: { rotate: 6 } }, events: ['hello'] }] }
      ]
    })
  );
  const result = await generateArtworkCharacter(options, files);
  assert.deepEqual(result.animations, ['idle', 'nod']);
  assert.deepEqual(result.qa.artwork, { input: 'layers', layers: 2, estimatedPivots: ['head'] });
  const rig = load(options, result);
  const head = rig.bones.find(b => b.name === 'head');
  assert.deepEqual([head.x, head.y], [0, 6]);
  assert.equal(rig.pose({ animation: 'nod', time: 0.5 }).bones[2].rotation, 6);
  assert.equal(rig.events({ animation: 'nod', from: 0, to: 1 })[0].name, 'hello');
  assert.deepEqual(fs.readdirSync(options.projectDir), ['assets']);
  assert.equal(fs.readdirSync(path.join(options.projectDir, 'assets')).length, 4);
});

test('local artwork directory and in-memory cut plan build the same roles without bypassing runtime QA', async t => {
  const options = project(t),
    { original, cutPlan } = art();
  const files = [original, item('cut-plan.json', cutPlan)];
  const artworkDir = path.join(options.projectDir, 'input');
  fs.mkdirSync(path.join(artworkDir, 'source'), { recursive: true });
  for (const file of files) fs.writeFileSync(path.join(artworkDir, file.path), Buffer.from(file.data, 'base64'));
  const upload = await generateArtworkCharacter(options, files);
  const local = await generateAgentBonesCharacter({ ...options, artworkDir });
  assert.equal(upload.qa.artwork.input, 'cut-plan');
  assert.equal(local.qa.passed, true);
  assert.deepEqual(upload.animations, ['idle', 'move', 'attack', 'hit']);
  assert.deepEqual(load(options, local).bones, load(options, upload).bones);
  assert.notEqual(local.url, upload.url);
});

test('malformed files, aliases, references outside the selection and incorrect layer reconstructions never publish', async t => {
  const options = project(t),
    { files, original, cutPlan, manifest } = art();
  for (const bad of [
    [],
    Array(97).fill(original),
    ...[
      '../other.png',
      '/abs.png',
      'C:/escape.png',
      'x\\y.png',
      'folder//art.png',
      'a/./b.png',
      'a/%2e%2e/b.png',
      'a.js'
    ].map(name => [...files, item(name, '{}')]),
    [original, { ...original, path: 'source/CHARACTER.png' }],
    [{ ...original, data: 'data:image/png;base64,' + original.data }],
    [{ ...original, data: '!'.repeat(4) }],
    [{ ...original, data: 'A'.repeat(20 * 1024 * 1024) }],
    [...files, item('job.json', { art: '../source/character.png' })],
    [...files, item('job.json', { motion: '/absolute.json' })],
    [...files, item('job.json', { partsManifest: 'parts/../parts/manifest.json' })],
    [...files, item('job.json', '{"__proto__":{"x":42}}')],
    [
      original,
      item('cut-plan.json', { ...cutPlan, parts: [cutPlan.parts[0], { ...cutPlan.parts[1], mask: '../x.png' }] })
    ],
    [original, item('parts/manifest.json', { ...manifest, parts: [manifest.parts[0]] }), files[2]],
    [
      original,
      item('parts/manifest.json', {
        ...manifest,
        parts: [manifest.parts[0], { ...manifest.parts[1], file: '../face.png' }]
      }),
      files[2],
      files[3]
    ],
    [...files, item('motion-brief.json', { clips: [{ name: 'idle', duration: 1e7 }] })]
  ]) {
    await assert.rejects(generateArtworkCharacter(options, bad));
    assert.deepEqual(fs.readdirSync(options.projectDir), []);
  }
});

test('a gap between two layer contacts puts the inferred hinge inside the thicker overlap and preserves explicit pivots', async t => {
  const options = project(t);
  const source = createRaster(80, 80),
    shirt = createRaster(52, 40),
    face = createRaster(52, 27);
  for (let i = 0; i < shirt.data.length; i += 4) shirt.data.set([60, 80, 160, 255], i);
  for (let y = 0; y < 27; y++)
    for (let x = 0; x < 52; x++) {
      // The neck and a stray tassel touch the coat in two separate places.
      if (y < 20 || (x >= 10 && x < 17) || (x >= 44 && x < 47)) face.data.set([225, 180, 110, 255], 4 * (y * 52 + x));
    }
  alphaComposite(source, shirt, 14, 30);
  alphaComposite(source, face, 14, 10);
  const generate = pivot =>
    generateArtworkCharacter(options, [
      item('source/character.png', encodePng(source)),
      item('parts/manifest.json', {
        width: 80,
        height: 80,
        parts: [
          { name: 'body', file: 'shirt.png', left: 14, top: 30, width: 52, height: 40, pivot: [40, 50] },
          { name: 'head', parent: 'body', file: 'face.png', left: 14, top: 10, width: 52, height: 27, pivot }
        ]
      }),
      item('parts/shirt.png', encodePng(shirt)),
      item('parts/face.png', encodePng(face))
    ]);
  const head = result => {
    const bone = load(options, result).bones.find(b => b.name === 'head');
    return [bone.x, bone.y];
  };
  const inferred = await generate();
  assert.deepEqual(head(inferred), [-12.5, 16.5]);
  assert.deepEqual(inferred.qa.artwork.pivotCorrections, [
    { name: 'head', reason: 'overlap-gap', from: [37.1, 33.5], to: [27.5, 33.5] }
  ]);
  const authored = await generate([37, 34]);
  assert.deepEqual(head(authored), [-3, 16]);
  assert.equal(authored.qa.artwork.pivotCorrections, undefined);
});

function tunic(plainLeft = false) {
  const image = createRaster(190, 302);
  function fill(x0, x1, top, bottom, color = [40, 120, 174, 255]) {
    for (let y = top; y < bottom; y++) for (let x = x0; x < x1; x++) image.data.set(color, 4 * (y * 190 + x));
  }
  fill(71, 119, 10, 60);
  fill(89, 101, 60, 78);
  fill(69, 121, 78, 210);
  fill(72, 92, 210, 285);
  fill(98, 118, 210, 285);
  const sleeve = [92, 130, 175, 255];
  fill(53, 69, 78, 195, plainLeft ? undefined : sleeve);
  fill(121, 137, 78, 195, sleeve);
  // Short bright embroidery crosses the elbow. The actual seam continues past it.
  fill(61, 63, 137, 148, [255, 255, 255, 255]);
  fill(127, 129, 137, 148, [255, 255, 255, 255]);
  return item('source/character.png', encodePng(image));
}

test('sleeve suggestions follow persistent edges across elbow decorations and keep manual edits', async t => {
  const file = tunic();
  const { guides, joints, reviewSides } = await previewArtwork([file]);
  assert.deepEqual(guides.left[2], [69, 142]);
  assert.ok(guides.left.every(([x]) => x === 69));
  assert.ok(guides.right.every(([x]) => x === 121));
  assert.deepEqual(guides.right[2], [121, 142]);
  assert.deepEqual(reviewSides, []);
  const options = project(t);
  await assert.rejects(generateArtworkCharacter(options, [file]));
  joints.elbow[0] += 1;
  guides.right[2][0] += 1;
  const result = await generateArtworkCharacter(options, [file, item('joints.json', { joints, guides })]);
  assert.deepEqual(result.qa.artwork.joints.elbow, joints.elbow);
  assert.equal(result.qa.passed, true);
});

test('a short decoration alone does not qualify as a visible seam', async () => {
  const { reviewSides } = await previewArtwork([tunic(true)]);
  assert.deepEqual(reviewSides, ['left']);
});

test('the confirmed sleeve width drives the elbow blend and mesh spacing independently on each side', async () => {
  const file = tunic();
  const { guides, joints } = await previewArtwork([file]);
  guides.right = guides.right.map(([, y]) => [125, y]);
  guides.left = guides.left.map(([, y]) => [69, y]);
  const { plan } = silhouettePlan(decodePng(Buffer.from(file.data, 'base64')), { guides, joints });
  const joint = name => plan.parts.find(p => p.name === name).mesh_joint;
  assert.equal(joint('arm_front').transition, 12 * 1.35);
  assert.equal(joint('arm_front').grid, 3);
  assert.equal(joint('arm_back').transition, 16 * 1.35);
  assert.equal(joint('arm_back').grid, 4);
});

test('a circular pad can move the hinge off the limb midpoint, while a stripe on the other sleeve cannot', async () => {
  const source = decodePng(Buffer.from(tunic().data, 'base64'));
  for (let y = 127; y <= 139; y++)
    for (let x = 123; x <= 135; x++) {
      if ((x - 129) ** 2 + (y - 133) ** 2 <= 36) source.data.set([14, 35, 60, 255], 4 * (y * source.width + x));
    }
  const { joints, guides } = await previewArtwork([item('source/character.png', encodePng(source))]);
  assert.ok(Math.hypot(joints.elbow[0] - 129, joints.elbow[1] - 133) <= 1);
  assert.deepEqual(joints.back_elbow, [61, 142]);
  // A previously valid hand edit near the old midpoint must still load.
  const handEdit = { guides, joints: { ...joints, elbow: [129, 181] } };
  assert.doesNotThrow(() => silhouettePlan(source, handEdit));
  handEdit.joints.elbow = [129, 192];
  assert.throws(() => silhouettePlan(source, handEdit), /校正点/);
});
