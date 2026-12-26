// SPDX-License-Identifier: Apache-2.0
// These tests exercise the public 7.5 protocol and game classes on the new engine.
// No GPU is present. A fixture may advertise a future name but cannot mint a negotiated target.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createEngineForProfile, Sprite, SHARED_FRAME_PROFILE_2D } from '@egret/engine';
import {
  cacheAsBitmap,
  createRenderTexture2D,
  getDisplayLifecycleStats,
  getDisplayTextureStats,
  observeDisplay,
  enablePixelHit,
  createPixelHitMask,
  setZIndex,
  getZIndex,
  setSortableChildren
} from '@egret/engine/display';
import { host } from '../helpers/engine.mjs';

const frame = Object.freeze({ width: 64, height: 48 });
const profile = 'egret.shared-frame2d/1';
const fallback = Object.freeze({ code: 'RENDER_TARGET_UNSUPPORTED' });
function colors(frame) {
  assert.equal(Object.hasOwn(frame, 'targetProfile'), false);
  return frame.commands.map(row => {
    assert.equal(row.kind, 'rect');
    assert.equal(Object.hasOwn(row, 'target2D'), false);
    return row.fillColor;
  });
}

function originalHost() {
  const calls = [];
  const runtime = host({
    sharedFrameProfile: profile,
    renderSharedFrame(value) {
      calls.push(value);
      return undefined;
    }
  });
  return { ...runtime, calls };
}

function draw(node, color) {
  node.graphics.beginFill(color).drawRect(0, 0, 10, 10).endFill();
  node.touchEnabled = true;
  return node;
}

for (const extension of ['none', 'unrecognized', 'lookalike']) {
  test('X04 a 7.5 host draws the original scene without target commands, extension ' + extension, async () => {
    assert.equal(SHARED_FRAME_PROFILE_2D, profile);
    const { adapter, calls, trace, timers } = originalHost();
    const diagnostics = [];
    let probes = 0;
    if (extension === 'unrecognized') {
      Object.defineProperty(adapter, 'sharedFrameExtensions', {
        get() {
          probes++;
          throw new Error('An unknown field is outside this protocol');
        }
      });
    }
    if (extension === 'lookalike') {
      adapter.sharedFrameExtensions = ['game.extra/99', 'egret.target2d/1'];
      adapter.targetProfile = 'egret.target2d/1';
      adapter.createRenderTexture2D = () => {
        probes++;
        throw new Error('Lookalikes confer no capability');
      };
      adapter.createSharedLayer2D = adapter.createRenderTexture2D;
    }
    const engine = await createEngineForProfile({ host: adapter, onDiagnostic: e => diagnostics.push(e) }, profile);
    try {
      const scope = engine.createScope();
      const panel = engine.stage.addChild(scope.use(new Sprite()));
      const a = panel.addChild(draw(scope.use(new Sprite()), 1));
      const b = panel.addChild(draw(scope.use(new Sprite()), 2));
      const baseline = engine.renderSharedFrame(frame);
      assert.equal(baseline, calls[0]);
      assert.deepEqual(colors(baseline), [1, 2]);
      assert.equal(engine.stage.hitTest(1, 1), b);
      const held = scope.size;
      assert.throws(() => createRenderTexture2D(engine, scope), fallback);
      assert.equal(scope.size, held);
      const cache = cacheAsBitmap(engine, scope, panel, { stableFrames: 1 });
      for (let i = 0; i < 5; i++) {
        const rendered = engine.renderSharedFrame(frame);
        assert.equal(rendered, calls[i + 1]);
        assert.equal(rendered.frameId, baseline.frameId + i + 1);
        assert.deepEqual(colors(rendered), [1, 2]);
        await Promise.resolve();
      }
      assert.equal(cache.state, 'direct');
      assert.equal(cache.reason, 'unsupported');
      assert.equal(cache.hits, 0);
      assert.equal(cache.rebuilds, 0);
      cache.refresh();
      setSortableChildren(panel, true);
      setZIndex(a, 1);
      assert.equal(engine.stage.hitTest(1, 1), a);
      assert.deepEqual(colors(engine.renderSharedFrame(frame)), [2, 1]);
      cache.dispose();
      assert.equal(cache.state, 'disposed');
      assert.equal(scope.size, held);
      assert.equal(probes, 0);
      assert.deepEqual(diagnostics, []);
      assert.equal(calls.length, 7);
      scope.dispose();
    } finally {
      await engine.dispose();
    }
    assert.equal(timers.size, 0);
    assert.deepEqual(trace, ['start', 'stop', 'close']);
  });
}

