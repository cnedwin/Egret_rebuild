// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorPreview3D } from '../public/runtime/editor-preview-3d.mjs';

function harness() {
  const view = { paused: false };
  const app = { view, renderer: { info: { frame: 0 } }, qualityStats: { frameMs: 116 } };
  const runtime = { rawGame: { app, keys: {} }, fps: 9 };
  const timers = new Map();
  const raf = new Set();
  const page = {
    document: { hasFocus: () => false },
    clearTimeout: id => timers.delete(id),
    setTimeout(fn, ms) {
      timers.set(fn, ms);
      return fn;
    },
    cancelAnimationFrame: fn => raf.delete(fn),
    requestAnimationFrame(fn) {
      raf.add(fn);
      return fn;
    }
  };
  function draw() {
    app.renderer.info.frame++;
    for (const fn of [...raf]) {
      raf.delete(fn);
      fn();
    }
  }
  return { preview: createEditorPreview3D(runtime, page), runtime, page, view, app, timers, raf, draw };
}

test('a slow editor burst can become a file write even when only the HUD still reports frames', () => {
  const { preview, view, runtime, timers, app } = harness();
  preview.edit();
  assert.ok(view.paused);
  assert.deepEqual([...timers.values()], [350]);
  app.qualityStats = undefined;
  runtime.fps = 60;
  preview.write(true);
  assert.deepEqual([...timers.values()], [20000]);
  preview.interact();
  assert.equal(view.paused, false);
  assert.equal(timers.size, 0);
  preview.edit();
  assert.equal(view.paused, false);
  runtime.fps = 10;
  preview.write(true);
  timers.keys().next().value();
  assert.equal(view.paused, false);
  preview.write(true);
  preview.write(false);
  assert.equal(view.paused, false);
});

test('a game with focus, pointer lock, controller, deferred drawing or its own pause keeps control', () => {
  const { preview, view, page, runtime, app } = harness();
  page.document.hasFocus = () => true;
  preview.write(true);
  assert.equal(view.paused, false);
  page.document.hasFocus = () => false;
  page.document.pointerLockElement = {};
  preview.edit();
  assert.equal(view.paused, false);
  delete page.document.pointerLockElement;
  runtime.rawGame.keys.gamepad = () => ({});
  preview.edit();
  assert.equal(view.paused, false);
  view.deferRender = true;
  preview.cover(true);
  assert.equal(view.paused, false);
  preview.cover(false);
  view.deferRender = false;
  view.paused = true;
  preview.cover(true);
  preview.cover(false);
  assert.ok(view.paused);
  view.paused = false;
  preview.cover(true);
  app.view = { paused: true };
  preview.close();
  assert.ok(app.view.paused);
});

test('only a slow idle game yields to deliberate pointer travel over an editor control', () => {
  const { preview, view, runtime, page, timers } = harness();
  page.document.hasFocus = () => true;
  runtime.currentRunInputs = [{ held: ['l'] }];
  preview.approach();
  assert.equal(view.paused, false);
  runtime.currentRunInputs = [{ pDown: true }];
  preview.approach();
  assert.equal(view.paused, false);
  runtime.currentRunInputs = [{ held: [] }];
  const key = (type, code) => preview.key({ type, code, isTrusted: true });
  key('keydown', 'KeyQ');
  key('keydown', 'KeyR');
  key('keyup', 'KeyQ');
  preview.approach();
  assert.equal(view.paused, false);
  key('keyup', 'KeyR');
  preview.approach();
  assert.ok(view.paused);
  key('keydown', 'KeyQ');
  assert.equal(view.paused, false);
  preview.blur();
  preview.approach();
  assert.ok(view.paused);
  assert.equal(timers.size, 1);
  preview.interact();
  assert.equal(view.paused, false);
  assert.equal(timers.size, 0);
  runtime.rawGame.app.qualityStats = { frameMs: 16 };
  runtime.fps = 60;
  preview.approach();
  assert.equal(view.paused, false);
});

test('concurrent reads and replay take priority and the restored world draws before sleeping', () => {
  const { preview, view, runtime, draw, raf } = harness();
  const first = preview.begin();
  preview.cover(true);
  const last = preview.begin();
  first();
  draw();
  draw();
  assert.equal(view.paused, false);
  last();
  draw();
  draw();
  assert.ok(preview.retained);
  runtime.previewPaused = true;
  preview.cover(false);
  runtime.replaying = true;
  preview.refresh();
  assert.equal(view.paused, false);
  runtime.replaying = false;
  preview.refresh();
  assert.equal(view.paused, false);
  draw();
  draw();
  assert.ok(preview.retained);
  runtime.previewPaused = false;
  preview.refresh();
  assert.equal(view.paused, false);
  assert.equal(raf.size, 0);
});
