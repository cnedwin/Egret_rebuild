// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import * as sdk from '../public/vendor/egret/egret3d.mjs';
import { wingPlay3d } from '../public/runtime/wing-sdk.mjs';
import { exportPlayableHtml } from '../server/exporter.mjs';
import { previewBoot } from '../server/play-preview.mjs';
import { compileModelLevel } from '../server/model-lod.mjs';
import { sphere, texture, changeDocument } from './model-lod-fixture.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const source = texture(sphere(sdk));
const wing = path.resolve(import.meta.dirname, '..');

function project(t, bytes = source) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-lod-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'orb.glb'), bytes);
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'sky', mode: '3d', title: 'Orbit' }));
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [{ id: 'orb', kind: 'model3d', file: 'assets/orb.glb', url: '/games-live/sky/assets/orb.glb' }]
    })
  );
  fs.writeFileSync(
    path.join(dir, 'game.mjs'),
    "import {wingPlay3d} from '/runtime/wing-sdk.mjs';\nawait wingPlay3d({setup(g,w){w.slot3d('orb',{});}});\n"
  );
  return dir;
}

test('preview and standalone HTML share the cached level and keep the exact embedded source', async t => {
  const dir = project(t),
    options = {
      projectDir: dir,
      vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
    };
  const preview = await previewBoot(dir, 'sky');
  const [[id, level]] = preview.modelLevels;
  assert.equal(id, 'orb');
  assert.equal(level.sourceSha256, hash(source));
  assert.equal(level.before, 9600);
  assert.ok(level.after > 0 && level.after <= 4800);
  assert.ok(level.silhouette <= 0.01 && level.uvError > 0 && level.uvError <= 0.02 && level.normalError <= 0.1);
  assert.equal((await previewBoot(dir, 'sky')).modelLevels[0][1], level);
  const html = await exportPlayableHtml(options);
  const boot = JSON.parse(/window\.__WING_INLINE_BOOT__ = (.*);\n/.exec(html)[1]);
  assert.deepEqual(boot.modelLevels, preview.modelLevels);
  assert.deepEqual(Buffer.from(boot.slots.orb.split(',')[1], 'base64'), source);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'assets/orb.glb')), source);
  assert.ok(Buffer.byteLength(JSON.stringify(boot.modelLevels)) < source.length * 0.25);
  const next = changeDocument(source, doc => {
    doc.asset.copyright = 'Test';
  });
  fs.writeFileSync(path.join(dir, 'assets/orb.glb'), next);
  const changed = await previewBoot(dir, 'sky');
  assert.equal(changed.modelLevels[0][1].sourceSha256, hash(next));
  assert.notEqual(changed.modelLevels[0][1], level);
  fs.writeFileSync(path.join(dir, 'assets/orb.glb'), Buffer.from('unprepared'));
  assert.equal((await previewBoot(dir, 'sky')).modelLevels, undefined);
  assert.match(await exportPlayableHtml(options), /data:model\/gltf-binary;base64,dW5wcmVwYXJlZA==/);
});

test('preview reads only local model assets for this project', async t => {
  const dir = project(t);
  const urls = [
    '/games-live/other/assets/orb.glb',
    '/games-live/sky/assets/../assets/orb.glb',
    '/games-live/sky/assets/%2e%2e/assets/orb.glb',
    'https://example.invalid/assets/orb.glb'
  ];
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({ slots: urls.map((url, i) => ({ id: 'orb' + i, kind: 'model3d', url })) })
  );
  assert.equal((await previewBoot(dir, 'sky')).modelLevels, undefined);
});

