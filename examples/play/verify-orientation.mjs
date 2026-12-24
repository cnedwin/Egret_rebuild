// SPDX-License-Identifier: Apache-2.0
// Browser acceptance for games made for one orientation. An emulated phone, held upright and on its side, shows one
// game made for `landscape` and one made for `portrait`; a window beside a mouse shows both as well. Of each window it
// checks where the canvas stands, what is drawn at the corners and in the middle, that a finger there presses what is
// seen there, a drag, a stick and a button on the glass, a text field over the canvas, the safe part, and what a tool
// is told of the controls. The window is turned there and back twice. The places expected on the page come from the
// window and the quarter turn alone, by arithmetic of this file's own. Fingers are Chromium's injected touches; the
// keyboard of a phone is stood in for by a window that loses the height the keyboard takes. The managed text editor of
// the engine's interface is opened over a turned canvas as well, with the fonts of examples/paragraph-panel.
//
//   node examples/play/verify-orientation.mjs <absolute Playwright index.mjs> <new absolute output directory>
//     <absolute Chromium executable> [webgl2|webgpu] [software|hardware] [part,...]
//
// The parts are phone-2 and phone-3 (device pixel ratios), pictures, editor, fits and desktop; all of them unless given.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { authorFontExample } from '../../tools/content/author-font-example.mjs';
import { createExampleServer } from '../../tools/serve-example.mjs';

const ROUTE = '/play-orientation-fixture';
const PARTS = ['phone-2', 'phone-3', 'pictures', 'editor', 'fits', 'desktop'];
const UPRIGHT = { width: 390, height: 844 },
  SIDE = { width: 844, height: 390 };
/** The two games: the size each is designed at, and its quarter turn in a window of the other shape. */
const GAMES = {
  landscape: { width: 960, height: 540, turn: 90 },
  portrait: { width: 540, height: 960, turn: -90 }
};
/** What the notch and the home bar of the phone cover, by the way it is held: on its side the notch is to the left. */
const COVERED = {
  upright: { top: 47, right: 0, bottom: 34, left: 0 },
  side: { top: 0, right: 34, bottom: 0, left: 47 }
};
const heldBy = window => (window.height > window.width ? 'upright' : 'side');
/** The targets of the play game: a square of this size and colour, with a white mark to the right, a black one below. */
const TARGETS = {
    topLeft: 0xe5484d,
    topRight: 0x30a46c,
    bottomLeft: 0x3e63dd,
    bottomRight: 0xf5a524,
    middle: 0x8e4ec6
  },
  TARGET = 88,
  MARK = 28;

const isWrong = (orientation, window) =>
  orientation === 'landscape' ? window.height > window.width : window.width > window.height;
/** How a game of an orientation is expected to stand in a window: its turn, and the space its stage is planned for. */
function standing(orientation, window, finger) {
  const design = GAMES[orientation];
  if (!isWrong(orientation, window)) return { turn: 0, room: window };
  if (finger) return { turn: design.turn, room: { width: window.height, height: window.width } };
  return {
    turn: 0,
    room:
      orientation === 'landscape'
        ? { width: window.width, height: (window.width * design.height) / design.width }
        : { width: (window.height * design.width) / design.height, height: window.height }
  };
}
/** Where a place of the stage is on the page: the canvas stands in the middle of the window, turned about it. */
function onPage(window, turn, stage, scale, x, y) {
  const across = (x - stage.width / 2) * scale,
    down = (y - stage.height / 2) * scale,
    middle = { x: window.width / 2, y: window.height / 2 };
  if (turn === 90) return { x: middle.x - down, y: middle.y + across };
  if (turn === -90) return { x: middle.x + down, y: middle.y - across };
  return { x: middle.x + across, y: middle.y + down };
}
/** And back: the place of the stage that is seen at a place of the page. */
function onStage(window, turn, stage, scale, x, y) {
  const right = (x - window.width / 2) / scale,
    down = (y - window.height / 2) / scale,
    from = turn === 90 ? [down, -right] : turn === -90 ? [-down, right] : [right, down];
  return { x: from[0] + stage.width / 2, y: from[1] + stage.height / 2 };
}
/** The rectangle two opposite corners of it make. */
const between = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y)
});
function near(actual, expected, within, message) {
  if (typeof expected === 'number')
    return assert.ok(Math.abs(actual - expected) <= within, `${message}: ${actual} is not ${expected}`);
  for (const key of Object.keys(expected)) near(actual?.[key], expected[key], within, message + '.' + key);
}

