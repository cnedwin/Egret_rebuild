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

/** Opens a game in the script of the desktop. `bridge` is what the host has besides drawing. A package says whether its game `fills` the window. */
async function open(start, {bridge = {}, size = design, fills = false} = {}) {
  const {host, open: openGame, elapse} = fixture('2d', start, size), pages = new Set();
  const calls = [], drawn = [], {drawText} = host.raster;
  host.raster.drawText = (width, height, runs) => {
    drawn.push(...runs.map(({text}) => text));
    return drawText(width, height);
  };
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
  }, {dynamicViewport: fills});
  const layout = await scene.start();
  let tick = 0;
  assert.equal(scene.publish(), true);
  return {scene, native, calls, drawn, layout,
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

/** A window of a size in points, with `ratio` pixels to each. `show` gives it another one. */
function windowOf(width, height, ratio = 2) {
  const kept = {asked: [], revision: 0};
  const show = (width, height, ratio = 2) => Object.assign(kept, {width, height, ratio, revision: kept.revision + 1});
  show(width, height, ratio);
  return {kept, show, bridge: {
    projectViewportVersion: () => 1,
    projectViewport: () => JSON.stringify({revision: kept.revision, width: kept.width, height: kept.height, pixelWidth: kept.width * kept.ratio,
      pixelHeight: kept.height * kept.ratio, pixelRatio: kept.ratio, insets: {left: 0, top: 0, right: 0, bottom: 0}}),
    fillView(...asked) { kept.asked.push(asked); }
  }};
}

test('a game that fills the window has the size that the window has, and the mouse is where it is seen', async () => {
  const {kept, show, bridge} = windowOf(400, 300), told = [];
  let game, list, resized = 0;
  await using view = await open(async ({play, egret, hostPorts}) => {
    hostPorts.events = {emit: type => { if (type === 'resize') resized++; }};
    await play({...design, fit: 'expand', background: 0x102030, setup(it) {
      game = it;
      game.browser.onScreenChange(({width, height}) => told.push([width, height]));
      const ui = egret.createSkinUi(game), root = ui.screen();
      list = ui.scroll({in: root, x: 0, y: 0, width: 200, height: 100});
      ui.box({in: list.content, x: 0, y: 0, width: 200, height: 600});
    }});
  }, {bridge, fills: true});
  const {scene, calls} = view;
  assert.deepEqual(kept.asked, [[false, 0x102030, 0]]);
  assert.deepEqual([view.layout, await view.frame()], [design, [400, 300]]);
  // Twice as wide, a window shows more at both sides.
  show(800, 300);
  assert.deepEqual([await view.frame(), await view.frame()], [[800, 300], [800, 300]]);
  assert.deepEqual([told, resized, calls.splice(0)], [[[800, 300]], 1, [['ready', 800, 300]]]);
  // Half as large, it shows everything at half the size: a point of the screen is two units, and the wheel goes by points.
  show(200, 150, 1.5);
  scene.pointer('move', 150, 75, 300, 225, -1, 0, 0);
  assert.deepEqual([game.pointer.x, game.pointer.y], [200, 100]);
  assert.deepEqual(calls.splice(0), [['ready', 400, 300]]);
  assert.equal(game.browser.unitsPerCssPixel, 2);
  assert.equal(scene.wheel(75, 30, 300, 225, 0, 30, 0), true);
  await view.frame();
  assert.equal(list.scrollY, 40);
  // A finger, or the first button for the host of a package from before, comes to the new stage as well.
  show(200, 300, 2);
  assert.equal(scene.touch('down', 1, 200, 300, 400, 600), true);
  scene.touch('up', 1, 200, 300, 400, 600);
  assert.deepEqual([await view.frame(), game.pointer.x, game.pointer.y], [[400, 600], 200, 150]);
  // It is hidden and shown again, and has another size by then.
  scene.pause();
  show(400, 300);
  scene.resume();
  assert.deepEqual(await view.frame(), [400, 300]);
  assert.equal(view.scene.touch('down', 1, -5, 20, 800, 600), false);
});

test('an error of a game that hears of its input or of its size is told, and stops nothing else', async () => {
  const {show, bridge} = windowOf(400, 300), told = [], heard = [], {error} = console;
  await using view = await open(async ({play, hostPorts}) => {
    for (const type of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'resize', 'blur']) {
      hostPorts.canvas.addEventListener(type, () => { throw Error(type); });
      hostPorts.canvas.addEventListener(type, () => heard.push(type));
    }
    await play({...design, fit: 'expand', setup({browser}) { browser.onScreenChange(({width}) => { throw Error('width ' + width); }); }});
  }, {bridge, fills: true});
  const {scene} = view, mouse = (type, button, buttons) => scene.pointer(type, 10, 10, 400, 300, button, buttons, 0);
  console.error = cause => told.push(cause.message);
  try {
    mouse('move', -1, 0);
    mouse('down', 0, 1);
    mouse('up', 0, 0);
    scene.wheel(10, 10, 400, 300, 0, 30, 0);
    scene.keyEvent('down', {code: 'KeyA', key: 'a'});
    show(800, 300);
    assert.deepEqual(await view.frame(), [800, 300]);
    scene.pause();
    scene.resume();
    assert.deepEqual(await view.frame(), [800, 300]);
  } finally { console.error = error; }
  assert.deepEqual(heard, ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'resize', 'blur']);
  assert.deepEqual(told, [...heard.slice(0, 5), 'width 800', ...heard.slice(5)]);
});

