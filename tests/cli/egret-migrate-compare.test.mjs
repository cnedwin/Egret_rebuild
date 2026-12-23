// SPDX-License-Identifier: Apache-2.0
// The parts of `egret-migrate compare` that run without a browser: how pictures are judged, what the pages are served,
// and the clock that both pages run by, here in a page made of small stand-ins.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { PNG } from 'pngjs';
import { controlPage } from '../../tools/egret-migrate/compare-page.mjs';
import { comparePictures, comparePort, firstDifference, serve, verdict } from '../../tools/egret-migrate/compare.mjs';

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-compare-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('pictures are the same up to rounding, close with a few pixels off, and different beyond that', t => {
  const dir = folder(t);
  const write = (name, width, height, changes = []) => {
    const png = new PNG({ width, height });
    for (let i = 0; i < png.data.length; i += 4) {
      png.data[i] = (i / 4) % 200;
      png.data[i + 1] = 90;
      png.data[i + 3] = 255;
    }
    for (const [x, y, channel, by] of changes) png.data[(y * width + x) * 4 + channel] += by;
    const file = path.join(dir, name + '.png');
    fs.writeFileSync(file, PNG.sync.write(png));
    return file;
  };
  const first = write('first', 100, 100);
  const judge = (...more) => {
    const found = comparePictures(first, write('other', ...more), path.join(dir, 'diff.png'));
    // What the classic renderer showed in place of Egret 7 does not count, unless the player saw something else.
    const status = verdict(found);
    assert.equal(verdict(found, true), status === 'different' ? 'different' : 'covered');
    return { ...found, status };
  };
  assert.deepEqual(judge(100, 100), { largest: 0, beyondRounding: 0, visible: 0, status: 'same' });
  assert.equal(judge(100, 100, [[5, 5, 1, 4]]).status, 'same');
  assert.equal(fs.existsSync(path.join(dir, 'diff.png')), false);
  const few = judge(100, 100, [
    [7, 9, 1, 60],
    [11, 30, 2, 5]
  ]);
  assert.deepEqual(few, {
    largest: 60,
    beyondRounding: 0.0002,
    visible: 0.0001,
    box: { left: 7, top: 9, right: 12, bottom: 31 },
    status: 'close'
  });
  const marked = PNG.sync.read(fs.readFileSync(path.join(dir, 'diff.png'))).data;
  assert.deepEqual([...marked.subarray((9 * 100 + 7) * 4, (9 * 100 + 7) * 4 + 3)], [255, 160, 0]);
  const many = Array.from({ length: 6 }, (_, i) => [i, 0, 1, 17]);
  assert.equal(judge(100, 100, many).status, 'different');
  assert.equal(judge(100, 99).status, 'different');
  // One colour all over says that a game did not start.
  const plain = path.join(dir, 'plain.png'),
    png = new PNG({ width: 4, height: 4 });
  png.data.fill(255);
  fs.writeFileSync(plain, PNG.sync.write(png));
  assert.equal(comparePictures(plain, plain).flat, true);
  assert.equal(comparePictures(first, first).flat, undefined);
});

test('two logs of sounds are compared in order', () => {
  const played = [
    [100, 'a.mp3', false, 1],
    [250, 'b.mp3', true, 0.5]
  ];
  assert.equal(firstDifference(played, structuredClone(played)), null);
  assert.deepEqual(firstDifference(played, played.slice(0, 1)), { at: 1, old: [played[1]], new: [] });
  assert.equal(firstDifference(played, [played[0], [250, 'b.mp3', true, 0.4]]).at, 1);
});