test('the compiler skips unsupported materials, authored hierarchy, thin geometry, unsafe topology and UV changes', () => {
  for (const edit of [
    d => {
      d.nodes[0].extras = { interactive: true };
    },
    d => {
      d.nodes[0].extensions = { MSFT_lod: { ids: [1] } };
    },
    d => {
      d.skins = [{ joints: [0] }];
    },
    d => {
      d.animations = [{}];
    },
    d => {
      d.meshes[0].primitives[0].targets = [{ POSITION: 0 }];
    },
    d => {
      d.meshes[0].primitives.push(d.meshes[0].primitives[0]);
    },
    d => {
      d.materials[0].alphaMode = 'MASK';
    },
    d => {
      d.materials[0].alphaMode = 'BLEND';
    },
    d => {
      d.materials[0].normalTexture = { index: 0 };
    },
    d => {
      d.materials[0].extensions = { KHR_materials_unlit: {} };
    },
    d => {
      d.images[0].uri = 'https://example.invalid/art.png';
    },
    d => {
      d.samplers = [{ magFilter: 9728 }];
      d.textures[0].sampler = 0;
    },
    d => {
      d.accessors[0].count = 2 ** 30;
    },
    d => {
      d.bufferViews[0].byteOffset = -1;
    }
  ]) {
    const bytes = changeDocument(source, edit);
    assert.equal(compileModelLevel(bytes, sdk, hash(bytes)), null, String(edit));
  }
  const defaults = changeDocument(source, d => {
    d.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
    d.textures[0].sampler = 0;
  });
  assert.equal(compileModelLevel(defaults, sdk, hash(defaults)).textured, true);
  assert.equal(compileModelLevel(sphere(sdk, 16), sdk, ''), null);
  assert.equal(
    compileModelLevel(texture(sphere(sdk, 64)), sdk, ''),
    null,
    'the UV displacement at the poles exceeds the limit'
  );
  const thin = Buffer.from(source),
    start = 28 + thin.readUInt32LE(12);
  const count = JSON.parse(thin.subarray(20, start - 8)).accessors[0].count;
  for (let i = 0; i < count; i++) thin.writeFloatLE(thin.readFloatLE(start + 12 * i + 4) * 0.02, start + 12 * i + 4);
  assert.equal(compileModelLevel(thin, sdk, ''), null);
  const invalid = Buffer.from(source);
  invalid.writeFloatLE(NaN, start);
  assert.equal(compileModelLevel(invalid, sdk, ''), null);
  assert.equal(
    compileModelLevel(
      source,
      {
        ...sdk,
        simplifyGeometry3D() {
          throw Error('unavailable');
        }
      },
      ''
    ),
    null
  );
});

// As in the slot tests, use a test-owned stage around the public SDK. The material,
// textures, loaded hierarchy, clones, camera, level selection and draw list are real.
async function stage(t, boot, bytes = source, overrides = {}, crypto = globalThis.crypto) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor);
    else delete globalThis.window;
  });
  const things = [],
    scene = new sdk.Scene3D();
  const thing = () => ({ x: 0, y: 0, z: 0, halfX: 0.5, halfY: 0.5, halfZ: 0.5, rotationY: 0, scale: 1, visible: true });
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    sfx: { play() {} },
    time: 0,
    pointer: { x: 0, y: 0, down: false },
    box: thing,
    add(node) {
      const model = { ...thing(), node };
      things.push(model);
      scene.addChild(node);
      return model;
    },
    remove(body) {
      body.node?.removeFromParent();
      body.removed = true;
    },
    onTap() {}
  };
  let calls = 0,
    loaded;
  const page = {
    crypto,
    location: { search: '' },
    addEventListener() {},
    parent: { postMessage() {} },
    __WING_STANDALONE_EGRET__: true,
    __WING_INLINE_BOOT__: boot,
    Egret: {
      ...sdk,
      ...overrides,
      createUiSemantics: undefined,
      async play3d(options) {
        await options.setup(game);
        return game;
      },
      async loadGltfFromUrl3D() {
        calls++;
        loaded = await sdk.loadGltf3D(bytes, {
          async decodeImage() {
            return { width: 2, height: 1, data: new Uint8Array(8) };
          }
        });
        return loaded;
      }
    }
  };
  globalThis.window = page;
  let wrapped, first;
  await wingPlay3d({
    setup(g, w) {
      wrapped = g;
      first = w.slot3d('orb', {});
      w.slot3d('orb', {});
      g.onTap(w.slot3d('orb', {}), () => {});
    }
  });
  for (let i = 0; i < 200 && things.length !== 3; i++) await delay(5);
  assert.equal(calls, 1);
  assert.equal(things.length, 3);
  return { scene, things, first, wrapped, loaded, clear: () => page.__wingController.setSlot('orb', null) };
}