test('X04 an unknown base profile is refused before startup or submission and the surface remains usable', async () => {
  const { adapter, calls, trace } = originalHost();
  adapter.sharedFrameProfile = 'egret.shared-frame2d/99';
  await assert.rejects(createEngineForProfile({ host: adapter }, profile), {
    code: 'ENGINE_RENDER_PROFILE_UNSUPPORTED'
  });
  assert.deepEqual(trace, []);
  assert.equal(calls.length, 0);
  adapter.sharedFrameProfile = profile;
  const engine = await createEngineForProfile({ host: adapter }, profile);
  try {
    assert.equal(engine.renderSharedFrame(frame), calls[0]);
    assert.equal(calls[0].frameId, 1);
  } finally {
    await engine.dispose();
  }
});

test('nested parents keep independent draw and pick order across warm sorting changes', async () => {
  const { adapter } = originalHost();
  const engine = await createEngineForProfile({ host: adapter }, profile);
  try {
    const scope = engine.createScope();
    const stage = engine.stage;
    const group = stage.addChild(scope.use(new Sprite()));
    const first = group.addChild(draw(scope.use(new Sprite()), 1));
    const second = group.addChild(draw(scope.use(new Sprite()), 2));
    const last = stage.addChild(draw(scope.use(new Sprite()), 3));
    function check(expected, top) {
      assert.deepEqual(colors(engine.renderSharedFrame(frame)), expected);
      assert.deepEqual(colors(engine.captureSharedFrame(frame)), expected);
      assert.equal(stage.hitTest(1, 1), top);
      assert.equal(stage.getChildAt(0), group);
      assert.equal(group.getChildAt(0), first);
    }
    check([1, 2, 3], last);
    setZIndex(group, 4);
    setZIndex(first, 2);
    check([1, 2, 3], last);
    setSortableChildren(stage, true);
    check([3, 1, 2], second);
    setSortableChildren(group, true);
    check([3, 2, 1], first);
    setSortableChildren(stage, false);
    check([2, 1, 3], last);
    setSortableChildren(group, false);
    check([1, 2, 3], last);
    scope.dispose();
  } finally {
    await engine.dispose();
  }
});

test('F01 existing game fields and callbacks stay private to the subclass before and after opting in', async () => {
  class QuestItem extends Sprite {
    zIndex = 'foreground';
    sortableChildren = 'by-cost';
    pixelHitTest = 'ink';
    cacheAsBitmap() {
      return 'inventory';
    }
    onAddedToStage() {
      return 'open';
    }
  }
  const { adapter } = originalHost();
  const engine = await createEngineForProfile({ host: adapter }, profile);
  try {
    const scope = engine.createScope();
    const panel = engine.stage.addChild(scope.use(new QuestItem()));
    const button = draw(scope.use(new QuestItem()), 1);
    const changes = [];
    const stop = observeDisplay(button, { addedToStage: event => changes.push(event.kind) });
    panel.addChild(button);
    const other = panel.addChild(draw(scope.use(new QuestItem()), 2));
    assert.equal(getZIndex(button), 0);
    assert.deepEqual(colors(engine.renderSharedFrame(frame)), [1, 2]);
    assert.equal(engine.stage.hitTest(0, 0), other);
    setSortableChildren(panel, true);
    setZIndex(button, 12);
    const picking = enablePixelHit(button, {
      mask: createPixelHitMask({ width: 2, height: 1, bits: Uint8Array.of(1) })
    });
    const cache = cacheAsBitmap(engine, scope, panel);
    assert.equal(getZIndex(button), 12);
    assert.deepEqual(colors(engine.renderSharedFrame(frame)), [2, 1]);
    assert.equal(engine.stage.hitTest(0, 0), button);
    assert.equal(engine.stage.hitTest(1, 0), other);
    assert.equal(button.zIndex, 'foreground');
    assert.equal(panel.sortableChildren, 'by-cost');
    assert.equal(panel.cacheAsBitmap(), 'inventory');
    assert.equal(button.pixelHitTest, 'ink');
    assert.equal(button.onAddedToStage(), 'open');
    assert.deepEqual(changes, ['addedToStage']);
    stop();
    picking.dispose();
    cache.dispose();
    setSortableChildren(panel, false);
    assert.deepEqual(colors(engine.renderSharedFrame(frame)), [1, 2]);
    assert.equal(engine.stage.hitTest(0, 0), other);
    scope.dispose();
  } finally {
    await engine.dispose();
  }
});

