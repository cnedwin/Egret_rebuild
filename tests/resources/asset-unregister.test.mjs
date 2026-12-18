// SPDX-License-Identifier: Apache-2.0
// engine.assets.unregister ends an asset type for good: nothing more is acquired or registered under it, demand made
// before keeps its values, and the manager keeps nothing of the type, neither its provider nor the IDs it named. The
// content and font loaders unregister their types when they are disposed. What the manager still holds is read from a
// WeakRef after full collections, never from its private tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import * as egret from '@egret/engine';
import * as resources from '@egret/engine/resources';
import { buildResourceManifest } from '@egret/contracts/resources';
import { description, entry } from '../fixtures/resource-manifest.mjs';
import { deferred, host } from '../helpers/engine.mjs';

const coded = code => error => error?.code === code;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
/** How many of the WeakRefs read empty after two full collections, each after a task. */
async function collected(refs) {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  for (let i = 0; i < 2; i++) {
    await settle();
    gc();
  }
  return refs.filter(ref => ref.deref() === undefined).length;
}
const textureType = name => egret.createAssetType(name, egret.isTexture);
const texture = () => egret.createTexture(egret.createImageData2D({ width: 1, height: 1, pixels: new Uint8Array(4) }));
const textures = () => ({
  async load() {
    return texture();
  },
  dispose(value) {
    value.dispose();
  }
});
/** An admitted manifest of one entry, as a content or a font loader takes it. */
function manifestOf(change) {
  const row = entry('e_only');
  change(row);
  const built = buildResourceManifest(description([row]));
  assert.equal(built.ok, true, JSON.stringify(built.diagnostics));
  return built.value;
}
const imageManifest = () =>
  manifestOf(row => {
    row.resourceKind = 'image';
    row.importer = { id: 'egret.png', version: '1.0.0' };
    row.artifactFormatVersion = 'png/1';
    row.artifact = { ...row.artifact, mediaType: 'image/png' };
  });
const fontManifest = () =>
  manifestOf(row => {
    row.resourceKind = 'font';
    row.importer = { id: 'egret.font', version: '1.0.0' };
    row.artifactFormatVersion = 'egret.font/1';
    row.settings = { options: { family: 'Probe', flavor: 'truetype' } };
    row.artifact = { ...row.artifact, mediaType: 'font/ttf' };
  });

// Break caught: an unregistered type is still acquired or registered again, or its IDs stay reserved for it.
test('AU01 an unregistered type is acquired and registered no more, and another type may take its IDs from generation 1', async () => {
  const engine = await egret.createEngine({ host: host().adapter }),
    assets = engine.assets;
  try {
    const first = textureType('probe.first'),
      second = textureType('probe.second'),
      never = textureType('probe.never');
    assets.register(first, textures());
    const a = await assets.acquire(egret.createAssetRef(first, 'shared'));
    a.release();
    const b = await assets.acquire(egret.createAssetRef(first, 'shared'));
    b.release();
    assert.deepEqual([a.resourceGeneration, b.resourceGeneration], [1, 2]);
    assets.register(second, textures());
    // While the first type is registered, the IDs it named are its own.
    await assert.rejects(assets.acquire(egret.createAssetRef(second, 'shared')), coded('ASSET_TYPE_MISMATCH'));
    assets.unregister(first);
    await assert.rejects(assets.acquire(egret.createAssetRef(first, 'shared')), coded('ASSET_PROVIDER_MISSING'));
    assert.throws(() => assets.register(first, textures()), coded('ASSET_TYPE_UNREGISTERED'));
    // Invalidating a reference of the type does not make the manager remember an ID for it again.
    assets.invalidate(egret.createAssetRef(first, 'other'));
    const c = await assets.acquire(egret.createAssetRef(second, 'shared')),
      d = await assets.acquire(egret.createAssetRef(second, 'other'));
    assert.deepEqual([c.resourceGeneration, d.resourceGeneration], [1, 1]);
    c.release();
    d.release();
    // A second call, or a type never registered, changes nothing: that type can still be registered.
    assets.unregister(first);
    assets.unregister(never);
    assets.register(never, textures());
    assert.throws(() => assets.unregister({ name: 'forged' }), coded('ASSET_TYPE_INVALID'));
  } finally {
    await engine.dispose();
  }
  // A closed manager is left as it is.
  assets.unregister(textureType('probe.late'));
});

