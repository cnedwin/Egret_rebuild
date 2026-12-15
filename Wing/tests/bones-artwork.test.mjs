// SPDX-License-Identifier: Apache-2.0
// Exercise the actual folder decoder and publication boundary with temporary project files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { generateArtworkCharacter } from '../server/bones-artwork.mjs';
import { generateAgentBonesCharacter } from '../server/bones-character.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { encodePng } from '../server/motionforge/lib/png.mjs';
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
