// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBonesRig, createBonesPlayer } from '../public/runtime/egret-bones.mjs';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { evaluatorScript, previewHtml } from '../server/motionforge/lib/preview.mjs';

const atlas = 'wing.png\nsize: 16,16\nwing\nbounds:0,0,16,16\n';
function documentFor(count = 2, bones = Math.max(2, count)) {
  const vertices = [];
  for (const [x, y] of [
    [-8, 8],
    [8, 8],
    [8, -8],
    [-8, -8]
  ]) {
    vertices.push(count);
    for (let i = 0; i < count; i++) vertices.push(i, x - 2 * i, y, 1 / count);
  }
  return {
    format: 'egret.bones/1',
    skeleton: { width: 16, height: 16 },
    bones: Array.from({ length: bones }, (_, i) =>
      i ? { name: 'b' + i, parent: 'root', x: i * 2 } : { name: 'root' }
    ),
    slots: [{ name: 'part', bone: 'root', attachment: 'wing', color: 'ff80c0ff' }],
    skins: [
      {
        name: 'default',
        attachments: {
          part: {
            wing: { type: 'mesh', uvs: [0, 0, 1, 0, 1, 1, 0, 1], vertices, triangles: [0, 1, 2, 2, 3, 0], hull: 4 }
          }
        }
      }
    ],
    animations: {
      lift: {
        bones: { b1: { translate: [{}, { time: 1, x: 8, y: 4 }] } },
        attachments: { default: { part: { wing: { deform: [{ time: 0.75, vertices: [1, 2] }] } } } }
      }
    }
  };
}
test('GPU posing keeps exact local coordinates per influence and isolates mutable inspection data', () => {
  const rig = createBonesRig(documentFor(), atlas);
  const opts = { animation: 'lift', time: 0.5 };
  const expected = rig.pose(opts).draws[0];
  assert.equal(expected.binding, undefined);
  const a = rig.renderPose(opts).draws[0];
  assert.ok(a.binding);
  assert.equal(typeof Object.getOwnPropertyDescriptor(a, 'positions').get, 'function');
  assert.deepEqual([...a.binding.buffers().influences.slice(0, 8)], [-8, 8, 0.5, 0, -10, 8, 0.5, 1]);
  for (const key of ['positions', 'uvs', 'triangles']) {
    assert.deepEqual(a[key], expected[key]);
    assert.equal(a[key], a[key]);
    a[key].fill(0);
  }
  a.binding.buffers().influences.fill(0);
  const player = createBonesPlayer(rig, { gpu: true });
  player.play('lift');
  player.update(0.5);
  const b = player.pose().draws[0];
  assert.equal(b.binding, a.binding);
  assert.equal(b.binding.buffers().influences[0], -8);
  for (const key of ['positions', 'uvs', 'triangles']) assert.deepEqual(b[key], expected[key]);
  player.dispose();
});
test('deforms, very large palettes and wide blends keep all CPU weights', () => {
  for (const [n, bones, time] of [
    [2, 2, 0.75],
    [5, 5, 0],
    [2, 61, 0]
  ]) {
    const rig = createBonesRig(documentFor(n, bones), atlas);
    const options = { animation: 'lift', time };
    assert.deepEqual(rig.renderPose(options), rig.pose(options));
  }
  assert.ok(createBonesRig(documentFor(4, 60), atlas).renderPose().draws[0].binding);
});

