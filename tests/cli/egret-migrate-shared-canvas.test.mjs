// SPDX-License-Identifier: Apache-2.0
// The size of the shared canvas of WeChat, on which another program draws the ranking of friends: it goes by the place where
// `showSharedCanvas` shows it, follows that place, and the program is asked anew each time, for a new size empties a canvas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { workspaceModules } from '../../tools/pack-single-file.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  source = path.join(root, 'tools/egret-migrate/rewrite/kit/shared-canvas.ts'),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-shared-canvas-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, 'node_modules/@egret/2d'), { recursive: true });
fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }');
fs.writeFileSync(
  path.join(dir, 'node_modules/@egret/2d/package.json'),
  '{ "type": "module", "exports": "./index.js" }'
);
fs.writeFileSync(
  path.join(dir, 'node_modules/@egret/2d/index.js'),
  `export * from '${pathToFileURL(workspaceModules(root).get('@egret/engine')).href}';\n`
);
// Alone in its folder, as a game that Wing makes has it.
fs.copyFileSync(source, path.join(dir, 'shared-canvas.ts'));
const load = file => import(pathToFileURL(path.join(dir, file)).href),
  egret = await load('node_modules/@egret/2d/index.js'),
  { drawSharedCanvas, postToSharedCanvas, showSharedCanvas } = await load('shared-canvas.ts');

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  /** Longer than a new size has to last. */
  settle = () => wait(170);

/** A mini game of 40 by 20 units on a canvas of twice as many pixels, whose platform notes what the game does. */
async function miniGame(t, clamp = value => value) {
  const engine = await egret.createEngine({ host: host().adapter }),
    { stage } = engine,
    add = (parent, more = {}) => Object.assign(parent.addChild(new egret.Sprite()), more),
    ui = add(stage),
    done = [],
    size = { width: 300, height: 150 },
    shared = {},
    drawn = [],
    asIs = () => {},
    pen = {
      ...{
        save: asIs,
        restore: asIs,
        beginPath: asIs,
        rect: asIs,
        clip: asIs,
        translate: asIs,
        scale: asIs,
        transform: asIs
      },
      drawImage: (image, ...box) => void drawn.push([image, ...box])
    },
    names = ['document', 'wx'],
    kept = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  for (const side of ['width', 'height'])
    Object.defineProperty(shared, side, {
      get: () => size[side],
      set(value) {
        size[side] = clamp(value);
        done.push(`${side} ${value}`);
      }
    });
  const values = {
    document: { querySelector: () => ({ getContext: () => pen }) },
    wx: { getOpenDataContext: () => ({ canvas: shared, postMessage: message => void done.push(message) }) }
  };
  for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, value: values[name] });
  t.after(async () => {
    names.forEach((name, i) => (kept[i] ? Object.defineProperty(globalThis, name, kept[i]) : delete globalThis[name]));
    await engine.dispose();
  });
  const game = {
    ...{ ui, canvas: { width: 80, height: 40 }, screen: { x: 0, y: 0, width: 40, height: 20 } },
    browser: {
      ...{ stage, backend: 'webgl2', frame: { width: 40, height: 20 } },
      ...{ loop: { snapshot: () => ({ frames: 0 }) }, getStartupTiming: () => ({ firstSubmitMs: 1 }) }
    }
  };
  return {
    ...{ game, size, done },
    /** A part of an interface, as large as it says. */
    part: (width, height, more) =>
      add(ui, {
        ...{ area: { width, height }, isShown: true, own: end => ends.push(end) },
        ...more
      }),
    /** What the game has done with the platform since it was asked last. */
    since: () => done.splice(0),
    /** A frame of the game, and where the ranking is drawn on it. */
    frame(outcome = 'submitted') {
      drawSharedCanvas({ outcome });
      drawn.length = 0;
      pen.drawImage(game.canvas, 0, 0, 160, 80);
      return drawn.filter(([image]) => image === shared).map(([, ...box]) => box);
    }
  };
}
const ends = [],
  open = { command: 'open' };

