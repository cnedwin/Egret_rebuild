// SPDX-License-Identifier: Apache-2.0
// KTX2 pictures where a browser game, play and the kit load pictures, through the built @egret/engine/web/game,
// @egret/engine/play and @egret/engine/web/kit entries, and the option as the 3D plays of
// @egret/engine/webgl2/world3d give it to play. A picture is known by its first bytes, refused without a
// transcoder, transcoded for the formats of the Host that draws it, or to RGBA when the Host lists none, and given at
// its own size where its blocks cover a little more. The files are real KTX 2.0 headers, level indexes and data format
// descriptors whose payloads a test-owned transcoder answers without reading them, as in ktx2-images.test.mjs. The
// page, the canvas and its GL context, the frame callback and the one worker are the test's own objects under the
// global names a page gives them, put back after each case; the official transcoder, real workers and a GPU run in a
// browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import * as egret from '@egret/engine';
import { play } from '@egret/engine/play';
import { play3d, play3dAttached } from '@egret/engine/webgl2/world3d';
import { createBrowserGame } from '@egret/engine/web/game';
import { createBrowserImageTextureProvider, decodeBrowserImage } from '@egret/engine/web/kit';
import { glPorts } from '../fixtures/gl-shared-rendering.mjs';

const IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

/** A KTX 2.0 file as the Egret content build writes a 2D page, as ktx2-images.test.mjs writes one. */
function page(width, height) {
  const levels = 1,
    payload = blockBytes(width, height),
    descriptorOffset = 80 + 24 * levels,
    descriptorLength = 44,
    dataOffset = Math.ceil((descriptorOffset + descriptorLength) / 16) * 16,
    total = dataOffset + payload * levels;
  const bytes = new Uint8Array(total),
    view = new DataView(bytes.buffer);
  bytes.set(IDENTIFIER);
  // vkFormat 0, typeSize 1, the size, no depth or layers, one face, one level, no supercompression.
  [0, 1, width, height, 0, 0, 1, levels, 0].forEach((value, index) => view.setUint32(12 + index * 4, value, true));
  view.setBigUint64(80, BigInt(dataOffset), true);
  view.setBigUint64(88, BigInt(payload), true);
  view.setBigUint64(96, BigInt(payload), true);
  view.setUint32(48, descriptorOffset, true);
  view.setUint32(52, descriptorLength, true);
  view.setUint32(descriptorOffset, descriptorLength, true);
  const block = descriptorOffset + 4;
  // Khronos basic block, version 2, 24 bytes and one sample: UASTC, sRGB, premultiplied, RGBA.
  view.setUint16(block + 4, 2, true);
  view.setUint16(block + 6, 40, true);
  bytes.set([166, 1, 2, 1, 3, 3, 0, 0, 16], block + 8);
  bytes.set([0, 0, 127, 3], block + 24);
  view.setUint32(block + 36, 0xffffffff, true);
  for (let index = dataOffset; index < total; index++) bytes[index] = index & 255;
  return bytes;
}
const blockBytes = (width, height) => Math.ceil(width / 4) * Math.ceil(height / 4) * 16;
const coded = (code, cause) => error => {
  assert.equal(error?.code, code, String(error?.stack ?? error));
  if (cause !== undefined) assert.equal(error.cause?.code, cause, String(error.cause?.stack ?? error.cause));
  return true;
};

/**
 * A transcoder of the test's own. It records each request's target and signal and answers with one level of the
 * picture's size: blocks, or opaque white RGBA. A held one answers when the test releases what waits.
 */