function rigidDocument(bones = 2) {
  const rig = documentFor(2, bones);
  rig.slots[0].bone = 'b1';
  rig.skins[0].attachments.part = {
    wing: { width: 16, height: 16 },
    folded: { path: 'wing', width: 12, height: 16, rotation: 23, scaleX: -1, x: 2, y: 3 }
  };
  delete rig.animations.lift.attachments;
  return rig;
}
test('rigid region binding is opt-in, shared per attachment and independent of mutable inspections', () => {
  const rig = createBonesRig(rigidDocument(), atlas);
  const options = { animation: 'lift', time: 0.5 };
  const expected = rig.pose(options);
  const next = rig.renderPose(options, { regionBindings: true }).draws[0];
  assert.equal(rig.hasWeightedMeshes, false);
  assert.ok(Object.isFrozen(next.binding));
  assert.equal(next.binding.bytes, 300);
  const { influences } = next.binding.buffers();
  for (const [i, xy] of [
    [-8, -8],
    [-8, 8],
    [8, 8],
    [8, -8]
  ].entries()) {
    assert.deepEqual([...influences.slice(i * 16, i * 16 + 16)], [...xy, 1, 1, ...Array(12).fill(0)]);
  }
  for (const key of ['positions', 'uvs', 'triangles']) {
    assert.equal(typeof Object.getOwnPropertyDescriptor(next, key).get, 'function');
    assert.equal(next[key], next[key]);
    assert.deepEqual(next[key], expected.draws[0][key]);
    next[key].fill(0);
  }
  for (const buffer of Object.values(next.binding.buffers())) buffer.fill(0);
  const moved = rig.renderPose({ animation: 'lift', time: 1 }, { regionBindings: true }).draws[0];
  assert.equal(moved.binding, next.binding);
  assert.deepEqual(moved.binding.buffers().influences, influences);
  for (const key of ['uvs', 'triangles']) assert.deepEqual(moved.binding.buffers()[key], expected.draws[0][key]);
  assert.deepEqual(moved.positions, rig.pose({ animation: 'lift', time: 1 }).draws[0].positions);
  const swap = { ...options, attachments: { part: 'folded' } };
  const folded = rig.renderPose(swap, { regionBindings: true }).draws[0];
  assert.notEqual(folded.binding, next.binding);
  assert.deepEqual(folded.positions, rig.pose(swap).draws[0].positions);
  assert.deepEqual(rig.pose(options), expected);
  assert.deepEqual(rig.renderPose(options), expected);
  assert.deepEqual(rig.renderPose(options, { regionBindings: 1 }), expected);
  const player = createBonesPlayer(rig, { gpu: true });
  try {
    player.play('lift');
    player.update(0.5);
    assert.deepEqual(player.pose(), expected);
  } finally {
    player.dispose();
  }
});
test('rigid regions fall back with oversized palettes, matrices or local coordinates', () => {
  const huge = rigidDocument();
  huge.skins[0].attachments.part.wing.x = 2e7;
  for (const [doc, opts] of [
    [rigidDocument(61), {}],
    [rigidDocument(), { x: 1e8 }],
    [huge, {}]
  ]) {
    const rig = createBonesRig(doc, atlas);
    assert.deepEqual(rig.renderPose(opts, { regionBindings: true }), rig.pose(opts));
  }
  const rig = createBonesRig(rigidDocument(60), atlas);
  assert.ok(rig.renderPose({}, { regionBindings: true }).draws[0].binding);
});
test('offline WebGL skinning matches CPU pixels without skinning twice or reuploading each frame', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE for WebGL'
}, async () => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage();
    await page.context().setOffline(true);
    await page.addScriptTag({ content: evaluatorScript() + '\nglobalThis.viewer=MotionForgePose;' });
    const result = await page.evaluate(
      ({ data, rigid, atlas }) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const image = document.createElement('canvas');
        image.width = image.height = 16;
        const ctx = image.getContext('2d');
        ctx.fillStyle = '#aaddff';
        ctx.fillRect(0, 0, 16, 16);
        ctx.fillStyle = '#ff8800';
        ctx.fillRect(0, 0, 8, 8);
        const rig = viewer.createBonesRig(data, atlas);
        const surface = viewer.createBonesSurface(canvas, [image], rig.pages);
        const gl = canvas.getContext('webgl');
        const pixels = pose => {
          surface.draw(pose, 1 / 16, 1 / 16, 0, 0);
          const buf = new Uint8Array(64 * 64 * 4);
          gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          return buf;
        };
        let different = 0,
          visible = 0;
        for (const time of [0, 0.5, 0.75]) {
          const opts = { animation: 'lift', time };
          const next = rig.renderPose(opts);
          if (time < 0.75)
            Object.defineProperty(next.draws[0], 'positions', {
              get() {
                throw Error('CPU skinning in GPU draw');
              }
            });
          const rendered = pixels(next),
            cpu = pixels(rig.pose(opts));
          different += rendered.filter((v, i) => Math.abs(v - cpu[i]) > 1).length;
          visible += rendered.filter((v, i) => i % 4 === 3 && v > 0).length;
        }
        const stats = surface.stats();
        // Compiling a new rig on each key edit must not keep every binding alive forever.
        for (let i = 0; i < 130; i++)
          surface.draw(viewer.createBonesRig(data, atlas).renderPose(), 1 / 16, 1 / 16, 0, 0);
        const edited = surface.stats();
        const regionRig = viewer.createBonesRig(rigid, atlas);
        let regionDifferences = 0,
          regionVisible = 0;
        for (const time of [0, 0.5, 1]) {
          const options = { animation: 'lift', time };
          const pose = regionRig.renderPose(options, { regionBindings: true });
          // A cached region draw must not expand the inspected CPU geometry.
          for (const key of ['positions', 'uvs', 'triangles'])
            Object.defineProperty(pose.draws[0], key, {
              get() {
                throw Error('unexpected region inspection');
              }
            });
          const rendered = pixels(pose);
          const expected = pixels(regionRig.pose(options));
          regionDifferences += rendered.filter((v, i) => Math.abs(v - expected[i]) > 1).length;
          regionVisible += rendered.filter((v, i) => i % 4 === 3 && v > 0).length;
        }
        const regions = surface.stats();
        surface.dispose();
        surface.dispose();
        return {
          different,
          visible,
          stats,
          edited,
          regions,
          regionDifferences,
          regionVisible,
          disposed: surface.stats(),
          error: gl.getError()
        };
      },
      { data: documentFor(), rigid: rigidDocument(), atlas }
    );
    assert.equal(result.error, 0);
    assert.equal(result.different, 0);
    assert.ok(result.visible > 2500);
    assert.equal(result.stats.uploads, 1);
    assert.equal(result.stats.gpuDraws, 2);
    assert.equal(result.stats.cpuDraws, 4);
    assert.equal(result.edited.bytes, result.stats.bytes * 128);
    assert.equal(result.disposed.bytes, 0);
    assert.equal(result.regionDifferences, 0);
    assert.ok(result.regionVisible > 0);
    assert.equal(result.regions.gpuDraws - result.edited.gpuDraws, 3);
    assert.equal(result.regions.cpuDraws - result.edited.cpuDraws, 3);
    assert.equal(result.regions.uploads - result.edited.uploads, 1);
    await page.goto('about:blank');
    await page.setContent(
      previewHtml({
        title: 'Pause',
        skeleton: documentFor(),
        atlas,
        pages: new Map([['wing.png', encodeRgbaToPng(16, 16, Buffer.alloc(16 * 16 * 4, 255))]])
      })
    );
    await page.waitForFunction(() => globalThis.__motionforge?.surfaceStats()?.uploads > 0, undefined, {
      timeout: 5000
    });
    const paused = await page.evaluate(async () => {
      const player = globalThis.__motionforge;
      player.seek('lift', 0.25);
      const before = player.surfaceStats().gpuDraws;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))));
      const after = player.surfaceStats().gpuDraws;
      player.seek('lift', 0.5);
      return [before, after, player.surfaceStats().gpuDraws];
    });
    assert.equal(paused[0], paused[1]);
    assert.equal(paused[2], paused[0] + 1);
  } finally {
    await browser.close();
  }
});
