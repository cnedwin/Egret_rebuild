// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHarmonySession } from '../../runtime-sdk/harmonyos/session.mjs';
import { createScene, PAGE } from '../../runtime-sdk/scene/scene.mjs';
import { encodeProjectFrame } from '../../runtime-sdk/scene/project-frame.mjs';
import { openGame } from '../../runtime-sdk/ios/fixture-game.mjs';

test('Harmony live EGR2 session uses the same frame and texture contract', async () => {
  const session = createHarmonySession(openGame);
  const reference = await createScene();
  try {
    assert.deepEqual(await session.ready, { width: 320, height: 192 });
    const page = session.pages();
    assert.equal(page.length, 1);
    assert.deepEqual(page[0], {
      slot: PAGE.id,
      width: PAGE.width,
      height: PAGE.height,
      data: reference.pageBytes().buffer
    });
    assert.deepEqual(session.pages(), page);
    for (const index of [0, 7, 59, 60]) {
      assert.deepEqual(
        new Uint8Array(session.frame(index)),
        encodeProjectFrame(reference.capture(index), index, new Map([[reference.page, PAGE.id]]))
      );
    }
  } finally {
    assert.deepEqual(await session.close(), { releases: 1 });
    await reference.close();
  }
  assert.throws(() => session.pages(), /unavailable/);
});

test('Harmony shares the mobile input and pause contract, including cancellation and refused stale contacts', async () => {
  const events = [];
  const session = createHarmonySession(async host => {
    assert.throws(() => host.storage.getItem('progress'), { name: 'NotSupportedError' });
    await assert.rejects(host.assets.readText('level.json'), { name: 'NotFoundError' });
    await assert.rejects(host.assets.readBytes('level.bin'), { name: 'NotFoundError' });
    await assert.rejects(host.assets.readChunks('level.bin').next(), { name: 'NotFoundError' });
    return {
      width: 20,
      height: 10,
      pages: [],
      capture() {},
      close() {
        return { releases: 0 };
      },
      input(event) {
        events.push(event);
      },
      pause() {
        events.push({ type: 'pause' });
      },
      resume() {
        events.push({ type: 'resume' });
      }
    };
  });
  await session.ready;
  assert.equal(session.pointer('down', 1, 8, 7), true);
  assert.equal(session.pointer('down', 1, 4, 4), false);
  assert.equal(session.pointer('down', 0, 4, 4), false);
  assert.equal(session.pointer('move', 2, 4, 4), false);
  assert.equal(session.pointer('move', 1, 25, -4), true);
  session.pause();
  assert.equal(session.pointer('down', 3, 0, 0), false);
  assert.equal(session.pointer('up', 1, 0, 0), false);
  session.resume();
  assert.equal(session.pointer('move', 1, 4, 4), false);
  assert.equal(session.pointer('down', 2, 1, 2), true);
  session.cancelPointers();
  assert.deepEqual(
    events.map(({ type, id, x, y, dx, dy }) => [type, id, x, y, dx, dy]),
    [
      ['down', 1, 8, 7, 0, 0],
      ['move', 1, 25, -4, 17, -11],
      ['cancel', 1, 25, -4, 0, 0],
      ['pause', undefined, undefined, undefined, undefined, undefined],
      ['resume', undefined, undefined, undefined, undefined, undefined],
      ['down', 2, 1, 2, 0, 0],
      ['cancel', 2, 1, 2, 0, 0]
    ]
  );
  await session.close();
  assert.equal(session.pointer('down', 1, 0, 0), false);
});