test('F01 the 7.5 host and subclass type-check alongside all five optional public tools without DOM types', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/typescript/bin/tsc',
      '--project',
      'tests/display/display-compatibility-76.json',
      '--pretty',
      'false'
    ],
    { cwd: root, encoding: 'utf8' }
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('a private WebGL2 texture cannot publish a draw that fails at the fence', async () => {
  const { glPorts } = await import('../fixtures/gl-shared-rendering.mjs');
  const { createSharedWebGL2Host } = await import('@egret/engine/webgl2');
  const port = glPorts();
  const graphics = createSharedWebGL2Host({ canvas: port.canvas });
  const engine = await createEngineForProfile({ host: graphics }, SHARED_FRAME_PROFILE_2D);
  const scope = engine.createScope();
  const node = scope.use(new Sprite());
  node.graphics.beginFill(0xff3300).drawRect(0, 0, 16, 16).endFill();
  const target = createRenderTexture2D(engine, scope);
  try {
    await target.draw(node);
    const revision = target.revision;
    let issued = false;
    port.onCall = name => {
      if (name === 'drawArrays' && !issued) {
        issued = true;
        port.errors.push(1285);
      }
    };
    const before = port.events.length;
    const update = target.draw(node);
    const rejected = assert.rejects(update, e => e.code === 'WEBGL2_OUT_OF_MEMORY');
    const calls = port.events.slice(before).map(row => row[0]);
    assert.ok(issued);
    assert.ok(calls.includes('checkFramebufferStatus'));
    assert.ok(calls.indexOf('checkFramebufferStatus') < calls.indexOf('drawArrays'));
    assert.equal(calls.slice(calls.indexOf('drawArrays')).includes('getError'), false);
    assert.equal(target.revision, revision);
    await rejected;
    assert.ok(port.events.slice(before + calls.length).some(row => row[0] === 'getError'));
    port.onCall = undefined;
    assert.equal(target.revision, revision);
    assert.equal(target.state, 'ready');
    await target.draw(node);
    assert.equal(target.revision, revision + 1);
    target.dispose();
    assert.equal(graphics.getSharedLayerStatus().residentBytes, 0);
  } finally {
    port.onCall = undefined;
    await engine.dispose();
  }
});

test('warm WebGL2 target samples reuse the qualified back buffer until a resize or new allocation', async () => {
  const { glPorts } = await import('../fixtures/gl-shared-rendering.mjs');
  const { createSharedWebGL2Host } = await import('@egret/engine/webgl2');
  const port = glPorts();
  const graphics = createSharedWebGL2Host({ canvas: port.canvas });
  const engine = await createEngineForProfile({ host: graphics }, SHARED_FRAME_PROFILE_2D);
  const scope = engine.createScope();
  const node = scope.use(new Sprite());
  node.graphics.beginFill(0x445566).drawRect(0, 0, 8, 8).endFill();
  const target = createRenderTexture2D(engine, scope);
  const draw = async width => {
    const at = port.events.length;
    engine.renderSharedFrame({ width, height: 24 });
    await graphics.whenIdle();
    const calls = port.events.slice(at);
    assert.ok(calls.some(row => row[0] === 'getError'));
    return calls.filter(row => row[0] === 'getFramebufferAttachmentParameter' && row[2] === port.gl.BACK).length;
  };
  try {
    await target.draw(node);
    engine.stage.addChild(target.display);
    assert.equal(await draw(24), 6);
    assert.equal(await draw(24), 0);
    assert.equal(await draw(48), 6);
    assert.equal(await draw(48), 0);
    engine.stage.removeChild(target.display);
    engine.stage.addChild(node);
    assert.equal(await draw(48), 6);
    assert.equal(await draw(48), 6);
  } finally {
    await engine.dispose();
  }
});

