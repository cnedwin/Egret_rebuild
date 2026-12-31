// SPDX-License-Identifier: Apache-2.0
// Exercise the real built graph without launching a browser or reading any saved run as a baseline.
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as core from '@egret/engine/world3d';
import { compare, validate } from '../../tools/shared-rendering/gl-lifetime-collector.mjs';
import { depthScene, validEvents, hardwareRenderer } from '../../tools/shared-rendering/gl-lifetime-window.mjs';
import { collectSharedNativeInputs } from '../../tools/shared-rendering/gl-lifetime-source.mjs';

test('WebGL2 lifetime resolves its four public imports and the complete Play closure', () => {
  const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  const input = collectSharedNativeInputs(root);
  const page = input.modules.get('tools/shared-rendering/gl-lifetime-window.mjs');
  assert.deepEqual(page.edges.map(edge => edge.specifier).sort(), [
    '@egret/engine',
    '@egret/engine/webgl2',
    '@egret/engine/webgl2/world3d',
    '@egret/engine/world3d'
  ]);
  for (const { specifier, target } of page.edges) {
    assert.equal(input.importMap.imports[specifier], '/' + target);
    assert.ok(input.routes.has('/' + target));
  }
  // Ordinary Play must not fetch the optional scheduler, worker pool or frame monitor.
  for (const file of ['preparation', 'kit/preparationQueue', 'kit/preparationWorkers', 'kit/frameStalls']) {
    assert.equal(input.modules.has('packages/engine/dist/' + file + '.js'), false, file);
  }
  const bridges = new Set();
  for (const module of input.modules.values()) {
    for (const { specifier, target } of module.edges) {
      assert.ok(input.modules.has(target), module.route + ' -> ' + target);
      if (specifier.startsWith('#')) bridges.add(specifier);
    }
  }
  assert.deepEqual([...bridges].sort(), [
    '#egret-keyboard-input',
    '#egret-pointer-input',
    '#egret-textured-frame-state'
  ]);
  assert.equal(input.verifyStable(), true);
});

const catalog = JSON.parse(
  readFileSync(new URL('../../tools/shared-rendering/gl-lifetime-cases.json', import.meta.url))
);

test('the schedule cannot silently replace the depth or close-before-restore case', () => {
  assert.deepEqual(validate(catalog), { contexts: 4, observations: 6, points: 24, channels: 96 });
  for (const [index, key] of [
    [1, 'scene'],
    [2, 'loss'],
    [3, 'closeRace']
  ]) {
    const copy = structuredClone(catalog);
    copy.cases[index][key] = false;
    assert.throws(() => validate(copy), assert.AssertionError);
  }
});

test('L02 gives the GPU all ten World3D patches in order, including the clipping and equality witnesses', () => {
  const owned = [];
  try {
    const { scene, camera, target } = depthScene(core, value => {
      owned.push(value);
      return value;
    });
    assert.deepEqual([camera.orthographicHeight, camera.aspect, camera.near, camera.far], [2, 1, 1, 3]);
    assert.deepEqual([target.width, target.height, target.format, target.depth], [256, 256, 'rgba8', true]);
    assert.equal(scene.children.length, 10);
    const depths = scene.children.map((mesh, index) => {
      assert.ok(mesh instanceof core.Mesh3D);
      assert.equal(mesh.renderOrder, index);
      assert.equal(mesh.frustumCulled, false);
      assert.ok(mesh.material.depthTest && mesh.material.depthWrite);
      const positions = mesh.geometry.getAttribute('position').data;
      return [...positions].filter((_, i) => i % 3 === 2);
    });
    assert.deepEqual(
      depths,
      [-0.5, -1.5, -2.5, -3.5, -1.5, -2.5, -2.5, -1.5, -3, -1].map(z => [z, z, z, z])
    );
    assert.equal(owned.length, 12);
  } finally {
    for (const resource of owned.reverse()) resource.dispose();
  }
});

test('every fixed observation refuses a one-code error and distinguishes Host tickets from World3D frames', () => {
  for (const def of catalog.cases.flatMap(row => row.observations)) {
    const depth = def.id === 'depth';
    const bytes = Array(256 * 256 * 4).fill(0);
    if (depth) for (let i = 3; i < bytes.length; i += 4) bytes[i] = 255;
    const offset = point => 4 * (256 * point.y + point.x);
    for (const point of def.points) bytes.splice(offset(point), 4, ...point.rgba);
    const readback = {
      width: 256,
      height: 256,
      format: 'rgba8unorm',
      colorSpace: 'srgb',
      alphaMode: def.alphaMode,
      bytes,
      ...(depth
        ? { sourceFormat: 'srgb8-alpha8', renderFrame: 2 }
        : { sourceFormat: 'rgba8unorm', frameId: 1, serial: 1, generation: 1 })
    };
    assert.equal(compare(def, readback).pass, true);
    assert.throws(() => compare(def, { ...readback, renderFrame: 1, generation: 0 }), assert.AssertionError);
    for (const point of def.points) {
      const i = offset(point);
      bytes[i] ^= 1;
      assert.equal(compare(def, readback).pass, false, point.id);
      bytes[i] ^= 1;
    }
    if (depth) {
      const far = def.points.find(p => p.id === 'exact-far-clear-greater');
      assert.deepEqual(far.rgba, [0, 0, 0, 255]);
      bytes[offset(far) + 2] = 255;
      assert.equal(compare(def, readback).pass, false);
    }
  }
});

test('L03 and L04 require one trusted cancelled loss followed by one trusted restoration', () => {
  const loss = { type: 'webglcontextlost', trusted: true, defaultPrevented: true, isContextLost: true };
  const restore = { type: 'webglcontextrestored', trusted: true, isContextLost: false };
  assert.equal(validEvents(true, [loss, restore]), true);
  assert.equal(validEvents(false, []), true);
  assert.equal(validEvents(false, [loss, restore]), false);
  for (const events of [
    [],
    [loss],
    [restore, loss],
    [loss, restore, restore],
    [{ ...loss, defaultPrevented: false }, restore],
    [loss, { ...restore, trusted: false }],
    [loss, { ...restore, isContextLost: true }]
  ]) {
    assert.equal(validEvents(true, events), false);
  }
});

test('unavailable and software renderers cannot qualify a hardware run', () => {
  for (const name of [undefined, '', '  ', 'ANGLE (SwiftShader)', 'Microsoft Basic Render Driver', 'llvmpipe', 'WARP'])
    assert.equal(hardwareRenderer(name), false);
  assert.equal(hardwareRenderer('ANGLE (NVIDIA, Direct3D11)'), true);
});
