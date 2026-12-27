// SPDX-License-Identifier: Apache-2.0
// Real cache controllers and frame commands on a controlled WebGL2 port. No rasterization here.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as sdk from '@egret/engine';
import { cacheAsBitmap } from '@egret/engine/display';
import { createSharedWebGL2Host } from '@egret/engine/webgl2';
import { glPorts, until } from '../fixtures/gl-shared-rendering.mjs';
import { createLegacyBindings } from '../../tools/egret-migrate/legacy-web.mjs';

async function setup(t, attach = cacheAsBitmap) {
  const graphics = createSharedWebGL2Host({ canvas: glPorts().canvas });
  const engine = await sdk.createEngineForProfile({ host: graphics }, sdk.SHARED_FRAME_PROFILE_2D);
  t.after(() => engine.dispose());
  const scope = engine.createScope();
  const caches = [];
  const build = attach
    ? {
        ...sdk,
        cacheAsBitmap(...args) {
          const cache = attach(...args);
          caches.push(cache);
          return cache;
        }
      }
    : sdk;
  const frame = { width: 64, height: 48 };
  const {
    api: { egret },
    mount
  } = createLegacyBindings(
    build,
    { engine, scope, stage: engine.stage, pointer: { events: { tap: sdk.createEventType('tap', { bubbles: true }) } } },
    { ...frame, projectId: 'p_legacy_cache', resources: { root: 'r/', configUrl: 'r/c.json', resources: [] } },
    { storage: () => ({}) }
  );
  const root = new egret.Sprite(),
    panel = root.addChild(new egret.Sprite()),
    item = panel.addChild(new egret.Sprite());
  const draw = color => {
    item.graphics.clear();
    item.graphics.beginFill(color);
    item.graphics.drawRect(0, 0, 10, 10);
    item.graphics.endFill();
  };
  draw(0x113355);
  item.touchEnabled = true;
  async function render() {
    const result = engine.renderSharedFrame(frame);
    await Promise.resolve();
    await graphics.whenIdle();
    await until(() => caches.every(cache => cache.state !== 'updating'));
    return result.commands.filter(c => c.kind === 'rect');
  }
  return { egret, engine, scope, root, panel, item, draw, render, caches, mount: () => mount(root) };
}

test('a classic cached panel uses the 7.6 controller only on stage and keeps drawing during invalidation', async t => {
  const { engine, scope, root, panel, item, draw, render, caches, mount, egret } = await setup(t);
  panel.cacheAsBitmap = true;
  assert.equal(panel.cacheAsBitmap, true);
  assert.equal(caches.length, 0);
  const held = scope.size;
  await mount();
  assert.equal(caches.length, 1);
  panel.cacheAsBitmap = true;
  assert.equal(caches.length, 1);
  assert.equal(panel.renderBoundary, 'none');
  assert.equal(scope.size, held + 1);
  for (let i = 0; i < 3; i++) assert.equal((await render())[0].fillColor, 0x113355);
  assert.equal(caches[0].rebuilds, 1);
  const first = (await render())[0].target2D;
  assert.ok(first);
  assert.equal(caches[0].hits, 1);
  assert.equal(engine.stage.hitTest(2, 2), item);
  draw(0x775533);
  for (let i = 0; i < 3; i++) assert.equal((await render())[0].fillColor, 0x775533);
  assert.equal(caches[0].rebuilds, 2);
  const renewed = (await render())[0].target2D;
  assert.ok(renewed);
  assert.notEqual(first, renewed);

  const other = root.addChild(new egret.Sprite());
  other.addChild(panel);
  assert.equal(caches.length, 1);
  assert.notEqual(caches[0].state, 'disposed');
  root.removeChild(other);
  assert.equal(caches[0].state, 'disposed');
  assert.equal(scope.size, held);
  assert.equal(panel.cacheAsBitmap, true);
  root.addChild(other);
  assert.equal(caches.length, 2);
  panel.cacheAsBitmap = false;
  assert.equal(caches[1].state, 'disposed');
  assert.equal((await render())[0].fillColor, 0x775533);
  assert.equal(scope.size, held);
  panel.x = 0.5;
  panel.cacheAsBitmap = true;
  assert.equal((await render())[0].fillColor, 0x775533);
  assert.equal(caches[2].reason, 'subpixel');
  panel.dispose();
  assert.equal(caches[2].state, 'disposed');
  assert.equal(scope.size, held);
});

test('disabling a queued capture cannot replace a newer direct draw', async t => {
  const { engine, scope, panel, caches, render, draw, mount } = await setup(t);
  await mount();
  const held = scope.size;
  panel.cacheAsBitmap = true;
  await render();
  await render();
  engine.renderSharedFrame({ width: 64, height: 48 });
  assert.equal(caches[0].state, 'updating');
  panel.cacheAsBitmap = false;
  draw(0x775533);
  assert.equal((await render())[0].fillColor, 0x775533);
  assert.equal(caches[0].state, 'disposed');
  assert.equal(caches[0].rebuilds, 0);
  assert.equal(scope.size, held);
});

test('a request made during departure waits for re-entry and closes with its scope', async t => {
  const { egret, root, panel, caches, mount, scope } = await setup(t);
  panel.cacheAsBitmap = true;
  panel.cacheAsBitmap = false;
  await mount();
  const held = scope.size;
  panel.addEventListener(
    egret.Event.REMOVED_FROM_STAGE,
    () => {
      panel.cacheAsBitmap = true;
    },
    panel
  );
  root.removeChild(panel);
  assert.equal(caches.length, 0);
  assert.equal(scope.size, held);
  root.addChild(panel);
  assert.equal(caches.length, 1);
  scope.dispose();
  assert.equal(caches[0].state, 'disposed');
});

test('a refused cache leaves the subtree visible and a later request can retry', async t => {
  let first = true;
  const { panel, caches, render, mount } = await setup(t, (...args) => {
    if (first) {
      first = false;
      throw Object.assign(new Error('cache observer unavailable'), { code: 'DISPLAY_OBSERVER_LIMIT' });
    }
    return cacheAsBitmap(...args);
  });
  await mount();
  panel.cacheAsBitmap = true;
  assert.equal(panel.cacheAsBitmap, true);
  assert.equal(caches.length, 0);
  assert.equal((await render())[0].fillColor, 0x113355);
  panel.cacheAsBitmap = true;
  assert.equal(caches.length, 1);
});

test('a bundle without display retains classic isolation and can turn it off again', async t => {
  const { panel, caches, mount, render } = await setup(t, null);
  await mount();
  panel.cacheAsBitmap = true;
  assert.equal(panel.renderBoundary, 'isolate');
  assert.equal((await render())[0].fillColor, 0x113355);
  panel.cacheAsBitmap = false;
  assert.equal(panel.renderBoundary, 'none');
  assert.equal(caches.length, 0);
});