async function createServer() {
  const html = await readFile(new URL('index.html', import.meta.url), 'utf8'),
    { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/u)[1]);
  imports['@egret/engine/web/game'] = '/packages/engine/dist/web/game.js';
  // What the text editor of the interface needs besides: the entries its own example names.
  const editing = await readFile(new URL('../text-editing/index.html', import.meta.url), 'utf8');
  for (const [name, target] of Object.entries(
    JSON.parse(editing.match(/<script type="importmap">([\s\S]*?)<\/script>/u)[1]).imports
  ))
    imports[name] ??= target;
  // The engine's one dependency is beside the engine or in the workspace, as the packages were installed.
  const root = fileURLToPath(new URL('../../', import.meta.url)),
    predicates = ['packages/engine/node_modules/robust-predicates', 'node_modules/robust-predicates']
      .map(directory => path.join(root, directory))
      .find(directory => existsSync(path.join(directory, 'index.js')));
  assert(predicates, 'Install the locked dependencies before running this check');
  imports['robust-predicates'] = '/predicates/index.js';
  const body =
    '<!doctype html><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<title>A game made for one orientation</title><link rel="icon" href="data:,">' +
    `<script type="importmap">${JSON.stringify({ imports })}</script>` +
    '<body style="margin:0;background:#5b2a5e"></body>';
  const server = createExampleServer(),
    serve = server.listeners('request')[0];
  server.removeListener('request', serve);
  server.on('request', async (request, response) => {
    const { pathname } = new URL(request.url, 'http://127.0.0.1'),
      module = /^\/predicates\/((?:esm\/)?[\w-]+\.js)$/.exec(pathname)?.[1];
    if (pathname !== ROUTE && module === undefined) return serve(request, response);
    const type = module === undefined ? 'text/html' : 'text/javascript',
      sent = module === undefined ? body : await readFile(path.join(predicates, module));
    response.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(sent);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

/** In the page: a small game of `play` with a target at each corner of the safe part and in the middle. */
async function playFixture([orientation, design, fit, backend, targets, targetSize, markSize]) {
  const { play } = await import('@egret/engine/play');
  const told = { controls: undefined, screen: undefined, receipts: 0 },
    taps = {},
    nodes = {},
    screens = [],
    drags = [],
    faults = [],
    moved = { x: 0, y: 0 };
  globalThis.__egretAgent = {
    // What stands in for a phone's notch and bar, where the browser itself does not.
    get insets() {
      return globalThis.__egretCovered;
    },
    controls(controls, screen) {
      told.controls = controls;
      told.screen = screen;
      told.receipts++;
    }
  };
  addEventListener('error', event => faults.push('page: ' + String(event.error?.message ?? event.message)));
  addEventListener('unhandledrejection', event =>
    faults.push('page: ' + String(event.reason?.message ?? event.reason))
  );
  let view,
    puck,
    title,
    arranged = 0,
    typed;
  const wide = design.width > design.height;
  const game = await play({
    width: design.width,
    height: design.height,
    ...(orientation === undefined ? {} : { orientation }),
    fit,
    backend,
    audio: false,
    background: 0x1b2836,
    onError: error => faults.push(String(error?.code ?? '') + ' ' + String(error?.message ?? error)),
    setup(g) {
      g.sprite(graphics => {
        graphics.beginFill(0x24384b);
        for (let x = 0; x < design.width; x += 60) graphics.drawRect(x, 0, 2, design.height);
        for (let y = 0; y < design.height; y += 60) graphics.drawRect(0, y, design.width, 2);
        graphics.endFill();
      });
      for (const [name, colour] of Object.entries(targets)) {
        const half = targetSize / 2,
          mark = markSize / 2;
        const node = g.sprite(graphics => {
          graphics.beginFill(colour).drawRect(-half, -half, targetSize, targetSize).endFill();
          graphics
            .beginFill(0xffffff)
            .drawRect(half - markSize, -mark, markSize, markSize)
            .endFill();
          graphics
            .beginFill(0x000000)
            .drawRect(-mark, half - markSize, markSize, markSize)
            .endFill();
        }, g.ui);
        nodes[name] = node;
        taps[name] = 0;
        g.onTap(node, () => taps[name]++, { name });
      }
      title = g.text(wide ? 'Landscape 横屏 0123' : 'Portrait 竖屏 0123', {
        x: design.width / 2,
        y: design.height * (wide ? 0.2 : 0.3),
        size: 30,
        color: 0xf4f7fa,
        align: 'center',
        layer: g.ui
      });
      puck = g.circle(design.width * 0.5, design.height * (wide ? 0.76 : 0.62), 30, 0x53d3c2, g.ui);
      g.gestures(puck, {
        drag(step) {
          puck.x += step.dx;
          puck.y += step.dy;
          drags.push([step.phase, step.dx, step.dy, step.totalX, step.totalY]);
        }
      });
      g.touchStick({ x: design.width * 0.25, y: design.height * 0.5, radius: 52, always: true });
      g.touchButton('A', {
        x: design.width * 0.75,
        y: design.height * 0.5,
        key: 'space',
        radius: 40,
        color: 0xd6409f,
        always: true
      });
      view = g.show(
        {
          area: 'screen',
          label: 'Name',
          root: {
            type: 'panel',
            name: 'root',
            children: [
              {
                type: 'button',
                name: 'name',
                text: 'Name',
                anchor: 'center',
                y: -design.height * (wide ? 0.17 : 0.11),
                width: 260,
                height: 56
              }
            ]
          }
        },
        {
          bind: {
            name: {
              tap: () =>
                view.edit('name', {
                  label: 'Name',
                  value: '',
                  maxLength: 20,
                  onCommit(value) {
                    typed = value;
                    title.text = value;
                  }
                })
            }
          }
        }
      );
      g.browser.onScreenChange(screen => screens.push([screen.orientation, screen.width, screen.height]));
    },
    arrange(g) {
      arranged++;
      const inside = targetSize / 2 + 6,
        { x, y, width, height } = g.safe;
      const place = (name, left, top) => Object.assign(nodes[name], { x: left, y: top });
      place('topLeft', x + inside, y + inside);
      place('topRight', x + width - inside, y + inside);
      place('bottomLeft', x + inside, y + height - inside);
      place('bottomRight', x + width - inside, y + height - inside);
      place('middle', g.screen.x + g.screen.width / 2, g.screen.y + g.screen.height / 2);
    },
    update(_seconds, g) {
      moved.x += g.pointer.dx;
      moved.y += g.pointer.dy;
    }
  });
  await title.ready;
  const box = element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  };
  const field = () => document.querySelector('input[aria-label="Name"]');
  globalThis.__egretOrientation = {
    game,
    state() {
      const { browser, canvas } = game,
        input = field(),
        { x, y } = view.visibleRect('name'),
        shown = view.visibleRect('name');
      return {
        window: { width: innerWidth, height: innerHeight },
        page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight, visualViewport.scale],
        ratio: devicePixelRatio,
        coarse: matchMedia('(pointer: coarse)').matches,
        backend: browser.backend,
        transform: getComputedStyle(canvas).transform,
        canvas: box(canvas),
        buffer: { width: canvas.width, height: canvas.height },
        stage: { width: browser.frame.width, height: browser.frame.height },
        screen: { ...browser.screen, safe: { ...browser.screen.safe } },
        orientation: game.orientation,
        safe: { ...game.toStage(game.safe.x, game.safe.y), width: game.safe.width, height: game.safe.height },
        units: browser.unitsPerCssPixel,
        // Where the targets are, on the stage and in the game's units, there and back.
        targets: Object.fromEntries(
          Object.entries(nodes).map(([name, node]) => {
            const own = game.toStage(node.x, node.y),
              back = game.fromStage(own.x, own.y);
            return [name, { ...node.localToGlobal(0, 0), own, off: [back.x - node.x, back.y - node.y] }];
          })
        ),
        puck: puck.localToGlobal(0, 0),
        button: { x, y, width: shown.width, height: shown.height },
        taps: { ...taps },
        pointer: { x: game.pointer.x, y: game.pointer.y, on: game.toStage(game.pointer.x, game.pointer.y) },
        moved: { ...moved },
        axis: { ...game.keys.axis() },
        held: game.keys.down('space'),
        drags: drags.map(step => [...step]),
        screens: screens.map(entry => [...entry]),
        arranged,
        typed,
        editing: view.editing !== undefined,
        field:
          input === null
            ? null
            : {
                ...box(input),
                value: input.value,
                start: input.selectionStart,
                end: input.selectionEnd,
                focused: document.activeElement === input,
                transform: getComputedStyle(input.parentElement).transform
              },
        told: {
          receipts: told.receipts,
          controls: Object.fromEntries(
            (told.controls ?? []).map(({ name, x, y, width, height }) => [name, { x, y, width, height }])
          ),
          safe: told.screen?.safe
        },
        loop: browser.loop.state,
        faults: [...faults]
      };
    },
    dispose: () => game.dispose()
  };
}

