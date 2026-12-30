// SPDX-License-Identifier: Apache-2.0
// One native window and its two surfaces, without a GPU or a window manager.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../host/src/webgpu/page.js', import.meta.url), 'utf8');

function open() {
  const device = {}, made = [], released = [], fields = [], failures = [];
  const native = {platform: 'Win32', search: '', processors: 4, pointerLock: () => true,
    overlayContextFor(canvas, device) { made.push([canvas, device]); return {expire() {}}; },
    releaseOverlayContext(canvas) { released.push(canvas); }};
  const desktop = {languages: () => 'zh-CN', setCursor() {}, fail: reason => failures.push(reason),
    textInput: id => fields.push(id)};
  const context = vm.createContext({EgretWebGPUHost: native, EgretDesktop: desktop, performance, DOMException,
    AbortController, AbortSignal, queueMicrotask, setTimeout, clearTimeout, console});
  vm.runInContext(source, context, {filename: 'page.js'});
  const page = vm.runInContext('globalThis', context);
  const {document, EgretPage: host, EgretDesktopScene: scene} = page;
  const main = document.querySelector('canvas');
  host.resize(800, 480, 2);
  assert.throws(() => document.openEgretOverlay(), {name: 'InvalidStateError'});
  native.canvasDevice = node => node === main ? device : undefined;
  const layer = document.openEgretOverlay(), ui = layer.canvas;
  const mouse = (kind, x, y = 240) => scene.pointer(kind, 2 * x, 2 * y, 1600, 960,
    kind === 'move' ? -1 : 0, kind === 'up' ? 0 : 1, 0);
  const drag = (x, end = x) => { mouse('down', x); mouse('move', end); mouse('up', end); };
  return {page, main, ui, layer, host, scene, document, mouse, drag, device, made, released, fields, failures};
}

test('overlay owns one new full window canvas at a time and borrows the configured device lazily', () => {
  const {document, main, ui, layer, device, host, made, released} = open();
  assert.notEqual(main, ui);
  assert.equal(document.querySelector('canvas'), main);
  assert.equal(document.body.contains(ui), true);
  assert.equal('egretOverlayDevice' in main, false);
  assert.equal('egretOverlayDevice' in document.createElement('canvas'), false);
  assert.equal(layer.device, device);
  assert.equal(ui.egretOverlayDevice, device);
  assert.equal(layer.hitTest(400, 240), false);
  assert.throws(() => document.openEgretOverlay(), {name: 'InvalidStateError'});
  assert.equal(ui.getContext('2d'), null);
  assert.equal(made.length, 0);
  assert.equal(ui.getContext('webgpu'), ui.getContext('webgpu'));
  assert.deepEqual(made, [[ui, device]]);
  host.resize(600, 900, 1.5);
  assert.deepEqual([ui.clientWidth, ui.clientHeight, ui.getBoundingClientRect().height], [600, 900, 900]);
  layer.dispose();
  layer.dispose();
  assert.deepEqual(released, [ui]);
  assert.equal(ui.isConnected, false);
  assert.equal(ui.egretOverlayDevice, undefined);
  const next = document.openEgretOverlay();
  assert.notEqual(ui, next.canvas);
  assert.equal(ui.getContext('webgpu'), null);
  layer.dispose();
  assert.equal(next.canvas.isConnected, true);
  next.dispose();
});