test('the canvas has the pixels of its place before the program is asked, and gets no size that it has', async t => {
  const { game, size, part, since, frame } = await miniGame(t),
    board = showSharedCanvas(game, { in: part(10, 6), message: open });
  assert.deepEqual(since(), ['width 20', 'height 12', open]);
  assert.deepEqual(frame(), [[0, 0, 10, 6]]);
  await settle();
  frame();
  assert.deepEqual(since(), []);
  board.post({ command: 'next' });
  assert.deepEqual(since(), [{ command: 'next' }]);
  board.dispose();
  assert.deepEqual(frame(), []);
  // Again at the same size: what stands on it may stay until the program draws.
  showSharedCanvas(game, { in: part(10, 6), message: open }).dispose();
  assert.deepEqual([since(), size], [[open], { width: 20, height: 12 }]);
  // A place on the part, in its units, and a fraction of a pixel is a whole one.
  showSharedCanvas(game, { in: part(10, 6), x: 1, y: 2, width: 5.2 }).dispose();
  assert.deepEqual(since(), ['width 11', 'height 8']);
});

test('the program hears of its pictures before the ranking is shown, and nobody does in a browser', async t => {
  postToSharedCanvas({ command: 'loadRes' });
  const { game, part, since } = await miniGame(t);
  postToSharedCanvas({ command: 'loadRes' });
  assert.deepEqual(since(), [{ command: 'loadRes' }]);
  showSharedCanvas(game, { in: part(10, 6), message: open }).dispose();
  assert.deepEqual(since(), ['width 20', 'height 12', open]);
});

test('when the window or the part changes, the picture stays whole until the size lasts, and is then drawn anew', async t => {
  const { game, part, since, frame } = await miniGame(t),
    box = part(10, 6),
    board = showSharedCanvas(game, { in: box, message: open });
  t.after(() => board.dispose());
  frame();
  since();
  // The window is larger: as many units, more pixels.
  Object.assign(game.canvas, { width: 120, height: 60 });
  assert.deepEqual(frame(), [[0, 0, 10, 6]]);
  await settle();
  // Also while the engine leaves frames out.
  frame('refused');
  assert.deepEqual(since(), ['width 30', 'height 18', open]);
  // The part is wider: the picture lies in its middle, as it was, and not stretched.
  box.area = { width: 20, height: 6 };
  assert.deepEqual(frame(), [[5, 0, 10, 6]]);
  await wait(100);
  box.area = { width: 10, height: 12 };
  assert.deepEqual(frame(), [[0, 3, 10, 6]]);
  await wait(100);
  assert.deepEqual([frame().length, since()], [1, []], 'This size has not lasted yet.');
  await wait(80);
  assert.deepEqual(frame(), [[0, 0, 10, 12]]);
  assert.deepEqual(since(), ['height 36', open]);
  // What grows with what holds it has as many pixels as before.
  Object.assign(box, { scaleX: 2, scaleY: 2 });
  frame();
  await settle();
  frame();
  assert.deepEqual(since(), []);
});

test('without a message nothing empties the canvas later, and a canvas of the game keeps its size', async t => {
  const { game, size, part, since, frame } = await miniGame(t),
    box = part(10, 6),
    board = showSharedCanvas(game, { in: box });
  assert.deepEqual(since(), ['width 20', 'height 12']);
  box.area = { width: 10, height: 12 };
  frame();
  await settle();
  assert.deepEqual(frame(), [[0, 3, 10, 6]]);
  assert.deepEqual(since(), []);
  board.dispose();
  const own = { width: 8, height: 8 };
  showSharedCanvas(game, { in: part(10, 6), canvas: own, message: open }).dispose();
  assert.deepEqual([own, size, since()], [{ width: 8, height: 8 }, { width: 20, height: 12 }, []]);
});

test('of two rankings the one that was shown last and is seen has the canvas, and the other is asked anew after it', async t => {
  const { game, part, since, frame } = await miniGame(t),
    small = part(10, 6),
    large = part(20, 10),
    boards = [
      showSharedCanvas(game, { in: small, message: { command: 'open', key: 'today' } }),
      showSharedCanvas(game, { in: large, message: open })
    ];
  t.after(() => boards.forEach(board => board.dispose()));
  assert.deepEqual(since(), [
    'width 20',
    'height 12',
    { command: 'open', key: 'today' },
    'width 40',
    'height 20',
    open
  ]);
  // Both show what there is, and do not take the canvas from each other.
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(frame(), [
      [0, 0.5, 10, 5],
      [0, 0, 20, 10]
    ]);
    await wait(80);
  }
  assert.deepEqual(since(), []);
  large.visible = false;
  assert.deepEqual(frame(), [[0, 0, 10, 6]]);
  assert.deepEqual(since(), ['width 20', 'height 12', { command: 'open', key: 'today' }]);
  large.visible = true;
  frame();
  assert.deepEqual(since(), ['width 40', 'height 20', open]);
  boards[1].dispose();
  frame();
  assert.deepEqual(since().at(-1), { command: 'open', key: 'today' });
});