/** Everything a settled window is held to: where the canvas, the stage, the safe part and the targets are. */
function checkStanding(state, { orientation, fit, window, finger, turn, covered }) {
  const design = GAMES[orientation],
    expected = standing(orientation, window, finger),
    stand = turn === undefined ? expected : { ...expected, turn },
    // A game that is held as it was, while text is typed, has the space of that turn.
    room = turn === undefined ? stand.room : turn === 0 ? window : { width: window.height, height: window.width },
    scale = Math.min(room.width / design.width, room.height / design.height);
  assert.deepEqual(state.faults, []);
  assert.equal(state.loop, 'running');
  assert.deepEqual(state.window, { width: window.width, height: window.height }, 'the page was laid out wider');
  assert.deepEqual(state.page, [window.width, window.height, 1], 'the page scrolls, or was scaled');
  assert.equal(state.coarse, finger, 'the main pointer');
  const matrix = state.transform === 'none' ? undefined : state.transform.match(/^matrix\((.*)\)$/)[1].split(', ');
  assert.deepEqual(
    matrix?.slice(0, 4).map(value => Number(value) + 0),
    stand.turn === 0 ? undefined : stand.turn === 90 ? [0, 1, -1, 0] : [0, -1, 1, 0],
    'the turn'
  );
  near(state.screen.scale, scale, 1e-9, 'the scale');
  // Measured on the page, which lays its elements out in whole 64ths of a pixel.
  near(state.units, 1 / scale, 1e-3, 'the units of a CSS pixel');
  const { stage } = state;
  near(
    stage,
    fit === 'expand'
      ? { width: room.width / scale, height: room.height / scale }
      : { width: design.width, height: design.height },
    fit === 'expand' ? 1 : 0,
    'the stage'
  );
  assert.equal(state.orientation, room.height > room.width ? 'portrait' : 'landscape');
  // The canvas's rectangle, and its sharpness: as many pixels as the display has where it is shown, or two a unit.
  const long = stage.width * scale,
    short = stage.height * scale,
    size = stand.turn === 0 ? { width: long, height: short } : { width: short, height: long };
  near(
    state.canvas,
    { x: (window.width - size.width) / 2, y: (window.height - size.height) / 2, ...size },
    0.6,
    'the canvas on the page'
  );
  const drawn = Math.min(state.ratio, 2);
  assert.deepEqual(state.buffer, { width: Math.ceil(stage.width * drawn), height: Math.ceil(stage.height * drawn) });
  // The safe part: what of the window is clear, seen from the stage.
  const { top, right, bottom, left } = covered ?? { top: 0, right: 0, bottom: 0, left: 0 },
    corners = [
      onStage(window, stand.turn, stage, scale, left, top),
      onStage(window, stand.turn, stage, scale, window.width - right, window.height - bottom)
    ].map(at => ({
      x: Math.max(0, Math.min(stage.width, at.x)),
      y: Math.max(0, Math.min(stage.height, at.y))
    }));
  near(state.screen.safe, between(...corners), 1.01, 'the safe part');
  near(state.safe, state.screen.safe, 1e-6, "the safe part in the game's units");
  const at = (x, y) => onPage(window, stand.turn, stage, scale, x, y);
  // The targets: at the corners of the safe part, and the same by the game's own arithmetic.
  for (const [name, target] of Object.entries(state.targets)) {
    near(target.own, { x: target.x, y: target.y }, 1e-6, name);
    near(target.off, [0, 0], 1e-6, name + ', from the stage back');
  }
  // What a tool is told of the page: the rectangle of each target, and the safe part.
  const half = (TARGET / 2) * scale;
  for (const [name, target] of Object.entries(state.targets)) {
    const place = at(target.x, target.y);
    near(
      state.told.controls[name],
      { x: place.x - half, y: place.y - half, width: half * 2, height: half * 2 },
      0.75,
      'the tool of ' + name
    );
  }
  const told = corners.map(({ x, y }) => at(x, y));
  near(state.told.safe, between(...told), 1.5, 'the safe part a tool is told');
  return { scale, turn: stand.turn, at };
}

/** The colour of a picture at a place of the page. */
function colourAt(png, window, at) {
  const ratio = png.width / window.width,
    column = Math.min(png.width - 1, Math.max(0, Math.floor(at.x * ratio))),
    row = Math.min(png.height - 1, Math.max(0, Math.floor(at.y * ratio))),
    o = 4 * (row * png.width + column);
  return (png.data[o] << 16) | (png.data[o + 1] << 8) | png.data[o + 2];
}
const channels = colour => [colour >> 16, (colour >> 8) & 255, colour & 255];
function alike(actual, expected, message) {
  const apart = channels(actual).map((value, index) => Math.abs(value - channels(expected)[index]));
  assert.ok(
    Math.max(...apart) <= 6,
    `${message}: #${actual.toString(16).padStart(6, '0')} is not #${expected.toString(16).padStart(6, '0')}`
  );
}
/** Whether each target is drawn where it is expected, the way the game is read: white to its right, black below it. */
function checkDrawn(png, state, window, at) {
  const mark = TARGET / 2 - MARK / 2;
  for (const [name, colour] of Object.entries(TARGETS)) {
    const { x, y } = state.targets[name];
    alike(colourAt(png, window, at(x, y)), colour, name);
    alike(colourAt(png, window, at(x + mark, y)), 0xffffff, name + ', to its right');
    alike(colourAt(png, window, at(x, y + mark)), 0x000000, name + ', below');
  }
}
/** A picture turned a quarter back, as the player sees it who turned the phone. */
function turnedBack(png, turn) {
  const back = new PNG({ width: png.height, height: png.width });
  for (let y = 0; y < back.height; y++)
    for (let x = 0; x < back.width; x++) {
      const from = turn === 90 ? [png.width - 1 - y, x] : [y, png.height - 1 - x],
        source = 4 * (from[1] * png.width + from[0]),
        target = 4 * (y * back.width + x);
      png.data.copy(back.data, target, source, source + 4);
    }
  return back;
}
/** How far two pictures of one size are apart, and how sharp each is: the sum of the steps between its neighbours. */
function comparePictures(one, other) {
  assert.deepEqual([one.width, one.height], [other.width, other.height]);
  let largest = 0,
    apart = 0;
  const steps = [0, 0];
  const at = (png, x, y, channel) => png.data[4 * (y * png.width + x) + channel];
  for (let y = 0; y < one.height; y++)
    for (let x = 0; x < one.width; x++) {
      let difference = 0;
      for (let channel = 0; channel < 3; channel++) {
        difference = Math.max(difference, Math.abs(at(one, x, y, channel) - at(other, x, y, channel)));
        [one, other].forEach((png, index) => {
          if (x > 0) steps[index] += Math.abs(at(png, x, y, channel) - at(png, x - 1, y, channel));
          if (y > 0) steps[index] += Math.abs(at(png, x, y, channel) - at(png, x, y - 1, channel));
        });
      }
      largest = Math.max(largest, difference);
      if (difference > 24) apart++;
    }
  return { largest, apart, share: apart / (one.width * one.height), sharpness: steps[0] / steps[1] };
}
/** The part of each long edge of two pictures of one size that is not the same in both. */
function edgesApart(one, other) {
  const { width, height } = one,
    length = Math.max(width, height);
  return [0, Math.min(width, height) - 1].map(depth => {
    let apart = 0;
    for (let along = 0; along < length; along++) {
      const o = 4 * (width > height ? depth * width + along : along * width + depth);
      if ([0, 1, 2].some(channel => Math.abs(one.data[o + channel] - other.data[o + channel]) > 24)) apart++;
    }
    return apart / length;
  });
}

const pause = milliseconds => new Promise(done => setTimeout(done, milliseconds));
/** Runs a check until it holds, for a page needs frames to settle; what it threw last is what it fails with. */
async function until(run, milliseconds = 15000) {
  const end = Date.now() + milliseconds;
  for (;;) {
    try {
      return await run();
    } catch (error) {
      if (Date.now() > end) throw error;
      await pause(60);
    }
  }
}

/**
 * A page of its own with a game in it, and the hands on it. `notch` says who tells of what the phone's notch covers:
 * the browser, as a page with `viewport-fit=cover` has it, or a tool by `__egretAgent.insets`.
 */