// Inspect immutable frame commands through the public host. The controlled port does not rasterize.
async function cachedPanel(check, stableFrames = 1) {
  const { glPorts, until } = await import('../fixtures/gl-shared-rendering.mjs');
  const { createSharedWebGL2Host } = await import('@egret/engine/webgl2');
  const graphics = createSharedWebGL2Host({ canvas: glPorts().canvas });
  const engine = await createEngineForProfile({ host: graphics }, SHARED_FRAME_PROFILE_2D);
  try {
    const scope = engine.createScope();
    const panel = engine.stage.addChild(scope.use(new Sprite()));
    const cache = cacheAsBitmap(engine, scope, panel, { stableFrames });
    async function render(pending = cache) {
      const captured = engine.renderSharedFrame(frame);
      // Allow the cache to start the bake after the frame transaction.
      await Promise.resolve();
      await graphics.whenIdle();
      await until(() => pending.state !== 'updating');
      return captured;
    }
    async function sample() {
      const hits = cache.hits;
      const result = await render();
      assert.equal(result.targetProfile, 'egret.target2d/1');
      assert.equal(cache.hits, hits + 1);
      const targets = result.commands.filter(c => c.kind === 'rect' && c.target2D !== undefined);
      assert.equal(targets.length, 1);
      const command = targets[0];
      assert.equal(result.commands[command.ordinal], command);
      assert.ok(Object.isFrozen(command) && Object.isFrozen(command.matrix));
      return command;
    }
    await check({ engine, scope, stage: engine.stage, panel, cache, render, sample });
    scope.dispose();
    await graphics.whenIdle();
    assert.equal(graphics.getSharedLayerStatus().residentBytes, 0);
  } finally {
    await engine.dispose();
  }
}

// Reach the real L03 feedback limit, then try a factory in the same notification.
// The runtime isolates errors in callbacks, so check the original refusal after draining.
async function refusedRegistration(create) {
  let refusal, limit;
  let visits = 0;
  const handlers = {
    disposed() {
      if (++visits > 5000) return;
      const next = new Sprite();
      try {
        observeDisplay(next, handlers);
      } catch (error) {
        limit = error;
        try {
          create();
        } catch (cause) {
          refusal = cause;
        }
      } finally {
        next.dispose();
      }
    }
  };
  const first = new Sprite();
  observeDisplay(first, handlers);
  first.dispose();
  for (let i = 0; i < 80 && getDisplayLifecycleStats().pending; i++) await Promise.resolve();
  assert.equal(getDisplayLifecycleStats().pending, 0);
  assert.equal(limit?.code, 'DISPLAY_OBSERVER_LIMIT');
  assert.equal(refusal?.code, limit.code);
}

test('observer refusal leaves the panel uncached and permits an immediate retry', () =>
  cachedPanel(async ({ engine, scope, panel, cache, render }) => {
    cache.dispose();
    draw(panel, 1);
    const held = scope.size;
    const before = getDisplayTextureStats(engine).cacheBypasses;
    await refusedRegistration(() => cacheAsBitmap(engine, scope, panel));
    assert.equal(scope.size, held);
    assert.deepEqual(colors(await render()), [1]);
    assert.equal(getDisplayTextureStats(engine).cacheBypasses, before);
    const next = cacheAsBitmap(engine, scope, panel, { stableFrames: 1 });
    await render(next);
    await render(next);
    assert.equal(next.hits, 1);
    next.dispose();
    assert.equal(scope.size, held);
  }));

test('observer refusal releases the unpublished render texture display and permits an immediate retry', () =>
  cachedPanel(async ({ engine, scope, panel, cache }) => {
    cache.dispose();
    draw(panel, 1);
    const held = scope.size;
    await refusedRegistration(() => createRenderTexture2D(engine, scope));
    assert.equal(scope.size, held);
    const next = createRenderTexture2D(engine, scope);
    await next.draw(panel);
    assert.equal(next.state, 'ready');
    next.dispose();
    assert.equal(scope.size, held);
  }));

test('C01 disposing the last cache on one Engine leaves the other Engine sampling', () =>
  cachedPanel(async a => {
    a.panel.addChild(draw(a.scope.use(new Sprite()), 1));
    await a.render();
    await a.sample();
    await cachedPanel(async b => {
      b.panel.addChild(draw(b.scope.use(new Sprite()), 2));
      await b.render();
      await b.sample();
      a.cache.dispose();
      assert.deepEqual(colors(await a.render()), [1]);
      await b.sample();
      assert.equal(b.cache.rebuilds, 1);
    });
  }));