// Break caught: unregistering revokes what was lent, leaves a value without its disposer, or lets a later acquisition
// join an entry made before.
test('AU02 demand made before unregistering keeps its values, each disposed by its provider when its last lease goes', async () => {
  const engine = await egret.createEngine({ host: host().adapter }),
    assets = engine.assets;
  try {
    const type = textureType('probe.kept'),
      log = [],
      made = new Map(),
      waiting = deferred();
    assets.register(type, {
      load(ref) {
        log.push('load ' + ref.id);
        const value = texture();
        made.set(value, ref.id);
        return ref.id === 'late' ? waiting.promise.then(() => value) : Promise.resolve(value);
      },
      dispose(value) {
        log.push('dispose ' + made.get(value));
        value.dispose();
      }
    });
    const held = await assets.acquire(egret.createAssetRef(type, 'held')),
      late = assets.acquire(egret.createAssetRef(type, 'late'));
    assets.unregister(type);
    await assert.rejects(assets.acquire(egret.createAssetRef(type, 'late')), coded('ASSET_PROVIDER_MISSING'));
    waiting.resolve();
    const lent = await late;
    assert.deepEqual([made.get(held.value), made.get(lent.value)], ['held', 'late']);
    held.release();
    lent.release();
    assert.deepEqual(log, ['load held', 'load late', 'dispose held', 'dispose late']);
    assert.ok([...made.keys()].every(value => value.isDisposed));
  } finally {
    await engine.dispose();
  }
});

// Break caught: the manager keeps every provider registered with it, after unregister and after it has closed.
test('AU03 the manager keeps no provider it can no longer use, after unregister and after it closes', async () => {
  const engine = await egret.createEngine({ host: host().adapter }),
    refs = [];
  const registered = name => {
    const provider = textures(),
      type = textureType(name);
    refs.push(new WeakRef(provider));
    engine.assets.register(type, provider);
    return type;
  };
  try {
    engine.assets.unregister(registered('probe.ended'));
    registered('probe.closed');
  } finally {
    await engine.dispose();
  }
  assert.equal(await collected(refs), 2);
});

// Break caught: a disposed content loader leaves its two types registered, so a binding it gave out still loads
// through its providers and a game that makes a loader for each level keeps every one of them.
test('AU04 a disposed content loader gives back its types: its bindings load no more, and its providers can go', async () => {
  const manifest = imageManifest(),
    engine = await egret.createEngine({ host: host().adapter }),
    refs = [];
  let binding;
  const make = () =>
    resources.createContentLoader(engine, manifest, rows => {
      binding = rows[0].binding;
      const provider = textures();
      refs.push(new WeakRef(provider));
      return { textures: provider, metadata: provider };
    });
  try {
    await (async () => {
      const loader = make(),
        lease = await engine.assets.acquire(binding.ref),
        value = lease.value;
      assert.equal(lease.resourceGeneration, 1);
      loader.dispose();
      // A value already lent stays until it is released, and its provider disposes it then.
      assert.equal(lease.value, value);
      lease.release();
      assert.equal(value.isDisposed, true);
      await assert.rejects(engine.assets.acquire(binding.ref), coded('ASSET_PROVIDER_MISSING'));
      for (let i = 0; i < 20; i++) make().dispose();
      // A new loader of the same manifest starts again from the first generation.
      const next = make(),
        again = await engine.assets.acquire(binding.ref);
      assert.equal(again.resourceGeneration, 1);
      again.release();
      next.dispose();
    })();
    binding = undefined;
    assert.equal(await collected(refs), refs.length);
  } finally {
    await engine.dispose();
  }
});

// Break caught: a disposed font loader leaves its type registered, with the source of bytes it was given.
test('AU05 a disposed font loader gives back its type: its bindings load no more, and its source can go', async () => {
  const engine = await egret.createEngine({ host: host().adapter }),
    refs = [];
  try {
    await (async () => {
      let binding;
      const source = { load: async () => new Uint8Array(0), dispose() {} };
      refs.push(new WeakRef(source));
      const loader = resources.createFontContentLoader(engine, fontManifest(), rows => {
        binding = rows[0].binding;
        return source;
      });
      loader.dispose();
      await assert.rejects(engine.assets.acquire(binding.ref), coded('ASSET_PROVIDER_MISSING'));
    })();
    assert.equal(await collected(refs), 1);
  } finally {
    await engine.dispose();
  }
});
