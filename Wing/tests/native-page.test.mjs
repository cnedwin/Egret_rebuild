// SPDX-License-Identifier: Apache-2.0
// What a game finds on the page of a native player: names of a browser, addresses, events, pictures, sounds and servers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as codec from '../server/native-codec.mjs';
import { CustomEvent, Event, EventTarget, events, tell } from '../server/native-events.mjs';
import { nativeNetwork } from '../server/native-network.mjs';
import { encodePng } from '../server/native-png.mjs';
import { URL as Address, URLSearchParams as Fields } from '../server/native-url.mjs';

const wing = path.resolve(import.meta.dirname, '..');
const rest = async (turns = 12) => {
  for (let i = 0; i < turns; i++) await new Promise(setImmediate);
};
/** Whole numbers below others that look random and are the same in every run. */
function numbers(seed) {
  return below => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
}

test('texts become the bytes of a page, and bytes its texts', () => {
  const pick = numbers(11),
    own = new codec.TextEncoder(),
    page = new TextEncoder();
  for (let round = 0; round < 3000; round++) {
    const units = Array.from(
      { length: pick(12) },
      () =>
        [
          pick(0x80),
          pick(0x800),
          0xd800 + pick(0x800),
          0x4e00 + pick(0x5000),
          0xd800 + pick(0x400),
          0xdc00 + pick(0x400)
        ][pick(6)]
    );
    const text = String.fromCharCode(...units),
      [a, b] = [new Uint8Array(9), new Uint8Array(9)];
    assert.deepEqual(own.encode(text), page.encode(text));
    assert.deepEqual(own.encodeInto(text, a), page.encodeInto(text, b));
    assert.deepEqual(a, b);
  }
  const run = (decoder, bytes) => {
    const half = bytes.length >> 1;
    try {
      const all = decoder.decode(bytes);
      return [all, decoder.decode(bytes.subarray(0, half), { stream: true }) + decoder.decode(bytes.subarray(half))];
    } catch (error) {
      return error.name;
    }
  };
  for (let round = 0; round < 4000; round++) {
    const bytes = Uint8Array.from(
      { length: pick(14) },
      () =>
        [
          pick(256),
          pick(128),
          0x80 + pick(64),
          0xc0 + pick(64),
          0xe0 + pick(16),
          0xf0 + pick(8),
          0xef,
          0xbb,
          0xbf,
          0xff,
          0xfe
        ][pick(11)]
    );
    const options = { fatal: round % 3 === 0, ignoreBOM: round % 5 === 0 };
    for (const label of ['utf-8', 'utf-16le', 'utf-16be'])
      assert.deepEqual(run(new codec.TextDecoder(label, options), bytes), run(new TextDecoder(label, options), bytes));
  }
  assert.throws(() => new codec.TextDecoder('gbk'), { name: 'RangeError', message: /Save the text as UTF-8/ });
  for (let round = 0; round < 1000; round++) {
    const text = String.fromCharCode(...Array.from({ length: pick(20) }, () => pick(256)));
    assert.equal(codec.btoa(text), btoa(text));
    assert.equal(codec.atob(btoa(text)), text);
  }
  assert.equal(codec.atob(' YQ = = '), 'a');
  for (const wrong of ['YQ=', 'Y', 'Y-_=']) assert.throws(() => codec.atob(wrong), { name: 'InvalidCharacterError' });
  assert.throws(() => codec.btoa('鹭'), { name: 'InvalidCharacterError' });
});

test('an address is read and written as in a page, and one of a file stays in the package', () => {
  for (const text of ['', '?a=1&b=2', 'a=1&a=2&c', 'a=%E4%BD%A0+%20x&b=%', 'x=1=2&=3&&y', "k=!'()~*-._"]) {
    const [own, page] = [new Fields(text), new URLSearchParams(text)];
    assert.deepEqual([...own], [...page]);
    for (const change of [q => q.set('a', 9), q => q.append('b', '+ &'), q => q.delete('c'), q => q.set('z', 'é')]) {
      change(own);
      change(page);
      assert.equal(String(own), String(page));
    }
    assert.deepEqual(
      [own.get('a'), own.get('no'), own.getAll('b'), own.size],
      [page.get('a'), null, page.getAll('b'), page.size]
    );
  }
  assert.equal(String(new Fields({ a: 1, b: 'x y' })), 'a=1&b=x+y');
  for (const [text, base] of [
    ['https://Play.example.com:8443/a/b?x=1#y'],
    ['/api/v1?q=a b', 'https://play.example.com/x/y'],
    ['c/../d', 'wss://play.example.com/a/b'],
    ['../../../z', 'https://e.com/a'],
    ['http://127.0.0.1:80/'],
    ['https://e.com/a?all&guide=0&open=bag'],
    ['https://e.com/你好 x/{b}^`|?名=a b&k=\'"<>&x=%zz']
  ]) {
    const [own, page] = [new Address(text, base), new URL(text, base)];
    for (const key of ['href', 'origin', 'protocol', 'host', 'port', 'pathname', 'search', 'hash'])
      assert.equal(own[key], page[key]);
    own.searchParams.append('more', '1 2');
    page.searchParams.append('more', '1 2');
    assert.equal(own.href, page.href);
  }
  const file = new Address('../assets/a.png?v=1#x', '/src/main.ts');
  assert.deepEqual(
    [file.pathname, file.href, file.origin, file.host],
    ['/assets/a.png', 'assets/a.png?v=1', 'wing:', '']
  );
  for (const wrong of ['file:///etc/x', '//evil/x', 'a\\b', 'blob:x'])
    assert.throws(() => new Address(wrong), { name: 'NotSupportedError' });
  assert.throws(() => new Address('../x'), RangeError);
});

