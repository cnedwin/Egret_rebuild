// SPDX-License-Identifier: Apache-2.0
// Public, DOM-free probes. Expected colours and source pixels are authored independently of the renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEngine,
  Sprite,
  DisplayObjectContainer,
  Bitmap,
  createAssetRef,
  createAssetType,
  createTexture,
  isTexture,
  createTextureView,
  createImageData2D,
  createWritableTexture,
  createSpriteSheet,
  createCompressedImageData2D
} from '@egret/engine';
import {
  observeDisplay,
  enablePixelHit,
  createPixelHitMask,
  getPixelHitStats,
  setZIndex,
  getZIndex,
  setSortableChildren,
  getDrawOrder,
  getDrawOrderStatus
} from '@egret/engine/display';
import { createPointerInput } from '@egret/engine/input';
import { createHoverInput } from '@egret/engine/input/hover';
import { host } from '../helpers/engine.mjs';

const frame = { width: 64, height: 64, clearColor: 0, clearAlpha: 1, outputAlpha: 'opaque' };
const colors = snapshot => snapshot.commands.filter(row => row.kind === 'rect').map(row => row.fillColor);
const fails = code => error => error.code === code;

async function fixture(run) {
  const adapter = host();
  const engine = await createEngine({ host: adapter.adapter });
  const scope = engine.createScope(),
    stage = engine.stage;
  const type = createAssetType('picking-page', isTexture);
  const inputs = new Map();
  engine.assets.register(type, {
    async load(ref) {
      return inputs.get(ref.id);
    },
    dispose(texture) {
      texture.dispose();
    }
  });
  async function acquire(texture) {
    const id = 'page-' + inputs.size;
    inputs.set(id, texture);
    return scope.use(await engine.assets.acquire(createAssetRef(type, id)));
  }
  async function bitmap(texture) {
    const leaf = scope.use(new Bitmap(await acquire(texture)));
    leaf.touchEnabled = true;
    return stage.addChild(leaf);
  }
  function rect(color, parent = stage) {
    const node = scope.use(new Sprite());
    node.graphics.beginFill(color).drawRect(0, 0, 32, 32).endFill();
    node.touchEnabled = true;
    return parent.addChild(node);
  }
  try {
    await run({ stage, engine, scope, acquire, bitmap, rect });
  } finally {
    scope.dispose();
    await engine.dispose();
    assert.equal(adapter.timers.size, 0);
  }
}

// Display objects can have identical enumerable properties. Compare each identity.
function expectOrder(actual, expected) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) assert.equal(actual[i], expected[i], 'child ' + i);
}

function rgba(width, height, alpha) {
  const pixels = new Uint8Array(width * height * 4);
  alpha.forEach((value, i) => {
    pixels[i * 4 + 3] = value;
  });
  return createImageData2D({ width, height, pixels });
}

test('Z01 stable depth changes neither the authored indices nor other parents', () =>
  fixture(({ stage, engine, rect }) => {
    const a = rect(1),
      b = rect(2),
      c = rect(3);
    setZIndex(a, 4);
    setZIndex(b, -1);
    setZIndex(c, 4);
    assert.equal(getZIndex(b), -1);
    expectOrder(getDrawOrder(stage), [a, b, c]);
    setSortableChildren(stage, true);
    assert.equal(stage.hitTest(1, 1), c);
    assert.deepEqual(colors(engine.captureSharedFrame(frame)), [2, 1, 3]);
    assert.deepEqual(getDrawOrderStatus(stage), { enabled: true, sorts: 1, sortedChildren: 3 });
    const first = getDrawOrder(stage);
    assert.ok(Object.isFrozen(first));
    assert.equal(stage.getChildAt(1), b);
    stage.setChildIndex(a, 2);
    assert.equal(stage.getChildIndex(a), 2);
    assert.equal(stage.hitTest(1, 1), a);
    expectOrder(getDrawOrder(stage), [b, c, a]);
    expectOrder(first, [b, a, c]);
    setZIndex(c, 8);
    assert.equal(stage.hitTest(1, 1), c);
    assert.deepEqual(colors(engine.captureSharedFrame(frame)), [2, 1, 3]);
    const inner = rect(4, b);
    setZIndex(inner, 99);
    setSortableChildren(b, true);
    assert.equal(stage.hitTest(1, 1), c);
    assert.deepEqual(colors(engine.captureSharedFrame(frame)), [2, 4, 1, 3]);
    setSortableChildren(stage, false);
    assert.equal(stage.hitTest(1, 1), a);
    assert.deepEqual(colors(engine.captureSharedFrame(frame)), [2, 4, 3, 1]);
    assert.equal(getDrawOrderStatus(stage).enabled, false);
  }));

