// SPDX-License-Identifier: Apache-2.0
// UNIT: when the sprite that `game.image` gives lets go of the texture of its picture. The game is a Play session on a
// genuine createBrowserGame with test-owned GL ports, pumped by the test as a host pumps one. The only private import
// is the built packages/engine/dist/web/play/BrowserPlay.js, for createPlaySession, which play() and the RSDK hosts
// share. A local server gives the picture and the test-owned page stand-in decodes it, as the game texture cases of
// tests/web/browser-game.test.mjs do. A texture the game let go is fetched again when it is next asked for and one it
// still holds is not, so the server's count of requests tells which. No browser runs: the browser's own fetch cache
// and the GPU textures are not observed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createBrowserGame } from '@egret/engine/web/game';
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

/** A Play session that the test steps, and how often the server was asked for each picture. */
async function imageGame(t) {
  const fixture = controlledFixture();
  const document = { body: { appendChild() {} }, createElement: () => fixture.makeCanvas() };
  stand(t, {
    document,
    window: { document, createImageBitmap: fixture.ports.decode.bind(fixture.ports) },
    ImageBitmap: class {
      close() {}
    }
  });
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
  const { canvas } = glPorts();
  canvas.getBoundingClientRect = () => ({ width: 128, height: 64 });
  const browser = await createBrowserGame({
    canvas,
    width: 128,
    height: 64,
    pixelRatio: 1,
    backend: 'webgl2',
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  // The host's surface and window: nothing comes from them.
  const surface = {
    width: 128,
    height: 64,
    clientWidth: 128,
    clientHeight: 64,
    getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 128, bottom: 64, width: 128, height: 64 }),
    addEventListener() {},
    removeEventListener() {}
  };
  const saved = new Map();
  let hooks,
    state = 'idle',
    seconds = 0;
  const game = await createPlaySession(
    { width: 128, height: 64 },
    {
      game: browser,
      surface,
      events: surface,
      storage: { getItem: name => saved.get(name) ?? null, setItem: (name, value) => saved.set(name, value) },
      createLoop(given) {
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
      }
    }
  );
  t.after(() => game.dispose());
  assert.equal(state, 'running');
  return {
    game,
    /** One step of the game, at the end of which what `game.remove` took off is ended. */
    step() {
      seconds += 1 / 60;
      hooks.engine.advanceTime(seconds);
      hooks.update();
    },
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