test('a game made for one orientation says its shape and the colour beside it', async () => {
  const size = {width: 300, height: 400}, wide = {width: 640, height: 360};
  for (const [options, shape] of [
    [{orientation: 'portrait'}, .75], [{orientation: 'any'}, 0], [{}, 0],
    [{orientation: 'landscape', portrait: size}, 16 / 9], [{orientation: 'portrait', portrait: size}, .75]
  ]) {
    const {kept, bridge} = windowOf(300, 400), design = options.portrait ? wide : size;
    await using view = await open(({play}) => play({...design, fit: 'fixedWidth', background: 0xabcdef, ...options, setup() {}}),
      {bridge, size: design, fills: true});
    await view.frame();
    assert.deepEqual(kept.asked.at(-1), [false, 0xabcdef, shape], JSON.stringify(options));
  }
});

test('a host that measures no window shows the design, and so does a package that asks for nothing else', async () => {
  const start = ({play}) => play({...design, fit: 'expand', setup() {}});
  const {kept, show, bridge} = windowOf(800, 300);
  for (const options of [{fills: true}, {bridge}, {bridge: {...bridge, projectViewportVersion: () => 0}, fills: true}]) {
    await using view = await open(start, options);
    assert.deepEqual([view.layout, await view.frame()], [design, [400, 300]]);
    show(300, 300);
    assert.deepEqual([await view.frame(), view.calls], [[400, 300], []]);
  }
  assert.deepEqual(kept.asked, []);
});

/** A computer to type at: its input method, its clipboard, and the modifier of its shortcuts. */
function typist(command = 'metaKey') {
  const kept = {text: undefined, field: undefined};
  return {kept, bridge: {
    textInputVersion: () => 1, commandKey: () => command,
    clipboardRead: () => kept.text, clipboardWrite(text) { kept.text = text; return true; },
    textInput(id, x, y, width, height) { kept.field = id === 0 ? undefined : {id, x, y, width, height}; }
  }};
}
const KEYS = {Meta: 'metaKey', Control: 'ctrlKey', Shift: 'shiftKey', Alt: 'altKey'};
/** Presses keys and lets them go: `Meta+a`, or the text on one key, or its name. */
const presses = scene => (...keys) => keys.map(key => {
  const parts = key.split('+'), last = parts.pop();
  const sample = {code: /^[a-z]$/i.test(last) ? 'Key' + last.toUpperCase() : last, key: last, shiftKey: false, ctrlKey: false,
    altKey: false, metaKey: false, repeat: false, ...Object.fromEntries(parts.map(part => [KEYS[part], true]))};
  const taken = scene.keyEvent('down', sample);
  scene.keyEvent('up', sample);
  return taken;
}).every(Boolean);

