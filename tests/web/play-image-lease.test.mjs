// SPDX-License-Identifier: Apache-2.0
// UNIT: when the sprite that `game.image` gives lets go of the texture of its picture. The game is a Play session on a
// genuine createBrowserGame with test-owned GL ports, pumped by the test as a host pumps one. The only private import
// is the built packages/engine/dist/web/play/BrowserPlay.js, for createPlaySession, which play() and the RSDK hosts
// share. A local server gives the picture and the test-owned page stand-in decodes it, as the game texture cases of
// tests/web/browser-game.test.mjs do. A texture the game let go is fetched again when it is next asked for and one it
// still holds is not, so the server's count of requests tells which. One case also draws a frame on those ports as the
// loop draws one, to show that a picture still shown kept its texture. No browser runs: the browser's own fetch cache
// and the GPU textures are not observed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Sprite } from '@egret/engine';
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
