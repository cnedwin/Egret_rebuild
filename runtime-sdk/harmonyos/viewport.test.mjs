// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { createImageData2D } from '@egret/engine';
import { createHarmonySession } from './session.mjs';
import { draws, fixture } from '../project/wing-session.fixture.mjs';

// The arithmetic of the actual page. A phone has yet to say how HarmonyOS fills in the rectangles.
const source = await readFile(new URL('./project/entry/src/main/ets/pages/SurfaceViewport.ets', import.meta.url), 'utf8');
const { fillsWindow, measureSurface } = new Function(stripTypeScriptTypes(source).replaceAll('export ', '') +
  '\nreturn {fillsWindow,measureSurface};')();
const none = { left: 0, top: 0, width: 0, height: 0 };
const area = rects => ({ visible: true, leftRect: none, topRect: none, rightRect: none, bottomRect: none, ...rects });
const measured = values => ({ width: 1260, height: 2844, density: 3.5, x: 0, y: 0, windowWidth: 1260, windowHeight: 2844, covered: [], ...values });
const insets = value => [value.left, value.top, value.right, value.bottom];

test('the page measures what bars and a cutout cover of the surface, wherever it lies in the window', () => {
  const cutout = area({ topRect: { left: 590, top: 34, width: 80, height: 80 } });
  const indicator = area({ bottomRect: { left: 390, top: 2746, width: 480, height: 98 } });
  const first = measureSurface(undefined, measured({ covered: [area({ topRect: { left: 0, top: 0, width: 1260, height: 121 } }), cutout, indicator] }));
  assert.deepEqual(first, { revision: 1, width: 1260, height: 2844, density: 3.5, left: 0, top: 121, right: 0, bottom: 98 });
  // Without its bar the phone still has a hole for the camera, a little below the edge.
  const second = measureSurface(first, measured({ covered: [area(), cutout, indicator] }));
  assert.deepEqual([second.revision, ...insets(second)], [2, 0, 114, 0, 98]);
  assert.equal(measureSurface(second, measured({ covered: [cutout, indicator] })), second, 'the same surface is no news');
  // Turned on its side, with the hole at the left and the indicator below.
  const turned = measureSurface(second, measured({ width: 2844, height: 1260, windowWidth: 2844, windowHeight: 1260, covered: [
    area({ leftRect: { left: 34, top: 590, width: 80, height: 80 }, rightRect: { left: 2800, top: 0, width: 44, height: 1260 } }),
    area({ bottomRect: { left: 1182, top: 1176, width: 480, height: 84 } })] }));
  assert.deepEqual([turned.revision, turned.width, turned.height, ...insets(turned)], [3, 2844, 1260, 114, 0, 44, 84]);
});

test('while a phone turns or folds, the bars of its former shape are as deep as they are and no deeper', () => {
  const upright = [area({ topRect: { left: 590, top: 34, width: 80, height: 80 } }), area({ bottomRect: { left: 390, top: 2746, width: 480, height: 98 } })];
  const turned = [area({ leftRect: { left: 34, top: 590, width: 80, height: 80 } }), area({ bottomRect: { left: 1182, top: 1176, width: 480, height: 84 } })];
  const wide = { width: 2844, height: 1260 }, wideWindow = { windowWidth: 2844, windowHeight: 1260 };
  // The window, the surface and the bars change one after the other, in an order that no phone promises.
  const places = [[{ covered: turned }, [114, 0, 0, 84]], [{ ...wideWindow, covered: turned }, [114, 0, 0, 84]], [{ ...wide, covered: upright }, [0, 114, 0, 0]],
    [{ ...wide, ...wideWindow, covered: upright }, [0, 114, 0, 98]], [{ ...wide, ...wideWindow, covered: turned }, [114, 0, 0, 84]]];
  for (const [values, expected] of places) assert.deepEqual(insets(measureSurface(undefined, measured(values))), expected);
  // A foldable phone is nearly as high closed as it is open, and its indicator is still where the other screen ended.
  const folded = [area({ bottomRect: { left: 390, top: 2126, width: 480, height: 98 } })];
  assert.deepEqual(insets(measureSurface(undefined, measured({ height: 2504, windowHeight: 2504, covered: folded }))), [0, 0, 0, 98]);
});

test('a surface that is no larger than what covers it is told without insets', () => {
  const covered = [area({ topRect: { left: 0, top: 34, width: 80, height: 80 }, leftRect: { left: 0, top: 10, width: 90, height: 60 } })];
  assert.deepEqual(insets(measureSurface(undefined, measured({ width: 7, height: 2844, windowWidth: 7, covered }))), [0, 114, 0, 0]);
  assert.deepEqual(insets(measureSurface(undefined, measured({ height: 100, windowHeight: 100, covered }))), [90, 0, 0, 0]);
});