test('both pages get the same files, and only the side with Egret 7 gets its renderer', async t => {
  const dir = folder(t),
    root = path.join(dir, 'web');
  fs.mkdirSync(path.join(root, 'js'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(root, 'index.html'), '<title>game</title>');
  fs.writeFileSync(path.join(root, 'ton 1.mp3'), '0123456789');
  fs.writeFileSync(path.join(root, 'empty.json'), '');
  fs.writeFileSync(path.join(root, 'js/egret7-classic.js'), '// renderer');
  fs.writeFileSync(
    path.join(root, 'js/egret7-engine.js'),
    'const at = globalThis.performance.now(); mine.setTimeout();'
  );
  const [classic, seven] = await Promise.all([serve(root, true), serve(root, false)]);
  t.after(() => (classic.close(), seven.close()));
  const get = (side, key, range) => fetch(side.url + key, { headers: range ? { range } : {} });
  assert.equal(await (await get(classic, '')).text(), '<title>game</title>');
  assert.equal(await (await get(classic, 'js/egret7-classic.js?v=1')).text(), '');
  assert.equal(await (await get(seven, 'js/egret7-classic.js')).text(), '// renderer');
  // The graphics device works in real time.
  const engine = await (await get(seven, 'js/egret7-engine.js')).text();
  assert.match(engine, /const at = __real\.performance\.now\(\); mine\.setTimeout\(\);$/);
  // A browser knows how long a sound is only when it knows how large the file is.
  const whole = await get(classic, 'ton%201.mp3');
  assert.deepEqual(
    ['content-type', 'content-length', 'accept-ranges'].map(name => whole.headers.get(name)),
    ['audio/mpeg', '10', 'bytes']
  );
  const part = await get(classic, 'ton%201.mp3', 'bytes=4-');
  assert.deepEqual(
    [part.status, part.headers.get('content-range'), await part.text()],
    [206, 'bytes 4-9/10', '456789']
  );
  assert.equal(await (await get(classic, 'ton%201.mp3', 'bytes=2-4')).text(), '234');
  assert.equal((await get(classic, 'ton%201.mp3', 'bytes=10-')).status, 416);
  assert.equal((await get(classic, 'empty.json')).status, 200);
  assert.equal((await get(classic, 'none.png')).status, 404);
  assert.equal((await get(classic, '..%2fsecret.txt')).status, 404);
});

test('a comparison starts from a port and writes to a new folder', async t => {
  const dir = folder(t),
    out = path.join(dir, 'out');
  await assert.rejects(comparePort({ ported: dir, out }), { code: 'COMPARE_INPUT' });
  fs.mkdirSync(path.join(dir, 'web'));
  fs.writeFileSync(path.join(dir, 'port.json'), JSON.stringify({ source: { start: {} }, engine: {} }));
  await assert.rejects(comparePort({ ported: dir, out: dir }), /exists/);
  await assert.rejects(comparePort({ ported: dir, out, view: 'large' }), /--view/);
  await assert.rejects(comparePort({ ported: dir, out, old: path.join(dir, 'none') }), /--old/);
  assert.equal(fs.existsSync(out), false);
});

test('a comparison ends when its browser does', async t => {
  const dir = folder(t),
    playwright = path.join(dir, 'playwright.mjs'),
    listens = () => process.getActiveResourcesInfo().includes('TCPServerWrap');
  fs.writeFileSync(
    playwright,
    `const gone = async () => { throw new Error('The browser has been closed'); };
    export const chromium = { launch: async () => ({ newContext: gone, close: gone }) };`
  );
  fs.mkdirSync(path.join(dir, 'web'));
  fs.writeFileSync(path.join(dir, 'web', 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(dir, 'port.json'), JSON.stringify({ source: { start: {} }, engine: {} }));
  await assert.rejects(comparePort({ ported: dir, out: path.join(dir, 'out'), playwright }), /browser has been closed/);
  // A server that still listened would keep the command waiting. One that was told to close takes a moment.
  for (let i = 0; i < 50 && listens(); i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(listens(), false);
});

/** A page as far as the clock of a comparison needs one. Requests and pictures end when a test says so. */
function openPage({ seed = 7, online = false, storage = null } = {}) {
  const sent = [],
    failures = [];
  class XMLHttpRequest extends EventTarget {
    readyState = 0;
    open(_method, url) {
      this.url = url;
      this.readyState = 1;
    }
    send() {
      sent.push(this);
    }
    abort() {
      this.readyState = 0;
    }
    end() {
      this.readyState = 4;
      this.dispatchEvent(new Event('loadend'));
    }
  }
  const element = () =>
    class extends EventTarget {
      #src = '';
      get src() {
        return this.#src;
      }
      set src(value) {
        this.#src = String(value);
        if (value) sent.push(this);
      }
      get complete() {
        return true;
      }
      decode() {}
    };
  class HTMLMediaElement extends EventTarget {
    #src = '';
    duration = NaN;
    volume = 1;
    loop = false;
    playbackRate = 1;
    get src() {
      return this.#src;
    }
    set src(value) {
      this.#src = value;
    }
    load() {}
  }
  class HTMLAudioElement extends HTMLMediaElement {}
  class MessageChannel {
    port1 = {};
    port2 = { postMessage: () => setImmediate(() => this.port1.onmessage()) };
  }
  const saved = {};
  const page = vm.createContext({
    XMLHttpRequest,
    HTMLImageElement: element(),
    HTMLScriptElement: element(),
    HTMLMediaElement,
    HTMLAudioElement,
    Audio: HTMLAudioElement,
    MessageChannel,
    Event,
    EventTarget,
    CloseEvent,
    DOMException,
    URL,
    WebSocket: class extends EventTarget {
      send() {}
    },
    Response: class {},
    CSSStyleSheet: class {
      replaceSync() {}
    },
    performance: { now: () => performance.now() },
    // A load may take ten seconds of real time. The process does not wait for that.
    setTimeout: (...args) => setTimeout(...args).unref(),
    clearTimeout,
    requestAnimationFrame: run => setImmediate(run),
    reportError: error => failures.push(error.message),
    location: { href: 'http://127.0.0.1:1/' },
    localStorage: { setItem: (key, value) => (saved[key] = value) },
    document: { baseURI: 'http://127.0.0.1:1/', adoptedStyleSheets: [], timeline: {}, getAnimations: () => [] }
  });
  vm.runInContext('var window = this;', page);
  vm.runInContext(`(${controlPage})`, page)({ seed, online, storage, epoch: Date.UTC(2020, 0, 1) });
  return { page, sent, failures, saved, step: count => page.__compare.step(count) };
}

test('the time of a page moves with its frames alone, and what is due runs in the order of its time', async () => {
  const { page, step, failures, saved } = openPage({ storage: { lives: '3' } }),
    seen = [];
  const note = name => () => seen.push([name, Math.round(page.performance.now())]);
  assert.deepEqual(saved, { lives: '3' });
  page.setTimeout(note('late'), 40);
  page.setTimeout(note('second'), 12);
  page.setTimeout(note('soon'), 5);
  const every = page.setInterval(note('every'), 30);
  page.clearTimeout(page.setTimeout(note('never'), 1));
  page.setTimeout(() => {
    throw new Error('a mistake of the game');
  }, 2);
  page.requestAnimationFrame(function again() {
    note('frame')();
    if (page.performance.now() < 40) page.requestAnimationFrame(again);
  });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(seen, []);
  await step(3);
  assert.deepEqual(seen, [
    ['soon', 17],
    ['second', 17],
    ['frame', 17],
    ['every', 33],
    ['frame', 33],
    ['late', 50],
    ['frame', 50]
  ]);
  page.clearInterval(every);
  assert.deepEqual(failures, ['a mistake of the game']);
  assert.equal(vm.runInContext('Date.now() - Date.UTC(2020, 0, 1)', page), 50);
  assert.equal(vm.runInContext('new Date().getUTCFullYear() + new Date(0).getUTCFullYear()', page), 2020 + 1970);
});

test('random numbers come from the seed', () => {
  const draw = seed => vm.runInContext('[Math.random(), Math.random(), Math.random()].join()', openPage({ seed }).page);
  assert.equal(draw(7), draw(7));
  assert.notEqual(draw(7), draw(8));
  assert.ok(
    draw(7)
      .split(',')
      .every(value => value >= 0 && value < 1)
  );
});

test('loads end in the order they began, and no frame begins before they have', async () => {
  const { page, sent, step } = openPage(),
    seen = [];
  const ask = url => {
    const request = new page.XMLHttpRequest();
    request.addEventListener('loadend', () => seen.push(url));
    request.open('GET', url);
    request.send();
    return request;
  };
  ask('one.json');
  ask('two.json');
  const picture = new page.HTMLImageElement();
  picture.src = 'three.png';
  assert.equal(picture.complete, false);
  assert.equal(picture.src, 'http://127.0.0.1:1/three.png');
  assert.deepEqual(
    sent.map(({ url }) => url),
    ['one.json']
  );
  let frame = false;
  const moving = step(1).then(() => (frame = true));
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(frame, false);
  sent[0].end();
  sent[1].end();
  assert.equal(sent[2], picture);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(frame, false);
  picture.dispatchEvent(new Event('load'));
  await moving;
  assert.deepEqual(seen, ['one.json', 'two.json']);
  assert.equal(picture.complete, true);
});

test('a request that is opened again while its answer is read does not hold up the page', async () => {
  const { page, sent, step } = openPage();
  const request = new page.XMLHttpRequest();
  request.open('GET', 'one.json');
  request.send();
  // The browser reports nothing more about the first request.
  request.open('GET', 'two.json');
  request.send();
  assert.equal(sent.length, 2);
  sent[1].end();
  await step(1);
});

test('without a network a connection fails in the time of the page', async () => {
  const { page, step } = openPage(),
    seen = [];
  const socket = vm.runInContext("new WebSocket('ws://game.example/room')", page);
  assert.ok(socket instanceof page.WebSocket);
  socket.onerror = () => seen.push('error');
  socket.onclose = ({ code }) => seen.push(code);
  assert.equal(socket.url, 'ws://game.example/room');
  assert.throws(() => socket.send('hello'), { name: 'InvalidStateError' });
  await step(1);
  assert.deepEqual([socket.readyState, ...seen], [0]);
  await step(1);
  assert.deepEqual([socket.readyState, ...seen], [3, 'error', 1006]);
});

test('a sound ends when its length has passed in the time of the page', async () => {
  const { page, step } = openPage(),
    seen = [];
  const sound = vm.runInContext("new Audio('sounds/bell%201.mp3')", page);
  sound.src = 'sounds/bell%201.mp3';
  sound.duration = 0.1;
  sound.dispatchEvent(new Event('canplaythrough'));
  sound.addEventListener('ended', () => seen.push(Math.round(page.performance.now())));
  await step(1);
  sound.play();
  await step(3);
  assert.equal(sound.paused, false);
  sound.pause();
  assert.ok(Math.abs(sound.currentTime - 0.05) < 1e-9);
  await step(10);
  assert.deepEqual(seen, []);
  sound.play();
  await step(4);
  assert.equal(seen.length, 1);
  assert.equal(sound.ended, true);
  assert.deepEqual(
    Array.from(page.__compare.sounds, ([, ...rest]) => Array.from(rest)),
    [
      ['bell 1.mp3', false, 1],
      ['bell 1.mp3', false, 1]
    ]
  );
});
