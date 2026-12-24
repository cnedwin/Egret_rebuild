// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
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
function player(size, start, options = { dynamicViewport: true }) {
  const { host, open, elapse } = fixture('2d', start, size);
  draws(host);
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
