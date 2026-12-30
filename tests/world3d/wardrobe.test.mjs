// SPDX-License-Identifier: Apache-2.0
// Exercise the public example with the two recording renderers. No browser, network or graphics adapter.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'acorn';
import * as W from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';
import { createKit } from '../../examples/open-world/kit/kit.mjs';
import sample from '../../examples/open-world/wardrobe.mjs';

const position = (node, offset = [0, 0, 0]) => W.vec3TransformMat4([0, 0, 0], offset, node.matrixWorld);
const distance = (p, q) => Math.hypot(...p.map((value, i) => value - q[i]));

function makeLab(renderer, world3d = W) {
  const scene = new W.Scene3D();
  const camera = scene.addChild(W.createPerspectiveCamera3D({ fov: 50, aspect: 1.6, near: 0.1, far: 2000 }));
  const state = Object.fromEntries(sample.toggles.map(toggle => [toggle.key, toggle.on]));
  let tick, toggle;
  const lab = {
    scene,
    camera,
    renderer,
    world3d,
    need(...keys) {
      for (const key of keys) assert.ok(W[key], key);
    },
    seeded: seed => () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296,
    look: (p, target) => camera.setPosition(...p).lookAt(...target),
    isOn: name => state[name],
    onToggle(fn) {
      toggle = fn;
      for (const [name, on] of Object.entries(state)) fn(name, on);
    },
    onFrame(fn) {
      tick = fn;
    },
    note() {}
  };
  lab.kit = createKit(lab);
  const set = (key, on) => {
    state[key] = on;
    toggle(key, on);
  };
  return { lab, set, tick: (...args) => tick(...args) };
}

// Scan only the sample and the kit supplied by the lab. Follow static links, re-exports and deferred generators.
function sourceBytes() {
  const root = new URL('../../examples/open-world/', import.meta.url);
  const modules = new Set(['wardrobe.mjs', 'kit/kit.mjs']);
  let bytes = 0;
  for (const file of modules) {
    const url = new URL(file, root);
    const source = readFileSync(url, 'utf8');
    bytes += Buffer.byteLength(source);
    function visit(node) {
      if (!node?.type) return;
      if (
        node.type === 'ImportExpression' ||
        node.type === 'ImportDeclaration' ||
        (node.type.startsWith('Export') && node.source)
      ) {
        const link = node.source.value;
        assert.equal(typeof link, 'string', file + ': use literal module paths');
        assert.match(link, /^\.\.?\/.*\.m?js$/, file);
        const next = new URL(link, url);
        assert.ok(next.href.startsWith(root.href), file + ': keep generators in the example');
        modules.add(next.href.slice(root.href.length));
      }
      if (node.type === 'ArrayExpression')
        assert.ok(node.elements.length < 1024, file + ': generate large data tables');
      const value =
        node.type === 'TemplateElement' ? node.value.cooked : node.type === 'Literal' ? node.value : node.name;
      if (typeof value === 'string') {
        assert.doesNotMatch(
          value,
          /^(?:loadGltf3D|loadTexture3D|Image|createImageBitmap|XMLHttpRequest|fetch|atob|fromBase64|ImageDecoder)$/,
          file
        );
        assert.doesNotMatch(
          value,
          /^data:|base64|\.(?:glb|gltf|obj|fbx|png|jpe?g|webp|ktx2?|dds|bmp|gif|avif|svg|hdr|exr)\b|[A-Za-z0-9+/_-]{128}/i,
          file
        );
      }
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) child.forEach(visit);
        else if (child?.type) visit(child);
      }
    }
    visit(parse(source, { sourceType: 'module', ecmaVersion: 'latest' }));
  }
  assert.ok(modules.has('film/head.mjs'), 'include the face loaded at setup');
  return bytes;
}

// A fresh world3d namespace per build keeps the figure kit from sharing its cached geometry between runs.
async function generate() {
  const { lab } = makeLab({}, { ...W });
  try {
    await sample.setup(lab);
    const geometry = new Set(),
      pixels = new Set();
    function addPixels({ width, height, data }) {
      assert.ok(data instanceof Uint8Array);
      assert.equal(data.byteLength, width * height * 4);
      pixels.add(data);
    }
    lab.scene.environment.faces.forEach(addPixels);
    lab.scene.traverse(node => {
      if (!(node instanceof W.Mesh3D)) return;
      const g = node.geometry;
      for (const attribute of g.attributes.values()) geometry.add(attribute.data);
      if (g.index) geometry.add(g.index.data);
      for (const target of g.morphTargets) {
        if (target.position) geometry.add(target.position);
        if (target.normal) geometry.add(target.normal);
      }
      for (const map of Object.values(node.material)) {
        if (map instanceof W.Texture3D) addPixels(map.source);
      }
    });
    const cloth = lab.wardrobe.get('coat').material.map.source.data;
    assert.ok(pixels.has(cloth) && cloth.byteLength > 0);
    assert.ok(
      cloth.some((channel, i) => channel !== cloth[i % 4]),
      'the coat needs a pattern'
    );
    const fingerprint = arrays => {
      let bytes = 0;
      const hash = createHash('sha256');
      for (const values of arrays) {
        hash.update(values);
        bytes += values.byteLength;
      }
      return { bytes, digest: hash.digest('hex') };
    };
    return { model: fingerprint(geometry), textures: fingerprint(pixels) };
  } finally {
    lab.wardrobe?.dispose();
  }
}
test('wardrobe builds the same meshes and patterns twice from a small local source tree', async t => {
  const bytes = sourceBytes();
  const built = await generate();
  // Raw source including shared kit, then distinct CPU arrays in the scene. Neither is a shipping archive or GPU allocation.
  t.diagnostic(
    'source ' + bytes + ' B, mesh data ' + built.model.bytes + ' B, generated pixels ' + built.textures.bytes + ' B'
  );
  assert.ok(bytes <= 128 * 1024, 'keep the scene generators within 128 KiB before compression');
  for (const [name, { bytes }] of Object.entries(built))
    assert.ok(bytes > 0 && bytes <= 8 * 1024 * 1024, name + ' must fit in 8 MiB');
  assert.deepEqual(await generate(), built);
});