test('C01 releasing a sibling twice keeps the active cache and the final release permits reattachment', () =>
  cachedPanel(async ({ engine, scope, stage, panel, cache, render, sample }) => {
    const leaf = panel.addChild(draw(scope.use(new Sprite()), 1));
    const sibling = stage.addChild(draw(scope.use(new Sprite()), 2));
    const other = cacheAsBitmap(engine, scope, sibling);
    other.dispose();
    other.dispose();
    assert.deepEqual(colors(await render()), [1, 2]);
    await sample();
    cache.dispose();
    leaf.x = 1;
    assert.deepEqual(colors(await render()), [1, 2]);
    const next = cacheAsBitmap(engine, scope, panel, { stableFrames: 1 });
    assert.deepEqual(colors(await render(next)), [1, 2]);
    assert.equal((await render(next)).targetProfile, 'egret.target2d/1');
    assert.equal(next.hits, 1);
    assert.equal(next.rebuilds, 1);
  }));

test('C01 a cache hit reuses a frozen rectangle only at the same position and draw order', () =>
  cachedPanel(async ({ engine, scope, stage, panel, cache, render, sample }) => {
    const leaf = panel.addChild(draw(scope.use(new Sprite()), 1));
    const neighbor = stage.addChild(draw(scope.use(new Sprite()), 2));
    setSortableChildren(stage, true);
    assert.deepEqual(colors(await render()), [1, 2]);
    const first = await sample();
    assert.equal(await sample(), first);
    assert.deepEqual(colors(engine.captureSharedFrame(frame)), [1, 2]);
    assert.equal(await sample(), first);
    panel.x = 7;
    const moved = await sample();
    assert.notEqual(moved, first);
    assert.equal(moved.target2D, first.target2D);
    assert.equal(moved.ordinal, first.ordinal);
    assert.equal(moved.matrix.tx, 7);
    assert.equal(first.matrix.tx, 0);
    assert.equal(await sample(), moved);
    assert.equal(stage.hitTest(8, 1), neighbor);
    setZIndex(neighbor, -1);
    const sorted = await sample();
    assert.notEqual(sorted, moved);
    assert.equal(sorted.target2D, first.target2D);
    assert.equal(sorted.ordinal, moved.ordinal + 1);
    assert.equal(sorted.occurrenceId, moved.occurrenceId + 1);
    assert.equal(stage.hitTest(8, 1), leaf);
    assert.equal(stage.getChildAt(0), panel);
    stage.addChildAt(draw(scope.use(new Sprite()), 3), 0);
    const inserted = await sample();
    assert.notEqual(inserted, sorted);
    assert.equal(inserted.target2D, first.target2D);
    assert.equal(inserted.ordinal, sorted.ordinal + 1);
    assert.equal(await sample(), inserted);
    assert.equal(cache.rebuilds, 1);
  }));

test('C02 descendant edits, reparenting, disposal and manual refresh replace the sampled picture', () =>
  cachedPanel(async ({ scope, stage, panel, cache, render, sample }) => {
    const base = panel.addChild(draw(scope.use(new Sprite()), 1));
    const left = panel.addChild(scope.use(new Sprite()));
    const right = panel.addChild(scope.use(new Sprite()));
    right.x = 20;
    const item = left.addChild(draw(scope.use(new Sprite()), 2));
    let last;
    async function rebuild(expected) {
      const hits = cache.hits;
      const builds = cache.rebuilds;
      assert.deepEqual(colors(await render()), expected);
      assert.equal(cache.hits, hits);
      assert.equal(cache.rebuilds, builds + 1);
      const next = await sample();
      assert.notEqual(next, last);
      if (last) assert.notEqual(next.target2D, last.target2D);
      assert.equal(await sample(), next);
      last = next;
    }
    await rebuild([1, 2]);
    item.graphics.clear();
    draw(item, 3);
    await rebuild([1, 3]);
    assert.equal(stage.hitTest(1, 1), item);
    right.addChild(item);
    await rebuild([1, 3]);
    assert.equal(stage.hitTest(1, 1), base);
    assert.equal(stage.hitTest(21, 1), item);
    item.dispose();
    await rebuild([1]);
    assert.equal(stage.hitTest(21, 1), undefined);
    cache.refresh();
    await rebuild([1]);
    assert.equal(cache.rebuilds, 5);
  }));