async function openGame({ browser, origin, output, backend, name, orientation, window, ratio, finger, fit, notch }) {
  const context = await browser.newContext({
      viewport: window,
      deviceScaleFactor: ratio,
      hasTouch: finger,
      isMobile: finger
    }),
    page = await context.newPage(),
    cdp = await context.newCDPSession(page),
    faults = [],
    pictures = [];
  page.on('pageerror', error => faults.push(String(error?.message ?? error)));
  page.on('console', message => {
    if (message.type() === 'error') faults.push(message.text());
  });
  let now = window,
    covered;
  const hold = async way => {
    if (notch === undefined) return;
    covered = COVERED[way];
    if (notch === 'browser') await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: covered });
    else await page.evaluate(insets => (globalThis.__egretCovered = insets), covered);
  };
  await page.goto(origin + ROUTE);
  await hold(heldBy(window));
  await page.evaluate(playFixture, [orientation, GAMES[orientation], fit, backend, TARGETS, TARGET, MARK]);
  const state = () => page.evaluate(() => globalThis.__egretOrientation.state());
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const press = async at => {
    if (!finger) return page.mouse.click(at.x, at.y);
    await touch('touchStart', { ...at, id: 1 });
    await touch('touchEnd');
  };
  const shot = async label => {
    const file = path.join(output, `${name}-${label}.png`),
      bytes = await page.screenshot({ path: file, scale: 'device', animations: 'allow', caret: 'initial' });
    pictures.push(file);
    return PNG.sync.read(bytes);
  };
  // What a tool is told is told a few times a second, so a window that has settled is soon told of as it is.
  const settled = turn =>
    until(async () => {
      const seen = await state();
      return { seen, ...checkStanding(seen, { orientation, fit, window: now, finger, turn, covered }) };
    });
  return {
    page,
    cdp,
    pictures,
    faults,
    state,
    touch,
    press,
    shot,
    settled,
    /** Another window: of the phone turned, unless it is said to be held as before, as while its keyboard is open. */
    async resize(next, way = heldBy(next)) {
      await hold(way);
      now = next;
      await page.setViewportSize(next);
    },
    /** Presses each target once with a finger, or the mouse, where it is expected on the page. */
    async pressAll(from) {
      for (const target of Object.keys(TARGETS)) {
        const before = await state(),
          { x, y } = before.targets[target];
        await press(from.at(x, y));
        await until(async () => {
          const after = await state();
          assert.deepEqual(after.taps, { ...before.taps, [target]: before.taps[target] + 1 }, 'a press on ' + target);
          near(after.pointer.on, { x, y }, 1, 'the pointer on ' + target);
          assert.deepEqual(after.faults, []);
        }, 8000);
      }
    },
    close: async () => {
      await page.evaluate(() => globalThis.__egretOrientation?.dispose()).catch(() => {});
      await context.close();
      assert.deepEqual(faults, [], 'the page was told of errors');
    }
  };
}

/** One phone, held one way when the game starts, with everything a player does with it. */
async function phoneCase(world, row, { orientation, window, ratio, fit, notch }) {
  const other = window === UPRIGHT ? SIDE : UPRIGHT;
  const it = await openGame({ ...world, name: row.name, orientation, window, ratio, finger: true, fit, notch });
  row.pictures = it.pictures;
  try {
    const first = await it.settled();
    row.turn = first.turn;
    row.stage = first.seen.stage;
    row.buffer = first.seen.buffer;
    row.canvas = first.seen.canvas;
    checkDrawn(await it.shot('1-open'), first.seen, window, first.at);
    await it.pressAll(first);
    row.steps.push('five targets pressed');

    // A mouse on a phone: where it is, and how far it moved the way the game is seen.
    const { at, scale } = first,
      start = at(200, 150),
      // The canvas begins on a pixel of the screen, up to half a one from where its middle would have it.
      within = 0.5 / ratio / scale + 0.01;
    await it.page.mouse.move(start.x, start.y);
    await until(async () => near((await it.state()).pointer.on, { x: 200, y: 150 }, within, 'the mouse'));
    const { moved } = await it.state();
    await it.page.mouse.move(start.x + 30, start.y + 10);
    await until(async () => {
      const seen = await it.state(),
        by = first.turn === 90 ? { x: 10, y: -30 } : first.turn === -90 ? { x: -10, y: 30 } : { x: 30, y: 10 };
      near({ x: seen.moved.x - moved.x, y: seen.moved.y - moved.y }, by, 0.01, 'the way the mouse went');
      near(seen.pointer.on, { x: 200 + by.x / scale, y: 150 + by.y / scale }, within, 'the mouse, moved');
    });
    row.steps.push('a mouse moved by 30, 10 of the page');

    // A drag along the stage's axes: right, and then down, as the game is seen.
    const from = first.seen.puck,
      to = { x: from.x + 90, y: from.y + 36 };
    await it.touch('touchStart', { ...at(from.x, from.y), id: 1 });
    for (let step = 1; step <= 6; step++)
      await it.touch('touchMove', { ...at(from.x + 15 * step, from.y + 6 * step), id: 1 });
    await it.touch('touchEnd');
    await until(async () => {
      const { puck, drags } = await it.state(),
        end = drags.at(-1);
      assert.equal(end?.[0], 'end');
      near({ x: end[3], y: end[4] }, { x: 90, y: 36 }, 1, 'the whole drag');
      near(puck, to, 1, 'what was dragged');
    });
    row.steps.push('a drag by 90, 36 of the stage');

    // The stick, pushed to the right and then down as the game is seen, with a second finger on the button.
    const middle = first.seen.targets.middle,
      design = GAMES[orientation],
      own = (x, y) => at(middle.x + (x - 0.5) * design.width, middle.y + (y - 0.5) * design.height),
      stick = own(0.25, 0.5),
      button = own(0.75, 0.5),
      pushed = (x, y) => at(middle.x - design.width / 4 + x, middle.y + y);
    await it.touch('touchStart', { ...stick, id: 1 });
    await it.touch('touchMove', { ...pushed(60, 0), id: 1 });
    await until(async () => near((await it.state()).axis, { x: 1, y: 0 }, 0.05, 'the stick to the right'));
    await it.touch('touchMove', { ...pushed(0, 60), id: 1 });
    await until(async () => near((await it.state()).axis, { x: 0, y: 1 }, 0.05, 'the stick down'));
    await it.touch('touchStart', { ...pushed(0, 60), id: 1 }, { ...button, id: 2 });
    await until(async () => assert.equal((await it.state()).held, true, 'the button on the glass'));
    await it.touch('touchEnd');
    await until(async () => {
      const { axis, held } = await it.state();
      near(axis, { x: 0, y: 0 }, 0.01, 'the stick let go');
      assert.equal(held, false);
    });
    row.steps.push('a stick and a button on the glass');

    // Text typed over the canvas.
    const wanted = first.seen.button,
      corner = (x, y) => at(wanted.x + x, wanted.y + y);
    await it.press(corner(wanted.width / 2, wanted.height / 2));
    const lies = state => {
      assert.ok(state.field?.focused, 'no field has the focus');
      near(state.field, between(corner(0, 0), corner(wanted.width, wanted.height)), 0.75, 'the field on the page');
    };
    await until(async () => lies(await it.state()));
    await it.page.keyboard.type('Egret 7');
    await until(async () => assert.equal((await it.state()).field?.value, 'Egret 7'));
    await it.shot('2-typing');
    // A finger near the start of the words puts the caret there, and one near the field's end puts it after them.
    await it.press(corner(4, wanted.height / 2));
    await until(async () => near((await it.state()).field.start, 0, 1, 'the caret at the start'));
    await it.press(corner(wanted.width - 6, wanted.height / 2));
    await until(async () => near((await it.state()).field.start, 7, 0, 'the caret at the end'));
    row.steps.push('seven letters typed, the caret set by a finger');

    // The keyboard of some phones takes half the window: the game stays as it stands.
    const squeezed = { width: window.width, height: Math.round(window.height * 0.45) };
    await it.resize(squeezed, heldBy(window));
    await pause(700);
    const under = await it.settled(first.turn);
    assert.ok(under.seen.field?.focused, 'the field lost the focus');
    row.keyboard = { window: squeezed, turn: under.turn };
    await it.shot('3-keyboard');
    // And while text is typed the phone is turned: the game follows once the typing ends.
    await it.resize(other);
    await pause(700);
    const waiting = await it.settled(first.turn);
    assert.ok(waiting.seen.field?.focused, 'the field lost the focus');
    await it.page.keyboard.press('Enter');
    const after = await it.settled();
    assert.equal(after.seen.typed, 'Egret 7');
    assert.equal(after.seen.field, null);
    assert.notEqual(after.turn, first.turn);
    row.steps.push('held as it stood while the keyboard was open, and turned with the phone once the text was entered');

    // Turned there and back, twice.
    row.turns = [after.turn];
    checkDrawn(await it.shot('4-turned'), after.seen, other, after.at);
    await it.pressAll(after);
    let told = after.seen.screens.length,
      placed = after.seen.arranged;
    for (const [index, next] of [window, other, window].entries()) {
      await it.resize(next);
      const turned = await it.settled();
      row.turns.push(turned.turn);
      assert.ok(turned.seen.screens.length > told, 'the game was not told of the turn');
      assert.ok(turned.seen.arranged > placed, 'the game was not arranged');
      told = turned.seen.screens.length;
      placed = turned.seen.arranged;
      checkDrawn(await it.shot(5 + index + '-turned'), turned.seen, next, turned.at);
      await it.pressAll(turned);
    }
    assert.deepEqual(
      row.turns,
      [other, window, other, window].map(shape => standing(orientation, shape, true).turn)
    );
    row.steps.push('turned there and back twice, five targets pressed each time');
    row.scale = scale;
  } finally {
    await it.close();
  }
}