test('Z02 a preview reads the same order without changing topology, depth writes stale the ticket', () =>
  fixture(({ stage, engine, scope, rect }) => {
    const target = stage.addChild(scope.use(new DisplayObjectContainer()));
    const candidate = scope.use(new DisplayObjectContainer());
    const old = rect(9, target);
    rect(8, target);
    setSortableChildren(target, true);
    setZIndex(old, 1);
    const a = rect(4, candidate);
    rect(5, candidate);
    setZIndex(a, 1);
    setSortableChildren(candidate, true);
    const ticket = engine.prepareDisplaySubtree(scope, target, candidate);
    assert.deepEqual(colors(engine.capturePreparedDisplaySharedFrame(ticket, frame)), [5, 4]);
    assert.deepEqual(colors(engine.captureSharedFrame(frame)), [8, 9]);
    assert.equal(stage.hitTest(1, 1), old);
    setZIndex(a, -1);
    assert.throws(() => ticket.commit(), fails('DISPLAY_SUBTREE_STALE'));
    ticket.dispose();
    const replacement = engine.prepareDisplaySubtree(scope, target, candidate);
    assert.deepEqual(colors(engine.capturePreparedDisplaySharedFrame(replacement, frame)), [4, 5]);
    replacement.commit();
    assert.deepEqual(colors(engine.captureSharedFrame(frame)), [4, 5]);
    assert.equal(stage.hitTest(1, 1), candidate.getChildAt(1));
  }));

test('Z03 handle mutation, reparenting, invalid writes and repeated reads without unstable ties or eager sorts', () =>
  fixture(({ stage, rect, engine, scope }) => {
    const other = stage.addChild(scope.use(new DisplayObjectContainer()));
    const group = stage.addChild(scope.use(new DisplayObjectContainer()));
    const items = Array.from({ length: 64 }, (_, i) => rect(i + 1, group));
    for (const parent of [group, other]) setSortableChildren(parent, true);
    for (const value of [NaN, Infinity, -Infinity, '3', null]) {
      assert.throws(() => setZIndex(items[0], value), fails('DISPLAY_VALUE_INVALID'));
      assert.equal(getZIndex(items[0]), 0);
    }
    assert.throws(() => setZIndex({}, 1), fails('INVALID_DISPLAY_OBJECT'));
    assert.throws(() => setSortableChildren({}, true), fails('INVALID_DISPLAY_CONTAINER'));
    let seed = 736;
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    for (let i = 0; i < 128; i++) {
      const item = items[(next() >>> 8) % items.length];
      const dest = next() >>> 29 > 4 ? group : other;
      const position = next() % (dest.numChildren + 1);
      dest.addChildAt(item, position);
      setZIndex(item, (next() >>> 28) - 8);
      const expected = [other, group].flatMap(parent => {
        const children = Array.from({ length: parent.numChildren }, (_, j) => parent.getChildAt(j));
        return children.sort((a, b) => getZIndex(a) - getZIndex(b));
      });
      assert.equal(stage.hitTest(1, 1), expected.at(-1));
      assert.deepEqual(
        colors(engine.captureSharedFrame(frame)),
        expected.map(x => items.indexOf(x) + 1)
      );
    }
    const previous = getDrawOrderStatus(group);
    for (let i = 0; i < 300; i++) {
      setZIndex(items[0], getZIndex(items[0]));
      stage.hitTest(1, 1);
      engine.captureSharedFrame(frame);
    }
    assert.deepEqual(getDrawOrderStatus(group), previous);
    items[0].dispose();
    assert.throws(() => getZIndex(items[0]), fails('OBJECT_DISPOSED'));
  }));

