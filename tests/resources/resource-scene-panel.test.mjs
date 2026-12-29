// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sprite, createAssetRef, createAssetType, createEngine, isTexture } from '@egret/engine';
import { deferred, flush, host } from '../helpers/engine.mjs';
import { literalTexture } from './bitmap-resource-slot-fixtures.mjs';
import { createPortraitPanel } from '../../examples/resource-scene/portrait-panel.mjs';

async function setup(t) {
  const engine = await createEngine({ host: host().adapter });
  t.after(() => engine.dispose());
  const labels = [],
    jobs = [],
    disposed = [];
  const type = createAssetType('panel-art', isTexture);
  const ref = id => createAssetRef(type, id);
  engine.assets.register(type, {
    load(asset, { signal }) {
      const job = { ...deferred(), id: asset.id, signal };
      jobs.push(job);
      return job.promise;
    },
    dispose(texture) {
      disposed.push(texture);
      texture.dispose();
    }
  });
  const root = new Sprite();
  engine.stage.addChild(root);
  const panel = createPortraitPanel(
    {
      engine,
      createLabel({ text, scope }) {
        const display = scope.use(new Sprite());
        const job = { ...deferred(), text, display };
        labels.push(job);
        return job.promise;
      }
    },
    root
  );
  return { engine, root, panel, ref, labels, jobs, disposed };
}

test('a late portrait stays below the latest caption and stale work cannot overwrite either layer', async t => {
  const { root, panel, ref, labels, jobs, disposed } = await setup(t);
  const first = panel.show(ref('A'), 'old');
  const latest = panel.show(ref('B'), 'new');
  assert.equal(jobs[0].signal.aborted, true);
  labels[1].resolve({ display: labels[1].display, ready: Promise.resolve() });
  await flush();
  const card = root.getChildAt(0);
  assert.equal(card.getChildAt(1).getChildAt(0), labels[1].display);
  assert.equal(card.getChildAt(0).numChildren, 0);
  const image = literalTexture('B');
  jobs[1].resolve(image);
  assert.equal((await latest).state, 'ready');
  const previous = literalTexture('A');
  jobs[0].resolve(previous);
  labels[0].resolve({ display: labels[0].display, ready: Promise.resolve() });
  assert.equal((await first).state, 'obsolete');
  assert.deepEqual(disposed, [previous]);
  assert.equal(root.numChildren, 1);
  assert.equal(card.getChildAt(0).getChildAt(0).textureLease.value, image);
  assert.equal(card.getChildAt(1).getChildAt(0), labels[1].display);
  panel.dispose();
  assert.equal(root.numChildren, 0);
  assert.equal(labels[1].display.isDisposed, true);
  assert.deepEqual(disposed, [previous, image]);
});

test('a failed portrait leaves readable text and a retry cannot revive a closed panel', async t => {
  const { root, panel, ref, labels, jobs, disposed } = await setup(t);
  const first = panel.show(ref('A'), 'retry');
  jobs[0].reject(new Error('network'));
  labels[0].resolve({ display: labels[0].display, ready: Promise.resolve() });
  const result = await first;
  assert.equal(result.state, 'partial');
  assert.equal(result.image.reason.code, 'ASSET_LOAD_FAILED');
  assert.equal(root.getChildAt(0).getChildAt(1).getChildAt(0), labels[0].display);
  const retry = panel.show(ref('A'), 'again');
  assert.equal(labels[0].display.isDisposed, true);
  const ready = deferred();
  labels[1].resolve({ display: labels[1].display, ready: ready.promise });
  await flush();
  panel.hide();
  ready.reject(new Error('late raster failure'));
  const late = literalTexture('A');
  jobs[1].resolve(late);
  assert.equal((await retry).state, 'obsolete');
  assert.deepEqual(disposed, [late]);
  assert.equal(root.numChildren, 0);
  panel.dispose();
  await assert.rejects(panel.show(ref('A'), 'closed'));
});

test('recycling dense cards leaves a shared portrait live until the last independent lease ends', async t => {
  const { engine, root, panel, ref, labels, jobs, disposed } = await setup(t);
  const owner = engine.createScope();
  const keeper = engine.assets.acquire(ref('A'), { signal: owner.signal });
  const image = literalTexture('A');
  jobs[0].resolve(image);
  const lease = owner.use(await keeper);
  for (let i = 0; i < 44; i++) {
    const next = panel.show(ref('A'), String(i));
    const label = labels.at(-1);
    label.resolve({ display: label.display, ready: Promise.resolve() });
    assert.equal((await next).state, 'ready');
    panel.hide();
    assert.equal(label.display.isDisposed, true);
    assert.equal(root.numChildren, 0);
    assert.equal(lease.value, image);
  }
  assert.equal(jobs.length, 1);
  assert.deepEqual(disposed, []);
  panel.dispose();
  owner.dispose();
  assert.deepEqual(disposed, [image]);
});

test('disposing a parent cancels both pending artwork and label ownership', async t => {
  const { root, panel, ref, labels, jobs, disposed } = await setup(t);
  const work = panel.show(ref('A'), 'closing');
  root.dispose();
  const image = literalTexture('A');
  jobs[0].resolve(image);
  labels[0].resolve({ display: labels[0].display, ready: Promise.resolve() });
  assert.equal((await work).state, 'obsolete');
  assert.equal(jobs[0].signal.aborted, true);
  assert.equal(labels[0].display.isDisposed, true);
  assert.deepEqual(disposed, [image]);
});

test('a delayed caption cannot update a replacement and a failed current caption remains diagnosable', async t => {
  const { root, panel, ref, labels, jobs, disposed } = await setup(t);
  const old = panel.show(ref('A'), 'first');
  const slow = deferred();
  labels[0].resolve({ display: labels[0].display, ready: slow.promise });
  jobs[0].resolve(literalTexture('A'));
  await flush();
  const second = panel.show(ref('B'), 'second');
  const failure = new Error('raster failed');
  labels[1].reject(failure);
  const image = literalTexture('B');
  jobs[1].resolve(image);
  const result = await second;
  assert.equal(result.state, 'partial');
  assert.equal(result.label.reason, failure);
  slow.resolve();
  assert.equal((await old).state, 'obsolete');
  const card = root.getChildAt(0);
  assert.equal(card.getChildAt(0).getChildAt(0).textureLease.value, image);
  assert.equal(card.getChildAt(1).numChildren, 0);
  panel.dispose();
  assert.equal(disposed.length, 2);
});