/** Pictures of one game: turned in one window, and upright in the other, to be the same picture. */
async function picturesCase(world, row, { orientation, ratio, fit }) {
  const wrong = orientation === 'landscape' ? UPRIGHT : SIDE,
    right = wrong === UPRIGHT ? SIDE : UPRIGHT,
    shots = [];
  row.pictures = [];
  for (const [label, window] of [
    ['turned', wrong],
    ['upright', right]
  ]) {
    const it = await openGame({
      ...world,
      name: row.name,
      orientation,
      window,
      ratio,
      finger: true,
      fit,
      notch: 'browser'
    });
    try {
      const { turn, seen } = await it.settled();
      shots.push({ turn, png: await it.shot(label), buffer: seen.buffer, stage: seen.stage, safe: seen.screen.safe });
      row.pictures.push(...it.pictures);
    } finally {
      await it.close();
    }
  }
  const [turned, upright] = shots;
  assert.deepEqual([turned.turn, upright.turn], [GAMES[orientation].turn, 0]);
  assert.deepEqual([turned.stage, turned.buffer, turned.safe], [upright.stage, upright.buffer, upright.safe]);
  const back = turnedBack(turned.png, turned.turn);
  await writeFile(path.join(world.output, row.name + '-turned-back.png'), PNG.sync.write(back));
  row.compared = comparePictures(back, upright.png);
  assert.ok(row.compared.share < 0.01, 'the turned picture is another: ' + JSON.stringify(row.compared));
  assert.ok(Math.abs(row.compared.sharpness - 1) < 0.02, 'the turned picture is blurred, or drawn otherwise');
  // Painted a pixel beside its place, a canvas as wide as the glass would leave a line of the page at an edge of it.
  row.edges = edgesApart(back, upright.png);
  assert.ok(Math.max(...row.edges) < 0.1, 'a line of the page is seen at an edge: ' + row.edges);
}

