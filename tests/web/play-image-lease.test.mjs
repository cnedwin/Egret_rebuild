// SPDX-License-Identifier: Apache-2.0
// UNIT: when the sprite that `game.image` gives lets go of the texture of its picture. The game is a Play session on a
// genuine createBrowserGame with test-owned GL ports, pumped by the test as a host pumps one. The only private import
// is the built packages/engine/dist/web/play/BrowserPlay.js, for createPlaySession, which play() and the RSDK hosts
// share. A local server gives the picture and the test-owned page stand-in decodes it, as the game texture cases of
// tests/web/browser-game.test.mjs do. A texture the game let go is fetched again when it is next asked for and one it
// still holds is not, so the server's count of requests tells which. One case also draws a frame on those ports as the
// loop draws one, to show that a picture still shown kept its texture. No browser runs: the browser's own fetch cache
// and the GPU textures are not observed.
//
// The last cases are about `frameRate` and `renderMode` in Play. They are here because this file alone may start a Play
// session without a page. Their loop is the engine's own, through its public entry, on a display that the test presents.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Sprite } from '@egret/engine';
import { cacheAsBitmap } from '@egret/engine/display';
import { createShader2D, createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { createBrowserGame } from '@egret/engine/web/game';
import { createBrowserFrameLoop } from '@egret/engine/web/loop';
import { createSkinUi } from '@egret/engine/web/skin';
import { createPlaySession } from '../../packages/engine/dist/web/play/BrowserPlay.js';
import { controlledFixture, STRUCTURAL_RGBA } from '../resources/browser-png-fixture.mjs';
import { glPorts } from '../fixtures/gl-shared-rendering.mjs';

/** Puts the page stand-in under these global names for one test, and what was there back after it. */
function stand(t, globals) {
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
}

/**
 * A Play session on a page stand-in, whose frames come from the loop that `createLoop` gives; `heard` gets its listeners.
 * `ports` is what the driver does.
 */
async function playSession(t, createLoop, options = {}, heard = {}, ports = glPorts()) {
  const fixture = controlledFixture();
  const document = { body: { appendChild() {} }, createElement: () => fixture.makeCanvas() };
  stand(t, {
    document,
    window: { document, createImageBitmap: fixture.ports.decode.bind(fixture.ports) },
    ImageBitmap: class {
      close() {}
    }
  });
  const { canvas } = ports;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 128, height: 64 });
  const browser = await createBrowserGame({
    canvas,
    width: 128,
    height: 64,
    pixelRatio: 1,
    backend: 'webgl2',
    autoStart: false,
    pointer: false,
    keyboard: false,
    ...(options.renderMode === undefined ? {} : { renderMode: options.renderMode })
  });
  // The host's surface and window: nothing comes from them but what a test gives to their listeners.
  const surface = {
    width: 128,
    height: 64,
    clientWidth: 128,
    clientHeight: 64,
    getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 128, bottom: 64, width: 128, height: 64 }),
    addEventListener: (type, listener) => void (heard[type] = listener),
    removeEventListener() {}
  };
  const saved = new Map();
  const game = await createPlaySession(
    { width: 128, height: 64, ...options },
    {
      game: browser,
      surface,
      events: surface,
      storage: { getItem: name => saved.get(name) ?? null, setItem: (name, value) => saved.set(name, value) },
      createLoop
    }
  );
  t.after(() => game.dispose());
  return game;
}