test('the browser pointer adapter can pick a button without turning a scene tap into an overlay tap or the reverse', async t => {
  const {page, ui, main, layer, drag, mouse, failures} = open();
  const {createEngineForProfile, SHARED_FRAME_PROFILE_2D, Sprite} = await import('@egret/engine');
  const {createBrowserPointerInput} = await import('@egret/engine/web/pointer');
  for (const key of ['window', 'document', 'Window', 'Document', 'Node', 'Element', 'HTMLElement', 'HTMLCanvasElement',
    'EventTarget', 'Event', 'MouseEvent', 'PointerEvent', 'CSSStyleDeclaration', 'DOMRectReadOnly']) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : Reflect.deleteProperty(globalThis, key));
    Object.defineProperty(globalThis, key, {value: page[key], configurable: true});
  }
  const host = {surface: ui, sharedFrameProfile: SHARED_FRAME_PROFILE_2D, renderSharedFrame() {}, start() {}, stop() {}, async close() {},
    setTimeout(callback, ms) { const timer = setTimeout(callback, ms); return () => clearTimeout(timer); }};
  const engine = await createEngineForProfile({host}, SHARED_FRAME_PROFILE_2D);
  try {
    const scope = engine.createScope();
    const button = engine.stage.addChild(scope.use(new Sprite()));
    button.touchEnabled = true;
    button.hitArea = {x: 270, y: 204, width: 260, height: 72};
    layer.hitTest = (x, y) => engine.stage.hitTest(x, y) !== undefined;
    const input = createBrowserPointerInput({engine, scope, width: 800, height: 480});
    const taps = [];
    button.on(input.events.tap, ({payload}) => taps.push(['button', payload.globalX]));
    main.addEventListener('click', event => taps.push(['world', event.clientX]));
    mouse('down', 400);
    assert.equal(ui.hasPointerCapture(1), true);
    mouse('up', 400);
    drag(40);
    drag(400, 40);
    drag(40, 400);
    assert.deepEqual(taps, [['button', 400], ['world', 40]]);
    assert.equal(input.contacts.length, 0);
    assert.deepEqual(failures, []);
  } finally {
    await engine.dispose();
    layer.dispose();
  }
});

test('each finger keeps its own canvas, and a disposed overlay cannot pass an unfinished tap to the world', () => {
  const {main, ui, layer, scene, mouse, drag} = open();
  layer.hitTest = x => x > 300;
  const events = [];
  for (const [name, node] of [['world', main], ['ui', ui]]) {
    for (const type of ['click', 'pointercancel', 'wheel']) node.addEventListener(type, () => events.push([name, type]));
    node.addEventListener('pointerdown', e => node.setPointerCapture(e.pointerId));
  }
  const touch = (kind, id, x) => scene.touch(kind, id, x, 240, 800, 480);
  touch('down', 1, 400);
  touch('down', 2, 100);
  touch('up', 2, 100);
  touch('up', 1, 400);
  touch('down', 1, 400);
  touch('up', 1, 100);
  scene.wheel(400, 240, 800, 480, 0, 1, 0);
  scene.wheel(100, 240, 800, 480, 0, 1, 0);
  mouse('down', 400);
  layer.dispose();
  assert.equal(ui.hasPointerCapture(1), false);
  mouse('up', 400);
  drag(400);
  assert.deepEqual(events, [['world', 'click'], ['ui', 'click'], ['ui', 'wheel'], ['world', 'wheel'],
    ['ui', 'pointercancel'], ['world', 'click']]);
});

test('the overlay editor receives IME and shortcuts privately, and relinquishes input on blur or disposal', async () => {
  const {page, main, ui, layer, scene, host, document, fields, mouse} = open();
  const game = [], typing = [];
  for (const type of ['keydown', 'keyup', 'compositionstart', 'compositionend', 'beforeinput', 'input']) {
    page.addEventListener(type, () => game.push(type), true);
    ui.addEventListener(type, e => typing.push(e.data ?? e.code));
  }
  const caret = {x: 400, y: 240, width: 1, height: 20};
  layer.hitTest = x => x > 300;
  mouse('down', 400);
  mouse('up', 400);
  ui.setTextInput(caret);
  const id = fields.at(-1);
  main.setTextInput(null);
  scene.compose(id, 'held', 'ni', 2, 2);
  scene.keyEvent('down', {code: 'KeyF'});
  scene.compose(id, 'typed', '你', 0, 0);
  ui.setTextInput(null);
  scene.keyEvent('up', {code: 'KeyF'});
  assert.deepEqual(game, []);
  assert.deepEqual(typing, ['', 'KeyF', '你', '你', '你', 'KeyF']);
  ui.setTextInput(caret);
  host.focused(false);
  assert.equal(fields.at(-1), 0);
  host.focused(true);
  ui.setTextInput(caret);
  layer.dispose();
  assert.equal(fields.at(-1), 0);
  assert.equal(document.activeElement, main);
  assert.throws(() => ui.setTextInput(caret), {name: 'NotSupportedError'});
  scene.keyEvent('down', {code: 'KeyF'});
  assert.deepEqual(game, ['keydown']);
});