test('C02 moving descendants back off, then rebuild after a full stable interval even if the mover leaves', () =>
  cachedPanel(async ({ scope, panel, stage, cache, render, sample }) => {
    const row = panel.addChild(scope.use(new Sprite()));
    const first = row.addChild(draw(scope.use(new Sprite()), 1));
    const other = panel.addChild(draw(scope.use(new Sprite()), 2));
    for (let i = 0; i < 3; i++) await render();
    const old = await sample();
    for (let i = 1; i < 9; i++) {
      first.x = i;
      if (i === 4) other.x = 10;
      if (i === 6) {
        other.graphics.clear();
        draw(other, 3);
      }
      const out = await render();
      assert.deepEqual(colors(out), [1, i < 6 ? 2 : 3]);
      assert.equal(out.commands[0].matrix.tx, i);
      assert.equal(out.commands[1].matrix.tx, i < 4 ? 0 : 10);
      assert.equal(cache.state, 'direct');
      assert.equal(cache.rebuilds, 1);
    }
    const hits = cache.hits;
    stage.addChild(row);
    for (let i = 1; i <= 3; i++) {
      first.x += 1;
      assert.deepEqual(colors(await render()), [3, 1]);
      assert.equal(cache.hits, hits);
      assert.equal(cache.rebuilds, i < 3 ? 1 : 2);
    }
    assert.notEqual((await sample()).target2D, old.target2D);
    panel.addChild(row);
    for (let i = 0; i < 3; i++) {
      first.y += 1;
      await render();
    }
    first.y += 1;
    cache.refresh();
    assert.deepEqual(colors(await render()), [3, 1]);
    assert.equal(cache.rebuilds, 3);
    await sample();
    for (let i = 0; i < 3; i++) {
      first.x++;
      await render();
    }
    other.x += 1;
    for (let i = 0; i < 3; i++) await render();
    assert.equal(cache.rebuilds, 4);
    await sample();
  }, 3));

test('C01 the cached subtree still consumes the original input and frame budgets', () =>
  cachedPanel(async ({ engine, scope, stage, panel, cache, render, sample }) => {
    panel.addChild(draw(scope.use(new Sprite()), 1));
    const front = panel.addChild(draw(scope.use(new Sprite()), 2));
    await render();
    const cached = await sample();
    assert.equal(await sample(), cached);
    assert.equal(stage.hitTest(1, 1, { maxNodes: 4 }), front);
    assert.throws(() => stage.hitTest(1, 1, { maxNodes: 3 }), { code: 'HIT_TEST_TREE_LIMIT' });
    const hidden = stage.addChild(scope.use(new Sprite()));
    hidden.visible = false;
    const hits = cache.hits;
    // The two authored rectangles in the cached panel still count against the 65,536-unit frame limit.
    hidden.graphics.beginFill(3);
    for (let i = 0; i < 65534; i++) hidden.graphics.drawRect(0, 0, 1, 1);
    const full = await render();
    assert.deepEqual(colors(full), [1, 2]);
    assert.equal(cache.hits, hits);
    hidden.graphics.drawRect(0, 0, 1, 1).endFill();
    assert.throws(() => engine.renderSharedFrame(frame), { code: 'FRAME_BUDGET_EXCEEDED' });
    assert.throws(() => engine.captureSharedFrame(frame), { code: 'FRAME_BUDGET_EXCEEDED' });
    assert.equal(cache.hits, hits);
    hidden.dispose();
    assert.equal((await sample()).target2D, cached.target2D);
  }));