/** A Play session that the test steps, and how often the server was asked for each picture. */
async function imageGame(t, options) {
  const asked = new Map();
  const server = createServer((request, response) => {
    asked.set(request.url, (asked.get(request.url) ?? 0) + 1);
    response.end(Buffer.from(STRUCTURAL_RGBA));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  let hooks,
    state = 'idle',
    seconds = 0;
  const game = await playSession(
    t,
    given => {
      hooks = given;
      return {
        get state() {
          return state;
        },
        start() {
          if (state !== 'closed') state = 'running';
        },
        stop() {
          if (state !== 'closed') state = 'idle';
        },
        dispose() {
          state = 'closed';
        }
      };
    },
    options
  );
  assert.equal(state, 'running');
  return {
    game,
    /** One step of the game, at the end of which what `game.remove` took off is ended. */
    step() {
      seconds += 1 / 60;
      hooks.engine.advanceTime(seconds);
      hooks.update();
    },
    /** One frame drawn as the loop draws it: what the stage shows is captured, its textures included. */
    draw: () => hooks.engine.renderSharedFrame(hooks.frame()),
    address: name => 'http://127.0.0.1:' + server.address().port + '/' + name + '.png',
    fetched: name => asked.get('/' + name + '.png') ?? 0
  };
}

test('PI01 a picture let go is fetched again when asked for, and one still held is not', async t => {
  const { game, step, address, fetched } = await imageGame(t);
  const first = await game.image(address('a'));
  const second = await game.image(address('a'));
  assert.equal(fetched('a'), 1);
  // One of two pictures of an address removed: the other still holds the texture.
  game.remove(second);
  step();
  assert.equal(second.isDisposed, true);
  await game.image(address('a'));
  assert.equal(fetched('a'), 1);
  assert.equal(first.isDisposed, false);
  // A picture removed itself lets go at once, before the step ends it.
  const alone = await game.image(address('b'));
  game.remove(alone);
  assert.equal(alone.isDisposed, false);
  await game.image(address('b'));
  assert.equal(fetched('b'), 2);
});

test('PI02 a picture in a sprite that is removed lets go of its texture when that sprite ends', async t => {
  const { game, step, address, fetched } = await imageGame(t);
  const group = game.sprite();
  const picture = await game.image(address('a'), { layer: group });
  assert.equal(picture.parent, group);
  game.remove(group);
  step();
  assert.equal(picture.isDisposed, true);
  await game.image(address('a'));
  assert.equal(fetched('a'), 2);
});

test('PI03 a restart lets go of the pictures in the sprites of the round', async t => {
  const { game, address, fetched } = await imageGame(t);
  const group = game.sprite(undefined, game.ui);
  const picture = await game.image(address('a'), { layer: game.sprite(undefined, group) });
  await game.restart();
  assert.equal(picture.isDisposed, true);
  await game.image(address('a'));
  assert.equal(fetched('a'), 2);
});

test('PI04 a picture in a sprite that is ended with dispose lets go of its texture', async t => {
  const { game, address, fetched } = await imageGame(t);
  const group = game.sprite();
  await game.image(address('a'), { layer: group });
  group.dispose();
  await game.image(address('a'));
  assert.equal(fetched('a'), 2);
});

// Break caught: a sprite that play did not make took the picture off when it was disposed and did not end it, so the
// texture stayed until the game ended.
test('PI05 a picture in a plain sprite ends with it and lets go of its texture', async t => {
  const { game, address, fetched } = await imageGame(t);
  const layer = game.world.addChild(new Sprite());
  const picture = await game.image(address('a'), { layer });
  const bitmap = picture.getChildAt(0);
  assert.equal(picture.parent, layer);
  layer.dispose();
  assert.equal(picture.isDisposed, true);
  assert.equal(bitmap.isDisposed, true);
  await game.image(address('a'));
  assert.equal(fetched('a'), 2);
});

test('PI06 a picture in a sprite of another scope ends with it when that scope closes', async t => {
  const { game, address, fetched } = await imageGame(t);
  const level = game.engine.createScope();
  const layer = game.world.addChild(level.use(new Sprite()));
  const picture = await game.image(address('a'), { layer });
  level.dispose();
  assert.equal(layer.isDisposed, true);
  assert.equal(picture.isDisposed, true);
  await game.image(address('a'));
  assert.equal(fetched('a'), 2);
});

test('PI07 a restart lets go of the pictures in the plain sprites of the round', async t => {
  const { game, address, fetched } = await imageGame(t);
  const layer = game.world.addChild(new Sprite());
  const picture = await game.image(address('a'), { layer });
  // A plain sprite in a sprite of play, and one in a plain sprite.
  await game.image(address('b'), { layer: game.sprite().addChild(new Sprite()) });
  await game.image(address('c'), { layer: layer.addChild(new Sprite()) });
  await game.restart();
  assert.equal(picture.isDisposed, true);
  for (const name of ['a', 'b', 'c']) await game.image(address(name));
  assert.deepEqual(['a', 'b', 'c'].map(fetched), [2, 2, 2]);
});

test('PI08 a picture taken out of a sprite before it ends keeps its texture and is shown again', async t => {
  const { game, address, fetched } = await imageGame(t);
  const level = game.engine.createScope();
  const layer = game.world.addChild(level.use(new Sprite())),
    plain = game.world.addChild(new Sprite());
  const moved = await game.image(address('a'), { layer }),
    kept = await game.image(address('b'), { layer: plain });
  // Moved to another layer, and taken off and put back after the sprite that held it ended.
  game.ui.addChild(moved);
  plain.removeChild(kept);
  level.dispose();
  plain.dispose();
  game.world.addChild(kept);
  assert.deepEqual([moved.isDisposed, kept.isDisposed], [false, false]);
  assert.deepEqual([moved.parent, kept.parent], [game.ui, game.world]);
  const again = [await game.image(address('a')), await game.image(address('b'))];
  assert.deepEqual([fetched('a'), fetched('b')], [1, 1]);
  // Removed with game.remove, they let go at once, as pictures in a layer of play do.
  for (const picture of [moved, kept, ...again]) game.remove(picture);
  await game.image(address('a'));
  await game.image(address('b'));
  assert.deepEqual([fetched('a'), fetched('b')], [2, 2]);
});

// Break caught: the sprite let go of the texture while the game still showed its picture elsewhere, and the next frame
// failed on the texture let go.
test('PI09 a picture the game put elsewhere keeps its texture when the sprite it came from ends', async t => {
  const { game, draw, address, fetched } = await imageGame(t);
  const group = game.sprite();
  const picture = await game.image(address('a'), { layer: group });
  const bitmap = game.world.addChild(picture.getChildAt(0));
  group.dispose();
  assert.deepEqual([picture.isDisposed, bitmap.isDisposed], [true, false]);
  assert.notEqual(draw(), undefined);
  await game.image(address('a'));
  assert.equal(fetched('a'), 1);
});

// The game's scope owned the pictures until 7.3 and ended them when it closed, wherever the game had put them.
test('PI10 the pictures left when the game ends end with it, off the stage too', async t => {
  const { game, address } = await imageGame(t);
  const shown = await game.image(address('a')),
    kept = await game.image(address('b')),
    held = await game.image(address('c'));
  // One taken off the stage and kept, and the picture of another kept when the sprite that held it ended.
  const pictures = [shown, kept, held].map(sprite => sprite.getChildAt(0));
  kept.parent.removeChild(kept);
  held.removeChild(pictures[2]);
  held.dispose();
  assert.deepEqual(
    [shown, kept, ...pictures].map(node => node.isDisposed),
    [false, false, false, false, false]
  );
  await game.dispose();
  assert.deepEqual(
    [shown, kept, ...pictures].map(node => node.isDisposed),
    [true, true, true, true, true]
  );
});

/** A Play session whose display shows 60 frames a second, one after another as the test asks for them. */
async function limitedGame(t, options) {
  const ports = glPorts();
  const steps = [],
    outcomes = [],
    heard = {},
    waiting = new Map();
  let handle = 0,
    now = 0;
  /** As a page does it: whoever asks is called back once, in the order they asked. */
  const requestFrame = callback => {
    waiting.set(++handle, callback);
    return handle;
  };
  const game = await playSession(
    t,
    given => createBrowserFrameLoop({ ...given, requestFrame, cancelFrame: asked => waiting.delete(asked) }),
    {
      update: seconds => steps.push(+seconds.toFixed(3)),
      onFrameTiming: sample => outcomes.push(sample.outcome),
      ...options
    },
    heard,
    ports
  );
  /** Shows some frames of the display, and gives the seconds of each update they made. */
  const show = count => {
    steps.length = outcomes.length = 0;
    for (let i = 0; i < count; i++) {
      const callbacks = [...waiting.values()];
      waiting.clear();
      now += 1000 / 60;
      for (const callback of callbacks) callback(now);
    }
    return [...steps];
  };
  return {
    game,
    ports,
    outcomes,
    heard,
    requestFrame,
    show,
    /** What became of each of these frames of the display. The device is done with one before the next is shown. */
    async frames(count) {
      const all = [];
      for (let i = 0; i < count; i++) {
        show(1);
        all.push(...outcomes);
        await game.browser.host.whenIdle();
      }
      return all;
    }
  };
}

// Break caught: the option stops at Play, a restart takes the setting back, or a frame left out takes its time with it.
test('PI11 a game of play takes fewer frames with frameRate, at the same speed, and a restart keeps what it was set to', async t => {
  const { game, outcomes, show } = await limitedGame(t, { frameRate: 30 });
  assert.deepEqual([game.frameRate, game.browser.frameRate, game.browser.loop.frameRate], [30, 30, 30]);
  // Three frames; the first has no time behind it, and is no update.
  assert.deepEqual([show(5), outcomes.length], [[0.033, 0.033], 3]);
  // Ten seconds of the display are ten seconds of the game, of its timers and of its tweens.
  const box = game.rect(0, 0, 8, 8, 0xffffff),
    start = game.time;
  let ticks = 0;
  game.every(0.49, () => ticks++);
  void game.tween(box).to({ x: 99 }, 9.9).start();
  assert.equal(show(300).length, 150);
  assert.ok(Math.abs(game.time - start - 5) < 0.001, String(game.time - start));
  assert.ok(Math.abs(box.x - 50) < 0.01, String(box.x));
  assert.equal(show(300).length, 150);
  assert.deepEqual([ticks, box.x], [20, 99]);
  // Set as a settings panel sets it, and kept by a restart, which takes back what belongs to a round.
  game.frameRate = 60;
  game.timeScale = 0.5;
  await game.restart();
  assert.deepEqual([game.frameRate, game.timeScale, show(4).length], [60, 1, 4]);
  game.frameRate = undefined;
  await game.restart();
  assert.deepEqual([game.frameRate, show(4).length], [undefined, 4]);
  game.browser.frameRate = 20;
  assert.deepEqual([game.frameRate, show(6)], [20, [0.05, 0.05]]);
  for (const bad of [9, 1001, NaN, Infinity, '30', null]) {
    const refused = error =>
      error.code === 'PLAY_OPTIONS_INVALID' && /frameRate is a number from 10 to 1000/.test(error.message);
    assert.throws(() => (game.frameRate = bad), refused, String(bad));
    assert.throws(() => (game.browser.frameRate = bad), refused, String(bad));
  }
  assert.equal(game.frameRate, 20);
});

test('PI12 frameRate goes with pauses, slow motion, hit stops and frames drawn on demand', async t => {
  const { game, outcomes, show } = await limitedGame(t, { frameRate: 30, renderMode: 'on-demand' });
  const box = game.rect(0, 0, 8, 8, 0xffffff);
  show(3);
  assert.deepEqual(show(6), [0.033, 0.033, 0.033]);
  assert.deepEqual(outcomes, ['retained', 'retained', 'retained'], 'nothing has changed, so nothing is drawn');
  box.x = 9;
  show(4);
  assert.deepEqual(outcomes, ['submitted', 'retained']);
  game.timeScale = 0.5;
  assert.deepEqual(show(4), [0.017, 0.017]);
  game.timeScale = 1;
  let { time } = game;
  game.pause();
  assert.deepEqual(show(60), []);
  assert.equal(game.time, time);
  game.resume();
  assert.deepEqual(show(4), [0.033, 0.033], 'what passed in the pause is not in the first step');
  // A hit stop of 0.1 s holds three steps of a thirtieth of a second.
  ({ time } = game);
  game.hitStop(0.1);
  show(6);
  assert.equal(game.time, time);
  show(6);
  assert.ok(Math.abs(game.time - time - 0.1) < 0.001, String(game.time - time));
  // Stopped and started, the loop takes the first frame it is shown.
  game.browser.loop.stop();
  game.browser.loop.start();
  assert.deepEqual([game.frameRate, show(3), outcomes.length], [30, [0.033], 2]);
});

// The native hosts step a game in every frame of their display. The setting is kept there, so that a panel shows it.
test('PI13 with a host whose loop knows no limit, frameRate reads back what was set and changes nothing', async t => {
  const { game, step } = await imageGame(t, { frameRate: 30 });
  assert.equal(game.frameRate, 30);
  const { time } = game;
  step();
  step();
  assert.ok(game.time > time);
  game.frameRate = 60;
  assert.deepEqual([game.frameRate, game.browser.frameRate], [60, 60]);
});

// Break caught: a frame of the page that `frameRate` leaves out was taken for a game that stands still, so that menus went
// half as fast again as they should while the game went on.
test('PI14 an interface keeps its pace where frameRate leaves out frames, whatever the game does', async t => {
  const { game, show, requestFrame } = await limitedGame(t, { frameRate: 30 });
  stand(t, { requestAnimationFrame: requestFrame });
  const { loop } = game.browser,
    { time } = createSkinUi(game, { measureText: () => ({ width: 1, actualBoundingBoxAscent: 0 }) });
  let seconds = 0;
  /** A second of the display is one of the interface, but for the frame under way as the game changes its ways. */
  const checkSecond = what => {
    seconds = 0;
    show(60);
    assert.ok(Math.abs(seconds - 1) < 0.035, `${what}: ${seconds}`);
  };
  // The page calls the loop first, and then the interface first.
  for (const who of ['loop', 'interface']) {
    if (who === 'interface') loop.stop();
    const move = time.follow(step => (seconds += step));
    loop.start();
    show(6);
    checkSecond(who + ', played');
    game.timeScale = 0.5;
    checkSecond(who + ', slowed down');
    game.timeScale = 1;
    game.hitStop(0.5);
    checkSecond(who + ', held for half of it');
    game.pause();
    checkSecond(who + ', paused');
    game.frameRate = undefined;
    checkSecond(who + ', paused without a limit');
    game.resume();
    checkSecond(who + ', played without a limit');
    game.frameRate = 30;
    loop.stop();
    checkSecond(who + ', stopped');
    loop.start();
    move.stop();
    show(6);
  }
});

// Break caught: a finger that waits for the next frame, or a press that begins and ends between two frames and is lost.
test('PI15 a finger is followed at once where frameRate leaves out frames, and a short press is in the next update', async t => {
  const seen = [];
  const { game, heard, show } = await limitedGame(t, {
    frameRate: 10,
    update: (_, { pointer }) => seen.push([pointer.pressed, pointer.released, pointer.down])
  });
  const event = (clientX, clientY, buttons) => ({
    ...{ pointerId: 1, pointerType: 'touch', button: 0, buttons, clientX, clientY },
    preventDefault() {}
  });
  const { pointer } = game,
    now = () => [pointer.down, pointer.x, pointer.y];
  // One callback in six is a frame. The finger comes, moves and goes before the next one.
  show(8);
  seen.length = 0;
  heard.pointerdown(event(40, 20, 1));
  assert.deepEqual(now(), [true, 40, 20]);
  heard.pointermove(event(50, 30, 1));
  assert.deepEqual(now(), [true, 50, 30]);
  show(1);
  heard.pointerup(event(52, 30, 0));
  assert.deepEqual([now(), seen], [[false, 52, 30], []]);
  show(12);
  assert.deepEqual(seen, [
    [true, true, false],
    [false, false, false]
  ]);
});

// Break caught: an interface that asked the loop of a native host for a count of steps, which it has not, and stood still
// with an error from the first frame of the page on.
test('PI16 an interface moves on while a game is paused in a host whose loop counts no steps', async t => {
  const { game, step } = await imageGame(t);
  let callback,
    now = 0,
    seconds = 0;
  stand(t, { requestAnimationFrame: asked => void (callback = asked) });
  createSkinUi(game, { measureText: () => ({ width: 1, actualBoundingBoxAscent: 0 }) }).time.follow(
    passed => (seconds += passed)
  );
  /** A second of the host, each of whose frames is a step of the game and a frame of the page. */
  const checkSecond = what => {
    seconds = 0;
    for (let i = 0; i < 60; i++) {
      step();
      callback((now += 1000 / 60));
    }
    assert.ok(Math.abs(seconds - 1) < 0.035, `${what}: ${seconds}`);
  };
  checkSecond('played');
  game.pause();
  checkSecond('paused');
  // Kept by such a loop, which goes on as before.
  game.frameRate = 30;
  checkSecond('paused, with a limit it does not know');
  game.resume();
  checkSecond('played, with a limit it does not know');
});

// Break caught: a game without `frameRate` whose menus stood still in the frame in which its loop was started again.
test('PI17 without frameRate an interface moves in every frame of the page, also as the loop starts again', async t => {
  const { game, show, requestFrame } = await limitedGame(t, {});
  stand(t, { requestAnimationFrame: requestFrame });
  const { loop } = game.browser,
    { time } = createSkinUi(game, { measureText: () => ({ width: 1, actualBoundingBoxAscent: 0 }) });
  let seconds = 0;
  const follow = () => time.follow(passed => (seconds += passed)),
    checkMoves = what => {
      for (let frame = 1; frame <= 3; frame++) {
        seconds = 0;
        show(1);
        assert.ok(seconds > 0.016, `${what}, frame ${frame}: ${seconds}`);
      }
    };
  // The page calls the loop first. Stopped and started between two frames, it is called after the interface.
  const move = follow();
  show(3);
  loop.stop();
  loop.start();
  checkMoves('started again at once');
  move.stop();
  loop.stop();
  follow();
  show(1);
  checkMoves('stopped');
  loop.start();
  checkMoves('started again');
});

// Break caught: a paused game drew the same picture in every frame of the display while a shader of it read the time.
// Without a graphics card that takes every core of the computer.
test('PI18 a game drawn on demand rests while it is paused, though a shader of it reads the time', async t => {
  const { game, frames } = await limitedGame(t, { renderMode: 'on-demand' });
  const shader = createShader2D({
    name: 'glow',
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color * (0.5 + 0.5 * sin(time)); }'
  });
  assert.equal((await shader.ready).state, 'ready');
  const box = game.rect(0, 0, 8, 8, 0xffffff);
  box.material = createShaderMaterial2D(game.scope, { shader });
  // A program that is compiled later brings a frame of its own.
  assert.equal((await prepareShaders2D(game, [box.material]))[0].state, 'ready');
  await frames(3);
  assert.deepEqual(await frames(3), ['submitted', 'submitted', 'submitted'], 'time goes on, and the picture with it');
  game.pause();
  await frames(2);
  assert.deepEqual(await frames(3), ['retained', 'retained', 'retained'], 'time stands still, and so does the picture');
  // What is changed in the pause is drawn, once.
  box.x = 9;
  assert.deepEqual(await frames(3), ['submitted', 'retained', 'retained']);
  game.resume();
  await frames(2);
  assert.deepEqual(await frames(3), ['submitted', 'submitted', 'submitted']);
});

// Break caught: the loop of Play did not see what asked the game below it for a frame. The device tells only after a
// frame that it had no memory for it, and a paused game kept the picture that was never drawn.
test('PI19 a game drawn on demand is drawn again when the game below it asks for a frame', async t => {
  const { game, ports, outcomes, frames } = await limitedGame(t, { renderMode: 'on-demand' });
  const box = game.rect(0, 0, 8, 8, 0xffffff);
  await frames(3);
  game.pause();
  await frames(2);
  for (const asks of [game, game.browser]) {
    assert.deepEqual(await frames(2), ['retained', 'retained']);
    asks.invalidate();
    assert.deepEqual(await frames(3), ['submitted', 'retained', 'retained']);
  }
  // The buffers of such a frame are all made by then, so the driver is asked only after the next one.
  for (let x = 1; x < 4; x++) {
    box.x = x;
    await frames(2);
  }
  let refused = false;
  ports.onCall = name => {
    if (refused || name !== 'drawArrays') return;
    refused = true;
    ports.errors.push(1285);
  };
  box.x = 9;
  await assert.rejects(frames(1), { code: 'WEBGL2_OUT_OF_MEMORY' });
  assert.deepEqual(outcomes, ['submitted'], 'the loop took it for drawn');
  assert.deepEqual(await frames(2), ['submitted', 'retained']);
});

test('PI20 a game at rest is not drawn without end for a bitmap cache that the device has no room for', async t => {
  const { game, ports, outcomes, show } = await limitedGame(t, { renderMode: 'on-demand' });
  const box = game.rect(60, 0, 8, 8, 0xffffff),
    panel = game.sprite(g => g.beginFill(0xff0000).drawRect(0, 0, 40, 30).endFill());
  /** How many of these frames of the display were drawn. The cache makes its picture between two of them. */
  const drawn = async count => {
    let submitted = 0;
    for (let i = 0; i < count; i++) {
      show(1);
      submitted += outcomes.filter(outcome => outcome === 'submitted').length;
      for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setTimeout(resolve, 0));
      await game.browser.host.whenIdle().catch(cause => assert.equal(cause.code, 'WEBGL2_OUT_OF_MEMORY'));
    }
    return submitted;
  };
  await drawn(4);
  game.pause();
  await drawn(2);
  // There is room for what the page shows, 128 pixels wide, and none for the picture of the cache.
  let refused = 0;
  ports.onCall = (name, args) => {
    if (name !== 'texStorage2D' || args[3] === 128) return;
    refused++;
    ports.errors.push(1285);
  };
  const cache = cacheAsBitmap(game.engine, game.scope, panel, { stableFrames: 1 });
  box.x++;
  await drawn(4);
  assert.ok(refused > 0);
  assert.deepEqual([cache.state, cache.reason], ['direct', 'WEBGL2_OUT_OF_MEMORY']);
  assert.equal(await drawn(12), 0);
  ports.onCall = undefined;
  box.x++;
  await drawn(3);
  assert.equal(cache.state, 'ready');
});
