// SPDX-License-Identifier: Apache-2.0
// One fresh process per arm. Public exports are read from the selected build's manifest.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [suite, arm] = process.argv.slice(2);
const enabled = arm === 'c';
const manifest = JSON.parse(readFileSync('./packages/engine/package.json', 'utf8'));
const entry = name => import(pathToFileURL(resolve('packages/engine', manifest.exports[name].import)).href);
const {
  Bitmap,
  DisplayObject,
  DisplayObjectContainer,
  Event,
  Sprite,
  createEngine,
  createEventType,
  createAssetRef,
  createAssetType,
  createImageData2D,
  createTexture,
  isTexture
} = await entry('.');
const display = enabled ? await entry('./display') : undefined;
const host = () => ({
  surface: {},
  async close() {},
  setTimeout(callback, ms) {
    const id = setTimeout(callback, ms);
    return () => clearTimeout(id);
  }
});
const frame = { width: 1280, height: 720 };
const warmup = 300,
  frames = 1800;
const traces = {},
  observations = {};
function clock(start) {
  return performance.now() - start;
}
function point(key, value) {
  assert.ok(Number.isFinite(value), key);
  (traces[key] ??= []).push(value);
}
async function scene(run) {
  const engine = await createEngine({ host: host() });
  const scope = engine.createScope();
  try {
    await run(engine, scope);
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}

function heap(engine) {
  const root = engine.stage.addChild(new DisplayObjectContainer());
  const fill = n => {
    for (let i = 0; i < n; i++) root.addChild(new Sprite());
  };
  fill(500);
  for (let i = root.numChildren - 1; i >= 0; i--) root.getChildAt(i).dispose();
  const read = () => {
    global.gc();
    global.gc();
    return process.memoryUsage().heapUsed;
  };
  const before = read();
  fill(20000);
  const after = read();
  assert.equal(root.numChildren, 20000);
  point('heapBytes20000', after - before);
  root.dispose();
}

function siblings(engine) {
  const parent = engine.stage.addChild(new DisplayObjectContainer());
  const batch = 64;
  let revisited = 0,
    armed = false;
  class Canary extends Sprite {
    assertUsable() {
      if (armed) revisited++;
      super.assertUsable();
    }
  }
  parent.addChild(new Canary());
  const items = Array.from({ length: batch }, () => new Sprite());
  armed = true;
  for (const count of [1000, 2000, 4000, 8000, 16000]) {
    while (parent.numChildren < count) parent.addChild(new Sprite());
    for (let k = -warmup; k < frames; k++) {
      const start = performance.now();
      for (let i = 0; i < batch; i++) parent.addChild(items[i]);
      const mid = performance.now();
      for (let i = batch - 1; i >= 0; i--) parent.removeChild(items[i]);
      const end = performance.now();
      if (k >= 0) {
        point('append64-at-' + count, mid - start);
        point('tail64-at-' + count, end - mid);
      }
    }
    assert.equal(parent.numChildren, count);
  }
  assert.equal(revisited, 0);
  observations.unrelatedSiblingCalls = revisited;
  armed = false;
  for (const item of items) item.dispose();
  parent.dispose();
}

function bubbling(engine) {
  const root = engine.stage.addChild(new DisplayObjectContainer());
  let leaf = root,
    calls = 0;
  for (let i = 0; i < 10; i++) leaf = leaf.addChild(new DisplayObjectContainer());
  const tap = createEventType('bench-bubble', { bubbles: true });
  root.on(tap, () => calls++);
  for (let k = -warmup; k < frames; k++) {
    const start = performance.now();
    for (let i = 0; i < 32; i++) leaf.dispatchEvent(new Event(tap, i));
    const elapsed = clock(start);
    if (k >= 0) point('bubble32-at-12-levels', elapsed);
  }
  assert.equal(calls, (warmup + frames) * 32);
  observations.bubbleCalls = calls;
  root.dispose();
}

function capture(engine) {
  // A moving tenth keeps the frame live and changes neither draw count nor resource use.
  const panel = engine.stage.addChild(new DisplayObjectContainer());
  const sprites = Array.from({ length: 256 }, (_, i) => {
    const sprite = panel.addChild(new Sprite());
    sprite.graphics
      .beginFill(0x4832aa + i)
      .drawRect(0, 0, 12, 12)
      .endFill();
    sprite.x = (i * 37) % 1200;
    sprite.y = (i * 53) % 680;
    return sprite;
  });
  let commands = 0;
  for (let k = -warmup; k < frames; k++) {
    const start = performance.now();
    for (let i = 0; i < sprites.length; i += 10) sprites[i].x += k % 2 === 0 ? 1 : -1;
    const captured = engine.captureSharedFrame(frame);
    const elapsed = clock(start);
    if (k === -warmup) commands = captured.commands.length;
    assert.equal(captured.commands.length, commands);
    if (k >= 0) point('moveAndCapture256', elapsed);
  }
  assert.ok(commands >= sprites.length);
  observations.commands = commands;
  panel.dispose();
}

function mounting(engine) {
  const panel = engine.stage.addChild(new DisplayObjectContainer());
  const children = Array.from({ length: 1000 }, () => panel.addChild(new DisplayObject()));
  engine.stage.removeChild(panel);
  const empty = () => {};
  const stop = enabled
    ? children.map(node =>
        display.observeDisplay(node, {
          addedToStage: empty,
          removedFromStage: empty
        })
      )
    : [];
  const before = enabled ? display.getDisplayLifecycleStats().notifications : 0;
  for (let k = -warmup; k < frames; k++) {
    const start = performance.now();
    engine.stage.addChild(panel);
    const mid = performance.now();
    engine.stage.removeChild(panel);
    const end = performance.now();
    if (k >= 0) {
      point('mount1000', mid - start);
      point('unmount1000', end - mid);
    }
  }
  if (enabled) {
    const status = display.getDisplayLifecycleStats();
    observations.notifications = status.notifications - before;
    assert.equal(observations.notifications, (warmup + frames) * 2000);
    assert.equal(status.pending, 0);
    assert.equal(status.errors, 0);
    for (const unsubscribe of stop) unsubscribe();
  }
  panel.dispose();
}

async function hit(engine, scope) {
  const size = 16;
  // The right half is opaque. Reference rectangles and the alpha path therefore have the same winners.
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) if (i % size >= 8) pixels[4 * i + 3] = 255;
  const type = createAssetType('sample-left-transparent', isTexture);
  engine.assets.register(type, {
    async load() {
      return createTexture(createImageData2D({ width: size, height: size, pixels }));
    },
    dispose(texture) {
      texture.dispose();
    }
  });
  const lease = scope.use(await engine.assets.acquire(createAssetRef(type, 'test'), { signal: scope.signal }));
  const bitmaps = Array.from({ length: 1000 }, () => {
    const item = engine.stage.addChild(scope.use(new Bitmap(lease)));
    item.touchEnabled = true;
    if (enabled) display.enablePixelHit(item, { threshold: 1 });
    else item.hitArea = { x: 8, y: 0, width: 8, height: 16 };
    return item;
  });
  for (const layers of [1, 8, 32]) {
    for (let i = 0; i < bitmaps.length; i++) bitmaps[i].x = i < layers ? 0 : 32;
    const front = bitmaps[layers - 1];
    let hits = 0;
    for (let k = -warmup; k < 10000; k++) {
      const x = k % 2 === 0 ? 3 : 12;
      const start = performance.now();
      const winner = engine.stage.hitTest(x, 5);
      const elapsed = clock(start);
      assert.equal(winner, x === 3 ? undefined : front);
      if (k >= 0) {
        point('hit1000-depth-' + layers, elapsed);
        if (winner) hits++;
      }
    }
    assert.equal(hits, 5000);
    observations['hits' + layers] = hits;
  }
  while (engine.stage.numChildren < 4095) engine.stage.addChild(new DisplayObject());
  assert.equal(engine.stage.hitTest(12, 5), bitmaps[31]);
  engine.stage.addChild(new DisplayObject());
  assert.throws(() => engine.stage.hitTest(12, 5), { code: 'HIT_TEST_TREE_LIMIT' });
  assert.equal(engine.stage.hitTest(12, 5, { maxNodes: 4097 }), bitmaps[31]);
  observations.checkedBudget = [4096, 4097];
}