test('a surface that is laid out between the bars has nothing more to leave free', () => {
  const covered = [area({ topRect: { left: 0, top: 0, width: 1260, height: 121 }, bottomRect: { left: 0, top: 2746, width: 1260, height: 98 } })];
  const between = measureSurface(undefined, measured({ y: 121, height: 2844 - 121 - 98, covered }));
  assert.deepEqual(insets(between), [0, 0, 0, 0]);
  // A keyboard pushes the page up by as much as it needs. Nothing changes for the game.
  const whole = measureSurface(undefined, measured({ covered }));
  assert.equal(measureSurface(whole, measured({ y: -900, covered })), whole);
  // Between two sizes the window may be the first to change. No inset comes of that.
  assert.deepEqual(insets(measureSurface(whole, measured({ windowWidth: 600, windowHeight: 900 }))), [0, 0, 0, 0]);
});

// Index.ets asks the system. Three of its methods run here as they are, with a system and a native host that the test owns.
const index = await readFile(new URL('./project/entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
const method = name => index.slice(index.indexOf(`  private ${name}(`), index.indexOf('\n  }\n', index.indexOf(`  private ${name}(`)) + 5);
const newPage = new Function('window', 'measureSurface', 'egret',
  stripTypeScriptTypes(`class Page {\n${method('coveredAreas')}${method('measure')}${method('around')}}`) + '\nreturn new Page();');

test('a game opens also where the system does not say how its surface lies in the window or what covers it', () => {
  const told = (...refused) => {
    const list = [], answer = (name, value) => () => { if (refused.includes(name)) throw Error(name); return value; };
    const bars = [area({ topRect: { left: 0, top: 0, width: 1260, height: 121 } }), area(), area({ bottomRect: { left: 390, top: 2746, width: 480, height: 98 } })];
    const page = Object.assign(newPage({ AvoidAreaType: { TYPE_SYSTEM: 0, TYPE_CUTOUT: 1, TYPE_NAVIGATION_INDICATOR: 2 } }, measureSurface,
      { viewport: (...values) => list.push(values) }), {
      hostOpen: true, controller: { width: 1260, height: 2723 }, viewport: undefined, fail(message) { list.push(message); this.hostOpen = false; },
      gameWindow: { getWindowProperties: answer('window', { windowRect: { width: refused.includes('size') ? 0 : 1260, height: 2844 } }),
        getWindowAvoidArea: type => answer('bars', bars[type])() },
      getUIContext: () => ({ vp2px: answer('density', 3.5), getComponentUtils: () => ({ getRectangleById: answer('place', { windowOffset: { x: 0, y: 121 } }) }) })
    });
    page.measure();
    page.measure();
    return list;
  };
  assert.deepEqual(told(), [[1, 1260, 2723, 3.5, 0, 0, 0, 98]]);
  assert.deepEqual(told('place'), [[1, 1260, 2723, 3.5, 0, 121, 0, 0]]);
  assert.deepEqual(told('window'), [[1, 1260, 2723, 3.5, 0, 121, 0, 98]]);
  assert.deepEqual(told('size'), told('window'), 'a window that has no size yet is no window');
  assert.deepEqual(told('bars'), [[1, 1260, 2723, 3.5, 0, 0, 0, 0]]);
  assert.deepEqual(told('density'), ['Error: density'], 'a game cannot open without it, and the page says so at once');
});

test('a page that shows its game on a part of it measures all of it', () => {
  const heard = [], areas = [area({ topRect: { left: 590, top: 34, width: 80, height: 80 } }), area(), area({ bottomRect: { left: 390, top: 2746, width: 480, height: 98 } })];
  let laidOut = true, size = { width: 1260, height: 2844 };
  const page = Object.assign(newPage({ AvoidAreaType: { TYPE_SYSTEM: 0, TYPE_CUTOUT: 1, TYPE_NAVIGATION_INDICATOR: 2 } }, measureSurface,
    { viewport: (...values) => heard.push(values) }), {
    hostOpen: true, controller: { width: 1260, height: 2844 }, viewport: undefined, place: undefined, fail(message) { heard.push(message); },
    gameWindow: { getWindowProperties: () => ({ windowRect: size }), getWindowAvoidArea: type => areas[type] },
    getUIContext: () => ({ vp2px: () => 3.5, getComponentUtils: () => ({ getRectangleById(id) {
      if (!laidOut) throw Error('not laid out');
      return id === 'egret-page' ? { size, windowOffset: { x: 0, y: 0 } } : { size: page.controller, windowOffset: { x: 0, y: page.place?.top ?? 0 } };
    } }) })
  });
  page.measure();
  assert.deepEqual(heard, [[1, 1260, 2844, 3.5, 0, 114, 0, 98]]);
  assert.deepEqual(page.around(), { left: 0, top: 0, right: 0, bottom: 0 });
  // The game asks for what the cutout and the indicator leave. Its surface gets smaller, and what it has been told stays true.
  page.place = { left: 0, top: 114, right: 0, bottom: 98, color: 0x102030 };
  assert.deepEqual(page.around(), { left: '0px', top: '114px', right: '0px', bottom: '98px' });
  page.measure();
  page.controller = { width: 1260, height: 2632 };
  page.measure();
  laidOut = false;
  page.measure();
  assert.equal(heard.length, 1);
  // The window turns, and for a moment the surface has nothing of it. The game is told all the same, and gives it a part again.
  laidOut = true;
  size = { width: 2844, height: 1260 };
  page.controller = { width: 0, height: 0 };
  page.measure();
  assert.deepEqual(heard.slice(1), [[2, 2844, 1260, 3.5, 0, 114, 0, 98]]);
});

test('nothing is told of a surface that has no size yet, and a project without a setting keeps its shape', () => {
  for (const values of [{ width: 0 }, { height: NaN }, { density: 0 }, { density: 17 }, { windowWidth: 0 }, { height: 20000 }])
    assert.equal(measureSurface(undefined, measured(values)), undefined);
  const reads = text => ({ getRawFileContentSync(name) {
    assert.equal(name, 'viewport.txt');
    if (text === undefined) throw Error('no such file');
    return new TextEncoder().encode(text);
  } });
  assert.deepEqual(['1\n', '0\n', '', undefined].map(text => fillsWindow(reads(text))), [true, false, false, false]);
});

const viewport = (revision, width, height, insets = { left: 0, top: 24, right: 0, bottom: 16 }) => ({ revision, width, height,
  pixelWidth: width * 2, pixelHeight: height * 2, pixelRatio: 2, insets });
const stageOf = packet => { const view = new DataView(packet); return [view.getUint32(8, true), view.getUint32(12, true)]; };

/** A Wing game in the session of the host, which asks for every frame once, shown or not. */
function player(size, start, options = { dynamicViewport: true }, decode) {
  const { host, open, elapse } = fixture('2d', start, size);
  draws(host);
  if (decode !== undefined) host.images.decode = decode;
  const session = createHarmonySession(services => {
    Object.assign(host, { viewport: services.viewport, signal: services.signal });
    return open();
  }, {}, undefined, { projectFrameVersion: 8, projectClipVersion: 1, projectTintVersion: 1, alphaMask: true, ...options });
  let tick = 0;
  return { session,
    frame({ epoch = 1, shown = true } = {}) {
      elapse(20);
      const index = tick++, output = session.frame(index, epoch, -1), stage = stageOf(output.packet ?? output);
      if (shown) assert.equal(session.confirmLayerFrame(index), true);
      return stage;
    },
    tap(x, y) { return ['down', 'up'].map(type => session.pointer(type, 1, x, y)); } };
}

test('a game that fills its window opens with the size of the surface and follows it', async () => {
  const size = { width: 720, height: 1280 }, arranged = [];
  let pressed = 0, opened = false;
  const { session, frame, tap } = player(size, async ({ play, egret }) => {
    await play({ ...size, fit: 'fixedWidth', setup(game) {
      const ui = egret.createSkinUi(game);
      ui.button({ in: ui.screen(), bottom: 20, centerX: 0, width: 200, height: 80, text: 'Go', onTap() { pressed++; } });
    }, arrange({ screen, safe }) { arranged.push([{ ...screen }, { ...safe }]); } });
  });
  session.ready.then(() => { opened = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(opened, false, 'the page has measured nothing yet');
  assert.equal(session.viewport(viewport(1, 360, 800)), true);
  assert.deepEqual(await session.ready, { width: 720, height: 1600 });
  try {
    assert.deepEqual(frame(), [720, 1600]);
    assert.deepEqual(arranged, [[{ x: 0, y: -160, width: 720, height: 1600 }, { x: 0, y: -112, width: 720, height: 1520 }]]);
    // Places are in units of the screen: the button is thirty above its lower edge.
    assert.deepEqual(tap(180, 770), [true, true]);
    frame();
    assert.equal(pressed, 1);
    // The window has another shape. A finger on it waits for the frame that the player sees with it.
    assert.equal(session.viewport(viewport(1, 360, 800)), false);
    assert.equal(session.viewport(viewport(2, 720, 640, { left: 0, top: 0, right: 0, bottom: 0 })), true);
    assert.deepEqual(tap(180, 770), [false, false]);
    assert.deepEqual([session.layout, frame(), session.layout], [{ width: 720, height: 1600 }, [720, 640], { width: 720, height: 640 }]);
    assert.deepEqual(arranged.slice(1), [[{ x: 0, y: 320, width: 720, height: 640 }, { x: 0, y: 320, width: 720, height: 640 }]]);
    assert.equal(pressed, 1);
    assert.deepEqual(tap(360, 580), [true, true]);
    frame();
    assert.equal(pressed, 2);
    assert.throws(() => session.viewport(viewport(1, 360, 800)), /revision regressed/);
    assert.throws(() => session.viewport({ ...viewport(3, 360, 800), pixelWidth: 1 }), /viewport/);
  } finally { await session.close(); }
  assert.equal(session.viewport(viewport(4, 360, 800)), false);
});

const placeOf = session => { const text = session.place(); return text === '' ? undefined : JSON.parse(text); };

test('a game whose page leaves out viewport-fit=cover stays clear of a cutout, and the page of the host shows it there', async () => {
  const size = { width: 720, height: 1280 };
  let whole = false, pressed = 0, safe;
  const { session, frame, tap } = player(size, ({ play, egret, hostPorts }) => {
    hostPorts.covers = () => whole;
    return play({ ...size, fit: 'fixedWidth', background: 0x102030, setup(game) {
      const ui = egret.createSkinUi(game);
      ui.button({ in: ui.screen(), bottom: 20, centerX: 0, width: 200, height: 80, text: 'Go', onTap() { pressed++; } });
    }, arrange(screen) { safe = { ...screen.safe }; } });
  });
  assert.equal(session.place(), '');
  session.viewport(viewport(1, 360, 800));
  // The game opens with the size that it keeps, and the page knows of it before there is a frame.
  assert.deepEqual(await session.ready, { width: 720, height: 1520 });
  try {
    assert.deepEqual([placeOf(session), placeOf(session)], [{ left: 0, top: 48, right: 0, bottom: 32, color: 0x102030 }, undefined]);
    assert.deepEqual([frame(), safe], [[720, 1520], { x: 0, y: -120, width: 720, height: 1520 }]);
    // Places are those on the part that the game has.
    assert.deepEqual(tap(180, 730), [true, true]);
    frame();
    assert.equal(pressed, 1);
    // A window of another size has the game on another part of it at once, before the next frame.
    session.viewport(viewport(2, 800, 400, { left: 24, top: 0, right: 0, bottom: 16 }));
    assert.deepEqual(placeOf(session), { left: 48, top: 0, right: 0, bottom: 32, color: 0x102030 });
    assert.deepEqual([tap(180, 730), frame(), placeOf(session)], [[false, false], [720, 356], undefined]);
    // The page may ask for all of the window later, as in a browser. It has it with the next change of the window.
    whole = true;
    session.viewport(viewport(3, 360, 800));
    assert.deepEqual([frame(), placeOf(session), safe], [[720, 1600], { left: 0, top: 0, right: 0, bottom: 0, color: 0 }, { x: 0, y: -112, width: 720, height: 1520 }]);
  } finally { await session.close(); }
});

test('a game made for one orientation has its shape in a window of the other, with bars', async () => {
  const size = { width: 720, height: 1280 };
  for (const [options, former, stage, place] of [
    [{ orientation: 'portrait' }, undefined, [720, 1276], { left: 630, top: 0, right: 582, bottom: 32, color: 0x102030 }],
    [{ orientation: 'any' }, undefined, [720, 324], undefined],
    [{ orientation: 'portrait' }, viewport(1, 360, 800), [720, 1276], { left: 630, top: 0, right: 582, bottom: 32, color: 0x102030 }]
  ]) {
    const { session, frame } = player(size, ({ play }) => play({ ...size, fit: 'fixedWidth', background: 0x102030, ...options, setup() {} }));
    if (former !== undefined) session.viewport(former);
    else session.viewport(viewport(2, 800, 360, { left: 24, top: 0, right: 0, bottom: 16 }));
    await session.ready;
    try {
      if (former !== undefined) {
        assert.deepEqual([frame(), placeOf(session)], [[720, 1600], undefined]);
        session.viewport(viewport(2, 800, 360, { left: 24, top: 0, right: 0, bottom: 16 }));
      }
      assert.deepEqual([placeOf(session), frame(), placeOf(session)], [place, stage, undefined]);
      // The window has the shape of the game again, and the game all of it.
      session.viewport(viewport(4, 360, 800));
      assert.deepEqual([frame(), placeOf(session)], [[720, 1600], place && { left: 0, top: 0, right: 0, bottom: 0, color: 0 }]);
    } finally { await session.close(); }
  }
});

test('a frame that a lost surface or a pause has taken away does not hold the next size back', async () => {
  const size = { width: 320, height: 200 };
  const { session, frame } = player(size, ({ play }) => play({ ...size, fit: 'expand', setup() {} }));
  session.viewport(viewport(1, 320, 200));
  await session.ready;
  try {
    assert.deepEqual(frame(), [320, 200]);
    // EGL lost its context before this frame was on the screen.
    frame({ shown: false });
    session.viewport(viewport(2, 320, 400));
    assert.throws(() => frame({ shown: false }), /unretired frame/, 'the same surface may still show it');
    assert.deepEqual(frame({ epoch: 2 }), [320, 400]);
    frame({ epoch: 2, shown: false });
    session.pause();
    session.viewport(viewport(3, 320, 600));
    session.resume();
    assert.deepEqual(frame({ epoch: 2 }), [320, 600]);
  } finally { await session.close(); }
});

test('a new context gets no more pictures than the player holds, whatever was loaded since the last frame', async () => {
  const size = { width: 320, height: 200, assets: { 'assets/a.png': 'assets/a.png', 'assets/b.png': 'assets/b.png' } };
  // Sixteen MiB each. A player holds 64 of them at once.
  const picture = () => createImageData2D({ width: 2048, height: 2048, pixels: new Uint8Array(16 * 1024 * 1024) }), own = [];
  let game;
  const { session, frame } = player(size, async ({ play, egret }) => {
    await play({ width: 320, height: 200, fit: 'expand', async setup(opened) {
      game = opened;
      const type = egret.createAssetType('own', egret.isTexture), { assets } = game.browser.engine;
      assets.register(type, { load: async () => egret.createTexture(picture()), dispose: texture => texture.dispose() });
      for (const name of ['first', 'second', 'third']) {
        const bitmap = new egret.Bitmap(await assets.acquire(egret.createAssetRef(type, name)));
        bitmap.visible = false;
        game.browser.stage.addChild(bitmap);
        own.push(bitmap);
      }
    } });
  }, undefined, async () => picture());
  session.viewport(viewport(1, 320, 200));
  await session.ready;
  try {
    session.pages(true);
    for (const shown of own) {
      for (const bitmap of own) bitmap.visible = bitmap === shown;
      frame();
    }
    const held = () => session.pages(true).reduce((sum, { data }) => sum + data.byteLength / 1048576, 0);
    assert.equal(held(), 48, 'pictures that are not drawn any more stay while there is room');
    await Promise.all(['assets/a.png', 'assets/b.png'].map(name => game.browser.loadTexture(name)));
    assert.equal(held(), 64, 'the oldest of them makes room');
    frame({ epoch: 2 });
    assert.equal(held(), 64);
  } finally { await session.close(); }
});

test('a page that never measures its surface is an error, and closing the game ends the wait', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waiting = player({}, ({ play }) => play({ width: 320, height: 200, setup() {} })).session;
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(30000);
  await assert.rejects(waiting.ready, /viewport was not published/);
  const closed = player({}, ({ play }) => play({ width: 320, height: 200, setup() {} })).session;
  await new Promise(resolve => setImmediate(resolve));
  const over = assert.rejects(closed.ready, { name: 'AbortError' });
  await closed.close().catch(() => {});
  await over;
});

test('a host that measures nothing shows the design, as before', async () => {
  const size = { width: 720, height: 1280 };
  const { session, frame, tap } = player(size, ({ play }) => play({ ...size, fit: 'fixedWidth', setup() {} }), {});
  assert.deepEqual(await session.ready, size);
  try {
    assert.equal(session.viewport(viewport(1, 360, 800)), false);
    assert.deepEqual([stage(session.frame(0)), tap(719, 1279), tap(721, 0)], [[720, 1280], [true, true], [false, false]]);
  } finally { await session.close(); }
  function stage(output) { return stageOf(output.packet ?? output); }
});