test('an editing overlay gets printable keys as input once, but not shortcuts, preedit keys or a prevented key', () => {
  const {ui, scene, fields, page, layer} = open();
  const text = [], world = [];
  page.addEventListener('keydown', e => world.push(e.code));
  ui.addEventListener('input', e => text.push(e.data));
  ui.addEventListener('keydown', e => { if (e.code === 'KeyX') e.preventDefault(); });
  ui.addEventListener('beforeinput', e => { if (e.data === 'b') e.preventDefault(); });
  ui.focus();
  ui.setTextInput({x: 10, y: 30, width: 1, height: 18});
  const id = fields.at(-1);
  const press = (code, key, other) => {
    scene.keyEvent('down', {code, key, ...other});
    scene.keyEvent('up', {code, key, ...other});
  };
  press('KeyF', 'F', {shiftKey: true});
  press('Space', ' ');
  press('KeyA', 'a', {repeat: true});
  press('KeyX', 'x');
  press('KeyB', 'b');
  press('KeyL', 'l', {ctrlKey: true});
  press('Enter', 'Enter');
  press('Comma', 'Process');
  scene.compose(id, 'typed', '，', 0, 0);
  scene.compose(id, 'held', 'ni', 2, 2);
  press('KeyI', 'i');
  scene.compose(id, 'typed', '你', 0, 0);
  assert.deepEqual(text, ['F', ' ', 'a', '，', '你']);
  assert.deepEqual(world, []);
  layer.dispose();
});

test('lock leaves relative movement with the world, and disposing at pointerup does not leak the click', async () => {
  const {ui, main, scene, layer, drag, page, document} = open();
  const seen = [];
  layer.hitTest = () => true;
  main.addEventListener('click', () => seen.push('world'));
  ui.addEventListener('pointerup', () => { seen.push('button'); layer.dispose(); });
  page.addEventListener('mousemove', e => { if (e.movementX) seen.push([e.target === main, e.movementX]); });
  await main.requestPointerLock();
  scene.motion(8, -3, 0);
  scene.pointer('down', 2, 2, 4, 4, 0, 1, 0);
  scene.pointer('up', 2, 2, 4, 4, 0, 0, 0);
  document.exitPointerLock();
  drag(400);
  drag(400);
  assert.deepEqual(seen, [[true, 8], 'world', 'button', 'world']);
});

test('opening a field while moving cannot strand a held game key or type its repeats', () => {
  const {ui, main, page, scene, layer} = open();
  const game = [], text = [];
  page.addEventListener('keydown', e => game.push([e.type, e.code]));
  page.addEventListener('keyup', e => game.push([e.type, e.code]));
  ui.addEventListener('input', e => text.push(e.data));
  main.focus();
  const move = {code: 'KeyW', key: 'w'};
  scene.keyEvent('down', move);
  ui.focus();
  ui.setTextInput({x: 10, y: 30, width: 1, height: 18});
  scene.keyEvent('down', {...move, repeat: true});
  scene.keyEvent('up', move);
  assert.deepEqual(game, [['keydown', 'KeyW'], ['keyup', 'KeyW']]);
  assert.deepEqual(text, []);
  scene.keyEvent('down', move);
  scene.keyEvent('up', move);
  assert.deepEqual(text, ['w']);
  layer.dispose();
});