test('without a part it lies on the screen, in the units of the interface', async t => {
  const { game, since, frame } = await miniGame(t);
  // A window that is wider than the design: the units begin to the left of it.
  game.screen = { x: -5, y: 0, width: 40, height: 20 };
  game.ui.x = 5;
  const board = showSharedCanvas(game, { message: open });
  assert.deepEqual(since(), ['width 80', 'height 40', open]);
  assert.deepEqual(frame(), [[-5, 0, 40, 20]]);
  board.dispose();
  const corner = showSharedCanvas(game, { x: 10, y: 4, width: 12, height: 10, message: open });
  assert.deepEqual(since(), ['width 24', 'height 20', open]);
  assert.deepEqual(frame(), [[10, 4, 12, 10]]);
  corner.dispose();
  assert.deepEqual(frame(), []);
});

test('a place without a size waits for one, and a platform that makes the canvas smaller is asked once', async t => {
  const { game, size, part, since, frame } = await miniGame(t, value => Math.min(value, 16)),
    box = part(0, 0),
    board = showSharedCanvas(game, { in: box, message: open });
  t.after(() => board.dispose());
  assert.deepEqual([frame(), since()], [[], []]);
  box.area = { width: 10, height: 6 };
  assert.deepEqual(frame(), [[1, 0, 8, 6]]);
  assert.deepEqual(since(), ['width 20', 'height 12', open]);
  assert.deepEqual(size, { width: 16, height: 12 });
  await settle();
  frame();
  frame();
  assert.deepEqual(since(), []);
  // No phone makes a canvas that is much larger than this.
  box.area = { width: 10000, height: 100 };
  frame();
  await settle();
  frame();
  assert.deepEqual(since(), ['width 4096', 'height 41', open]);
});

test('a game that does not tell of its frames is told so, also when it shows the ranking before the first one', async t => {
  const { game, part, since } = await miniGame(t),
    // Of its own, for the file remembers once that it has heard of a frame.
    { showSharedCanvas } = await import(`${pathToFileURL(path.join(dir, 'shared-canvas.ts')).href}?unheard`),
    told = t.mock.method(console, 'warn', () => {}),
    look = () => told.mock.calls.map(({ arguments: [what, why] }) => `${what} ${why.message}`),
    wanted = ['The canvas of the open data domain is not shown. Give wingPlay `onFrameTiming: drawSharedCanvas`.'];
  let looks = 0;
  const now = { state: 'running', frames: 0 };
  game.browser.loop = {
    get state() {
      return now.state;
    },
    snapshot: () => (looks++, { ...now })
  };
  showSharedCanvas(game, { in: part(10, 6), message: open });
  assert.deepEqual(since(), ['width 20', 'height 12', open]);
  await wait(120);
  assert.deepEqual(look(), [], 'Nothing is drawn yet.');
  // A game that is closed before that is not looked at any more.
  now.state = 'closed';
  await wait(60);
  looks = 0;
  await wait(120);
  assert.equal(looks, 0);
  now.state = 'running';
  showSharedCanvas(game, { in: part(10, 6), message: open });
  assert.deepEqual(since(), [open]);
  now.frames = 1;
  await wait(120);
  assert.deepEqual(look(), wanted);
  // Later the first look says so, and nobody is asked for a ranking that would not be seen.
  showSharedCanvas(game, { in: part(10, 6), message: open });
  assert.deepEqual([look(), since()], [wanted, []]);
});

test('the file asks for nothing but the engine, so that a game can take it alone', () => {
  const asked = [...fs.readFileSync(source, 'utf8').matchAll(/^(?:import|} from).*?'([^']+)';$/gm)].map(
    ([, name]) => name
  );
  assert.deepEqual(asked, ['@egret/2d']);
});