test('Z03 large sibling batches share one sorted revision and preserve structural order', () =>
  fixture(({ stage, scope }) => {
    setSortableChildren(stage, true);
    for (let i = 0; i < 10000; i++) {
      const item = stage.addChild(scope.use(new DisplayObjectContainer()));
      setZIndex(item, -i);
      if (i === 1999 || i === 9999) {
        const count = i + 1;
        assert.equal(getDrawOrder(stage)[0], item);
        const status = getDrawOrderStatus(stage);
        assert.equal(status.sorts, i === 1999 ? 1 : 2);
        assert.equal(stage.getChildAt(i), item);
        assert.equal(stage.hitTest(0, 0, { maxNodes: count + 1 }), undefined);
        assert.deepEqual(getDrawOrderStatus(stage), status);
      }
    }
    assert.throws(() => stage.hitTest(0, 0), fails('HIT_TEST_TREE_LIMIT'));
  }));

test('P01 each source cutoff is inclusive with a half-open logical edge and explicit hitArea precedence', () =>
  fixture(async ({ stage, rect, bitmap }) => {
    const below = rect(7);
    const leaf = await bitmap(createTexture(rgba(5, 1, [0, 1, 127, 128, 255])));
    assert.equal(stage.hitTest(0.5, 0.5), leaf);
    let previous;
    for (const [threshold, expected] of [
      [1, [below, leaf, leaf, leaf, leaf]],
      [128, [below, below, below, leaf, leaf]],
      [255, [below, below, below, below, leaf]]
    ]) {
      const binding = enablePixelHit(leaf, { threshold });
      if (previous) {
        previous.dispose();
        assert.equal(previous.state, 'disposed');
      }
      previous = binding;
      assert.equal(binding.state, 'ready');
      for (let i = 0; i < expected.length; i++) {
        assert.equal(stage.hitTest(i, 0), expected[i]);
        assert.equal(stage.hitTest(i + 0.75, 0.9), expected[i]);
      }
      assert.equal(stage.hitTest(5, 0), below);
      assert.equal(stage.hitTest(4, 1), below);
    }
    for (const threshold of [0, 256, 1.1, -1, null, NaN]) {
      assert.throws(() => enablePixelHit(leaf, { threshold }), fails('HIT_TEST_THRESHOLD_INVALID'));
      assert.equal(previous.state, 'ready');
    }
    leaf.hitArea = { x: 0, y: 0, width: 1, height: 1 };
    assert.equal(stage.hitTest(0, 0), leaf);
    assert.equal(stage.hitTest(4, 0), below);
    leaf.hitArea = undefined;
    assert.equal(stage.hitTest(0, 0), below);
    previous.dispose();
    previous.dispose();
    assert.equal(stage.hitTest(0, 0), leaf);
  }));

test('P02 a non-square packed crop maps all quarter turns to direct, unclamped source texels', () =>
  fixture(async ({ stage, bitmap }) => {
    // (3,1) is the only ink in a 3 by 2 packed rectangle at (1,1).
    const alpha = Array(20).fill(0);
    alpha[8] = 255;
    const image = rgba(5, 4, alpha);
    for (const [quarterTurn, width, height, x, y] of [
      [0, 3, 2, 2, 0],
      [1, 2, 3, 0, 0],
      [2, 3, 2, 0, 1],
      [3, 2, 3, 1, 2]
    ]) {
      const view = createTextureView(image, {
        packed: { x: 1, y: 1, width: 3, height: 2 },
        trimX: 2,
        trimY: 1,
        logicalWidth: width + 3,
        logicalHeight: height + 2,
        quarterTurn
      });
      const node = await bitmap(view);
      node.x = 32;
      node.y = 16;
      node.scaleX = -2;
      node.scaleY = 4;
      node.anchorOffsetX = 2;
      node.anchorOffsetY = 1;
      node.rotation = 90;
      enablePixelHit(node);
      // Transform samples at texel centres. Every trimmed or unwritten texel must miss.
      for (let row = -1; row <= height; row++)
        for (let col = -2; col <= width; col++) {
          assert.equal(
            stage.hitTest(32 - (row + 0.5) * 4, 16 - (col + 0.5) * 2),
            row === y && col === x ? node : undefined,
            'turn ' + quarterTurn + ', ' + col + '/' + row
          );
        }
      node.clipRect = { x: 0, y: 0, width: 1, height: 1 };
      assert.equal(stage.hitTest(32 - (y + 0.5) * 4, 16 - (x + 0.5) * 2), undefined);
      node.dispose();
    }
  }));

