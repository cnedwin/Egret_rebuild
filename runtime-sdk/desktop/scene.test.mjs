// SPDX-License-Identifier: Apache-2.0
// What a Wing game gets of the mouse, the keyboard and the window of a computer, through the script that the desktop
// host runs: genuine engine, session and scene, with a host that the test owns in place of the program.
import assert from 'node:assert/strict';
import test from 'node:test';
import {draws, encode, fixture} from '../project/wing-session.fixture.mjs';
import {createDesktopScene} from './scene.mjs';

const design = {width: 400, height: 300};
const SHIFT = 1, CONTROL = 2, META = 8;
const stageOf = packet => { const view = new DataView(packet); return [view.getUint32(8, true), view.getUint32(12, true)]; };

/** Opens a game in the script of the desktop. `bridge` is what the host has besides drawing. */
async function open(start, {bridge = {}, size = design} = {}) {
  const {host, open: openGame, elapse} = fixture('2d', start, size), pages = new Set();
  const calls = [];
  draws(host);
  const native = {
    projectFrameVersion: () => 8, projectMaskVersion: () => 1, projectClipVersion: () => 1, projectTintVersion: () => 1,
    upload(slot) { pages.add(slot); return true; }, release: slot => pages.delete(slot),
    ready(width, height) { calls.push(['ready', width, height]); },
    setCursor(name) { calls.push(['cursor', name]); }, ...bridge
  };
  const scene = createDesktopScene(native, services => {
    const {signal, keyboardAndMouse, setCursor, viewport, typing} = services;
    Object.assign(host, {signal, keyboardAndMouse, setCursor, ...(viewport && {viewport}), ...(typing && {typing})});
    host.sharedGameCapabilities.push('input.keyboard');
    return openGame();
  });
  const layout = await scene.start();
  let tick = 0;
  assert.equal(scene.publish(), true);
  return {scene, native, calls, layout,
    /** A frame of the host, and the size of the stage in it. */
    async frame(ms = 20) {
      elapse(ms);
      const stage = stageOf(scene.frame(tick, 1, tick - 1));
      tick++;
      await new Promise(resolve => setImmediate(resolve));
      return stage;
    },
    async [Symbol.asyncDispose]() { await scene.close(); }};
}