/** In the page: an interface of one field, which the managed text editor opens over the canvas. */
async function editorFixture([orientation, design, backend, configPath]) {
  const {
    createBrowserGame,
    createUiRoot,
    createUiTextEditor,
    createParagraphCache,
    createCanvasKitFontSetProvider,
    createBrowserEditorFontProvider,
    createBrowserTextEditor,
    createManifestFontContentLoader,
    admitResourceManifest
  } = Object.assign(
    {},
    ...(await Promise.all(
      [
        '@egret/engine/web/game',
        '@egret/engine/ui',
        '@egret/engine/ui/editing',
        '@egret/engine/paragraph',
        '@egret/engine/web/paragraph',
        '@egret/engine/web/editing',
        '@egret/engine/web/resources',
        '@egret/contracts/resources'
      ].map(name => import(name))
    ))
  );
  const faults = [],
    fault = error => faults.push(String(error?.code ?? '') + ' ' + String(error?.message ?? error)),
    holder = document.createElement('div'),
    canvas = document.createElement('canvas');
  holder.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;overflow:hidden';
  canvas.style.display = 'block';
  holder.append(canvas);
  document.body.append(holder);
  const game = await createBrowserGame({
      canvas,
      ...design,
      fit: 'expand',
      orientation,
      backend,
      clearColor: 0x1b2836,
      onError: fault
    }),
    { engine, scope } = game,
    read = async url => (await fetch(url)).json();
  const base = new URL('./', new URL(configPath, location.origin + '/')).href,
    config = await read('/' + configPath),
    vendor = '/examples/paragraph-panel/vendor/',
    canvasKit = await globalThis.CanvasKitInit({ locateFile: () => vendor + 'runtime/layout-r1/canvaskit.wasm' }),
    paragraphs = createCanvasKitFontSetProvider({
      canvasKit,
      buildIdentity: (await read(vendor + 'manifest.json')).runtime.buildIdentity
    }),
    transport = createManifestFontContentLoader(
      engine,
      admitResourceManifest(await read(new URL(config.manifestPath, base))).value,
      { baseUrl: base, deadlineMs: 30000 }
    ),
    fonts = await createBrowserEditorFontProvider({ engine, scope, paragraphProvider: paragraphs }).load(
      scope,
      transport.loader,
      config.initial
    );
  let bridge,
    publishing = Promise.resolve();
  // The field's content has another revision once its text was changed, and the tree names the one to show.
  const tree = () => ({
    kind: 'column',
    id: 'form',
    children: [{ kind: 'leaf', id: 'field', content: editor.content }]
  });
  const publish = () =>
    (publishing = publishing.then(async () => {
      root.setTree(tree());
      for (;;) {
        const prepared = await root.prepare();
        if (prepared.status !== 'pending') {
          root.commit(prepared);
          bridge?.sync();
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }, fault));
  const editor = createUiTextEditor({
    engine,
    scope,
    cache: createParagraphCache(engine.assets, { provider: paragraphs, maxImageBytes: 33554432 }),
    mode: 'multiline',
    value: 'Egret 7',
    minHeight: 160,
    style: {
      fontSet: fonts.key,
      fontFamilies: fonts.fontFamilies,
      fontSize: 40,
      lineHeight: 56,
      locale: 'und',
      direction: 'ltr',
      fillColor: 0xffffff,
      backgroundColor: 0x29415a
    },
    onChange: () => void publish()
  });
  const root = createUiRoot({
    engine,
    scope,
    id: 'orientation-form',
    viewport: { width: 440, height: 240 },
    origin: { x: 70, y: 50 },
    density: 2,
    tree: tree()
  });
  await publish();
  bridge = createBrowserTextEditor({
    editor,
    root,
    target: { kind: 'leaf', id: 'field' },
    canvas,
    fonts,
    logicalWidth: game.frame.width,
    logicalHeight: game.frame.height,
    label: 'Name',
    onError: fault
  });
  game.onScreenChange(({ width, height }) => bridge.sync({ width, height }));
  const box = element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  };
  globalThis.__egretOrientation = {
    open: () => bridge.activate(),
    async finish() {
      bridge.finish();
      await publish();
    },
    state() {
      const field = document.querySelector('[data-egret-text-editor]');
      return {
        faults: [...faults],
        value: editor.snapshot().value,
        canvas: box(canvas),
        transform: getComputedStyle(canvas).transform,
        stage: { width: game.frame.width, height: game.frame.height },
        scale: game.screen.scale,
        field:
          field === null
            ? null
            : {
                ...box(field),
                transform: getComputedStyle(field).transform,
                focused: document.activeElement === field
              }
      };
    },
    dispose: () => game.dispose()
  };
}

/** The managed text editor: its field is at one place of the stage, however the phone is held, and reads along it. */
async function editorCase(world, row, { orientation, configPath }) {
  const wrong = orientation === 'landscape' ? UPRIGHT : SIDE,
    right = wrong === UPRIGHT ? SIDE : UPRIGHT,
    shots = {};
  let place;
  row.pictures = [];
  for (const [label, window] of [
    ['upright', right],
    ['turned', wrong]
  ]) {
    const context = await world.browser.newContext({
        viewport: window,
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true
      }),
      page = await context.newPage(),
      errors = [];
    page.on('pageerror', error => errors.push(String(error?.message ?? error)));
    const state = () => page.evaluate(() => globalThis.__egretOrientation.state());
    /** Holds the open field to its place on the stage in this window, by this file's own way from there to the page. */
    const holds = (size, turn) =>
      until(async () => {
        const seen = await state(),
          { stage, scale, field } = seen;
        assert.deepEqual(seen.faults, []);
        assert.equal(field?.focused, true, 'the field has the focus');
        const [a, b, c, d] = field.transform
          .match(/^matrix\((.*)\)$/)[1]
          .split(', ')
          .map(Number);
        near(
          [a, b, c, d],
          turn === 0 ? [scale, 0, 0, scale] : turn === 90 ? [0, scale, -scale, 0] : [0, -scale, scale, 0],
          2e-3,
          'the lines of the field'
        );
        if (place === undefined) {
          assert.equal(turn, 0);
          place = {
            x: (field.x - seen.canvas.x) / scale,
            y: (field.y - seen.canvas.y) / scale,
            width: field.width / scale,
            height: field.height / scale
          };
          assert.ok(place.x >= 70 && place.y >= 50 && place.width > 400, 'the field is in the form');
        }
        near(
          field,
          between(
            onPage(size, turn, stage, scale, place.x, place.y),
            onPage(size, turn, stage, scale, place.x + place.width, place.y + place.height)
          ),
          1,
          'the field on the page'
        );
        return seen;
      }, 8000);
    const turn = label === 'turned' ? GAMES[orientation].turn : 0;
    try {
      await page.goto(world.origin + ROUTE);
      await page.addScriptTag({ url: '/examples/paragraph-panel/vendor/runtime/layout-r1/canvaskit.js' });
      await page.evaluate(editorFixture, [orientation, GAMES[orientation], world.backend, configPath]);
      await page.evaluate(() => globalThis.__egretOrientation.open());
      await holds(window, turn);
      await page.keyboard.press('End');
      await page.keyboard.insertText(' 转过来 0123');
      assert.equal((await holds(window, turn)).value, 'Egret 7 转过来 0123');
      const file = path.join(world.output, `${row.name}-${label}.png`);
      shots[label] = PNG.sync.read(await page.screenshot({ path: file, scale: 'device', animations: 'allow' }));
      row.pictures.push(file);
      row.steps.push(label + ': opened and typed in');
      if (turn === 0) continue;
      // The phone is turned while the field is open: the game stays as it stands until the field is closed.
      await page.setViewportSize(right);
      await holds(right, turn);
      await page.evaluate(() => globalThis.__egretOrientation.finish());
      await until(async () => {
        const seen = await state();
        assert.deepEqual([seen.faults, seen.field, seen.transform], [[], null, 'none']);
      }, 8000);
      await page.evaluate(() => globalThis.__egretOrientation.open());
      assert.equal((await holds(right, 0)).value, 'Egret 7 转过来 0123');
      row.steps.push('turned while open, and followed once closed');
    } finally {
      await page.evaluate(() => globalThis.__egretOrientation?.dispose()).catch(() => {});
      await context.close();
      assert.deepEqual(errors, [], 'the page was told of errors');
    }
  }
  const back = turnedBack(shots.turned, GAMES[orientation].turn);
  await writeFile(path.join(world.output, row.name + '-turned-back.png'), PNG.sync.write(back));
  row.compared = comparePictures(back, shots.upright);
  assert.ok(row.compared.share < 0.01, 'the turned picture is another: ' + JSON.stringify(row.compared));
}

/** In the page: a browser game with one fit, and a mark at places of the page that this file worked out. */
async function browserFixture([options, marks, extras]) {
  const { createBrowserGame } = await import('@egret/engine/web/game');
  const { Sprite, Rectangle } = await import('@egret/engine');
  document.body.replaceChildren();
  const holder = document.createElement('div'),
    canvas = document.createElement('canvas');
  // But for "cover", whose picture is larger than the element, nothing cuts off what reaches out of it: a turned canvas
  // is to leave the page as wide as it was.
  holder.style.cssText =
    'position:absolute;left:0;top:0;width:100vw;height:100vh' + (options.fit === 'cover' ? ';overflow:hidden' : '');
  canvas.style.cssText = 'display:block;touch-action:none' + (extras.css ?? '');
  holder.append(canvas);
  document.body.append(holder);
  const faults = [],
    told = [];
  const game = await createBrowserGame({
    canvas,
    clearColor: 0x1b2836,
    pointer: true,
    hover: true,
    stats: extras.stats === true,
    fitTo: holder,
    onError: error => faults.push(String(error?.code ?? '') + ' ' + String(error?.message ?? error)),
    ...options
  });
  let projection, semantics;
  const nodes = marks.map(({ x, y, size, colour }, index) => {
    const mark = game.scope.use(new Sprite());
    mark.graphics
      .beginFill(colour)
      .drawRect(-size / 2, -size / 2, size, size)
      .endFill();
    mark.hitArea = new Rectangle(-size / 2, -size / 2, size, size);
    mark.x = x;
    mark.y = y;
    const { events } = game.pointer,
      tell =
        kind =>
        ({ payload }) => {
          told.push([kind, index, payload.globalX, payload.globalY]);
        };
    mark.touchEnabled = true;
    mark.on(events.begin, tell('begin'));
    mark.on(events.tap, tell('tap'));
    return game.stage.addChild(mark);
  });
  game.hover.observe(({ kind, target, point }) => {
    if (kind === 'enter' && nodes.includes(target))
      told.push(['enter', nodes.indexOf(target), point.globalX, point.globalY]);
  });
  if (extras.semantics === true) {
    const { createUiSemantics } = await import('@egret/engine/ui/semantics'),
      { createBrowserSemantics } = await import('@egret/engine/web/semantics');
    semantics = createUiSemantics();
    const [first] = marks;
    semantics.add({
      id: 'first',
      role: 'button',
      describe: () => ({
        name: 'First',
        bounds: { x: first.x - first.size / 2, y: first.y - first.size / 2, width: first.size, height: first.size }
      })
    });
    semantics.publish();
    projection = createBrowserSemantics({ semantics, canvas, width: game.frame.width, height: game.frame.height });
  }
  const box = element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  };
  globalThis.__egretFits = {
    state: () => ({
      window: { width: innerWidth, height: innerHeight },
      page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight, visualViewport.scale],
      transform: getComputedStyle(canvas).transform,
      canvas: box(canvas),
      stage: { width: game.frame.width, height: game.frame.height },
      buffer: { width: canvas.width, height: canvas.height },
      told: told.map(entry => [...entry]),
      faults: [...faults],
      stats: game.stats === undefined ? null : { ...box(game.stats.element), frames: game.stats.snapshot().fps },
      semantic: projection === undefined ? null : box(projection.elementOf('first'))
    }),
    toStage: (x, y) => game.toStage(x, y),
    dispose: async () => {
      projection?.dispose();
      await game.dispose();
      return { transform: canvas.style.transform, least: canvas.style.minWidth };
    }
  };
}