test('P02 a sheet frame keeps trimmed margins empty and follows packed sourceRect changes', () =>
  fixture(async ({ stage, acquire, scope }) => {
    const page = await acquire(createTexture(rgba(3, 2, [0, 0, 255, 0, 0, 0])));
    const sheet = scope.use(
      createSpriteSheet(
        page,
        [
          {
            name: 'ink',
            x: 0,
            y: 0,
            width: 3,
            height: 2,
            layout: { sourceWidth: 5, sourceHeight: 6, trimX: 2, trimY: 2, packedRotation: 90 }
          }
        ],
        'trim-rotation-v1'
      )
    );
    const node = stage.addChild(scope.use(sheet.createBitmap('ink')));
    node.touchEnabled = true;
    enablePixelHit(node);
    assert.equal(stage.hitTest(2.5, 2.5), node);
    assert.equal(stage.hitTest(2.5, 1.5), undefined);
    assert.equal(stage.hitTest(3.5, 2.5), undefined);
    node.sourceRect = { x: 2, y: 0, width: 1, height: 1 };
    assert.equal(stage.hitTest(0, 0), node);
    node.sourceRect = { x: 1, y: 0, width: 1, height: 1 };
    assert.equal(stage.hitTest(0, 0), undefined);
  }));

test('P03 writable patches are visible immediately, clearing, swapping and release never reuse old alpha', () =>
  fixture(async ({ stage, bitmap, acquire }) => {
    const page = createWritableTexture(3, 1);
    const node = await bitmap(page);
    const binding = enablePixelHit(node);
    const patch = { x: 1, y: 0, width: 1, height: 1 };
    assert.equal(stage.hitTest(1, 0), undefined);
    page.write(patch, Uint8Array.of(0, 0, 0, 255));
    assert.equal(stage.hitTest(1, 0), node);
    assert.equal(stage.hitTest(0, 0), undefined);
    page.write(patch, Uint8Array.of(0, 0, 0, 0));
    assert.equal(stage.hitTest(1, 0), undefined);
    node.textureLease = undefined;
    assert.equal(binding.reason, 'missing-source');
    const replacement = await acquire(createTexture(rgba(3, 1, [255, 0, 0])));
    node.textureLease = replacement;
    assert.equal(binding.state, 'ready');
    assert.equal(stage.hitTest(0, 0), node);
    replacement.release();
    assert.equal(stage.hitTest(0, 0), undefined);
    assert.equal(binding.reason, 'invalid-lease');
    node.dispose();
    assert.equal(binding.state, 'disposed');
  }));

