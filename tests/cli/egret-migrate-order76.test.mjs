// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as engine from '@egret/engine';
import * as display from '@egret/engine/display';
import { createLegacyBindings, launchLegacyWeb } from '../../tools/egret-migrate/legacy-web.mjs';

async function fixture(t, additions) {
  let beforeRender, egret, root;
  const sdk = {
    ...engine,
    ...additions,
    async createBrowserGame(options) {
      beforeRender = options.beforeRender;
      const runtime = await sdk.createEngine({
        host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
      });
      return {
        engine: runtime,
        stage: runtime.stage,
        scope: runtime.createScope(),
        pointer: { events: { tap: sdk.createEventType('tap', { bubbles: true }) } },
        loop: { start() {} },
        dispose: () => runtime.dispose()
      };
    }
  };
  const game = await launchLegacyWeb(sdk, {
    canvas: { ownerDocument: { defaultView: { AbortController } } },
    width: 200,
    height: 100,
    projectId: 'p_order',
    resources: { configUrl: 'r/data.json', root: 'r/', resources: [], groups: [] },
    createMain(api) {
      egret = api.egret;
      root = new egret.Sprite();
      return root;
    }
  });
  t.after(() => game.dispose());
  function button(name, parent = root) {
    const node = new egret.Sprite();
    node.touchEnabled = true;
    node.hitArea = { x: 0, y: 0, width: 30, height: 20 };
    node.name = name;
    if (parent) parent.addChild(node);
    return node;
  }
  return { root, egret, button, draw: () => beforeRender(), hit: () => game.stage.hitTest(12, 8) };
}

function check(parent, expected) {
  assert.equal(parent.numChildren, expected.length);
  for (const [i, child] of expected.entries()) {
    assert.equal(parent.getChildAt(i), child);
    assert.equal(parent.getChildIndex(child), i);
  }
}

for (const [kind, features] of [
  ['display', display],
  ['without display', {}]
]) {
  test('classic stable order at draw, explicit sorting and picking ' + kind, async t => {
    const { root, button, draw, hit, egret } = await fixture(t, features);
    const a = button('same'),
      b = button('same'),
      c = button('c');
    const events = [];
    for (const key of ['ADDED', 'REMOVED', 'ADDED_TO_STAGE', 'REMOVED_FROM_STAGE']) {
      a.addEventListener(egret.Event[key], () => events.push(key), null);
    }
    assert.equal(a.zIndex, 0);
    assert.equal(root.sortableChildren, false);
    root.sortableChildren = true;
    a.zIndex = 1.5;
    b.zIndex = -2;
    check(root, [a, b, c]);
    assert.equal(hit(), c);
    draw();
    check(root, [b, c, a]);
    assert.equal(hit(), a);
    assert.equal(root.getChildByName('same'), b);
    if (kind === 'display') {
      assert.deepEqual(display.getDrawOrder(root), [b, c, a]);
      assert.equal(engine.DisplayObjectContainer.prototype.getChildAt.call(root, 0), a);
    }
    a.zIndex = -2;
    draw();
    check(root, [b, a, c]);
    assert.equal(hit(), c);
    root.sortableChildren = false;
    b.zIndex = 3;
    draw();
    check(root, [b, a, c]);
    root.sortChildren();
    check(root, [a, c, b]);
    assert.equal(hit(), b);
    assert.deepEqual(events, []);
  });

  test('classic reindex, reparent, removal and detached depths ' + kind, async t => {
    const { root, button, draw, hit, egret } = await fixture(t, features);
    const a = button('a', null),
      b = button('b', null),
      c = button('c', null);
    root.sortableChildren = true;
    a.zIndex = 7;
    root.addChild(a);
    root.addChild(b);
    root.addChild(c);
    draw();
    // In Egret 5.4.1 setting depth before attachment does not dirty a future parent.
    check(root, [a, b, c]);
    a.zIndex = 7;
    draw();
    check(root, [b, c, a]);
    root.swapChildrenAt(0, 2);
    check(root, [a, c, b]);
    assert.equal(hit(), b);
    root.setChildIndex(b, 0);
    check(root, [b, a, c]);
    root.addChildAt(c, 0);
    check(root, [c, b, a]);
    const group = new egret.DisplayObjectContainer();
    root.addChild(group);
    group.addChild(c);
    check(root, [b, a, group]);
    assert.equal(hit(), c);
    assert.equal(root.getChildIndex(c), -1);
    root.addChildAt(c, 1);
    check(root, [b, c, a, group]);
    root.removeChildAt(2);
    check(root, [b, c, group]);
    assert.equal(hit(), c);
    root.removeChildren();
    check(root, []);
    root.addChild(a);
    root.addChild(b);
    draw();
    assert.equal(hit(), b);
  });
}

