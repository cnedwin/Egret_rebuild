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