test('an input method types in the field on the stage, and is told where the caret is', async () => {
  const {kept, bridge} = typist(), told = [];
  let input;
  await using view = await open(async ({play, egret}) => {
    await play({...design, setup() { input = egret.createBrowserTextInput(); }});
  }, {bridge});
  const {scene} = view, press = presses(scene);
  const changes = () => told.splice(0).map(({value, composing}) => composing ? value + '...' : value);
  const request = {x: 40, y: 50, width: 200, height: 30, fontSize: 20, maxLength: 6, value: 'ab',
    onChange: change => told.push(change), onCommit: value => told.push({value: 'commit ' + value}), onCancel: () => told.push({value: 'cancel'})};
  await view.frame();
  assert.equal(kept.field, undefined);
  input.open(request);
  await view.frame();
  // Two letters of ten units, in the middle of a field that is ten units higher than they are.
  const {id} = kept.field;
  assert.deepEqual(kept.field, {id, x: 60, y: 55, width: 1, height: 20});
  assert.equal(scene.compose(id, 'held', 'ni', 2, 2), true);
  assert.deepEqual(input.getSnapshot(), {state: 'open', value: 'abni', composing: true});
  // Its keys are its own meanwhile, and the place where it began is the one that its window stays at.
  assert.equal(press('q', 'Backspace', 'Enter', 'Escape', 'Meta+a'), true);
  scene.compose(id, 'held', 'nihaoma', 2, 7);
  await view.frame();
  assert.deepEqual(kept.field, {id, x: 60, y: 55, width: 1, height: 20});
  assert.equal(scene.compose(id, 'typed', '你好吗啊呀', 0, 0), true);
  assert.deepEqual(input.getSnapshot(), {state: 'open', value: 'ab你好吗啊', composing: false});
  assert.deepEqual(changes(), ['abni...', 'abnihaoma...', 'ab你好吗啊']);
  press('Backspace', 'ArrowLeft', 'ArrowLeft');
  assert.deepEqual(changes(), ['ab你好吗']);
  // Words that are given up leave the others as they were, and the caret among them.
  scene.compose(id, 'held', 'x', 1, 1);
  scene.compose(id, 'held', '', 0, 0);
  press('c');
  assert.deepEqual(changes(), ['ab你x好吗...', 'ab你好吗', 'ab你c好吗']);
  // Punctuation is typed without being held. A press in the field leaves what is held, and the method begins anew.
  press('Meta+a');
  scene.compose(id, 'typed', '，', 0, 0);
  scene.compose(id, 'held', 'hao', 3, 3);
  scene.touch('down', 1, 44, 60, 400, 300);
  scene.touch('up', 1, 44, 60, 400, 300);
  assert.deepEqual(changes(), ['，', '，hao...', '，hao']);
  assert.equal(scene.compose(id, 'typed', '好', 0, 0), false);
  await view.frame();
  assert.notEqual(kept.field.id, id);
  assert.equal(kept.field.x, 40);
  assert.equal(scene.compose(kept.field.id, 'held', 'wo', 2, 2), true);
  // A field that ends has what is held as well, as much of it as there is room for.
  scene.compose(kept.field.id, 'held', 'women', 5, 5);
  scene.touch('down', 1, 300, 200, 400, 300);
  scene.touch('up', 1, 300, 200, 400, 300);
  assert.deepEqual(changes(), ['wo，hao...', 'women，hao...', 'commit wo，hao']);
  await view.frame();
  assert.equal(kept.field, undefined);
  assert.equal(scene.compose(1, 'held', 'a', 1, 1), false);
  // A game that takes characters away as they come ends the composition, as in a page.
  input.open({...request, value: '', maxLength: undefined, onChange({value, composing}) {
    told.push({value, composing});
    if (/\d/.test(value)) input.setValue(value.replace(/\d/g, ''));
  }});
  await view.frame();
  const later = kept.field.id;
  scene.compose(later, 'held', '1a', 2, 2);
  assert.deepEqual(input.getSnapshot(), {state: 'open', value: 'a', composing: false});
  assert.equal(scene.compose(later, 'typed', '1', 0, 0), false);
  input.cancel();
  assert.deepEqual(changes(), ['1a...', 'cancel']);
});