test('P03 compressed pages use a precomputed page mask, never stale, forged or silently solid', () =>
  fixture(async ({ stage, bitmap, acquire }) => {
    const compressed = createCompressedImageData2D({ width: 4, height: 4, format: 'bc7', blocks: new Uint8Array(16) });
    const node = await bitmap(createTexture(compressed));
    assert.throws(() => enablePixelHit(node), fails('HIT_TEST_PIXEL_UNAVAILABLE'));
    const bits = Uint8Array.of(1, 128);
    const mask = createPixelHitMask({ width: 4, height: 4, bits, threshold: 128 });
    bits.fill(0);
    const handle = enablePixelHit(node, { mask });
    assert.equal(handle.state, 'ready');
    assert.equal(mask.byteLength, 2);
    assert.equal(stage.hitTest(0, 0), node);
    assert.equal(stage.hitTest(3, 3), node);
    assert.equal(stage.hitTest(3, 2), undefined);
    assert.throws(() => enablePixelHit(node, { mask, threshold: 127 }), fails('HIT_TEST_MASK_INVALID'));
    assert.throws(() => enablePixelHit(node, { mask: { ...mask } }), fails('HIT_TEST_MASK_INVALID'));
    assert.equal(handle.state, 'ready');
    node.sourceRect = { x: 2, y: 2, width: 2, height: 2 };
    assert.equal(stage.hitTest(0, 0), undefined);
    assert.equal(stage.hitTest(1, 1), node);
    const page = createWritableTexture(4, 4);
    node.textureLease = await acquire(page);
    assert.equal(handle.reason, 'stale-mask');
    assert.equal(stage.hitTest(0, 0), undefined);
    const map = enablePixelHit(node, { mask });
    assert.equal(stage.hitTest(0, 0), node);
    page.write({ x: 0, y: 0, width: 1, height: 1 }, new Uint8Array(4));
    assert.equal(map.reason, 'stale-mask');
    assert.equal(stage.hitTest(0, 0), undefined);
    assert.equal(createPixelHitMask({ width: 1024, height: 1024, bits: new Uint8Array(131072) }).byteLength, 131072);
  }));

test('P03 local maps span row boundaries and invalid map sizes are rejected before binding', () =>
  fixture(({ stage, rect }) => {
    const node = rect(9);
    const mask = createPixelHitMask({ width: 3, height: 3, bits: Uint8Array.of(8, 1) });
    assert.throws(
      () => createPixelHitMask({ width: 3, height: 3, bits: Uint8Array.of(1) }),
      fails('HIT_TEST_MASK_INVALID')
    );
    assert.throws(
      () => createPixelHitMask({ width: 4097, height: 1, bits: new Uint8Array(513) }),
      fails('HIT_TEST_MASK_INVALID')
    );
    enablePixelHit(node, { mask });
    assert.equal(stage.hitTest(0, 1), node);
    assert.equal(stage.hitTest(2, 2), node);
    assert.equal(stage.hitTest(0, 0), undefined);
    assert.equal(stage.hitTest(3, 1), undefined);
    assert.throws(
      () =>
        enablePixelHit(node, {
          get mask() {
            node.dispose();
            return mask;
          }
        }),
      fails('OBJECT_DISPOSED')
    );
  }));

test('P04 mouse, touch, pen and hover pick the same sorted targets and retain active capture', () =>
  fixture(async ({ stage, engine, scope, rect, bitmap }) => {
    const top = await bitmap(createTexture(rgba(2, 1, [255, 0])));
    const below = rect(8);
    setSortableChildren(stage, true);
    setZIndex(top, 1);
    enablePixelHit(top);
    const options = { engine, scope, width: 64, height: 64 };
    const hover = createHoverInput(options);
    const notices = [];
    const input = createPointerInput({ ...options, onContact: notice => notices.push(notice) });
    let time = 1;
    for (const [pointerId, pointerType] of [
      [1, 'mouse'],
      [2, 'touch'],
      [3, 'pen']
    ]) {
      const first = { pointerId, pointerType, globalX: 0.5, globalY: 0.5, timestamp: time++ };
      const token = input.begin({ ...first, buttons: 1 });
      assert.equal(notices.at(-1).target, top);
      input.move(token, { globalX: 1.5, globalY: 0.5, buttons: 1, timestamp: time++ });
      assert.equal(notices.at(-1).target, top);
      input.end(token, { globalX: 1.5, globalY: 0.5, buttons: 0, timestamp: time++ });
      const next = input.begin({ ...first, buttons: 1, globalX: 1.5, timestamp: time++ });
      assert.equal(notices.at(-1).target, below);
      input.end(next, { globalX: 1.5, globalY: 0.5, buttons: 0, timestamp: time++ });
      if (pointerType !== 'touch') {
        assert.equal(hover.sample({ ...first, timestamp: time++ }), top);
        assert.equal(hover.sample({ ...first, globalX: 1.5, timestamp: time++ }), below);
      }
    }
    hover.dispose();
    input.dispose();
    const overflow = stage.addChild(scope.use(new Sprite()));
    overflow.scaleX = Number.MAX_VALUE;
    overflow.addChild(scope.use(new Sprite())).scaleX = 2;
    assert.throws(() => stage.hitTest(0.5, 0.5), fails('HIT_TEST_ARITHMETIC_RANGE'));
    assert.throws(() => stage.hitTest(0.5, 0.5, { maxNodes: 3 }), fails('HIT_TEST_TREE_LIMIT'));
    overflow.touchChildren = false;
    assert.equal(stage.hitTest(0.5, 0.5), top);
  }));