/** The stage of a fit in a room, and how large a unit of it is on the page. */
function planned(fit, design, room) {
  const wide = room.width / design.width,
    tall = room.height / design.height;
  if (fit === 'stretch') return { stage: design, x: wide, y: tall };
  if (fit === 'cover') return { stage: design, x: Math.max(wide, tall), y: Math.max(wide, tall) };
  if (fit === 'contain') return { stage: design, x: Math.min(wide, tall), y: Math.min(wide, tall) };
  const scale =
    fit === 'fixedWidth'
      ? wide
      : fit === 'fixedHeight'
        ? tall
        : fit === 'fixedWide'
          ? Math.max(wide, tall)
          : Math.min(wide, tall);
  return {
    stage: { width: Math.round(room.width / scale), height: Math.round(room.height / scale) },
    x: scale,
    y: scale
  };
}
const FITS = ['contain', 'expand', 'fixedWidth', 'fixedHeight', 'fixedNarrow', 'fixedWide', 'cover', 'stretch'];

/** Every fit of `createBrowserGame` in the window of the other shape: what is drawn, pressed and hovered over where. */
async function fitsCase(world, row, { orientation }) {
  const { browser, origin, output, backend } = world,
    design = { width: GAMES[orientation].width, height: GAMES[orientation].height },
    window = orientation === 'landscape' ? UPRIGHT : SIDE,
    { turn, room } = standing(orientation, window, true);
  const context = await browser.newContext({ viewport: window, deviceScaleFactor: 2, hasTouch: true, isMobile: true }),
    page = await context.newPage(),
    cdp = await context.newCDPSession(page),
    colours = Object.values(TARGETS);
  row.fits = {};
  row.pictures = [];
  const state = () => page.evaluate(() => globalThis.__egretFits.state());
  try {
    await page.goto(origin + ROUTE);
    for (const fit of FITS) {
      const { stage, x: across, y: down } = planned(fit, design, room),
        wide = stage.width * across,
        tall = stage.height * down,
        [w, h] = [tall, wide],
        shown = {
          left: Math.max(0, (window.width - w) / 2),
          top: Math.max(0, (window.height - h) / 2),
          right: Math.min(window.width, (window.width + w) / 2),
          bottom: Math.min(window.height, (window.height + h) / 2)
        };
      // Four places near the corners of what is seen of the canvas, and its middle, on the page and on the stage.
      const places = [
        [shown.left + 24, shown.top + 24],
        [shown.right - 24, shown.top + 24],
        [shown.left + 24, shown.bottom - 24],
        [shown.right - 24, shown.bottom - 24],
        [(shown.left + shown.right) / 2, (shown.top + shown.bottom) / 2]
      ].map(([x, y]) => {
        const right = x - window.width / 2,
          below = y - window.height / 2,
          [along, over] = turn === 90 ? [below, -right] : [-below, right];
        return { x, y, stage: { x: along / across + stage.width / 2, y: over / down + stage.height / 2 } };
      });
      await page.evaluate(browserFixture, [
        { ...design, fit, orientation, backend },
        places.map((place, index) => ({ ...place.stage, size: 40, colour: colours[index] })),
        {}
      ]);
      const seen = await until(async () => {
        const now = await state();
        assert.deepEqual(now.faults, []);
        assert.deepEqual(now.window, window);
        assert.deepEqual(now.page, [window.width, window.height, 1], fit + ': the page grew');
        assert.match(now.transform, turn === 90 ? /^matrix\(0, 1, -1, 0/ : /^matrix\(0, -1, 1, 0/, fit);
        near(now.stage, stage, 1, fit + ', the stage');
        near(
          now.canvas,
          { x: (window.width - w) / 2, y: (window.height - h) / 2, width: w, height: h },
          // It begins on a pixel of the screen, of which two are one of the page. A stage that fills the window is whole
          // units: up to one unit less than the window, or more.
          (stage === design ? 0 : across) + 0.3,
          fit + ', the canvas'
        );
        return now;
      });
      const png = await until(async () => {
        const file = path.join(output, `${row.name}-${fit}.png`),
          picture = PNG.sync.read(await page.screenshot({ path: file, scale: 'device' }));
        places.forEach((place, index) =>
          alike(colourAt(picture, window, place), colours[index], `${fit}, mark ${index}`)
        );
        return file;
      });
      row.pictures.push(png);
      for (const [index, place] of places.entries()) {
        near(
          await page.evaluate(([x, y]) => globalThis.__egretFits.toStage(x, y), [place.x, place.y]),
          place.stage,
          1,
          fit + ', toStage'
        );
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: place.x, y: place.y, id: 1 }]
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.mouse.move(place.x + 2, place.y + 2);
        await until(async () => {
          const { told, faults } = await state();
          assert.deepEqual(faults, []);
          for (const kind of ['begin', 'tap', 'enter']) {
            const entry = told.find(one => one[0] === kind && one[1] === index);
            assert.ok(entry, `${fit}: nothing told of ${kind} at mark ${index}`);
            near({ x: entry[2], y: entry[3] }, place.stage, 4, `${fit}, ${kind} at mark ${index}`);
          }
        }, 8000);
        await page.mouse.move(0.5, 0.5);
      }
      const { buffer } = await state(),
        left = await page.evaluate(() => globalThis.__egretFits.dispose());
      assert.deepEqual(left, { transform: '', least: '' }, 'the page has its canvas back as it was');
      row.fits[fit] = { stage: seen.stage, canvas: seen.canvas, buffer };
    }
    // What the engine lays over the canvas: the panel of numbers, and the element of a control for a screen reader.
    {
      const place = { x: 300, y: 200 },
        half = 20;
      await page.evaluate(browserFixture, [
        { ...design, fit: 'expand', orientation, backend },
        [{ ...place, size: half * 2, colour: colours[0] }],
        { stats: true, semantics: true }
      ]);
      await until(async () => {
        const { stats, semantic, stage } = await state(),
          scale = Math.min(room.width / design.width, room.height / design.height),
          first = onPage(window, turn, stage, scale, 0, 0),
          centre = onPage(window, turn, stage, scale, place.x, place.y);
        // The panel begins at the stage's first corner, and is as high on the page as a line of it is long.
        assert.ok(stats.height > stats.width / 2 && stats.width > 0, 'the panel has drawn nothing yet');
        near(turn === 90 ? stats.x + stats.width : stats.x, first.x, 0.75, 'the panel');
        near(turn === 90 ? stats.y : stats.y + stats.height, first.y, 0.75, 'the panel');
        near(
          semantic,
          {
            x: centre.x - half * scale,
            y: centre.y - half * scale,
            width: half * 2 * scale,
            height: half * 2 * scale
          },
          0.75,
          'the element of a control'
        );
      });
      const file = path.join(output, row.name + '-over.png');
      await page.screenshot({ path: file, scale: 'device' });
      row.pictures.push(file);
      await page.evaluate(() => globalThis.__egretFits.dispose());
    }
    // `none` leaves the canvas as the page has it, and so does any game without an orientation.
    for (const [fit, given] of [
      ['none', { orientation }],
      ['contain', {}]
    ]) {
      await page.evaluate(browserFixture, [
        { ...design, fit, backend, ...given },
        [{ x: design.width / 2, y: design.height / 2, size: 40, colour: colours[0] }],
        { css: fit === 'none' ? ';width:300px;height:170px' : '' }
      ]);
      const now = await state();
      assert.equal(now.transform, 'none');
      if (fit === 'none') near(now.canvas, { x: 0, y: 0, width: 300, height: 170 }, 0, 'the page has the canvas');
      await page.evaluate(() => globalThis.__egretFits.dispose());
    }
    // A turn that is the page's own is refused as it always was, with the same words.
    const refused = await page.evaluate(
      async ([options, fixture]) => {
        const run = new Function('return ' + fixture)();
        return run([options, [], { css: ';width:300px;height:170px;transform:rotate(90deg)' }]).then(
          () => 'made',
          error => error.code + ': ' + error.message
        );
      },
      [{ ...design, fit: 'none', backend }, browserFixture.toString()]
    );
    assert.match(refused, /^POINTER_INPUT_SURFACE_INVALID/);
    assert.match(refused, /rotates, skews or mirrors it; only moving and positive scaling are supported/);
    row.refused = refused;
  } finally {
    await context.close();
  }
}