test('closing before asynchronous open retires the game and refuses late input', async () => {
  let finish;
  let closes = 0;
  const session = createHarmonySession(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  await Promise.resolve();
  const closed = session.close();
  finish({
    width: 20,
    height: 10,
    pages: [],
    capture() {},
    close() {
      closes++;
    }
  });
  await closed;
  assert.equal(closes, 1);
  assert.equal(session.pointer('down', 1, 0, 0), false);
});

test('closing an opening game aborts its pending packaged read and ignores late IO', async () => {
  const manifest = { map: { resource: 'asset-' + 'a'.repeat(64) + '.data', bytes: 16 } };
  const session = createHarmonySession(async host => {
    await host.assets.readBytes('map');
    throw Error('aborted game resumed');
  }, manifest);
  await Promise.resolve();
  const [{ id }] = session.readRequests(8);
  const start = assert.rejects(session.ready, { name: 'AbortError' });
  const closed = assert.rejects(session.close(), { name: 'AbortError' });
  session.readResult(id, new ArrayBuffer(16));
  await Promise.all([start, closed]);
  assert.deepEqual(session.readRequests(8), []);
  assert.throws(() => session.frame(0), /unavailable/);
});

test('Harmony storage uses the committed native result, game namespace and scene lifetime', async () => {
  const store = new Map();
  const native = {
    read: key => store.get(key) ?? null,
    write: (key, value) => {
      store.set(key, value);
      return true;
    },
    remove: key => {
      store.delete(key);
      return true;
    }
  };
  let storage;
  const open = async host => {
    storage = host.storage;
    return { width: 10, height: 10, pages: [], capture() {}, close() {} };
  };
  const first = createHarmonySession(open, {}, native);
  await first.ready;
  assert.equal(storage.getItem('进度'), null);
  storage.setItem('进度', '第七关😀');
  await first.close();
  assert.throws(() => storage.getItem('进度'), { name: 'AbortError' });
  const second = createHarmonySession(open, {}, { ...native, write: () => false });
  await second.ready;
  assert.equal(storage.getItem('进度'), '第七关😀');
  assert.throws(() => storage.setItem('进度', 'uncommitted'), /HarmonyOS save write failed/);
  assert.equal(storage.getItem('进度'), '第七关😀');
  storage.removeItem('进度');
  assert.equal(storage.getItem('进度'), null);
  await second.close();
});

test('Harmony audio forwards only packaged names and preserves the shared voice contract', async () => {
  const resource = 'asset-' + 'a'.repeat(64) + '.data';
  const manifest = { 'cues.wav': { resource, bytes: 70000 }, oversized: { resource, bytes: 16 * 1024 * 1024 + 1 } };
  const calls = [];
  const audio = {
    play(...args) {
      calls.push(args);
      return 42;
    },
    gain(...args) {
      calls.push(args);
      return true;
    },
    alive: id => id === 42,
    stop: id => id === 42,
    master: value => value === 0.5
  };
  let host;
  const game = async value => {
    host = value;
    return { width: 10, height: 10, pages: [], capture() {}, close() {} };
  };
  const session = createHarmonySession(game, manifest, undefined, false, audio);
  await session.ready;
  assert.equal(host.audio.play('cues.wav', { first: 180, count: 450, loop: true, gain: 0.25, pan: -1 }), 42);
  assert.deepEqual(calls.shift(), [resource, 70000, 180, 450, true, 0.25, -1]);
  for (const name of ['../cues.wav', 'oversized', 'constructor']) assert.equal(host.audio.play(name), 0);
  assert.equal(host.audio.gain(42, 0.7), true);
  assert.deepEqual(calls.shift(), [42, 0.7]);
  assert.equal(host.audio.alive(42), true);
  assert.equal(host.audio.master(0.5), true);
  assert.equal(host.audio.stop(42), true);
  session.pause();
  assert.equal(host.audio.play('cues.wav'), 0);
  session.resume();
  assert.equal(host.audio.play('cues.wav'), 42);
  assert.deepEqual(calls.shift(), [resource, 70000, 0, 0, false, 1, 0]);
  await session.close();
  assert.equal(host.audio.play('cues.wav'), 0);
  assert.equal(host.audio.alive(42), false);
  assert.equal(host.audio.stop(42), false);
  const unsupported = createHarmonySession(game, manifest, undefined, false, { play: audio.play });
  await unsupported.ready;
  assert.equal(host.audio, undefined);
  await unsupported.close();
});

test('Harmony voices take a place and a speed, and sounds that the game made', async () => {
  const resource = 'asset-' + 'a'.repeat(64) + '.data';
  const calls = [];
  const audio = Object.fromEntries(
    [
      'play',
      'gain',
      'stop',
      'alive',
      'master',
      'voice',
      'begin',
      'fade',
      'rate',
      'pan',
      'position',
      'store',
      'forget'
    ].map(name => [
      name,
      (...args) => (calls.push([name, ...args]), name === 'voice' ? 9 : name === 'position' ? 1.5 : true)
    ])
  );
  let host;
  const game = async value => {
    host = value;
    return { width: 10, height: 10, pages: [], capture() {}, close() {} };
  };
  const session = createHarmonySession(game, { 'song.mp3': { resource, bytes: 70000 } }, undefined, false, {
    ...audio,
    version: () => 1
  });
  await session.ready;
  const { voices } = host.audio;
  assert.equal(
    voices.play('song.mp3', { first: 0, count: 0, start: 1.25, loop: true, gain: 0.5, pan: -1, rate: 1.5 }),
    9
  );
  assert.equal(voices.play('pcm:1', { first: 0, count: 10, start: 0, loop: false, gain: 1, pan: 0, rate: 1 }), 9);
  assert.equal(voices.play('other.mp3', { first: 0, count: 0, start: 0, loop: false, gain: 1, pan: 0, rate: 1 }), 0);
  const wav = new ArrayBuffer(48);
  assert.deepEqual(
    [
      voices.begin(),
      voices.gain(0, 0.5, 0.02),
      voices.rate(9, 2),
      voices.pan(9, 1),
      voices.position(9),
      voices.store('pcm:1', wav),
      voices.forget('pcm:1')
    ],
    [true, true, true, true, 1.5, true, true]
  );
  assert.deepEqual(calls, [
    ['voice', resource, 70000, 0, 0, 1.25, true, 0.5, -1, 1.5],
    ['voice', 'pcm:1', 0, 0, 10, 0, false, 1, 0, 1],
    ['begin'],
    ['fade', 0, 0.5, 0.02],
    ['rate', 9, 2],
    ['pan', 9, 1],
    ['position', 9],
    ['store', 'pcm:1', wav],
    ['forget', 'pcm:1']
  ]);
  await session.close();
  // A player from before voices, and one of another version, play as they did.
  for (const older of [audio, { ...audio, version: () => 2 }]) {
    const before = createHarmonySession(game, {}, undefined, false, older);
    await before.ready;
    assert.equal(host.audio.voices, undefined);
    await before.close();
  }
});