function sorting(engine, scope, count) {
  const panel = engine.stage.addChild(scope.use(new DisplayObjectContainer()));
  const nodes = Array.from({ length: count }, () => panel.addChild(new DisplayObject()));
  const indexes = new Map(nodes.map((node, i) => [node, i]));
  const depth = new Int32Array(count);
  if (enabled) display.setSortableChildren(panel, true);
  const write = (i, n) => {
    depth[i] = n;
    if (enabled) display.setZIndex(nodes[i], n);
  };
  const read = enabled
    ? () => display.getDrawOrder(panel)
    : () => [...nodes].sort((a, b) => depth[indexes.get(a)] - depth[indexes.get(b)]);
  for (let i = 0; i < count; i++) write(i, (i * 31) % 2048);
  read();
  const before = enabled ? display.getDrawOrderStatus(panel).sorts : 0;
  if (enabled) {
    for (let k = 0; k < 300; k++) read();
    assert.equal(display.getDrawOrderStatus(panel).sorts, before);
  }
  let digest = 0;
  // Use a deterministic depth pattern; consecutive writes change one tenth of the siblings.
  for (let k = 0; k < warmup + frames; k++) {
    const start = performance.now();
    for (let i = k % 10; i < count; i += 10) write(i, (depth[i] + 227) % 2048);
    const updated = performance.now();
    const order = read();
    const end = performance.now();
    if (k >= warmup) {
      point('orderQuery' + count, end - updated);
      point('writeAndQuery' + count, end - start);
    }
    assert.equal(order.length, count);
    digest = (Math.imul(16777619, digest) ^ indexes.get(order[k % count])) >>> 0;
    if (enabled && k % 200 === 0) {
      const sorts = display.getDrawOrderStatus(panel).sorts;
      engine.captureSharedFrame(frame);
      engine.stage.hitTest(1, 1, { maxNodes: count + 2 });
      read();
      assert.equal(display.getDrawOrderStatus(panel).sorts, sorts);
    }
  }
  observations['orderDigest' + count] = digest;
  if (enabled) {
    const sorts = display.getDrawOrderStatus(panel).sorts - before;
    assert.equal(sorts, warmup + frames);
    observations['sorts' + count] = sorts;
  }
  panel.dispose();
}

if (suite === 'core') {
  await scene(heap);
  await scene(siblings);
  await scene(bubbling);
  await scene(capture);
  await scene(mounting);
} else if (suite === 'features') {
  await scene(mounting);
  for (const n of [2000, 10000]) await scene((engine, scope) => sorting(engine, scope, n));
} else if (suite === 'hit') {
  await scene(hit);
} else {
  throw new RangeError('Unexpected suite');
}
console.log(JSON.stringify({ arm, suite, warmup, observations, traces }));