/** Beside a mouse: upright whatever the window's shape, in the largest box of the design's shape. */
async function desktopCase(world, row, { orientation, window, fit }) {
  const it = await openGame({ ...world, name: row.name, orientation, window, ratio: 1, finger: false, fit });
  row.pictures = it.pictures;
  try {
    const first = await it.settled();
    assert.equal(first.turn, 0);
    row.canvas = first.seen.canvas;
    row.stage = first.seen.stage;
    row.gamePlace = { left: first.seen.screen.left, top: first.seen.screen.top };
    checkDrawn(await it.shot('open'), first.seen, window, first.at);
    await it.pressAll(first);
    row.steps.push('five targets clicked');
  } finally {
    await it.close();
  }
}

async function main() {
  const [playwright, output, chrome, backend = 'webgl2', renderer = 'software', asked = PARTS.join(',')] =
      process.argv.slice(2),
    parts = asked.split(',');
  assert(
    [playwright, output, chrome].every(value => value && path.isAbsolute(value)) &&
      ['webgl2', 'webgpu'].includes(backend) &&
      ['software', 'hardware'].includes(renderer) &&
      parts.every(part => PARTS.includes(part)),
    'Usage: node examples/play/verify-orientation.mjs <absolute Playwright index.mjs> <new absolute output dir> ' +
      `<absolute Chromium> [webgl2|webgpu] [software|hardware] [${PARTS.join(',')}]`
  );
  await mkdir(output);
  const { server, origin } = await createServer(),
    receipt = {
      input: 'Chromium CDP-injected touch on ' + process.platform,
      backend,
      renderer,
      passing: false,
      cases: []
    };
  let browser;
  const run = async (name, body) => {
    const row = { name, status: 'INCOMPLETE', steps: [] },
      begun = Date.now();
    receipt.cases.push(row);
    try {
      await body(row);
      row.status = 'PASS';
    } catch (error) {
      row.status = 'FAIL';
      row.failure = String(error?.stack ?? error);
    }
    row.seconds = Math.round((Date.now() - begun) / 100) / 10;
    console.log(row.status, name, row.seconds + 's', row.failure?.split('\n').slice(0, 3).join(' | ') ?? '');
  };
  try {
    const { chromium } = await import(pathToFileURL(playwright).href);
    browser = await chromium.launch({
      executablePath: chrome,
      args: [
        '--no-proxy-server',
        '--ignore-gpu-blocklist',
        ...(renderer === 'hardware'
          ? ['--enable-gpu', ...(backend === 'webgpu' ? ['--enable-unsafe-webgpu'] : [])]
          : [
              '--use-angle=swiftshader',
              '--enable-unsafe-swiftshader',
              ...(backend === 'webgpu'
                ? [
                    '--enable-unsafe-webgpu',
                    '--use-webgpu-adapter=swiftshader',
                    '--enable-features=Vulkan',
                    '--use-vulkan=swiftshader'
                  ]
                : [])
            ])
      ]
    });
    receipt.browser = browser.version();
    const world = { browser, origin, output, backend };
    for (const ratio of [2, 3])
      if (parts.includes('phone-' + ratio))
        for (const window of [UPRIGHT, SIDE])
          for (const orientation of Object.keys(GAMES))
            await run(`phone-${window.width}x${window.height}@${ratio}-${orientation}`, row =>
              phoneCase(world, row, {
                orientation,
                window,
                ratio,
                fit: ratio === 2 ? 'expand' : 'contain',
                notch: ratio === 2 ? 'browser' : 'tool'
              })
            );
    if (parts.includes('pictures'))
      for (const orientation of Object.keys(GAMES))
        for (const [ratio, fit] of [
          [2, 'expand'],
          [3, 'expand'],
          [2, 'contain']
        ])
          await run(`pictures-${orientation}@${ratio}-${fit}`, row =>
            picturesCase(world, row, { orientation, ratio, fit })
          );
    if (parts.includes('editor')) {
      const fonts = await authorFontExample();
      try {
        for (const orientation of Object.keys(GAMES))
          await run(`editor-${orientation}`, row =>
            editorCase(world, row, { orientation, configPath: fonts.configPath })
          );
      } finally {
        await rm(fonts.runRoot, { recursive: true });
      }
    }
    if (parts.includes('fits'))
      for (const orientation of Object.keys(GAMES))
        await run(`fits-${orientation}`, row => fitsCase(world, row, { orientation }));
    if (parts.includes('desktop'))
      for (const window of [
        { width: 1440, height: 900 },
        { width: 600, height: 900 }
      ])
        for (const orientation of Object.keys(GAMES))
          for (const fit of ['expand', 'contain'])
            await run(`desktop-${window.width}x${window.height}-${orientation}-${fit}`, row =>
              desktopCase(world, row, { orientation, window, fit })
            );
    receipt.passing = receipt.cases.length > 0 && receipt.cases.every(row => row.status === 'PASS');
  } catch (error) {
    receipt.failure = String(error?.stack ?? error);
    console.log(receipt.failure);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
    await writeFile(path.join(output, 'orientation.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    console.log(
      JSON.stringify({
        backend,
        renderer,
        browser: receipt.browser,
        passing: receipt.passing,
        passed: receipt.cases.filter(row => row.status === 'PASS').length,
        cases: receipt.cases.length
      })
    );
    if (!receipt.passing) process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