test('display copies share one level, restore the original mesh for taps and retire both geometries', async t => {
  const boot = await previewBoot(project(t), 'sky');
  const { scene, things, first, wrapped, loaded, clear } = await stage(t, boot);
  const original = loaded.scene.children[0];
  const [a, b, interactive] = things.map(thing => thing.node.children[0]);
  assert.ok(a instanceof sdk.Lod3D && b instanceof sdk.Lod3D);
  assert.ok(interactive instanceof sdk.Mesh3D);
  const near = a.levels[0].object,
    far = a.levels[1].object;
  assert.equal(near.geometry, original.geometry);
  assert.equal(far.geometry, b.levels[1].object.geometry);
  assert.equal(far.material, original.material);
  assert.equal(far.geometry.getAttribute('uv'), original.geometry.getAttribute('uv'));
  const camera = sdk.createPerspectiveCamera3D(),
    list = new sdk.RenderList3D();
  camera.setPosition(0, 0, 3).lookAt(0, 0, 0);
  list.build(scene, camera);
  assert.equal(a.currentLevel, 0);
  camera.setPosition(0, 0, 80);
  list.build(scene, camera);
  assert.equal(a.currentLevel, 1);
  assert.equal(list.opaque.filter(row => row.geometry === far.geometry).length, 2);
  assert.equal(far.geometry.drawCount, boot.modelLevels[0][1].after * 3);
  wrapped.onTap(first, () => {});
  assert.equal(things[0].node.children[0], near);
  assert.equal(near.visible, true);
  assert.equal(things[1].node.children[0], b);
  original.geometry.index.touch();
  window.__wingController.stepModels(1 / 60);
  assert.equal(things[1].node.children[0], b.levels[0].object);
  assert.equal(b.levels[0].object.visible, true);
  await clear();
  await delay(0);
  assert.ok(far.geometry.isDisposed && original.geometry.isDisposed && original.material.isDisposed);
});

test('a stage with an older engine can load the same boot data without the screen-level API', async t => {
  const boot = await previewBoot(project(t), 'sky');
  const { things, clear } = await stage(t, boot, source, { Lod3D: undefined });
  assert.ok(things.every(item => item.node.children[0] instanceof sdk.Mesh3D));
  await clear();
});

test('an offline stage without Web Crypto checks the same bytes before using a generated level', async t => {
  const boot = await previewBoot(project(t), 'sky');
  for (const valid of [true, false]) {
    await t.test(valid ? 'valid level' : 'wrong digest', async child => {
      const data = structuredClone(boot);
      if (!valid) data.modelLevels[0][1].sha256 = '0'.repeat(64);
      const { things, clear } = await stage(child, data, source, {}, {});
      try {
        assert.equal(things[0].node.children[0] instanceof sdk.Lod3D, valid);
      } finally {
        await clear();
      }
    });
  }
});

test('a damaged index stream and a stale source stay single-level', async t => {
  const boot = await previewBoot(project(t), 'sky');
  const stale = Buffer.from(source);
  stale.writeFloatLE(0.01, 28 + stale.readUInt32LE(12));
  const damaged = structuredClone(boot);
  damaged.modelLevels[0][1].indices = 'AAAA' + damaged.modelLevels[0][1].indices.slice(4);
  for (const [name, setup, bytes] of [
    ['replaced GLB', boot, stale],
    ['damaged data', damaged, source]
  ]) {
    await t.test(name, async child => {
      const { things, clear } = await stage(child, setup, bytes);
      assert.ok(things.every(item => item.node.children[0] instanceof sdk.Mesh3D));
      await clear();
    });
  }
});