test('display draws a mixed tree without moving raw children and avoids sorting clean frames', async t => {
  let writes = 0;
  const { root, button, draw, hit } = await fixture(t, {
    ...display,
    setZIndex(node, z) {
      writes++;
      display.setZIndex(node, z);
    }
  });
  const a = button('a');
  const raw = root.addChild(new engine.Sprite());
  const b = button('b');
  root.sortableChildren = true;
  a.zIndex = 3;
  draw();
  check(root, [raw, b, a]);
  assert.equal(hit(), a);
  assert.deepEqual(display.getDrawOrder(root), [raw, b, a]);
  const count = writes;
  assert.ok(count > 0);
  draw();
  draw();
  assert.equal(writes, count);
  root.removeChild(raw);
  assert.equal(display.getZIndex(raw), 0);
  b.dispose();
  check(root, [a]);
});

test('disposing a child does not leave a stale draw rank when filling its slot', async t => {
  const { root, button, draw, hit } = await fixture(t, display);
  const a = button('a'),
    b = button('b'),
    c = button('c');
  root.sortableChildren = true;
  a.zIndex = 5;
  draw();
  b.dispose();
  const d = button('d', null);
  root.addChildAt(d, 0);
  check(root, [d, c, a]);
  assert.equal(hit(), a);
  c.dispose();
  const e = button('e');
  check(root, [d, a, e]);
  assert.equal(hit(), e);
  assert.deepEqual(display.getDrawOrder(root), [d, a, e]);
});

test('a change made by a sort override does not run an unbounded series of sorts inside one draw', async t => {
  const { root, button, draw, hit } = await fixture(t, display);
  const a = button('a'),
    b = button('b');
  let sorts = 0;
  const sort = root.sortChildren.bind(root);
  root.sortChildren = () => {
    sort();
    if (++sorts < 3) a.zIndex = -1;
  };
  root.sortableChildren = true;
  a.zIndex = 1;
  draw();
  assert.equal(sorts, 1);
  assert.equal(hit(), a);
  draw();
  assert.equal(sorts, 2);
  assert.equal(hit(), b);
});

test('drawToTexture sorts just its detached source subtree and keeps its ordinary siblings untouched', async t => {
  const sdk = { ...engine, ...display };
  const runtime = await sdk.createEngine({
    host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
  });
  t.after(() => runtime.dispose());
  const scope = runtime.createScope();
  let read;
  const {
    api: { egret }
  } = createLegacyBindings(
    sdk,
    {
      engine: runtime,
      stage: runtime.stage,
      scope,
      pointer: { events: { tap: sdk.createEventType('tap', { bubbles: true }) } }
    },
    {
      width: 100,
      height: 80,
      projectId: 'p_order',
      resources: { configUrl: 'r/data.json', root: 'r/', resources: [], groups: [] }
    },
    {
      surfaceRaster(node) {
        read = node.getChildAt(0).getChildAt(1);
        return null;
      },
      storage: () => ({}),
      now: () => 0
    }
  );
  const tree = new egret.Sprite();
  function panel() {
    const parent = new egret.Sprite();
    parent.sortableChildren = true;
    const first = parent.addChild(new egret.Sprite());
    const second = parent.addChild(new egret.Sprite());
    first.zIndex = 3;
    return { parent, first, second };
  }
  const other = panel(),
    shot = panel();
  tree.addChild(shot.parent);
  const texture = new egret.RenderTexture();
  texture.drawToTexture(tree);
  assert.equal(read, shot.first);
  check(other.parent, [other.first, other.second]);
  check(shot.parent, [shot.second, shot.first]);
  texture.dispose();
});

test('one draw coalesces many depth changes without shuffling the engine child list', async t => {
  let writes = 0;
  const { root, button, draw, hit } = await fixture(t, {
    ...display,
    setZIndex(node, z) {
      writes++;
      display.setZIndex(node, z);
    }
  });
  root.sortableChildren = true;
  const children = Array.from({ length: 512 }, (_, i) => button('layer' + i));
  children.forEach((child, i) => {
    child.zIndex = i;
    child.zIndex = -i;
  });
  assert.equal(writes, 0);
  draw();
  assert.ok(writes <= children.length);
  assert.equal(hit(), children[0]);
  check(root, children.slice().reverse());
  const base = engine.DisplayObjectContainer.prototype;
  children.forEach((child, i) => assert.equal(base.getChildAt.call(root, i), child));
  const count = writes;
  root.sortChildren();
  draw();
  assert.equal(writes, count);
});