function standIn({ held = false } = {}) {
  const requests = [],
    waiting = [];
  let closes = 0;
  const transcoder = {
    async transcode(request, signal) {
      requests.push({ target: request.target, signal });
      if (held) await new Promise(resolve => waiting.push(resolve));
      const view = new DataView(request.file.buffer, request.file.byteOffset, request.file.byteLength);
      const width = view.getUint32(20, true),
        height = view.getUint32(24, true);
      const level =
        request.target === 'rgba8'
          ? new Uint8Array(width * height * 4).fill(255)
          : new Uint8Array(blockBytes(width, height)).fill(9);
      return { width, height, hasAlpha: true, levels: [level] };
    },
    close() {
      closes++;
    }
  };
  return {
    transcoder,
    requests,
    release: () => waiting.splice(0).forEach(resolve => resolve()),
    closes: () => closes
  };
}
/** Waits, a turn of the event loop at a time, until `ready` holds; the first KTX2 picture loads a module. */
async function until(ready, message) {
  for (let turn = 0; turn < 400; turn++) {
    if (ready()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail(message);
}

// Break caught: the kit takes a KTX2 file for an unknown format, scales it, or gives the blocks' size for the
// picture's.
test('KL01 the kit knows a KTX2 picture by its bytes and transcodes it with its option, refusing it without one', async () => {
  const file = page(5, 3);
  await assert.rejects(decodeBrowserImage(file), coded('KTX2_TRANSCODER_REQUIRED'));
  const { transcoder, requests } = standIn();
  for (const bad of [
    null,
    'ktx2',
    {},
    { formats: [] },
    { transcoder: {}, formats: [] },
    { transcoder },
    { transcoder, formats: 'bc7' }
  ])
    await assert.rejects(decodeBrowserImage(file, { ktx2: bad }), coded('KTX2_INVALID'), JSON.stringify(bad));
  assert.equal(requests.length, 0);
  // A function gives the formats when the picture is decoded, once; the first the transcoder makes is taken.
  let asked = 0;
  const blocks = await decodeBrowserImage(file, {
    ktx2: { transcoder, formats: () => (asked++, ['etc2-rgba8', 'bc7']) }
  });
  assert.equal(asked, 1);
  assert.deepEqual(
    requests.map(row => row.target),
    ['bc7']
  );
  // The blocks cover 8 x 4; the texture is the picture's 5 x 3 at their top left.
  assert.deepEqual([blocks.width, blocks.height, blocks.viewRegion], [5, 3, null]);
  assert.deepEqual({ ...blocks.sourceRect }, { x: 0, y: 0, width: 5, height: 3 });
  const image = blocks.compressedImageData;
  assert.deepEqual([image.width, image.height, image.format, image.byteLength], [8, 4, 'bc7', 2 * 16]);
  assert.throws(() => blocks.imageData, coded('TEXTURE_IMAGE_COMPRESSED'));
  // No formats: RGBA of the picture's own size.
  const pixels = await decodeBrowserImage(file, { ktx2: { transcoder, formats: [] } });
  assert.equal(requests.at(-1).target, 'rgba8');
  assert.equal(pixels.compressedImageData, null);
  assert.deepEqual([pixels.width, pixels.height, pixels.imageData.width, pixels.imageData.height], [5, 3, 5, 3]);
  // Sides of whole blocks: the texture is all of them. A KTX2 picture is not scaled to fit the limits given.
  const whole = await decodeBrowserImage(page(16, 8), { maxEdge: 4, ktx2: { transcoder, formats: ['astc-4x4'] } });
  assert.deepEqual(
    [whole.width, whole.height, whole.compressedImageData.width, whole.compressedImageData.height],
    [16, 8, 16, 8]
  );
  // The identifier makes it KTX2: a file cut short after it is a bad KTX2 file, not an unknown format.
  await assert.rejects(
    decodeBrowserImage(file.slice(0, 79), { ktx2: { transcoder, formats: [] } }),
    coded('KTX2_INVALID')
  );
  for (const texture of [blocks, pixels, whole]) texture.dispose();
});

// Break caught: the provider reads its option late, asks for formats before the picture is decoded, or gives a
// texture for a load that was cancelled while it was transcoded.
test('KL02 the kit provider checks its option when made, reads the formats as each picture is decoded and drops a cancelled one', async () => {
  const readBytes = async ref => page(ref.id === 'square' ? 6 : 4, 6);
  assert.throws(() => createBrowserImageTextureProvider({ readBytes, ktx2: { formats: [] } }), coded('KTX2_INVALID'));
  const without = createBrowserImageTextureProvider({ readBytes });
  await assert.rejects(without.load({ id: 'square' }, {}), coded('KTX2_TRANSCODER_REQUIRED'));
  const { transcoder, requests, release, closes } = standIn({ held: true });
  let formats = ['astc-4x4'];
  const provider = createBrowserImageTextureProvider({ readBytes, ktx2: { transcoder, formats: () => formats } });
  const signal = new AbortController().signal;
  const first = provider.load({ id: 'square' }, { signal });
  await until(() => requests.length === 1, 'the first picture reaches the transcoder');
  assert.equal(requests[0].signal, signal);
  // The formats were read as the picture was decoded: a change now is for the next picture.
  formats = [];
  release();
  const blocks = await first;
  assert.deepEqual([blocks.width, blocks.height, blocks.compressedImageData.format], [6, 6, 'astc-4x4']);
  const second = provider.load({ id: 'square' }, { signal });
  await until(() => requests.length === 2, 'the second picture reaches the transcoder');
  release();
  assert.equal((await second).imageData.width, 6);
  assert.equal(requests[1].target, 'rgba8');
  provider.dispose(blocks);
  assert.equal(blocks.isDisposed, true);
  // Cancelled while it is transcoded: the transcoder has the signal, and when it answers, the answer is dropped and
  // the load rejects with the reason.
  const controller = new AbortController();
  const cancelled = provider.load({ id: 'wide' }, { signal: controller.signal });
  await until(() => requests.length === 3, 'the third picture reaches the transcoder');
  assert.equal(requests[2].signal, controller.signal);
  const reason = new Error('the picture is no longer wanted');
  controller.abort(reason);
  release();
  await assert.rejects(cancelled, error => error === reason);
  // The provider borrows the transcoder: it never closes it.
  assert.equal(closes(), 0);
});

/** Puts test-owned stand-ins under global names for one test, and puts back what was there after it. */
function stand(t, globals) {
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
}
/** What a game reads of the page as it starts: a document whose elements take styles, attributes and text. */
function gamePage(extra = {}) {
  const body = {
    children: [],
    appendChild(child) {
      this.children.push(child);
      child.parent = this;
    }
  };
  const document = {
    body,
    createElement: name => ({
      name,
      style: {},
      attributes: {},
      textContent: '',
      setAttribute(key, value) {
        this.attributes[key] = value;
      },
      remove() {
        this.parent.children.splice(this.parent.children.indexOf(this), 1);
      }
    })
  };
  // The game's PNG provider takes the page's decoder and bitmaps as it starts; no PNG is decoded here.
  const ImageBitmap = class {
    close() {}
  };
  return { document, window: { document, createImageBitmap() {} }, ImageBitmap, ...extra };
}
/** A server of the given files by path, closed after the test, and the address of each. */
async function serve(t, files) {
  const asked = new Map();
  const server = createServer((request, response) => {
    asked.set(request.url, (asked.get(request.url) ?? 0) + 1);
    const body = files.get(request.url);
    if (body === undefined) response.statusCode = 404;
    response.end(body === undefined ? undefined : Buffer.from(body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return { address: path => 'http://127.0.0.1:' + server.address().port + path, asked: path => asked.get(path) ?? 0 };
}
const quietGame = { width: 128, height: 64, pixelRatio: 1, autoStart: false, pointer: false, keyboard: false };
/** A WebGL2 canvas whose context has the three compressed formats, or none, and that the page has laid out. */
function glCanvas(compressed) {
  const ports = glPorts(compressed ? { extensions: { astc: ['ldr'], bptc: true, etc: true } } : {});
  ports.canvas.getBoundingClientRect = () => ({ width: 128, height: 64 });
  return ports;
}
const ASTC = new Set([0x93b0, 0x93d0]);

// Break caught: a game decodes KTX2 for the wrong formats, gives the blocks' size for the picture's, transcodes one
// address twice, or closes a transcoder it was lent.
test('KL03 a game transcodes a KTX2 picture for the formats its Host samples and draws it from its blocks', async t => {
  let frame;
  stand(t, {
    ...gamePage(),
    requestAnimationFrame: callback => ((frame = callback), 1),
    cancelAnimationFrame: () => (frame = undefined)
  });
  const files = await serve(t, new Map([['/hero.ktx2', page(5, 3)]]));
  const { transcoder, requests, closes } = standIn();
  const ports = glCanvas(true);
  const game = await createBrowserGame({ ...quietGame, canvas: ports.canvas, backend: 'webgl2', ktx2: { transcoder } });
  try {
    assert.deepEqual(game.host.compressedPageFormats, ['astc-4x4', 'bc7', 'etc2-rgba8']);
    const address = files.address('/hero.ktx2');
    const [lease, again] = await Promise.all([game.loadTexture(address), game.loadTexture(address)]);
    assert.equal(lease.value, again.value, 'one address is one texture');
    assert.equal(files.asked('/hero.ktx2'), 1);
    assert.deepEqual(
      requests.map(row => row.target),
      ['astc-4x4']
    );
    const texture = lease.value;
    assert.deepEqual([texture.width, texture.height], [5, 3]);
    assert.deepEqual(
      [texture.compressedImageData.width, texture.compressedImageData.height, texture.compressedImageData.format],
      [8, 4, 'astc-4x4']
    );
    const bitmap = game.scope.use(new egret.Bitmap(lease));
    assert.deepEqual([bitmap.width, bitmap.height], [5, 3]);
    game.stage.addChild(bitmap);
    // A frame of it uploads its blocks as they are, in the ASTC format, and no pixels.
    const from = ports.events.length;
    game.loop.start();
    frame(0);
    await game.host.whenIdle();
    const drawn = ports.events.slice(from);
    const written = drawn.filter(row => row[0] === 'compressedTexSubImage2D');
    assert.deepEqual(
      written.map(row => [row[5], row[6], ASTC.has(row[7]), row[8].byteLength]),
      [[8, 4, true, 2 * 16]]
    );
  } finally {
    await game.dispose();
  }
  assert.equal(closes(), 0, 'a lent transcoder stays open when the game ends');
});

// Break caught: a game asks its Host for formats once, so a picture decoded while the context is lost asks for blocks
// that the restored context may not have, or a game without formats breaks.
test('KL04 a Host that lists no formats, or one whose context is lost, has its KTX2 pictures decoded to RGBA', async t => {
  stand(t, gamePage());
  const files = await serve(
    t,
    new Map([
      ['/plain.ktx2', page(5, 3)],
      ['/lost.ktx2', page(7, 2)]
    ])
  );
  const plain = standIn();
  const bare = await createBrowserGame({
    ...quietGame,
    canvas: glCanvas(false).canvas,
    backend: 'webgl2',
    ktx2: { transcoder: plain.transcoder }
  });
  try {
    assert.deepEqual(bare.host.compressedPageFormats, []);
    const texture = (await bare.loadTexture(files.address('/plain.ktx2'))).value;
    assert.deepEqual(
      plain.requests.map(row => row.target),
      ['rgba8']
    );
    assert.equal(texture.compressedImageData, null);
    assert.deepEqual([texture.width, texture.height, texture.imageData.width, texture.imageData.height], [5, 3, 5, 3]);
  } finally {
    await bare.dispose();
  }
  const lost = standIn(),
    ports = glCanvas(true);
  const game = await createBrowserGame({
    ...quietGame,
    canvas: ports.canvas,
    backend: 'webgl2',
    ktx2: { transcoder: lost.transcoder }
  });
  try {
    ports.lose();
    assert.deepEqual(game.host.compressedPageFormats, []);
    const texture = (await game.loadTexture(files.address('/lost.ktx2'))).value;
    assert.deepEqual(
      lost.requests.map(row => row.target),
      ['rgba8']
    );
    assert.deepEqual([texture.width, texture.height, texture.compressedImageData], [7, 2, null]);
  } finally {
    await game.dispose();
  }
});

// Break caught: a game or play without the option fails a KTX2 picture with no word of what to do, a bad option is
// found only when the first picture loads, or a 3D play drops the option on its way to play.
test('KL05 the ktx2 option of a game and of the plays is checked when they are made; without it a KTX2 picture is refused', async t => {
  const { canvas } = glCanvas(false);
  const { transcoder } = standIn();
  for (const bad of [
    null,
    'basis',
    {},
    { transcoder: {} },
    { transcoder, transcoderUrl: 'basis_transcoder.js', wasmUrl: 'basis_transcoder.wasm' },
    { transcoderUrl: 'basis_transcoder.js' },
    { transcoderUrl: '', wasmUrl: 'basis_transcoder.wasm' },
    { transcoderUrl: 'basis_transcoder.js', wasmUrl: 'basis_transcoder.wasm', workers: 0 },
    { transcoderUrl: 'basis_transcoder.js', wasmUrl: 'basis_transcoder.wasm', workers: 5 },
    { transcoderUrl: 'basis_transcoder.js', wasmUrl: 'basis_transcoder.wasm', workers: 1.5 }
  ]) {
    await assert.rejects(
      createBrowserGame({ ...quietGame, canvas, backend: 'webgl2', ktx2: bad }),
      error => (coded('BROWSER_GAME_OPTIONS_INVALID')(error), assert.ok(error.cause instanceof TypeError), true),
      JSON.stringify(bad)
    );
    // Play names the option before it needs a page, and the 3D plays give it to play.
    for (const start of [
      options => play(options),
      options => play3d(options),
      options => play3dAttached({ ...options, world: () => undefined })
    ])
      await assert.rejects(start({ width: 480, height: 270, ktx2: bad }), error => {
        assert.equal(error?.code, 'PLAY_OPTIONS_INVALID');
        assert.match(error.message, /Cause: Error: .*ktx2/);
        return true;
      });
  }
  for (const ktx2 of [{ transcoder }, { transcoderUrl: 'basis_transcoder.js', wasmUrl: 'basis_transcoder.wasm' }]) {
    await assert.rejects(play({ width: 480, height: 270, ktx2 }), error => /needs a page$/.test(error?.message));
    await assert.rejects(play3d({ width: 480, height: 270, ktx2 }), error => /needs a page$/.test(error?.message));
  }
  stand(t, gamePage());
  const files = await serve(t, new Map([['/hero.ktx2', page(5, 3)]]));
  const game = await createBrowserGame({ ...quietGame, canvas, backend: 'webgl2' });
  try {
    await assert.rejects(
      game.loadTexture(files.address('/hero.ktx2')),
      coded('ASSET_LOAD_FAILED', 'KTX2_TRANSCODER_REQUIRED')
    );
  } finally {
    await game.dispose();
  }
});

// Break caught: a game makes its transcoder before it needs one, never closes the one it made, or leaves a
// picture that the game's end cancelled to its transcoder.
test('KL06 a game makes a worker transcoder of its addresses at its first KTX2 picture and closes it when it ends', async t => {
  const workers = [];
  // The test's own worker: it takes messages and is ended; it never answers, so the picture waits for it.
  class Worker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.posted = [];
      this.terminated = 0;
      workers.push(this);
    }
    addEventListener() {}
    postMessage(message) {
      this.posted.push(message);
    }
    terminate() {
      this.terminated++;
    }
  }
  stand(t, gamePage({ Worker }));
  const files = await serve(t, new Map([['/hero.ktx2', page(5, 3)]]));
  // The document of the page has no address: relative addresses are read when the first picture loads.
  const relative = await createBrowserGame({
    ...quietGame,
    canvas: glCanvas(true).canvas,
    backend: 'webgl2',
    ktx2: { transcoderUrl: 'vendor/basis/basis_transcoder.js', wasmUrl: 'vendor/basis/basis_transcoder.wasm' }
  });
  try {
    await assert.rejects(relative.loadTexture(files.address('/hero.ktx2')), error => {
      coded('ASSET_LOAD_FAILED', 'KTX2_INVALID')(error);
      assert.match(error.cause.cause.message, /transcoderUrl is not an address this page can read/);
      return true;
    });
  } finally {
    await relative.dispose();
  }
  assert.equal(workers.length, 0);
  const transcoderUrl = files.address('/vendor/basis_transcoder.js'),
    wasmUrl = files.address('/vendor/basis_transcoder.wasm');
  const game = await createBrowserGame({
    ...quietGame,
    canvas: glCanvas(true).canvas,
    backend: 'webgl2',
    ktx2: { transcoderUrl, wasmUrl, workers: 2 }
  });
  let loading;
  try {
    assert.equal(workers.length, 0, 'no worker before a KTX2 picture');
    loading = game.loadTexture(files.address('/hero.ktx2'));
    void loading.catch(() => {});
    await until(() => workers.length === 1, 'the first KTX2 picture starts a worker');
    const [worker] = workers;
    assert.equal(worker.options.name, 'egret-basis-transcoder');
    assert.deepEqual(worker.posted[0], { type: 'init', transcoderUrl, wasmUrl });
  } finally {
    await game.dispose();
  }
  // The game's end cancels the picture and closes the transcoder it made, which ends its worker.
  await assert.rejects(loading);
  await until(() => workers[0].terminated > 0, 'the worker is ended');
  assert.deepEqual(
    workers.map(worker => worker.terminated),
    [1]
  );
});