test('what listens hears an event as in a page, and a mistake in one listener stops no other', t => {
  const told = [],
    say = name => () => told.push(name),
    target = new EventTarget(),
    { reportError } = globalThis;
  t.after(() => (globalThis.reportError = reportError));
  globalThis.reportError = error => told.push(error.message);
  const gone = new AbortController();
  target.onpress = say('own');
  target.addEventListener('press', say('early'), true);
  target.addEventListener('press', say('once'), { once: true });
  target.addEventListener('press', say('gone'), { signal: gone.signal });
  target.addEventListener('press', { handleEvent: say('object') });
  target.addEventListener('press', () => {
    throw new Error('mistake');
  });
  target.addEventListener('press', event => {
    told.push(event.detail);
    event.preventDefault();
  });
  gone.abort();
  assert.equal(target.dispatchEvent(new CustomEvent('press', { detail: 'last', cancelable: true })), false);
  assert.deepEqual(told.splice(0), ['own', 'early', 'once', 'object', 'mistake', 'last']);
  assert.equal(target.dispatchEvent(new CustomEvent('press', { detail: 'again' })), true);
  assert.deepEqual(told.splice(0), ['own', 'early', 'object', 'mistake', 'again']);
  // Those that listen on the way to the canvas come before it, and each can say that the event goes no further.
  const page = events(),
    event = new Event('press');
  page.addEventListener('press', say('before'), { capture: true });
  page.addEventListener('press', say('after'));
  tell(page, event, true);
  assert.deepEqual(told.splice(0), ['before']);
  tell(page, event, false);
  assert.deepEqual(told.splice(0), ['after']);
  page.addEventListener('stop', event => event.stopImmediatePropagation());
  page.addEventListener('stop', say('never'));
  page.dispatchEvent(new Event('stop'));
  assert.deepEqual(told, []);
});

