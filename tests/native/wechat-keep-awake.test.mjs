// SPDX-License-Identifier: Apache-2.0
// Keeping the screen on in a WeChat mini game: the adapter run in a context that holds only what a mini game's global
// holds (wx, the console, timers and frames), with a wx that keeps the setKeepScreenOn calls it is given, and the
// wake lock of the built browser kit given the page the adapter makes. A real phone's WeChat is not run here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createBrowserWakeLock } from '@egret/engine/web/kit';
import { gameScript } from '../../tools/wechat/export-wechat.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ADAPTER = fs.readFileSync(path.join(ROOT, 'tools', 'wechat', 'adapter.js'), 'utf8');
const settled = () => new Promise(resolve => setTimeout(resolve, 5));

/**
 * GameGlobal as WeChat makes it, with what the adapter asks of wx when it is installed. `keepScreenOn` is how
 * setKeepScreenOn answers: `'ok'`, `'fail'`, or `null` for a WeChat without it.
 */
function miniGame({ keepScreenOn = 'ok' } = {}) {
  const handlers = {},
    kept = [];
  const on = name => fn => (handlers[name] ??= []).push(fn);
  const wx = {
    getSystemInfoSync: () => ({
      windowWidth: 390,
      windowHeight: 844,
      screenWidth: 390,
      screenHeight: 844,
      pixelRatio: 2,
      language: 'zh_CN',
      platform: 'ios',
      SDKVersion: '3.6.0'
    }),
    getLaunchOptionsSync: () => ({ query: {} }),
    // The screen canvas the adapter takes when it is installed; nothing is drawn here.
    createCanvas: () => ({ width: 300, height: 150, getContext: () => null }),
    onTouchStart: on('touchstart'),
    onTouchMove: on('touchmove'),
    onTouchEnd: on('touchend'),
    onTouchCancel: on('touchcancel'),
    onShow: on('show'),
    onHide: on('hide'),
    onWindowResize: on('resize')
  };
  if (keepScreenOn !== null)
    wx.setKeepScreenOn = options => {
      kept.push(options.keepScreenOn);
      setTimeout(() => {
        if (keepScreenOn === 'ok') options.success?.({ errMsg: 'setKeepScreenOn:ok' });
        else options.fail?.({ errMsg: 'setKeepScreenOn:fail' });
        options.complete?.({});
      }, 0);
    };
  const G = vm.createContext({
    wx,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {}
  });
  vm.runInContext('var GameGlobal = this;', G);
  // The game hands out the page it was given, as the engine inside it would read it.
  vm.runInContext(
    gameScript({
      adapter: ADAPTER,
      page: { body: [] },
      bundle: 'GameGlobal.page = { document, navigator, DOMException };'
    }),
    G
  );
  return {
    G,
    kept,
    page: G.page,
    emit: name => (handlers[name] ?? []).forEach(fn => fn({}))
  };
}

// Break caught: a lock that keeps nothing on, a screen kept on after the last lock went, or a release told twice.
test('WK01 navigator.wakeLock keeps the screen on through wx while any lock is held', async () => {
  const world = miniGame();
  const { wakeLock } = world.page.navigator;
  assert.equal(typeof wakeLock?.request, 'function');
  const first = await wakeLock.request('screen');
  assert.deepEqual(world.kept, [true]);
  assert.equal(first.type, 'screen');
  assert.equal(first.released, false);
  const second = await wakeLock.request();
  assert.deepEqual(world.kept, [true, true]);
  const told = [];
  first.addEventListener('release', event => told.push(['listener', event.type]));
  first.onrelease = event => told.push(['onrelease', event.type]);
  await first.release();
  assert.equal(first.released, true);
  assert.deepEqual(world.kept, [true, true], 'another lock still keeps the screen on');
  await first.release();
  assert.deepEqual(told, [
    ['listener', 'release'],
    ['onrelease', 'release']
  ]);
  await second.release();
  assert.deepEqual(world.kept, [true, true, false]);
  await assert.rejects(wakeLock.request('system'), error => error.name === 'TypeError');
});

// Break caught: a lock given to a game in the background, a screen left on behind another app, or a game that comes
// back with its screen dimming.
test('WK02 a hidden game holds no lock; shown again, the browser kit asks once more', async () => {
  const world = miniGame();
  const { wakeLock } = world.page.navigator;
  const held = await wakeLock.request('screen');
  world.emit('hide');
  assert.equal(held.released, true);
  assert.deepEqual(world.kept, [true, false]);
  await assert.rejects(wakeLock.request('screen'), error => error.name === 'NotAllowedError');
  assert.deepEqual(world.kept, [true, false], 'nothing is asked of wx for a hidden game');
  world.emit('show');
  const lock = createBrowserWakeLock({ document: world.page.document, navigator: world.page.navigator });
  assert.equal(await lock.keepAwake(true), 'held');
  assert.deepEqual(world.kept, [true, false, true]);
  world.emit('hide');
  assert.equal(lock.status, 'hidden');
  assert.deepEqual(world.kept, [true, false, true, false]);
  world.emit('show');
  await settled();
  assert.equal(lock.status, 'held');
  assert.deepEqual(world.kept, [true, false, true, false, true]);
  assert.equal(await lock.keepAwake(false), 'off');
  await settled();
  assert.deepEqual(world.kept, [true, false, true, false, true, false]);
  lock.dispose();
});

// Break caught: a WeChat without the call given a lock that does nothing, or a failure of wx that throws.
test('WK03 without setKeepScreenOn there is no wake lock; a failure of wx is a refusal', async () => {
  const without = miniGame({ keepScreenOn: null });
  assert.equal('wakeLock' in without.page.navigator, false);
  const none = createBrowserWakeLock({ document: without.page.document, navigator: without.page.navigator });
  assert.equal(await none.keepAwake(true), 'unavailable');
  const failing = miniGame({ keepScreenOn: 'fail' });
  await assert.rejects(
    failing.page.navigator.wakeLock.request('screen'),
    error => error.name === 'NotAllowedError' && /setKeepScreenOn:fail/.test(error.message)
  );
  const lock = createBrowserWakeLock({ document: failing.page.document, navigator: failing.page.navigator });
  assert.equal(await lock.keepAwake(true), 'denied');
  assert.deepEqual(failing.kept, [true, true]);
});