test('C02 cached pixels cannot keep a stale hit mask or a released bitmap lease usable', () =>
  cachedPanel(async ({ engine, scope, stage, panel, cache, render, sample }) => {
    const { Bitmap, createAssetRef, createAssetType, createWritableTexture, isTexture } = await import('@egret/engine');
    const asset = createAssetType('cached-icon', isTexture);
    const page = createWritableTexture(2, 1);
    const pixel = { x: 0, y: 0, width: 1, height: 1 };
    page.write(pixel, new Uint8Array(4).fill(255));
    engine.assets.register(asset, {
      async load() {
        return page;
      },
      dispose(texture) {
        texture.dispose();
      }
    });
    const lease = scope.use(await engine.assets.acquire(createAssetRef(asset, 'icon')));
    const base = panel.addChild(draw(scope.use(new Sprite()), 1));
    const icon = panel.addChild(scope.use(new Bitmap(lease)));
    icon.touchEnabled = true;
    const mask = createPixelHitMask({ width: 2, height: 1, bits: Uint8Array.of(1) });
    const hit = enablePixelHit(icon, { mask });
    await render();
    const first = await sample();
    assert.equal(await sample(), first);
    assert.equal(stage.hitTest(0, 0), icon);
    assert.equal(stage.hitTest(1, 0), base);
    page.write(pixel, new Uint8Array(4));
    assert.equal(stage.hitTest(0, 0), base);
    assert.equal(hit.reason, 'stale-mask');
    const direct = await render();
    assert.equal(direct.targetProfile, undefined);
    assert.ok(direct.commands.some(c => c.kind === 'image'));
    const replacement = await sample();
    assert.notEqual(replacement.target2D, first.target2D);
    assert.equal(await sample(), replacement);
    const hits = cache.hits;
    lease.release();
    assert.equal(stage.hitTest(0, 0), base);
    assert.equal(hit.reason, 'invalid-lease');
    assert.throws(() => engine.renderSharedFrame(frame), { code: 'ASSET_LEASE_RELEASED' });
    assert.throws(() => engine.captureSharedFrame(frame), { code: 'ASSET_LEASE_RELEASED' });
    assert.equal(cache.hits, hits);
  }));

test('C03 matching ordinals do not hide occurrence, material or inherited clip changes', () =>
  cachedPanel(async ({ scope, stage, panel, cache, render, sample }) => {
    const { createSharedMaterial2D } = await import('@egret/engine');
    const prefix = stage.addChildAt(draw(scope.use(new Sprite()), 1), 0);
    const wrapper = stage.addChild(scope.use(new Sprite()));
    wrapper.addChild(panel);
    const leaf = panel.addChild(draw(scope.use(new Sprite()), 2));
    const clip = { x: 0, y: 0, width: 5, height: 5 };
    prefix.clipRect = clip;
    await render();
    const clippedPrefix = await sample();
    // Clip entry and exit share an occurrence. Three ordinary draws do not.
    prefix.clipRect = undefined;
    draw(prefix, 3);
    draw(prefix, 4);
    const moreOccurrences = await sample();
    assert.notEqual(moreOccurrences, clippedPrefix);
    assert.equal(moreOccurrences.target2D, clippedPrefix.target2D);
    assert.equal(moreOccurrences.ordinal, clippedPrefix.ordinal);
    assert.equal(moreOccurrences.occurrenceId, clippedPrefix.occurrenceId + 1);
    assert.equal(moreOccurrences.materialIndex, clippedPrefix.materialIndex);
    prefix.sharedMaterial = createSharedMaterial2D({ light: [1, 0.5, 1, 1] });
    const tintedPrefix = await sample();
    assert.notEqual(tintedPrefix, moreOccurrences);
    assert.equal(tintedPrefix.target2D, moreOccurrences.target2D);
    assert.equal(tintedPrefix.ordinal, moreOccurrences.ordinal);
    assert.equal(tintedPrefix.occurrenceId, moreOccurrences.occurrenceId);
    assert.equal(tintedPrefix.materialIndex, moreOccurrences.materialIndex + 1);
    assert.equal(await sample(), tintedPrefix);
    const hits = cache.hits;
    wrapper.clipRect = clip;
    const direct = await render();
    assert.equal(direct.targetProfile, undefined);
    assert.equal(cache.hits, hits);
    assert.equal(cache.reason, 'transform');
    assert.ok(direct.commands.some(c => c.kind === 'rect' && c.fillColor === 2 && c.clips.length === 1));
    assert.equal(stage.hitTest(1, 1), leaf);
    assert.equal(stage.hitTest(7, 1), prefix);
    wrapper.clipRect = undefined;
    await render();
    const rebuilt = await sample();
    assert.notEqual(rebuilt.target2D, tintedPrefix.target2D);
    assert.equal(stage.hitTest(7, 1), leaf);
  }));