test('Z02 sorting a live list changes no parent edges and emits no lifecycle notifications', () =>
  fixture(({ stage, rect }) => {
    const first = rect(1),
      second = rect(2),
      seen = [];
    const log = event => seen.push(event.kind);
    observeDisplay(first, { attached: log, detached: log, addedToStage: log, removedFromStage: log, disposed: log });
    setSortableChildren(stage, true);
    setZIndex(first, 1);
    assert.equal(stage.hitTest(1, 1), first);
    setZIndex(first, 0);
    assert.equal(stage.hitTest(1, 1), second);
    stage.setChildIndex(first, 1);
    assert.equal(stage.hitTest(1, 1), first);
    setSortableChildren(stage, false);
    assert.deepEqual(seen, []);
    first.dispose();
    assert.deepEqual(seen, ['removedFromStage', 'detached', 'disposed']);
  }));

test('P03 picking never decodes a reloadable page, including after swapping away from a resident page', () =>
  fixture(async ({ stage, bitmap, acquire }) => {
    const reloadable = createImageData2D[Symbol.for('egret.contracts.imageData2D.reloadable')];
    let reads = 0;
    const image = reloadable(2, 1, () => {
      reads++;
      return new Uint8Array(8).fill(255);
    });
    const node = await bitmap(createTexture(rgba(2, 1, [255, 255])));
    const direct = enablePixelHit(node);
    node.textureLease = await acquire(createTexture(image));
    assert.equal(stage.hitTest(0, 0), undefined);
    assert.equal(direct.reason, 'mask-required');
    assert.throws(() => enablePixelHit(node), fails('HIT_TEST_PIXEL_UNAVAILABLE'));
    assert.equal(direct.state, 'unavailable');
    const mask = createPixelHitMask({ width: 2, height: 1, bits: Uint8Array.of(1) });
    const current = enablePixelHit(node, { mask });
    assert.equal(current.state, 'ready');
    assert.equal(stage.hitTest(0, 0), node);
    assert.equal(stage.hitTest(1, 0), undefined);
    assert.equal(reads, 0);
  }));

test('P04 translation-only picks round once at ties and retain the arithmetic failure after a winner', () =>
  fixture(async ({ stage, bitmap, rect }) => {
    const top = await bitmap(createTexture(rgba(1, 1, [255])));
    enablePixelHit(top);
    top.x = 2 ** -54;
    assert.equal(stage.hitTest(1, 0), undefined); // Halfway rounds to 1, the excluded edge.
    top.x = 2 ** -53;
    assert.equal(stage.hitTest(1, 0), top); // The previous representable number lies inside.
    top.x = Number.MIN_VALUE;
    assert.equal(stage.hitTest(0, 0), undefined);
    assert.equal(stage.hitTest(Number.MIN_VALUE, -0), top);
    top.x = -Number.MAX_VALUE;
    const winner = rect(7);
    winner.x = Number.MAX_VALUE;
    assert.throws(
      () => stage.hitTest(Number.MAX_VALUE, 0),
      error => error.code === 'HIT_TEST_ARITHMETIC_RANGE' && error.cause?.code === 'COORDINATE_ARITHMETIC_RANGE'
    );
    top.touchEnabled = false;
    assert.equal(stage.hitTest(Number.MAX_VALUE, 0), winner);
    top.touchEnabled = true;
    top.scaleX = 0;
    assert.equal(stage.hitTest(Number.MAX_VALUE, 0), winner);
  }));