test('a field copies, cuts and pastes text, and a password is given to no one', async () => {
  const {kept, bridge} = typist(), told = [];
  let input;
  await using view = await open(async ({play, egret}) => {
    await play({...design, setup() { input = egret.createBrowserTextInput(); }});
  }, {bridge});
  const press = presses(view.scene), request = {x: 40, y: 50, width: 200, height: 30, fontSize: 20};
  const value = () => input.getSnapshot().value;
  input.open({...request, value: 'one two', onChange: ({value}) => told.push(value)});
  // Nothing is selected, so nothing is copied.
  kept.text = 'before';
  press('Meta+c', 'Meta+x', 'Control+v', 'Control+c');
  assert.deepEqual([kept.text, value()], ['before', 'one two']);
  press('Shift+ArrowLeft', 'Shift+ArrowLeft', 'Shift+ArrowLeft', 'Meta+c');
  assert.deepEqual([kept.text, value()], ['two', 'one two']);
  press('Meta+x', 'Home', 'Meta+v', 'Meta+v');
  assert.deepEqual([kept.text, value()], ['two', 'twotwoone ']);
  // A line that ends is a space in a field of one line, but for the last.
  kept.text = 'a\r\nb\0\rc\n\n';
  press('Meta+a', 'Meta+v');
  assert.equal(value(), 'a b c');
  assert.deepEqual(told, ['one ', 'twoone ', 'twotwoone ', 'a b c']);
  // A keyboard of other letters has the same shortcuts at the same places.
  view.scene.keyEvent('down', {code: 'KeyA', key: 'ф', metaKey: true});
  view.scene.keyEvent('down', {code: 'KeyC', key: 'с', metaKey: true});
  assert.equal(kept.text, 'a b c');
  // A clipboard with a picture has no text.
  kept.text = undefined;
  press('Meta+v');
  assert.equal(value(), 'a b c');
  input.open({...request, multiline: true, height: 90, maxLength: 5});
  kept.text = 'a\r\nb\nc\nd';
  press('Meta+v');
  assert.equal(value(), 'a\nb\nc');
  await view.frame();
  assert.notEqual(kept.field, undefined);
  // What no label draws is kept, and the others of its line are seen beside it.
  input.open({...request, multiline: true, height: 90});
  kept.text = 'one\ttwo\u007f\u202e\n\u{1f600}three\u2028';
  view.drawn.length = 0;
  press('Meta+v');
  assert.equal(value(), kept.text);
  await view.frame();
  await view.frame();
  assert.deepEqual(view.drawn, ['one two  ', '\u{1f600}three ']);
  // The input method would show what it is given, and suggest it later.
  input.open({...request, password: true, value: 'secret'});
  await view.frame();
  assert.equal(kept.field, undefined);
  kept.text = 'before';
  press('Meta+a', 'Meta+c', 'Meta+x');
  assert.deepEqual([kept.text, value()], ['before', 'secret']);
  press('Meta+v', '!');
  assert.equal(value(), 'before!');
});

test('Windows and Linux have their own shortcuts, and a host from before has none', async () => {
  for (const [command, extra] of [['ctrlKey', true], [undefined, false]]) {
    const {kept, bridge} = typist(command);
    let input;
    await using view = await open(async ({play, egret}) => {
      await play({...design, setup() { input = egret.createBrowserTextInput(); }});
    }, {bridge: extra ? bridge : {}});
    const press = presses(view.scene), value = () => input.getSnapshot().value;
    assert.equal(typeof view.scene.compose, extra ? 'function' : 'undefined');
    kept.text = 'new';
    input.open({x: 40, y: 50, width: 200, height: 30, value: 'old'});
    assert.equal(press('Control+a', 'Control+c'), true);
    assert.equal(kept.text, extra ? 'old' : 'new');
    press('Shift+Delete', 'Shift+Insert', 'Shift+Insert', 'Control+a', 'Control+Insert');
    assert.deepEqual([kept.text, value()], extra ? ['oldold', 'oldold'] : ['new', '']);
    press('x', 'Control+v', 'Meta+v', 'Control+Alt+v');
    assert.equal(value(), extra ? 'xoldoldv' : 'xv');
  }
});