test('the mouse is told as a page tells it: over the stage, with each of its buttons, and once it has left', async () => {
  const heard = [];
  let game;
  await using view = await open(async ({play, hostPorts}) => {
    for (const type of ['pointerover', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerout'])
      hostPorts.canvas.addEventListener(type, ({clientX, clientY, button, buttons, pointerType, shiftKey}) =>
        heard.push([type.slice(7), clientX, clientY, button, buttons, ...(shiftKey ? ['shift'] : [])].concat(pointerType === 'mouse' ? [] : [pointerType])));
    await play({...design, setup(it) { game = it; }});
  });
  const {scene} = view;
  // The stage is 800 pixels wide in the window, twice as many as it has units.
  const mouse = (type, x, y, button = -1, buttons = 0, held = 0) => scene.pointer(type, x, y, 800, 600, button, buttons, held);
  const taken = () => heard.splice(0);
  assert.equal(mouse('move', 100, 60), true);
  assert.equal(mouse('move', 120, 60, -1, 0, SHIFT), true);
  assert.deepEqual(taken(), [['over', 50, 30, -1, 0], ['move', 50, 30, -1, 0], ['move', 60, 30, -1, 0, 'shift']]);
  assert.deepEqual([game.pointer.x, game.pointer.y, game.pointer.buttons], [60, 30, 0]);
  mouse('down', 120, 60, 2, 2);
  mouse('down', 120, 60, 0, 3);
  await view.frame();
  assert.equal(game.pointer.buttons, 3);
  mouse('move', 900, 60, -1, 3);
  mouse('up', 900, 60, 2, 1);
  mouse('leave', 900, 60);
  mouse('up', 200, 60, 0, 0);
  assert.deepEqual(taken(), [['down', 60, 30, 2, 2], ['move', 60, 30, 0, 3], ['move', 450, 30, -1, 3], ['move', 450, 30, 2, 1], ['up', 100, 30, 0, 0]]);
  assert.equal(mouse('leave', 810, 60), true);
  assert.equal(mouse('leave', 810, 60), false);
  assert.deepEqual(taken(), [['out', 405, 30, -1, 0]]);
  // Let go of beside the stage, it leaves with the release.
  mouse('move', 20, 20);
  mouse('down', 20, 20, 0, 1);
  mouse('up', 20, -20, 0, 0);
  assert.deepEqual(taken(), [['over', 10, 10, -1, 0], ['move', 10, 10, -1, 0], ['down', 10, 10, 0, 1], ['up', 10, -10, 0, 0], ['out', 10, -10, -1, 0]]);
  // A press beside the stage is none of the game, and neither is its release there.
  assert.equal(mouse('down', -5, 60, 0, 1), false);
  assert.equal(mouse('up', -5, 60, 0, 0), false);
  // A window that loses the focus takes the press back.
  mouse('down', 20, 20, 1, 4);
  mouse('cancel', 20, 20);
  assert.deepEqual(taken().map(([type]) => type), ['down', 'cancel']);
  // The host of a package from before tells of the first button alone.
  assert.equal(scene.touch('down', 1, 40, 40, 800, 600), true);
  assert.equal(scene.touch('up', 1, 40, 40, 800, 600), true);
  assert.deepEqual(taken(), [['down', 20, 20, 0, 1], ['up', 20, 20, 0, 0]]);
});

test('the wheel scrolls the area under the mouse, by the pixels that a page would scroll', async () => {
  const turned = [];
  let list, game, over = 0, input;
  await using view = await open(async ({play, egret, hostPorts}) => {
    hostPorts.canvas.addEventListener('wheel', ({deltaX, deltaY, deltaMode, ctrlKey}) => turned.push([deltaX, deltaY, deltaMode, ctrlKey]));
    await play({...design, setup(it) {
      game = it;
      const ui = egret.createSkinUi(game), root = ui.screen();
      list = ui.scroll({in: root, x: 100, y: 50, width: 200, height: 100});
      ui.box({in: list.content, x: 0, y: 0, width: 200, height: 600});
      input = game.browser.hover;
      const mark = game.rect(0, 200, 50, 50, 0xffffff);
      game.onTap(mark, () => {});
      mark.on(input.events.enter, () => over++);
      mark.on(input.events.leave, () => over--);
    }});
  });
  const {scene} = view;
  await view.frame();
  assert.ok(input);
  // 30 pixels of the window are 15 units of a stage that is shown at twice its size.
  assert.equal(scene.wheel(400, 200, 800, 600, 0, 30, 0), true);
  await view.frame();
  assert.deepEqual([list.scrollX, list.scrollY], [0, 15]);
  scene.wheel(400, 200, 800, 600, 0, -400, 0);
  await view.frame();
  assert.equal(list.scrollY, 0);
  // Beside the list it turns nothing but the wheel of the game.
  scene.wheel(20, 20, 800, 600, 0, 30, 0);
  assert.equal(game.pointer.wheel, 1);
  assert.equal(scene.wheel(-20, 20, 800, 600, 0, 30, 0), false);
  scene.wheel(20, 20, 800, 600, 4, 0, CONTROL);
  assert.deepEqual(turned, [[0, 15, 0, false], [0, -200, 0, false], [0, 15, 0, false], [2, 0, 0, true]]);
  // What the mouse is over hears of it, until a button is down or the mouse has left.
  scene.pointer('move', 40, 440, 800, 600, -1, 0, 0);
  assert.equal(over, 1);
  scene.pointer('down', 40, 440, 800, 600, 0, 1, 0);
  assert.equal(over, 0);
  scene.pointer('up', 40, 440, 800, 600, 0, 0, 0);
  assert.equal(over, 1);
  scene.pointer('leave', 40, 440, 800, 600, -1, 0, 0);
  assert.equal(over, 0);
});

test('the mouse has the shape that the game gives its canvas or its page', async () => {
  let ports;
  await using view = await open(async ({play, hostPorts}) => {
    ports = hostPorts;
    ports.canvas.style = {};
    ports.document = {body: {style: {cursor: 'grab'}}};
    await play({...design, setup() {}});
  });
  const shapes = () => view.calls.splice(0).filter(([name]) => name === 'cursor').map(([, shape]) => shape);
  await view.frame();
  assert.deepEqual(shapes(), []);
  view.scene.pointer('move', 10, 10, 400, 300, -1, 0, 0);
  await view.frame();
  await view.frame();
  assert.deepEqual(shapes(), ['grab']);
  ports.canvas.style.cursor = 'url(hand.png) 4 4, pointer';
  await view.frame();
  ports.canvas.style.cursor = '';
  ports.document.body.style.cursor = '';
  await view.frame();
  assert.deepEqual(shapes(), ['pointer', 'auto']);
});