test('P03 stats follow scoped bindings across detach, replacement and disposal, with distinct bytes per engine', () =>
  fixture(({ stage, scope }) =>
    fixture(({ stage: otherStage, scope: otherScope }) => {
      const input = { width: 3, height: 3, bits: Uint8Array.of(8, 1) };
      const mask = createPixelHitMask(input);
      const first = scope.use(new Sprite()),
        second = scope.use(new Sprite());
      const other = otherScope.use(new Sprite());
      const empty = getPixelHitStats(stage);
      assert.ok(Object.isFrozen(empty));
      const expected = (active, bytes) => ({ active, bytes, invalidations: 0 });
      assert.throws(() => getPixelHitStats(first), fails('HIT_TEST_RECEIVER_INVALID'));
      const a = enablePixelHit(first, { mask });
      const b = enablePixelHit(second, { mask });
      const c = enablePixelHit(other, { mask });
      assert.deepEqual(empty, expected(0, 0));
      assert.deepEqual(getPixelHitStats(stage), expected(2, 2));
      assert.deepEqual(getPixelHitStats(otherStage), expected(1, 2));
      stage.addChild(first);
      stage.removeChild(first);
      assert.deepEqual(getPixelHitStats(stage), expected(2, 2));
      const replacement = enablePixelHit(first, { mask: createPixelHitMask(input) });
      a.dispose();
      assert.deepEqual(getPixelHitStats(stage), expected(2, 4));
      assert.throws(() => enablePixelHit(first, { mask, threshold: 3 }), fails('HIT_TEST_MASK_INVALID'));
      assert.deepEqual(getPixelHitStats(stage), expected(2, 4));
      b.dispose();
      b.dispose();
      assert.deepEqual(getPixelHitStats(stage), expected(1, 2));
      scope.dispose();
      assert.equal(replacement.state, 'disposed');
      assert.deepEqual(getPixelHitStats(stage), expected(0, 0));
      assert.deepEqual(getPixelHitStats(otherStage), expected(1, 2));
      other.dispose();
      assert.equal(c.state, 'disposed');
      assert.deepEqual(getPixelHitStats(otherStage), expected(0, 0));
      // A node with no scope can disappear without a lifecycle notification.
      const bare = stage.addChild(new Sprite());
      enablePixelHit(bare, { mask });
      assert.deepEqual(getPixelHitStats(stage), expected(0, 0));
      bare.dispose();
    })
  ));

test('P03 repeated missing-source reads count once, successful recovery arms the next invalidation', () =>
  fixture(async ({ bitmap, stage, acquire }) => {
    const page = createWritableTexture(1, 1);
    const node = await bitmap(page);
    const control = enablePixelHit(node);
    assert.deepEqual(getPixelHitStats(stage), { active: 1, bytes: 0, invalidations: 0 });
    node.textureLease = undefined;
    assert.equal(getPixelHitStats(stage).invalidations, 0); // A counter read never probes a source.
    assert.equal(stage.hitTest(0, 0), undefined);
    assert.equal(control.reason, 'missing-source');
    assert.equal(control.state, 'unavailable');
    assert.equal(getPixelHitStats(stage).invalidations, 1);
    node.textureLease = await acquire(createTexture(rgba(1, 1, [255])));
    assert.equal(stage.hitTest(0, 0), node);
    node.textureLease = undefined;
    assert.equal(control.state, 'unavailable');
    assert.equal(getPixelHitStats(stage).invalidations, 2);
    const writable = createWritableTexture(1, 1);
    node.textureLease = await acquire(writable);
    const mask = createPixelHitMask({ width: 1, height: 1, bits: Uint8Array.of(1) });
    const mapped = enablePixelHit(node, { mask });
    writable.write({ x: 0, y: 0, width: 1, height: 1 }, new Uint8Array(4));
    assert.equal(mapped.reason, 'stale-mask');
    for (let i = 0; i < 10; i++) assert.equal(stage.hitTest(0, 0), undefined);
    assert.deepEqual(getPixelHitStats(stage), { active: 1, bytes: 1, invalidations: 3 });
    mapped.dispose();
    assert.deepEqual(getPixelHitStats(stage), { active: 0, bytes: 0, invalidations: 3 });
  }));
