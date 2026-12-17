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

test('curved sleeve boundaries keep broad bends between the five original handles', async t => {
  const image = decodePng(Buffer.from(tunic().data, 'base64'));
  const edge = y =>
    121 + Math.round(6 * Math.max(0, 1 - Math.abs(y - 112) / 19) - 5 * Math.max(0, 1 - Math.abs(y - 162) / 13));
  for (let y = 78; y < 195; y++)
    for (let x = 110; x < 137; x++)
      image.data.set(x < edge(y) ? [40, 120, 174, 255] : [92, 130, 175, 255], 4 * (y * image.width + x));
  const file = item('source/character.png', encodePng(image));
  const { joints, guides, reviewSides } = await previewArtwork([file]);
  assert.deepEqual(reviewSides, []);
  assert.equal(guides.left.length, 5);
  const right = guides.right;
  const correction = { joints, guides };
  const { plan } = silhouettePlan(image, correction);
  const rows = plan.parts.find(part => part.name === 'arm_front').rectangles;
  const errors = rows.filter(([, y]) => y >= 90 && y < 190).map(([x, y]) => Math.abs(x - edge(y)));
  assert.ok(Math.max(...errors) <= 2, 'largest assignment error ' + Math.max(...errors));
  assert.ok(right.length > 5 && right.length <= 9);
  const options = project(t);
  const result = await generateArtworkCharacter(options, [file, item('joints.json', correction)]);
  assert.equal(result.qa.passed, true);
});

test('a cut preview uses the verified layers, respects corrected seams, and never publishes', async t => {
  const { previewArtworkLayers } = await import('../server/bones-artwork.mjs');
  const file = tunic();
  const options = project(t);
  const { joints, guides } = await previewArtwork([file]);
  const pack = () => [file, item('joints.json', { joints, guides })];
  const result = await previewArtworkLayers(pack());
  assert.equal(result.layers.length, 6);
  assert.ok(result.repairedPixels > 0);
  for (const part of result.layers) {
    const image = decodePng(Buffer.from(part.png, 'base64'));
    assert.ok(Math.max(image.width, image.height) <= 256);
    assert.ok(image.data.some((n, i) => i % 4 === 3 && n > 0));
  }
  const layer = (result, name) => result.layers.find(p => p.name === name);
  const before = layer(result, 'arm_front');
  guides.right[2][0] += 3;
  const changed = await previewArtworkLayers(pack());
  assert.notEqual(layer(changed, 'arm_front').png, before.png);
  assert.deepEqual(layer(changed, 'arm_back'), layer(result, 'arm_back'));
  const abort = new AbortController();
  const request = previewArtworkLayers(pack(), abort.signal);
  abort.abort();
  await assert.rejects(request, { name: 'AbortError' });
  for (const invalid of [
    [file],
    [file, item('job.json', {})],
    [...pack(), file],
    [file, item('joints.json', { joints, guides: { ...guides, right: Array(10).fill([121, 170]) } })]
  ])
    await assert.rejects(previewArtworkLayers(invalid));
  assert.deepEqual(fs.readdirSync(options.projectDir), []);
  const bound = await generateArtworkCharacter(options, pack());
  assert.equal(bound.qa.artwork.repairedPixels, changed.repairedPixels);
});

test('AI seam suggestions are bound to the approved pixels and re-cut before any edit', async () => {
  const { adviseLayers } = await import('../server/bones-layer-advice.mjs');
  const file = tunic(),
    { joints, guides } = await previewArtwork([file]);
  const artwork = [file, item('joints.json', { joints, guides })];
  const before = structuredClone(artwork);
  const sends = [];
  let apiKey = 'local-secret';
  const byok = {
    loadRawConfig: () => ({
      preferredBrain: 'openai',
      openai: { apiKey, baseUrl: 'https://vision.invalid', textModel: 'vision' }
    }),
    pickAvailableLlm: () => 'openai',
    generateMultimodalText: async value => {
      sends.push(value);
      return { text: JSON.stringify(answer) };
    }
  };
  const call = (visual, files = artwork) => adviseLayers({ visual, artwork: files }, 'private-project', byok);
  const p = await call('preview');
  assert.deepEqual(sends, []);
  assert.doesNotMatch(JSON.stringify(p), /private-project|local-secret/);
  const sheet = decodePng(Buffer.from(p.sheet.split(',')[1], 'base64'));
  assert.deepEqual([sheet.width, sheet.height], [1000, 720]);
  const change = structuredClone(guides);
  change.right[2][0] += 2;
  const answer = { left: change.left, right: change.right };
  await assert.rejects(call(p.digest, [file, item('joints.json', { joints, guides: change })]), { status: 409 });
  apiKey = 'different-secret';
  await assert.rejects(call(p.digest), { status: 409 });
  apiKey = 'local-secret';
  assert.equal(sends.length, 0);
  const result = await call(p.digest);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].attachments[0].dataUrl, p.sheet);
  assert.doesNotMatch(sends[0].userPrompt, /private-project|source\/|local-secret|data:image/);
  assert.deepEqual(result.guides, change);
  assert.equal(result.layers.length, 6);
  // This still reconstructs the original image but cuts the elbow off its arm.
  answer.right[2][0] = 180;
  await assert.rejects(call(p.digest), { status: 422 });
  answer.right[2][0] = 130;
  await assert.rejects(call(p.digest), { status: 422 });
  answer.right[2][0] = 70;
  await assert.rejects(call(p.digest));
  answer.right[2][0] = 121;
  answer.hem = 222;
  await assert.rejects(call(p.digest));
  assert.deepEqual(artwork, before);
});

test('a sliding tip follows its moving base without folding at the parent attachment', async t => {
  const options = project(t);
  const { files, manifest } = art();
  Object.assign(manifest.parts[1], {
    binding: 'sliding',
    pivot: [16, 16],
    mesh_joint: { name: 'tip', pivot: [16, 10], towards: [16, 4], transition: 5, grid: 3 }
  });
  files[1] = item('parts/manifest.json', manifest);
  files.push(
    item('motion-brief.json', {
      clips: [
        { name: 'idle', loop: true, duration: 1, keys: [{ at: 0.5, pose: { body: { y: 1 } } }] },
        {
          name: 'extend',
          duration: 1,
          units: 'world',
          keys: [{ at: 0.5, pose: { head: { x: 24 }, tip: { rotate: 4 } } }]
        }
      ]
    })
  );
  const result = await generateArtworkCharacter(options, files);
  assert.equal(result.qa.passed, true);
  const rig = load(options, result);
  const points = time => rig.pose({ animation: 'extend', time }).draws.find(d => d.slot === 'head').positions;
  const rest = points(0),
    extended = points(0.5);
  assert.ok(rest.length > 8);
  for (let i = 0; i < rest.length; i += 2) assert.ok(Math.abs(extended[i] - rest[i] - 24) < 1);
  delete manifest.parts[1].mesh_joint;
  files[1] = item('parts/manifest.json', manifest);
  await assert.rejects(generateArtworkCharacter(options, files));
});