for (const gl of [true, false]) {
  test(
    'wardrobe swaps a moving coat without resetting the spear, planted foot or springs on ' +
      (gl ? 'WebGL2' : 'WebGPU'),
    async t => {
      const rec = gl ? recordingGL() : recordingGPU(t);
      // The recorder defaults every other limit to 64 KiB, including storage for all the face morphs.
      if (!gl) rec.device.limits.maxStorageBufferBindingSize = 2 * 1024 * 1024;
      const options = { canvas: rec.canvas, antialias: false, shadowAtlasSize: 1024 };
      const renderer = gl
        ? createWebGL2Renderer3D(options)
        : await createWebGPURenderer3D({ ...options, device: rec.device });
      const { lab, set, tick } = makeLab(renderer);
      const { scene, camera } = lab;
      try {
        await sample.setup(lab);
        const { wardrobe, walker, outfit } = lab;
        const { bones, skeleton, meshes } = walker.figure;
        assert.ok(lab.face);
        assert.deepEqual(
          bones.head.getObjectByName('face skin').geometry.morphTargets.map(t => t.name),
          ['eyeBlinkLeft', 'eyeBlinkRight']
        );
        assert.equal(bones.eyeL.visible || bones.eyeR.visible, false);
        const base = meshes.coat,
          coat = wardrobe.get('coat');
        assert.equal(wardrobe.get('base-coat'), base);
        assert.equal(base.visible, false);
        assert.equal(coat.skeleton, skeleton);
        assert.deepEqual(coat.bindMatrix, base.bindMatrix);
        assert.notEqual(coat.geometry, base.geometry);
        assert.notDeepEqual(coat.geometry.getAttribute('position').data, base.geometry.getAttribute('position').data);
        for (const key of ['joints', 'weights'])
          assert.equal(coat.geometry.getAttribute(key), base.geometry.getAttribute(key));
        assert.equal(wardrobe.get('crest').parent, bones.head);
        assert.equal(wardrobe.get('left').parent, bones.foreArmL);
        assert.equal(wardrobe.get('right').parent, bones.foreArmR);
        const step = i => {
          tick(i ? 1 / 60 : 0, i / 60, i);
          scene.updateWorldMatrices();
          assert.equal(wardrobe.get('spear').parent, bones.handR);
          assert.ok(distance(position(bones.handL), position(walker.grip)) < 1e-5);
        };
        for (let i = 0; i <= 12; i++) step(i);
        renderer.render(scene, camera);
        const dressed = renderer.info.triangles;
        const still = walker.springs.points.slice();
        const ball = () => position(bones.footL, [0, -0.075, 0.13]);
        const planted = ball();
        for (const key of ['brocade', 'crest', 'guard']) set(key, false);
        assert.equal(wardrobe.get('coat'), coat, 'keep the previous outfit until the complete swap is ready');
        await outfit.settled();
        assert.ok(base.visible && !base.geometry.isDisposed);
        assert.ok(coat.geometry.isDisposed && coat.material.isDisposed && coat.material.map.isDisposed);
        for (const key of ['coat', 'crest', 'left', 'right', 'clasp']) assert.equal(wardrobe.get(key), undefined);
        tick(0, 12 / 60, 12);
        assert.deepEqual(walker.springs.points, still, 'redrawing a paused frame must not advance physics');
        renderer.render(scene, camera);
        assert.ok(renderer.info.triangles > 0 && renderer.info.triangles < dressed);

        set('brocade', true);
        set('brocade', false);
        for (const key of ['brocade', 'crest', 'guard']) set(key, true);
        await outfit.settled();
        assert.equal(base.visible, false);
        assert.equal(wardrobe.get('coat').skeleton, skeleton);
        assert.equal(wardrobe.get('clasp').parent, bones.hips);
        assert.deepEqual(outfit.stats, { loads: 2, released: 1, changes: 3 });
        renderer.render(scene, camera);
        assert.equal(renderer.info.triangles, dressed);
        const eye = [...camera.position];
        set('rear', true);
        set('close', true);
        for (let i = 13; i <= 32; i++) step(i);
        assert.ok(distance(eye, camera.position) > 1);
        assert.ok(distance(planted, ball()) < 0.0015);
        assert.notDeepEqual(walker.springs.points, still);
        wardrobe.dispose();
        assert.equal(outfit.stats.released, 2);
        assert.ok(!base.geometry.isDisposed);
      } finally {
        lab.wardrobe?.dispose();
        renderer.dispose();
      }
    }
  );
}