/** A server that a test plays: what a game sends to it, and what it answers. */
function server() {
  const links = [];
  return {
    links,
    requests: [],
    answer: { status: 200, bytes: new Uint8Array(0), headers: {} },
    async request(url, options) {
      this.requests.push({ url, ...options, signal: undefined });
      return this.answer;
    },
    async connect(url, { signal, allowText }) {
      signal.throwIfAborted();
      const inbox = [],
        link = { url, allowText, sent: [], isClosed: false };
      let wake = () => {};
      const wait = () =>
        new Promise((resolve, reject) => {
          wake = resolve;
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      link.give = packet => {
        inbox.push(packet);
        wake();
      };
      links.push(link);
      if (this.refuses) throw this.refuses;
      if (this.waits) await wait();
      return {
        async receive() {
          while (!inbox.length) await wait();
          const packet = inbox.shift();
          if (packet instanceof Error) throw packet;
          return packet;
        },
        async send(bytes) {
          if (link.fails) throw link.fails;
          link.sent.push([...bytes]);
        },
        sendText: async text => void link.sent.push(text),
        close: async () => void (link.isClosed = true)
      };
    }
  };
}
/** Opens a socket and keeps what it is told, and what the log has of it. */
function socketOf(
  network,
  { signal = new AbortController().signal, url = 'wss://play.example.com/room?x=1', protocols } = {}
) {
  const told = [],
    log = [],
    { WebSocket } = nativeNetwork({ network, signal, warn: text => log.push(text) }),
    socket = new WebSocket(url, protocols);
  for (const type of ['open', 'message', 'error', 'close'])
    socket.addEventListener(type, ({ data, code, reason, wasClean }) =>
      told.push([type, ...(type === 'message' ? [data] : type === 'close' ? [code, reason, wasClean] : [])])
    );
  return { WebSocket, socket, told, log };
}

test('a socket of a game goes over the network of the player with the events of a page', async () => {
  const far = server(),
    { WebSocket, socket, told, log } = socketOf(far);
  assert.deepEqual([socket.readyState, WebSocket.CONNECTING, socket.url], [0, 0, 'wss://play.example.com/room?x=1']);
  assert.throws(() => socket.send('early'), { name: 'InvalidStateError' });
  await rest();
  assert.deepEqual(
    [told.splice(0), socket.readyState, WebSocket.OPEN, far.links[0].allowText],
    [[['open']], 1, 1, true]
  );
  const [link] = far.links,
    bytes = Uint8Array.of(1, 2, 3);
  socket.send('你好');
  socket.send(bytes.subarray(1));
  socket.send(bytes.buffer);
  bytes.fill(9);
  assert.equal(socket.bufferedAmount, 7);
  await rest();
  assert.deepEqual([link.sent, socket.bufferedAmount], [['你好', [2, 3], [1, 2, 3]], 0]);
  link.give({ done: false, bytes: new TextEncoder().encode('hi'), text: 'hi' });
  link.give({ done: false, bytes: Uint8Array.of(7, 8) });
  link.give({ done: true, code: 4001 });
  await rest();
  assert.deepEqual(told, [
    ['message', 'hi'],
    ['message', Uint8Array.of(7, 8).buffer],
    ['close', 4001, '', true]
  ]);
  assert.deepEqual([socket.readyState, link.isClosed, log], [3, true, []]);
  // What is sent to one that is closed goes nowhere, as in a page.
  socket.send('late');
  await rest();
  assert.equal(link.sent.length, 3);
});

test('a socket that a game closes sends what it has first, and one that breaks says so', async () => {
  const far = server(),
    { socket, told, log } = socketOf(far);
  await rest();
  socket.send('last');
  assert.throws(() => socket.close(1001), { name: 'InvalidAccessError' });
  socket.close(4000, 'bye');
  assert.equal(socket.readyState, 2);
  await rest();
  assert.deepEqual([far.links[0].sent, far.links[0].isClosed], [['last'], true]);
  assert.deepEqual([told, log], [[['open'], ['close', 4000, 'bye', true]], []]);
  const broken = async (act, options) => {
    const network = server(),
      made = socketOf(network, options);
    await act(made.socket, network);
    await rest();
    return { ...made, kinds: made.told.map(([type]) => type), end: made.told.at(-1) };
  };
  const none = [1006, '', false];
  // One that the game closes before it is open.
  const early = await broken(socket => socket.close());
  assert.deepEqual([early.kinds, early.end.slice(1), early.log], [['error', 'close'], none, []]);
  // Or while the server has not answered yet.
  const slow = await broken(async (socket, network) => {
    network.waits = true;
    await rest();
    socket.close(4000, 'late');
  });
  assert.deepEqual([slow.kinds, slow.end.slice(1), slow.log], [['error', 'close'], [1006, 'late', false], []]);
  const away = await broken((_, network) => (network.refuses = new Error('The server is away')));
  assert.deepEqual([away.kinds, away.end.slice(1)], [['error', 'close'], none]);
  assert.deepEqual(away.log, ['WebSocket wss://play.example.com/room?x=1: The server is away']);
  const cut = await broken(async (_, network) => {
    await rest();
    network.links[0].give(new Error('The line is cut'));
  });
  assert.deepEqual([cut.kinds, cut.end.slice(1), cut.log.length], [['open', 'error', 'close'], none, 1]);
  const stuck = await broken(async (socket, network) => {
    await rest();
    network.links[0].fails = new Error('Nothing goes out');
    socket.send(Uint8Array.of(1));
  });
  assert.deepEqual([stuck.kinds, stuck.end.slice(1)], [['open', 'error', 'close'], none]);
  assert.match(stuck.log[0], /Nothing goes out/);
  const chosen = await broken(() => {}, { protocols: 'chat' });
  assert.match(chosen.log[0], /subprotocol/);
  const own = await broken(() => {}, { url: '/room' });
  assert.match(own.log[0], /the address has to name one/);
});

test('a package without a server plays on, and a game that has ended hears nothing more', async () => {
  const { told, log } = socketOf(undefined);
  assert.deepEqual(told, []);
  await rest();
  assert.deepEqual(told, [['error'], ['close', 1006, '', false]]);
  assert.match(log[0], /the package lists no server/);
  const { request } = nativeNetwork({ signal: new AbortController().signal, warn() {} });
  await assert.rejects(request('https://play.example.com/a'), {
    name: 'NotSupportedError',
    message: /lists no server/
  });
  const life = new AbortController(),
    far = server(),
    ended = socketOf(far, { signal: life.signal });
  await rest();
  life.abort();
  await rest();
  assert.deepEqual([ended.told, ended.log, far.links[0].isClosed], [[['open']], [], true]);
});

test('a request takes the forms of a page and gives its answer', async () => {
  const far = server(),
    { request } = nativeNetwork({ network: far, signal: new AbortController().signal, warn() {} });
  far.answer = {
    status: 201,
    bytes: new TextEncoder().encode('{"名":[1]}'),
    headers: { 'Content-Type': 'application/json' }
  };
  const answer = await request('https://play.example.com/save?a=1#part', {
    method: 'post',
    headers: { 'Content-Type': 'application/json', 'X-Token': 'k' },
    body: '{"a":1}'
  });
  assert.deepEqual([answer.ok, answer.status, answer.url], [true, 201, 'https://play.example.com/save?a=1']);
  assert.deepEqual([answer.headers.get('content-type'), answer.headers.has('X-None')], ['application/json', false]);
  assert.deepEqual([await answer.json(), await answer.text()], [{ 名: [1] }, '{"名":[1]}']);
  assert.deepEqual(new Uint8Array(await answer.blob()), far.answer.bytes);
  await request('https://play.example.com/form', {
    method: 'POST',
    body: new Fields({ a: 'x y' }),
    headers: [['Accept', '*/*']]
  });
  await request('https://play.example.com/bytes', {
    method: 'PUT',
    body: Uint8Array.of(1, 2),
    headers: new Map([['x-a', 1]])
  });
  far.answer = { status: 404, bytes: new Uint8Array(0) };
  assert.deepEqual([(await request('https://play.example.com/none')).ok, far.requests.length], [false, 4]);
  const text = bytes => new TextDecoder().decode(bytes);
  assert.deepEqual(
    far.requests.map(({ method, headers, contentType, bytes }) => [method, headers, contentType, bytes && text(bytes)]),
    [
      ['POST', { 'x-token': 'k' }, 'application/json', '{"a":1}'],
      ['POST', { accept: '*/*' }, 'application/x-www-form-urlencoded;charset=UTF-8', 'a=x+y'],
      ['PUT', { 'x-a': '1' }, undefined, '\x01\x02'],
      ['GET', undefined, undefined, undefined]
    ]
  );
});

test('a sound element goes to any place of any file, at any speed, on a player with voices', async t => {
  // A hundred frames of MPEG-1 Layer III at 128 kbit/s and 44.1 kHz.
  const song = new Uint8Array(417 * 100);
  for (let at = 0; at < song.length; at += 417) song.set([0xff, 0xfb, 0x90, 0xc4], at);
  const { window, plays, live, tick } = await page(t, { files: { 'song.mp3': song }, voices: true });
  const music = new window.Audio('assets/song.mp3'),
    told = hear(music, 'playing', 'pause', 'ended');
  music.loop = true;
  music.currentTime = 1.5;
  await music.play();
  assert.deepEqual(plays, [{ name: 'packed/song.mp3', start: 1.5, loop: true, gain: 1, rate: 1 }]);
  assert.equal(music.duration, (100 * 1152) / 44100);
  // The player tells how far it is, and it goes on from there, round and round.
  live.get(1).place = 2.25;
  assert.equal(music.currentTime, 2.25);
  music.pause();
  assert.deepEqual([live.size, music.currentTime], [0, 2.25]);
  music.playbackRate = 1.5;
  await music.play();
  assert.deepEqual([plays[1].start, plays[1].rate, plays[1].loop], [2.25, 1.5, true]);
  music.playbackRate = 9;
  assert.deepEqual([live.get(2).rate, music.playbackRate], [4, 9]);
  assert.throws(() => (music.playbackRate = Number.NaN), TypeError);
  // It is over when the player is through with it.
  live.clear();
  tick();
  assert.deepEqual([told, music.paused, music.currentTime], [['playing', 'pause', 'playing', 'ended'], true, 0]);
});

// Break caught: a game without any sound after it was left from its pause menu, where it had suspended its sound.
test('a scene that goes while its sound is suspended leaves that of the next one running', async t => {
  const { window, live, plays, tick } = await page(t, { files: { 'engine.wav': 1 }, voices: true }),
    { createBrowserAudio } = window.Egret,
    engine = async ({ mixer }) => mixer.decode(await (await window.fetch('assets/engine.wav')).arrayBuffer());
  const first = createBrowserAudio(),
    loop = first.mixer.play(await engine(first), { loop: true });
  live.get(1).place = 0.25;
  first.mixer.suspend();
  first.mixer.suspend('menu');
  assert.deepEqual([live.size, first.mixer.state, loop.state], [0, 'suspended', 'playing']);
  first.mixer.resume();
  assert.equal(first.mixer.state, 'suspended');
  first.dispose();
  const next = createBrowserAudio();
  assert.equal(next.mixer.state, 'running');
  tick();
  assert.deepEqual([plays.length, live.size], [1, 0]);
  next.mixer.play(await engine(next), { loop: true });
  assert.deepEqual([plays[1].start, live.size], [0, 1]);
  // What one scene holds is given back once.
  first.dispose();
  next.mixer.suspend();
  first.dispose();
  assert.deepEqual([next.mixer.state, live.size], ['suspended', 0]);
});

/** The page of a game with these files, on a player that a test plays. */
async function page(t, { files = {}, boot = {}, desk = false, voices = false, phone = {}, ...session } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-page-')),
    entry = path.join(dir, 'ports.mjs'),
    kit = path.join(wing, 'vendor/egret2d/egret2d.mjs');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await build({
    stdin: {
      contents: "export * from './native-ports.mjs'; export { createImageData2D, encodeWav } from '@egret/engine';",
      resolveDir: path.join(wing, 'server')
    },
    outfile: entry,
    bundle: true,
    format: 'esm',
    alias: {
      '@egret/engine/audio': kit,
      '@egret/engine': kit,
      '@egret/native-audio': path.join(path.dirname(wing), 'runtime-sdk/project/native-audio.mjs')
    }
  });
  const { createWingPorts, createImageData2D, encodeWav } = await import(pathToFileURL(entry)),
    life = new AbortController(),
    log = [],
    plays = [],
    live = new Map(),
    ticks = new Set();
  t.after(() => life.abort());
  const packed = { 'effects.wav': new Uint8Array(encodeWav([Float32Array.of(0, 0.5)], 22050)) },
    assets = {};
  for (const [name, bytes] of Object.entries(files)) {
    packed['packed/' + name] =
      typeof bytes === 'number' ? new Uint8Array(encodeWav([new Float32Array(bytes * 22050)], 22050)) : bytes;
    assets['assets/' + name] = 'packed/' + name;
  }
  const play = (name, spec) => {
    const sound = { name, ...spec };
    live.set(plays.push(sound), sound);
    return plays.length;
  };
  const canvas = { clientWidth: 320, clientHeight: 200 },
    hostPorts = {
      canvas,
      host: {
        signal: life.signal,
        platform: desk ? 'Desktop' : 'Android',
        keyboardAndMouse: desk,
        ...phone,
        assets: {
          readText: async name => new TextDecoder().decode(packed[name]),
          async *readChunks(name) {
            yield packed[name].slice();
          }
        },
        images: {
          // A picture of the test is two numbers, its size, and all of it has the colour that comes after them.
          async decode([width, height, ...color]) {
            if (!width) throw new Error('No picture');
            return createImageData2D({
              width,
              height,
              pixels: Uint8Array.from({ length: width * height * 4 }, (_, i) => color[i % 4])
            });
          }
        },
        audio: {
          state: 'running',
          subscribe: () => () => {},
          onTick(tick) {
            ticks.add(tick);
            return () => ticks.delete(tick);
          },
          master: () => true,
          gain: (id, gain) => live.has(id) && (live.get(id).gain = gain) >= 0,
          stop: id => live.delete(id),
          alive: id => live.has(id),
          play,
          ...(voices && {
            voices: {
              play,
              begin: () => true,
              gain: (id, gain) => live.has(id) && (live.get(id).gain = gain) >= 0,
              rate: (id, rate) => live.has(id) && (live.get(id).rate = rate) > 0,
              pan: id => live.has(id),
              position: id => live.get(id)?.place ?? -1,
              store: () => true,
              forget: () => true
            }
          })
        }
      }
    },
    held = new Map([['kept', 'yes']]),
    window = await createWingPorts(
      {
        services: {
          storage: { getItem: key => held.get(key) ?? null },
          state: ({ wingLog }) => log.push(wingLog),
          ...session
        },
        egret: { Sprite: class Sprite {} },
        hostPorts
      },
      { tuning: {}, tables: [1], ...boot },
      { width: 320, height: 200, assets, ranges: [{ path: 'effects.wav', first: 0, count: 2 }] }
    );
  return { window, hostPorts, canvas, life, log, plays, live, tick: () => ticks.forEach(tick => tick()) };
}
/** Keeps the names of the events of a thing. */
function hear(target, ...types) {
  const told = [];
  for (const type of types) target.addEventListener(type, () => told.push(type));
  return told;
}

test('the names of a page are there, and what a player cannot do says so', async t => {
  const { window, hostPorts, log, life } = await page(t);
  const { document } = window;
  const own = window.console;
  t.after(() => (window.console = own));
  for (const name of [
    'document navigator location localStorage sessionStorage matchMedia fetch WebSocket URL URLSearchParams Event',
    'CustomEvent EventTarget Audio HTMLAudioElement Image HTMLImageElement ImageData HTMLCanvasElement Path2D',
    'ResizeObserver createImageBitmap requestAnimationFrame cancelAnimationFrame setInterval clearInterval setTimeout',
    'clearTimeout queueMicrotask AbortController structuredClone performance console TextEncoder TextDecoder atob btoa'
  ].flatMap(names => names.split(' ')))
    assert.ok(window[name] !== undefined, name);
  // A game asks for these before it uses them, and goes another way.
  for (const name of ['crypto', 'Blob', 'OffscreenCanvas', 'XMLHttpRequest', 'Worker', 'indexedDB', 'alert', 'screen'])
    assert.equal(window[name], undefined, name);
  assert.equal(window.URL.createObjectURL, undefined);
  assert.deepEqual(
    [window.self === window, window.globalThis === window, window.parent === window],
    [true, true, true]
  );
  assert.deepEqual([window.innerWidth, window.innerHeight, document.body.clientWidth], [320, 200, 320]);
  // The canvas of this player does not tell its pixels. Of one that has three to the unit, the page has as many.
  assert.equal(window.devicePixelRatio, 1);
  Object.assign(hostPorts.canvas, { width: 960, height: 600 });
  assert.equal(window.devicePixelRatio, 3);
  assert.deepEqual(
    [window.matchMedia('(orientation: landscape)').matches, window.matchMedia('(min-width: 400px)').matches],
    [true, false]
  );
  assert.deepEqual([window.navigator.maxTouchPoints, window.navigator.onLine], [1, false]);
  assert.equal(window.navigator.userAgent, 'EgretPlayer (Android; Mobile)');
  assert.match(window.navigator.language, /^[a-z]{2}/);
  const canvas = document.createElement('CANVAS');
  assert.ok(canvas instanceof window.HTMLCanvasElement && canvas.getContext('2d').fillRect);
  assert.ok(document.createElement('img') instanceof window.HTMLImageElement);
  assert.ok(document.createElement('audio') instanceof window.HTMLAudioElement);
  for (const name of ['div', 'video', 'iframe', 'input'])
    assert.throws(() => document.createElement(name), { name: 'NotSupportedError' });
  assert.throws(() => document.createElement('a').click(), { message: /saves no file/ });
  // What a game adds to its page is there for the game alone.
  const warnings = [],
    { warn } = console;
  t.after(() => (console.warn = warn));
  console.warn = text => warnings.push(text);
  canvas.id = 'scratch';
  document.body.appendChild(canvas);
  document.body.append(document.createElement('img'));
  assert.deepEqual(
    [document.getElementById('scratch') === canvas, document.body.contains(canvas), warnings.length],
    [true, true, 1]
  );
  assert.match(warnings[0], /is not seen/);
  canvas.remove();
  assert.equal(document.getElementById('scratch'), null);
  canvas.setAttribute('data-kind', 5);
  assert.deepEqual([canvas.getAttribute('data-kind'), canvas.hasAttribute('id')], ['5', false]);
  window.sessionStorage.setItem('a', 1);
  assert.deepEqual(
    [window.sessionStorage.getItem('a'), window.sessionStorage.length, window.sessionStorage.key(0)],
    ['1', 1, 'a']
  );
  assert.deepEqual([window.sessionStorage.getItem('kept'), window.localStorage.getItem('kept')], [null, 'yes']);
  // A phone that tells the languages of its system is read as a page of that phone is.
  const { window: told } = await page(t, { phone: { languages: ['zh-CN', 'en-US'] } });
  assert.deepEqual([told.navigator.language, told.navigator.languages], ['zh-CN', ['zh-CN', 'en-US']]);
  const { window: silent } = await page(t, { phone: { languages: [] } });
  assert.match(silent.navigator.language, /^[a-z]{2}/);
  assert.deepEqual(silent.navigator.languages, [silent.navigator.language]);
  const { window: big } = await page(t, { desk: true });
  assert.deepEqual([big.navigator.maxTouchPoints, big.matchMedia('(pointer: fine)').matches], [0, true]);
  assert.equal(big.navigator.userAgent, 'EgretPlayer (Desktop)');
  life.abort();
  assert.deepEqual(log, []);
});

test('a game that changes the viewport of its page decides whether its stage reaches under a notch', async t => {
  const { window, hostPorts } = await page(t),
    { document } = window,
    viewport = document.querySelector('meta[name="viewport"]');
  assert.equal(document.head.querySelector('meta[name=viewport]'), viewport);
  for (const other of ['meta[name="theme-color"]', 'meta', 'canvas']) assert.equal(document.querySelector(other), null);
  assert.deepEqual([hostPorts.covers(), viewport.content], [true, viewport.getAttribute('content')]);
  viewport.setAttribute('content', 'width=device-width,initial-scale=1');
  assert.equal(hostPorts.covers(), false);
  viewport.content = 'width=device-width, viewport-fit = cover';
  assert.equal(hostPorts.covers(), true);
});

test('timers and the state of the page follow the player', async t => {
  const { window, hostPorts } = await page(t);
  const { events } = hostPorts,
    told = hear(window, 'pagehide', 'pageshow', 'blur', 'pointerdown');
  window.document.addEventListener('visibilitychange', () => told.push(window.document.visibilityState));
  events.emit('blur');
  events.emit('focus');
  assert.deepEqual(told.splice(0), ['hidden', 'pagehide', 'blur', 'visible', 'pageshow']);
  let frames = 0;
  window.requestAnimationFrame(() => frames++);
  window.cancelAnimationFrame(window.requestAnimationFrame(() => (frames += 100)));
  const beats = [],
    timer = window.setInterval((...values) => beats.push(values), 0, 'a', 'b');
  await new Promise(done => setTimeout(done, 5));
  events.emit('tick');
  events.emit('tick');
  assert.deepEqual([frames, beats[0]], [1, ['a', 'b']]);
  window.clearInterval(timer);
  // The window hears of what happens on the canvas on the way there and on the way back, once each.
  window.addEventListener('pointerdown', () => told.push('early'), true);
  const event = { type: 'pointerdown' };
  events.capture(event);
  assert.deepEqual(told.splice(0), ['early']);
  events.emit('pointerdown', event);
  assert.deepEqual([told, window.navigator.userActivation.hasBeenActive], [['pointerdown'], true]);
});

test('the senses of a phone are names of its page, and it asks for them between two frames', async t => {
  const { window, hostPorts } = await page(t);
  assert.deepEqual(
    [window.navigator.vibrate, window.navigator.geolocation, window.DeviceMotionEvent],
    [undefined, undefined, undefined]
  );
  hostPorts.events.emit('tick');
  const asked = [],
    phone = {
      sharedGameCapabilities: ['host.vibrate', 'host.motion', 'host.location'],
      host: { call: (action, value) => new Promise(() => asked.push([action, value])) }
    };
  const held = await page(t, { phone });
  const { navigator } = held.window;
  assert.equal(navigator.vibrate(30), true);
  assert.ok('geolocation' in navigator && 'ondeviceorientation' in held.window);
  held.window.addEventListener('devicemotion', () => {});
  held.hostPorts.events.emit('tick');
  held.hostPorts.events.emit('blur');
  assert.deepEqual(asked, [
    ['egret.vibrate', { pattern: [30] }],
    ['egret.motion', { orientation: false, motion: true, after: 0 }],
    ['egret.motion', { stop: true }]
  ]);
});

test('an error that nothing in a game catches stops what threw it alone, and the window hears of it', async t => {
  const { window, hostPorts } = await page(t),
    told = [],
    logged = [],
    { error } = console;
  t.after(() => (console.error = error));
  console.error = cause => logged.push(cause.message);
  const fails = name => () => {
    throw new Error(name);
  };
  window.addEventListener('error', event => {
    told.push(event.message);
    if (event.error.message === 'known') event.preventDefault();
  });
  let ran = 0;
  for (const name of ['timer', 'known']) window.setTimeout(fails(name));
  window.setTimeout((...values) => (ran += values.length), 0, 'a', 'b');
  window.queueMicrotask(fails('microtask'));
  window.requestAnimationFrame(fails('frame'));
  window.requestAnimationFrame(() => ran++);
  new window.ResizeObserver(fails('size')).observe(hostPorts.canvas);
  const timer = window.setInterval(fails('interval'), 0);
  await new Promise(done => setTimeout(done, 10));
  hostPorts.events.emit('tick');
  window.clearInterval(timer);
  const names = ['microtask', 'timer', 'known', 'size', 'frame', 'interval'];
  assert.deepEqual(
    told,
    names.map(name => 'Error: ' + name)
  );
  assert.deepEqual([logged, ran], [names.filter(name => name !== 'known'), 3]);
  // The function under this name has a form of its own.
  window.onerror = (message, source, line, column, cause) => {
    told.push([message, cause.message]);
    return cause.message === 'mine';
  };
  told.length = logged.length = 0;
  for (const name of ['mine', 'other']) window.requestAnimationFrame(fails(name));
  hostPorts.events.emit('tick');
  assert.deepEqual(told, [['Error: mine', 'mine'], 'Error: mine', ['Error: other', 'other'], 'Error: other']);
  assert.deepEqual(logged, ['other']);
});

test('files of the package and pictures in a text are read as in a page', async t => {
  const red = [255, 0, 0, 255],
    { window } = await page(t, {
      files: {
        '树.png': Uint8Array.of(3, 2, ...red),
        'no.png': Uint8Array.of(0),
        'a.txt': new TextEncoder().encode('é')
      }
    }),
    { fetch, Image } = window;
  const answer = await fetch('/assets/a.txt?v=2');
  assert.deepEqual([answer.ok, await answer.text(), (await answer.arrayBuffer()).byteLength], [true, 'é', 2]);
  assert.deepEqual(await (await fetch('tables.json')).json(), [1]);
  assert.equal(await (await fetch('data:text/plain,a%20b')).text(), 'a b');
  assert.equal(await (await fetch('data:text/plain;charset=utf-8;base64,5L2g')).text(), '你');
  await assert.rejects(fetch('assets/none.txt'), /Missing Wing asset/);
  await assert.rejects(fetch('assets/a.txt', { method: 'POST' }), { name: 'NotSupportedError' });
  await assert.rejects(fetch('https://e.com/a'), { name: 'NotSupportedError' });
  const load = src => {
    const image = new Image();
    image.src = src;
    assert.equal(image.complete, false);
    return new Promise(done => {
      image.onload = () => done(image);
      image.onerror = ({ message }) => done(message);
    });
  };
  const tree = await load('assets/%E6%A0%91.png');
  assert.deepEqual([tree.naturalWidth, tree.height, tree.complete, tree.data.length], [3, 2, true, 24]);
  const held = await load('data:image/png;base64,' + codec.base64Of(Uint8Array.of(1, 1, ...red)));
  assert.deepEqual([held.width, [...held.data]], [1, red]);
  assert.match(await load('assets/no.png'), /No picture/);
  assert.match(await load('assets/none.png'), /Missing Wing asset/);
  assert.match(await load('https://e.com/a.png'), /lists no server/);
  // Only the last picture that an element is given arrives.
  const image = new Image(),
    told = hear(image, 'load', 'error');
  image.src = 'assets/none.png';
  image.src = 'assets/树.png';
  await image.decode();
  await rest();
  assert.deepEqual([told, image.naturalWidth], [['load'], 3]);
  const pen = window.document.createElement('canvas').getContext('2d');
  pen.drawImage(tree, 1, 1);
  assert.deepEqual([...pen.getImageData(0, 1, 2, 1).data], [0, 0, 0, 0, ...red]);
  const part = await window.createImageBitmap(tree, 1, 0, 4, 1);
  assert.deepEqual([part.width, part.height, [...part.data.subarray(4, 12)]], [4, 1, [...red, 0, 0, 0, 0]]);
  const whole = await window.createImageBitmap(await (await fetch('assets/树.png')).blob());
  assert.equal(whole.width, 3);
  whole.close();
  assert.throws(() => pen.drawImage(whole, 0, 0), { name: 'InvalidStateError' });
  const file = encodePng({ data: new Uint8Array(4), width: 1, height: 1 });
  assert.ok(file.length > 60);
});

test('a sound element knows its length, begins at its place and says when it is over', async t => {
  const { window, plays, live, tick } = await page(t, {
    files: { 'song.wav': 2, 'song.mp3': Uint8Array.of(1), 'pop.wav': 1 }
  });
  const song = new window.Audio('assets/song.wav'),
    told = hear(song, 'loadedmetadata', 'canplaythrough', 'playing', 'pause', 'ended');
  assert.deepEqual([song.paused, Number.isNaN(song.duration), song.currentTime], [true, true, 0]);
  await rest();
  assert.deepEqual([song.duration, told.splice(0)], [2, ['loadedmetadata', 'canplaythrough']]);
  song.currentTime = 1.5;
  song.volume = 0.4;
  await song.play();
  assert.deepEqual(plays.at(-1), { name: 'packed/song.wav', first: 33075, count: 11025, loop: false, gain: 0.4 });
  song.muted = true;
  assert.equal(plays.at(-1).gain, 0);
  song.muted = false;
  // It goes on from where it was held.
  await new Promise(done => setTimeout(done, 30));
  tick();
  song.pause();
  assert.deepEqual([live.size, song.paused, song.currentTime > 1.5], [0, true, true]);
  await song.play();
  assert.ok(plays.at(-1).first > 33075);
  live.clear();
  tick();
  assert.deepEqual([told, song.paused, song.currentTime], [['playing', 'pause', 'playing', 'ended'], true, 0]);
  // A sound that goes round from a place in it begins at its start after that.
  song.loop = true;
  song.currentTime = 1;
  await song.play();
  assert.deepEqual([plays.at(-1).first, plays.at(-1).loop], [22050, false]);
  live.clear();
  tick();
  assert.deepEqual([plays.at(-1).first, plays.at(-1).loop, song.paused], [undefined, true, false]);
  song.pause();
  // A file that no player can begin within is heard from its start.
  const other = new window.Audio('assets/song.mp3');
  other.currentTime = 5;
  await other.play();
  assert.deepEqual([plays.at(-1).name, plays.at(-1).first, other.currentTime], ['packed/song.mp3', undefined, 0]);
  const count = plays.length;
  const early = new window.Audio('assets/pop.wav');
  early.currentTime = 0.5;
  const pending = early.play();
  early.pause();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(plays.length, count);
  const none = new window.Audio('assets/none.wav'),
    failed = hear(none, 'error');
  await assert.rejects(none.play(), { name: 'NotSupportedError' });
  assert.deepEqual(failed, ['error']);
  assert.throws(() => window.Egret.createBrowserAudio().context.createBufferSource().start(), Error);
});
