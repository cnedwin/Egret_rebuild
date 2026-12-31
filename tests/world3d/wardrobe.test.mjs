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
import { createFigure } from '../../examples/open-world/kit/figure.mjs';
import sample, { tailor, weave } from '../../examples/open-world/wardrobe.mjs';

const position = (node, offset = [0, 0, 0]) => W.vec3TransformMat4([0, 0, 0], offset, node.matrixWorld);
const distance = (p, q) => Math.hypot(...p.map((value, i) => value - q[i]));

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

test('the original 768 cloth and coat coordinates remain byte-identical', () => {
  const palette = [0x772237, 0x3c1a2a, 0x9e3d43, 0xe2b26d];
  // Pinned before adding resolution choices, for both the gallery and the character atelier.
  assert.equal(digest(weave().data), '01aef2cbad5d29f10ea8dfe2b3638986854396e616932a6a5624b7af7a270a46');
  assert.equal(digest(weave(palette).data), '86a062f9f7edce4840dfe2b6e347a5b9dd4fb44bf0e107a126f0075c9af63d14');
  const source = createFigure(W, { cloth: {} }, { triangles: 2000 }).meshes.coat.geometry;
  for (const size of [undefined, 768]) {
    const geometry = tailor(W, source, 1, size);
    assert.equal(
      digest(geometry.getAttribute('uv').data),
      '474ee1732377e4b08d1587d3a6ee05ad7b29141b6f6e4259aa4106345a97992a'
    );
    geometry.dispose();
  }
});

test('unsupported cloth sizes fail before reading the palette or constructing geometry', () => {
  const palette = {
    get 0() {
      assert.fail('read palette');
    }
  };
  for (const size of [0, -512, 1, 256, 512.5, 767, 769, 2048, NaN, Infinity, null, '768', [768]]) {
    assert.throws(() => weave(palette, size), RangeError);
    assert.throws(() => tailor(null, null, 1, size), RangeError);
  }
});

test('native cloth rows and fitted UVs share padded boundaries and keep the coat skin', async () => {
  const { object, skeleton, meshes } = createFigure(W, { cloth: {} }, { triangles: 2000 });
  const base = meshes.coat;
  const source = base.geometry;
  const original = source.getAttribute('uv').data.slice();
  const positions = source.getAttribute('position').data.slice();
  const wardrobe = W.createCharacterAssembly3D(object, skeleton);
  try {
    await wardrobe.equip('base', { node: base.removeFromParent(), skin: true, bindMatrix: base.bindMatrix });
    for (const [size, rows] of [
      [512, [0, 171, 341, 512]],
      [768, [0, 256, 512, 768]],
      [1024, [0, 341, 683, 1024]]
    ]) {
      const palette = [0x304050, 0x604050, 0x904050, 0xc04050];
      const { width, height, data } = weave(palette, size);
      assert.equal(width, size);
      assert.equal(height, size);
      assert.equal(data.byteLength, 4 * size * size);
      // At the centre each panel starts on plain silk and ends in a ribbon. Check the actual texel centres.
      for (let i = 0; i < 3; i++) {
        const panelHeight = rows[i + 1] - rows[i];
        for (const y of [rows[i], rows[i + 1] - 1]) {
          const x = size / 2;
          const u = (x + 0.5) / size,
            v = (y - rows[i] + 0.5) / panelHeight;
          const twill = Math.sin(2 * Math.PI * (u * 48 + v * 12)) * Math.sin(2 * Math.PI * (u * 48 - v * 12));
          const thread = Math.sin((x + y) * 2.1) * 3 + twill * 2;
          const offset = (y * size + x) * 4;
          assert.equal(data[offset], Math.trunc((y === rows[i] ? 0x30 : 0x90) + thread));
          assert.equal(data[offset + 3], 255);
        }
      }
      // The skirt has a vertical ribbon at the slit. It must stop exactly where the cuffs start.
      const border = y => data[y * size * 4] - data[y * size * 4 + 1];
      assert.equal(border(rows[1]), 0x90 - 0x40);
      assert.equal(border(rows[2]), 0x30 - 0x40);
      const geometry = tailor(W, source, 0.32, size);
      const node = new W.Mesh3D(geometry, base.material);
      await wardrobe.equip('silk', {
        node,
        skin: true,
        bindMatrix: base.bindMatrix,
        hide: ['base'],
        release: () => geometry.dispose()
      });
      assert.equal(base.visible, false);
      assert.equal(node.skeleton, skeleton);
      assert.deepEqual(node.bindMatrix, base.bindMatrix);
      assert.equal(geometry.index.data, source.index.data);
      for (const key of ['joints', 'weights']) assert.equal(geometry.getAttribute(key), source.getAttribute(key));
      const uv = geometry.getAttribute('uv').data;
      const left = Math.fround(2 / size),
        right = Math.fround((size - 2) / size);
      let panel = 0;
      for (let i = 0; i < original.length; i += 2) {
        if (i && original[i + 1] < original[i - 1]) panel++;
        const strip = Math.min(2, panel);
        const start = rows[strip],
          end = rows[strip + 1];
        assert.ok(uv[i] >= left && uv[i] <= right);
        if (original[i] === 0) assert.equal(uv[i], left);
        if (i + 2 === original.length || original[i + 2] === 0) assert.equal(uv[i], right);
        assert.equal(uv[i + 1], Math.fround((start + 2 + original[i + 1] * 0.5 * (end - start - 4)) / size));
      }
      assert.equal(panel, 3);
      assert.deepEqual(source.getAttribute('uv').data, original);
      assert.deepEqual(source.getAttribute('position').data, positions);
    }
  } finally {
    wardrobe.dispose();
  }
  assert.equal(source.isDisposed, false);
});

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
    const coat = lab.wardrobe.get('coat');
    assert.equal(
      digest(coat.geometry.getAttribute('uv').data),
      '92b08989dc85f883a41530f02b707243880cd87f711873b70fb012374e31d6a3'
    );
    const cloth = coat.material.map.source.data;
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
