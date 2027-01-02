// SPDX-License-Identifier: Apache-2.0
// The script half of the desktop host's browser renderer, without the host: page.js and webgpu.js run in a realm of
// their own over a stand-in that notes each native call. verify.mjs checks the same against a real GPU.
import assert from 'node:assert/strict';
import './canvas2d.test.mjs';
import './overlay.test.mjs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {comparePixels, summary} from './compare.mjs';
import {prepareWebGpuScene} from './prepare.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const source = name => readFile(path.join(root, 'runtime-sdk/desktop/host/src/webgpu', name), 'utf8');
const [PAGE, WEBGPU, TABLES] = await Promise.all(['page.js', 'webgpu.js', 'tables.rs'].map(source));

/** The names of the tables as the host gives them, read from the table of the host itself. */
function tables() {
  const found = {};
  for (const [, name, body] of TABLES.matchAll(/pub const ([A-Z_]+): &\[\(&str, [^=]+=\s*&\[([\s\S]*?)\];/g))
    found[name.toLowerCase().replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())] = [...body.matchAll(/\(\s*"([^"]+)"/g)].map(match => match[1]);
  return found;
}

/** A page with a stand-in host. `calls` holds what crossed, as [name, ...arguments]; `events` is what the host tells next. */
function open({assets = {}, range, queueCommit, bootstrap, pointerLock, fullscreen, textInput, density = 1, registry, initialFocus, replayError} = {}) {
  const calls = [], events = [], said = [], failures = [];
  let number = 0;
  const words = new ArrayBuffer(4096), note = (name, answer) => (...given) => {
    // Lists are used again after the call.
    calls.push([name, ...given.map(value => Array.isArray(value) ? [...value] : value)]);
    return typeof answer === 'function' ? answer(...given) : answer;
  };
  const settle = (ticket, done, value) => { if (ticket !== undefined) events.push(0, ticket, done, value); };
  const next = () => ++number;
  // The page knows only the buffers of its own realm.
  const bytes = text => context.Uint8Array.from(new TextEncoder().encode(text)).buffer;
  const native = {initialFocus, queueCommit, tables: tables(), platform: 'MacIntel', search: '?word=%E7%99%BD', processors: 8,
    stream: () => words, events: () => events.length ? events.splice(0) : undefined, utf8Encode: bytes,
    utf8Decode: (data, fatal) => new TextDecoder('utf-8', {fatal, ignoreBOM: true}).decode(data),
    readAsset: note('readAsset', (name, ticket, header) => name in assets
      ? settle(ticket, true, header == null ? bytes(assets[name]) : range(header)) : settle(ticket, false, 'NotFoundError')),
    replay: (pass, count) => { calls.push(['replay', pass, [...new Uint32Array(words, 0, count)]]); if (replayError) throw replayError; },
    adapter: () => 0, adapterFeatures: () => ['timestamp-query'], adapterLimits: () => ['maxTextureDimension2D', '16384'],
    adapterInfo: () => ['vendor', 'card', 'Metal', 'false'], device: () => 0, deviceFeatures: () => [], deviceLimits: () => ['maxTextureDimension2D', '8192']};
  for (const name of ['buffer', 'texture', 'view', 'sampler', 'groupLayout', 'pipelineLayout', 'group', 'module', 'encoder', 'finish', 'beginPass', 'canvas', 'canvasTexture'])
    native[name] = note(name, next);
  native.pipeline = note('pipeline', (device, spec, ticket) => ticket < 0 ? next() : undefined);
  for (const name of ['endPass', 'submit', 'release', 'writeBuffer', 'destroyBuffer', 'destroyTexture', 'destroyDevice', 'configureCanvas', 'unconfigureCanvas',
    'copyTexture', 'copyBuffer', 'pushScope', 'unmapBuffer']) native[name] = note(name);
  native.mapBuffer = note('mapBuffer');
  native.workDone = note('workDone');
  native.popScope = note('popScope', null);
  const context = vm.createContext({EgretWebGPUHost: native, DOMException, performance: {now: () => performance.now()}, queueMicrotask, setTimeout, clearTimeout,
    AbortController, AbortSignal, console: {info() {}, warn: text => said.push(text), error: text => said.push(text)},
    EgretDesktop: {languages: () => 'zh-CN,en', setCursor() {}, fail: text => failures.push(text)}});
  if (textInput) context.EgretDesktop.textInput = textInput;
  if (pointerLock) native.pointerLock = pointerLock;
  if (fullscreen) native.fullscreen = fullscreen;
  if (registry) context.FinalizationRegistry = registry;
  if (bootstrap) {
    delete context.AbortController;
    delete context.AbortSignal;
    context.EgretNativePlayer = {now: () => performance.now()};
    vm.runInContext(bootstrap, context, {filename: 'bootstrap.js'});
  }
  context.Uint8Array = vm.runInContext('Uint8Array', context);
  vm.runInContext(PAGE, context, {filename: 'page.js'});
  vm.runInContext(WEBGPU, context, {filename: 'webgpu.js'});
  const page = vm.runInContext('globalThis', context);
  page.EgretPage.resize(640, 360, density);
  return {page, calls, events, said, failures, settle};
}
const names = calls => calls.map(([name]) => name);
async function device({page}) {
  return (await page.navigator.gpu.requestAdapter()).requestDevice();
}
const COLOR = {loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1]};

test('save commits are opt-in and only matched native receipts count', async () => {
  assert.equal(open().page.EgretDesktop.saveCommitAsync, undefined);
  const queued = [];
  const {page} = open({queueCommit: (...job) => queued.push(job)});
  const commit = page.EgretDesktop.saveCommitAsync;
  const expected = [['a', null], ['b', '旧档']];
  const settled = [];
  const first = commit('a', '次日', expected).then(status => settled.push(status));
  expected[1][1] = 'changed';
  const second = commit('b', 'new', expected);
  assert.deepEqual(queued[0], ['a', '次日', '[["a",null],["b","旧档"]]']);
  page.EgretPage.saveResult(99, 'saved');
  page.EgretPage.saveResult(2, 'conflict');
  assert.equal(await second, 'conflict');
  assert.deepEqual(settled, []);
  page.EgretPage.saveResult(1, 'failed');
  page.EgretPage.saveResult(1, 'saved');
  await first;
  assert.deepEqual(settled, ['failed']);
});

test('invalid and backlogged save requests never become pending writes', async () => {
  let count = 0;
  const {page} = open({queueCommit: () => ++count});
  const commit = page.EgretDesktop.saveCommitAsync;
  for (const rows of [null, [], [['b', null]], [['a']], [['a', undefined]], [['a', null], ['a', 'old']]])
    assert.equal(await commit('a', 'next', rows), 'invalid');
  assert.equal(await commit('a', '\ud800', [['a', null]]), 'invalid');
  assert.equal(count, 0);
  const post = () => commit('a', 'next', [['a', null]]);
  const full = Array.from({length: 8}, post);
  assert.equal(await post(), 'busy');
  assert.equal(count, 8);
  for (let i = 1; i <= 8; i++) page.EgretPage.saveResult(i, 'saved');
  assert.deepEqual(await Promise.all(full), Array(8).fill('saved'));
  const again = post();
  page.EgretPage.saveResult(9, 'conflict');
  assert.equal(await again, 'conflict');
  assert.equal(await open({queueCommit: () => 'busy'}).page.EgretDesktop.saveCommitAsync('a', 'x', [['a', null]]), 'busy');
});

test('WG overlay leases a device and one reusable slot without giving old contexts access', async () => {
  const host = open(), {page: {document}, calls} = host;
  const main = document.querySelector('canvas').getContext('webgpu');
  assert.throws(() => document.openEgretOverlay(), {name: 'InvalidStateError'});
  const owner = await device(host), other = await device(host);
  const config = {device: owner, format: 'bgra8unorm', alphaMode: 'premultiplied'};
  main.configure(config);
  const first = document.openEgretOverlay();
  const stale = first.canvas.getContext('webgpu');
  assert.throws(() => stale.configure({...config, device: other}), {name: 'InvalidStateError'});
  assert.throws(() => stale.configure({...config, alphaMode: 'opaque'}), {name: 'InvalidStateError'});
  stale.configure(config);
  stale.getCurrentTexture();
  first.dispose();
  const next = document.openEgretOverlay();
  const context = next.canvas.getContext('webgpu');
  context.configure(config);
  assert.throws(() => stale.configure(config), {name: 'InvalidStateError'});
  stale.unconfigure();
  first.dispose();
  assert.equal(context.getConfiguration().device, owner);
  assert.equal(names(calls).filter(name => name === 'canvas').length, 2);
  assert.equal(names(calls).filter(name => name === 'unconfigureCanvas').length, 1);
  next.dispose();
  assert.equal(main.getConfiguration().device, owner);
  assert.ok(!names(calls).includes('destroyDevice'));
});

test('WG01 the page has one canvas, the size of its window and the address of the scene', async () => {
  const {page} = open({density: 2});
  const canvas = page.document.querySelector('canvas');
  assert.equal(canvas, page.document.getElementById('game'));
  assert.deepEqual([page.innerWidth, page.innerHeight, page.devicePixelRatio, canvas.clientWidth, canvas.clientHeight], [640, 360, 2, 640, 360]);
  assert.equal(new page.URLSearchParams(page.location.search).get('word'), '白');
  assert.equal(canvas.getContext('2d'), null, 'a page without a kind of context gives null too');
  assert.throws(() => page.document.createElement('div'), {name: 'NotSupportedError'});
  const query = page.matchMedia('(orientation: portrait)');
  let changes = 0;
  query.addEventListener('change', event => { changes += event.matches ? 1 : 100; });
  page.EgretPage.resize(300, 600, 2);
  assert.deepEqual([query.matches, changes], [true, 1]);
  assert.equal(new page.URL('../a b.png?x#y', 'egret://game/deep/er/').href, 'egret://game/deep/a%20b.png?x#y');
});

test('WG02 files of the scene come through fetch, and nothing from elsewhere', async () => {
  const {page} = open({assets: {'data/level.json': '{"name":"院子"}'}}), beat = setInterval(() => page.EgretPage.turn(), 1);
  try {
    const answer = await page.fetch('data/level.json');
    assert.equal(answer.headers.get('content-type'), 'application/json');
    assert.equal((await answer.json()).name, '院子');
    await assert.rejects(answer.text(), /read already/);
    assert.throws(() => answer.clone(), /read already/);
    assert.equal((await page.fetch('none.bin')).status, 404);
    await assert.rejects(page.fetch('https://example.invalid/'), /only the files that the scene packs/);
    assert.equal(await (await page.fetch('data:text/plain,a%20b')).text(), 'a b');
    assert.equal((await page.fetch('100%.bin')).status, 404, 'a percent sign that stands for nothing is itself');
    assert.equal(new page.URLSearchParams('?done=100%&word=%E7%99%BD').get('done'), '100%');
    // What a reader does with its bytes stays with the reader.
    const blob = new page.Blob(['egret']), address = page.URL.createObjectURL(blob);
    new Uint8Array(await (await page.fetch(address)).arrayBuffer()).fill(0);
    assert.deepEqual([await blob.text(), await (await page.fetch(address)).text()], ['egret', 'egret']);
  } finally { clearInterval(beat); }
});

test('WG02-range a packed KTX2 mip crosses the host boundary on its own, with the file length', async () => {
  const total = 4096 * 4096, offset = total - 4;
  const bootstrap = await readFile(path.join(root, 'runtime-sdk/android/player/v8/project-bootstrap.js'), 'utf8');
  const {page, calls} = open({bootstrap, assets: {'level 1.ktx2': 'whole'}, range: header => {
    if (header === `bytes=${offset}-${total - 1}`) return [total, offset, new Uint8Array([0, 127, 128, 255]).buffer];
    if (header === 'bytes=0-0') return [total, 0, new Uint8Array([171]).buffer];
    return [total, 0, new ArrayBuffer(0)];
  }});
  const beat = setInterval(() => page.EgretPage.turn(), 1);
  try {
    const url = 'level%201.ktx2?lod=0#image', range = `bytes=${offset}-${total - 1}`;
    const mip = await page.fetch(url, {headers: {rAnGe: range}});
    assert.equal(mip.status, 206);
    assert.equal(mip.ok, true);
    assert.equal(mip.headers.get('Content-Type'), 'image/ktx2');
    assert.equal(mip.headers.get('Content-Range'), `bytes ${offset}-${total - 1}/${total}`);
    assert.equal(mip.headers.get('Content-Length'), '4');
    assert.equal(mip.headers.get('Accept-Ranges'), 'bytes');
    assert.equal(mip.clone().status, 206);
    assert.deepEqual([...await mip.bytes()], [0, 127, 128, 255]);
    assert.deepEqual([calls.at(-1)[1], calls.at(-1)[3]], ['level 1.ktx2', range]);
    const headers = new page.Headers();
    headers.set('Range', 'bytes=0-0');
    assert.deepEqual([...await (await page.fetch(url, {headers})).bytes()], [171]);
    const bad = await page.fetch(url, {headers: [['Range', `bytes=${total}-`]]});
    assert.equal(bad.status, 416);
    assert.equal(bad.ok, false);
    assert.equal(bad.headers.get('Content-Range'), `bytes */${total}`);
    assert.equal(bad.headers.get('Content-Length'), '0');
    assert.equal((await bad.arrayBuffer()).byteLength, 0);
    const missing = await page.fetch('absent.ktx2', {headers});
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.has('Content-Range'), false);
    const full = await page.fetch(url);
    assert.equal(full.status, 200);
    assert.equal(full.headers.has('Content-Range'), false);
    assert.equal(await full.text(), 'whole');
    const at = calls.length;
    await assert.rejects(page.fetch('https://outside.invalid/level.ktx2', {headers}), /only the files/);
    await assert.rejects(page.fetch(url, {headers, method: 'POST'}), /only reads/);
    const before = new page.AbortController();
    assert.ok(before.signal instanceof page.AbortSignal, 'loadStreamedTexture3D checks the signal before it calls fetch');
    before.abort();
    await assert.rejects(page.fetch(url, {headers, signal: before.signal}), {name: 'AbortError'});
    assert.equal(calls.length, at);
    const during = new page.AbortController();
    const pending = page.fetch(url, {headers, signal: during.signal});
    during.abort(new Error('cancel mip'));
    await assert.rejects(pending, /cancel mip/);
    assert.deepEqual([...await (await page.fetch(url, {headers})).bytes()], [171], 'a late reply cannot satisfy the next ticket');
  } finally { clearInterval(beat); }
});

test('WG03 a press goes from the canvas to the window, is captured, and a key says whether it was taken', () => {
  const {page} = open(), canvas = page.document.querySelector('canvas'), heard = [];
  for (const [target, name] of [[canvas, 'canvas'], [page.document, 'document'], [page, 'window']])
    target.addEventListener('pointerdown', event => heard.push(`${name} ${event.pointerType} ${event.offsetX} ${event.offsetY}`));
  canvas.addEventListener('pointerdown', event => canvas.setPointerCapture(event.pointerId));
  canvas.addEventListener('lostpointercapture', () => heard.push('lost'));
  canvas.addEventListener('click', () => heard.push('click'));
  const scene = page.EgretDesktopScene;
  // The host gives pixels of the window; the page has points.
  assert.equal(scene.touch('down', 1, 640, 360, 1280, 720), true);
  assert.equal(scene.touch('up', 1, 640, 360, 1280, 720), true);
  assert.deepEqual(heard, ['canvas touch 320 180', 'document touch 320 180', 'window touch 320 180', 'lost', 'click']);
  const key = {code: 'KeyW', key: 'w', repeat: false};
  assert.equal(scene.keyEvent('down', key), false);
  page.addEventListener('keydown', event => event.preventDefault());
  assert.equal(scene.keyEvent('down', key), true);
});

test('WG03-ime one main-canvas field previews words and inserts only the committed text', () => {
  const fields = [], changes = [], keys = [], events = [];
  const {page} = open({textInput: (...args) => fields.push(args), density: 2});
  const {document, EgretDesktopScene: scene} = page, canvas = document.querySelector('canvas');
  const caret = {x: 18, y: 23, width: 1, height: 16};
  page.addEventListener('keydown', event => keys.push(event.isComposing));
  for (const type of ['compositionstart', 'compositionupdate', 'compositionend'])
    canvas.addEventListener(type, e => changes.push([e.type, e.data, e.selectionStart, e.selectionEnd]));
  for (const type of ['beforeinput', 'input']) document.addEventListener(type, e => {
    events.push([e.type, e.data, e.inputType, e.isComposing]);
    if (e.data === '，') e.preventDefault();
  });
  assert.equal(scene.compose(1, 'held', 'ni', 1, 2), false);
  assert.throws(() => document.createElement('canvas').setTextInput(caret), {name: 'NotSupportedError'});
  assert.throws(() => canvas.setTextInput({...caret, width: NaN}), {name: 'TypeError'});
  assert.deepEqual(fields, []);
  canvas.setTextInput(caret);
  const [id] = fields[0];
  assert.equal(scene.compose(id, 'held', 'ni', 1, 2), true);
  scene.keyEvent('down', {code: 'KeyN', key: 'n'});
  canvas.setTextInput({...caret, x: 26});
  assert.deepEqual(fields, [[id, 18, 23, 1, 16], [id, 26, 23, 1, 16]]);
  scene.compose(id, 'held', '你😀好', 1, 4);
  assert.deepEqual(events, []);
  assert.equal(scene.compose(id, 'typed', '你好', 0, 0), true);
  scene.keyEvent('down', {code: 'KeyA', key: 'a'});
  scene.compose(id, 'typed', '，', 0, 0);
  assert.deepEqual(keys, [true, false]);
  assert.deepEqual(changes, [['compositionstart', '', 0, 0], ['compositionupdate', 'ni', 1, 2],
    ['compositionupdate', '你😀好', 1, 4], ['compositionend', '你好', 0, 0]]);
  assert.deepEqual(events, [['beforeinput', '你好', 'insertText', false], ['input', '你好', 'insertText', false],
    ['beforeinput', '，', 'insertText', false]]);
  // The game may switch fields synchronously as composition ends.
  canvas.addEventListener('compositionend', () => {
    canvas.setTextInput(null);
    canvas.setTextInput(caret);
  }, {once: true});
  scene.compose(id, 'held', 'ming', 4, 4);
  scene.compose(id, 'typed', '明', 0, 0);
  assert.notEqual(fields.at(-1)[0], id);
  assert.equal(events.length, 3, 'the next field does not receive the previous commit');
});

test('WG03-ime cancellation rejects late words even when another field has opened', async () => {
  const fields = [], ends = [], inserts = [];
  const {page} = open({textInput: id => fields.push(id)});
  const {document, EgretDesktopScene: scene, EgretPage: host} = page, canvas = document.querySelector('canvas');
  const start = () => canvas.setTextInput({x: 0, y: 0, width: 1, height: 20});
  canvas.addEventListener('compositionend', e => ends.push(e.data));
  canvas.addEventListener('input', e => inserts.push(e.data));
  const stops = [() => canvas.setTextInput(null), () => canvas.blur(), () => host.focused(false), () => scene.pause(), () => scene.close()];
  for (const [index, stop] of stops.entries()) {
    start();
    const old = fields.at(-1);
    scene.compose(old, 'held', 'ming', 4, 4);
    await stop();
    assert.equal(fields.at(-1), 0);
    assert.equal(scene.compose(old, 'typed', '明', 0, 0), false);
    if (document.hidden || !document.hasFocus() || document.activeElement !== canvas)
      assert.throws(start, {name: 'InvalidStateError'});
    assert.equal(ends.length, index + 1);
    if (index === stops.length - 1) break;
    scene.resume();
    host.focused(true);
    canvas.focus();
    start();
    assert.notEqual(fields.at(-1), old);
    assert.equal(scene.compose(old, 'typed', '明', 0, 0), false);
  }
  assert.deepEqual(ends, ['', '', '', '', '']);
  assert.deepEqual(inserts, []);
});

test('WG03-fullscreen the main canvas follows window state while F and L remain game keys', async () => {
  const requests = [], changes = [], locks = [];
  let active = false;
  const {page} = open({fullscreen(on) {
    if (on === undefined) return active;
    requests.push(on);
    active = on;
    return true;
  }, pointerLock(on) { locks.push(on); return true; }});
  const {document, EgretDesktopScene: scene, EgretPage: host} = page, canvas = document.querySelector('canvas');
  const key = code => scene.keyEvent('down', {code});
  let result;
  page.addEventListener('keydown', e => {
    if (e.code === 'KeyF') result = document.fullscreenElement ? document.exitFullscreen() : canvas.requestFullscreen();
    else if (e.code === 'KeyL') result = document.pointerLockElement ? document.exitPointerLock() : canvas.requestPointerLock();
    else if (e.code !== 'Escape') return;
    e.preventDefault();
  });
  document.addEventListener('fullscreenchange', e => changes.push([e.target === canvas, document.fullscreenElement === canvas]));
  assert.equal(document.fullscreenEnabled, true);
  assert.equal(key('KeyF'), true);
  await result;
  await canvas.requestFullscreen();
  assert.equal(document.fullscreenElement, canvas);
  assert.equal(key('KeyL'), true);
  await result;
  host.focused(false);
  assert.equal(document.pointerLockElement, null);
  assert.equal(document.fullscreenElement, canvas, 'a blur does not invent a window mode change');
  host.focused(true);
  assert.equal(document.pointerLockElement, null);
  key('KeyL');
  await result;
  assert.equal(key('Escape'), true);
  assert.equal(document.pointerLockElement, null);
  assert.equal(document.fullscreenElement, null);
  assert.deepEqual(locks, [true, false, true, false]);
  host.focused(false);
  await assert.rejects(canvas.requestFullscreen(), {name: 'NotAllowedError'});
  host.focused(true);
  scene.pause();
  await assert.rejects(canvas.requestFullscreen(), {name: 'NotAllowedError'});
  scene.resume();
  key('KeyF');
  await result;
  key('KeyF');
  await result;
  assert.deepEqual(requests, [true, false, true, false]);
  await canvas.requestFullscreen();
  active = false;
  host.resize(700, 400, 1);
  assert.equal(document.fullscreenElement, null, 'the window manager took the window out of fullscreen');
  await canvas.requestFullscreen();
  await scene.close();
  assert.equal(active, false);
  assert.deepEqual(requests, [true, false, true, false, true, true, false]);
  assert.deepEqual(changes, Array.from({length: 8}, (_, index) => [true, index % 2 === 0]));
});

test('WG03-fullscreen waits for the compositor and rejects unsupported windows, detached canvases and refusals', async () => {
  for (const fullscreen of [undefined, () => false]) {
    const {page: {document}} = open({fullscreen});
    let errors = 0;
    document.addEventListener('fullscreenerror', () => errors++);
    assert.equal(document.fullscreenEnabled, !!fullscreen);
    await assert.rejects(document.querySelector('canvas').requestFullscreen(), {name: fullscreen ? 'NotAllowedError' : 'NotSupportedError'});
    assert.equal(document.fullscreenElement, null);
    assert.equal(errors, 1);
  }
  let active = false;
  const {page: {document, EgretPage: host}} = open({fullscreen: on => on === undefined ? active : true});
  await assert.rejects(document.createElement('canvas').requestFullscreen(), {name: 'NotAllowedError'});
  const canvas = document.querySelector('canvas');
  const entered = canvas.requestFullscreen();
  assert.equal(document.fullscreenElement, null);
  active = true;
  host.resize(1600, 900, 1);
  await entered;
  assert.equal(document.fullscreenElement, canvas);
});

test('WG03-start a background window has no focus before its first scene or focus event', async () => {
  const requests = [], events = [];
  const {page} = open({initialFocus: false, pointerLock: on => { requests.push(on); return true; }, textInput() {}});
  const {document, EgretPage: host} = page, canvas = document.querySelector('canvas');
  assert.equal(document.hasFocus(), false);
  assert.equal(document.hidden, false, 'a visible window may be in the background');
  page.addEventListener('focus', () => events.push('focus'));
  page.addEventListener('blur', () => events.push('blur'));
  canvas.focus();
  await assert.rejects(canvas.requestPointerLock(), {name: 'NotAllowedError'});
  assert.throws(() => canvas.setTextInput({x: 1, y: 2, width: 1, height: 10}), {name: 'InvalidStateError'});
  assert.deepEqual(requests, []);
  host.focused(false);
  assert.deepEqual(events, []);
  host.focused(true);
  assert.equal(document.hasFocus(), true);
  await canvas.requestPointerLock();
  host.focused(false);
  assert.deepEqual(requests, [true, false]);
  assert.deepEqual(events, ['focus', 'blur']);
  assert.equal(document.pointerLockElement, null);
  assert.equal(open({initialFocus: true}).page.document.hasFocus(), true);
  assert.equal(open().page.document.hasFocus(), true, 'headless scripts still receive input');
});

test('WG03-lock a camera gets relative motion once, only while the focused window holds the pointer', async () => {
  const requests = [], changes = [], errors = [], moves = [], raw = [];
  const {page} = open({pointerLock: on => { requests.push(on); return true; }});
  const {document, EgretDesktopScene: scene, EgretPage: host} = page, canvas = document.querySelector('canvas');
  document.addEventListener('pointerlockchange', () => changes.push(document.pointerLockElement === canvas));
  document.addEventListener('pointerlockerror', () => errors.push('denied'));
  document.addEventListener('pointermove', e => moves.push([e.clientX, e.clientY, e.movementX, e.movementY, e.buttons]));
  page.addEventListener('mousemove', e => raw.push([e.movementX, e.movementY]));
  scene.pointer('move', 80, 120, 1280, 720, -1, 0, 0);
  scene.pointer('down', 80, 120, 1280, 720, 0, 1, 0);
  await canvas.requestPointerLock({unadjustedMovement: true});
  await canvas.requestPointerLock();
  assert.equal(document.pointerLockElement, canvas);
  scene.pointer('move', 900, 100, 1280, 720, -1, 1, 0);
  scene.motion(11, -4.5, 0);
  assert.deepEqual(moves, [[40, 60, 0, 0, 0], [40, 60, 11, -4.5, 1]]);
  assert.deepEqual(raw, [[0, 0], [11, -4.5]]);
  scene.pointer('up', 200, 120, 1280, 720, 0, 0, 0);
  scene.keyEvent('down', {code: 'Escape', key: 'Escape'});
  assert.equal(document.pointerLockElement, null);
  document.exitPointerLock();
  scene.motion(80, 80, 0);
  assert.equal(moves.length, 2);
  await assert.rejects(canvas.requestPointerLock(), {name: 'NotAllowedError'});
  scene.pointer('move', 400, 100, 1280, 720, -1, 0, 0);
  assert.deepEqual(moves.at(-1), [200, 50, 0, 0, 0], 'no jump after unlock');
  scene.pointer('down', 400, 100, 1280, 720, 0, 1, 0);
  await canvas.requestPointerLock();
  const lost = [];
  canvas.addEventListener('pointercancel', () => lost.push('cancel'));
  page.addEventListener('blur', () => lost.push(document.pointerLockElement));
  host.focused(false);
  host.focused(false);
  assert.deepEqual(lost, ['cancel', null], 'blur releases a held button once even without a final pointer position');
  assert.equal(document.hasFocus(), false);
  await assert.rejects(canvas.requestPointerLock(), {name: 'NotAllowedError'});
  host.focused(true);
  assert.equal(document.pointerLockElement, null);
  await canvas.requestPointerLock();
  scene.pause();
  await assert.rejects(canvas.requestPointerLock(), {name: 'NotAllowedError'});
  scene.resume();
  await canvas.requestPointerLock();
  document.exitPointerLock();
  await canvas.requestPointerLock();
  await scene.close();
  assert.deepEqual(requests, [true, false, true, false, true, false, true, false, true, false]);
  assert.deepEqual(changes, requests);
  assert.equal(errors.length, 3);
});

test('WG03-denied headless and refused cursor grabs never claim a pointer lock', async () => {
  for (const pointerLock of [undefined, () => false]) {
    const {page: {document}} = open({pointerLock});
    let errors = 0;
    document.addEventListener('pointerlockerror', () => errors++);
    await assert.rejects(document.querySelector('canvas').requestPointerLock(), {name: pointerLock ? 'NotAllowedError' : 'NotSupportedError'});
    assert.equal(document.pointerLockElement, null);
    assert.equal(errors, 1);
  }
});

test('WG04 a frame runs the callbacks asked for before it, and an error in one ends the scene with its words', () => {
  const {page, failures} = open(), order = [];
  page.requestAnimationFrame(now => {
    order.push(['first', now]);
    page.requestAnimationFrame(() => order.push(['later', now]));
  });
  const dropped = page.requestAnimationFrame(() => order.push(['dropped']));
  page.cancelAnimationFrame(dropped);
  assert.equal(page.EgretPage.frame(16), true);
  assert.deepEqual(order, [['first', 16]]);
  let neighbour = 0;
  page.requestAnimationFrame(() => page.cancelAnimationFrame(neighbour));
  neighbour = page.requestAnimationFrame(() => order.push(['a neighbour that was called off']));
  page.EgretPage.frame(24);
  assert.deepEqual(order.splice(1), [['later', 16]]);
  page.requestAnimationFrame(() => { throw Error('broken'); });
  page.EgretPage.frame(32);
  assert.equal(order.length, 1);
  assert.match(failures[0], /broken/);
  assert.equal(page.EgretPage.frame(48), false);
});

test('WG13 an `on` handler hears what reaches its object, and false or the true of window.onerror prevents', () => {
  const {page, failures} = open(), heard = [];
  page.onkeydown = event => { heard.push(`window ${event.code} ${event.currentTarget === page}`); return false; };
  page.document.onkeydown = event => { heard.push(`document ${event.code}`); };
  const key = {code: 'KeyW', key: 'w', repeat: false};
  assert.equal(page.EgretDesktopScene.keyEvent('down', key), true);
  assert.deepEqual(heard, ['document KeyW', 'window KeyW true']);
  page.document.addEventListener('keydown', event => event.stopPropagation());
  assert.equal(page.EgretDesktopScene.keyEvent('down', key), false);
  assert.equal(heard.length, 3);
  page.onerror = (message, address, line, column, error) => { heard.push(`${message} ${error.name}`); return true; };
  page.reportError(new RangeError('too far'));
  assert.deepEqual([heard.at(-1), failures.length], ['too far RangeError', 0]);
});

test('WG14 either call clears a timer of either kind', async () => {
  const {page} = open(), ran = [];
  page.clearInterval(page.setTimeout(() => ran.push('timeout'), 1));
  const other = page.setInterval(() => ran.push('interval'), 1);
  page.clearTimeout(other);
  let times = 0;
  await new Promise(resolve => {
    const id = page.setInterval(() => { if (++times === 3) { page.clearInterval(id); setTimeout(resolve, 20); } }, 1);
  });
  page.clearInterval(other); // A timer that still runs would keep the test from ending.
  assert.deepEqual([ran, times], [[], 3]);
});

test('WG15 a scene is packed only with a size that the host reads', async () => {
  const most = Number(/let side = [^\n]*\(1\.0\.\.=(\d+)\.0\)/.exec(await readFile(path.join(root, 'runtime-sdk/desktop/host/src/main.rs'), 'utf8'))[1]);
  await assert.rejects(prepareWebGpuScene({esbuild: 'none', out: 'none', entry: 'none', width: most + 1}), new RegExp(`--width takes 1 to ${most}$`));
});

test('WG05 the draws of a pass cross the border once, as words', async () => {
  const host = open(), gpu = await device(host), {calls} = host;
  const buffer = gpu.createBuffer({size: 256, usage: 32});
  const pipeline = await (async () => {
    const made = gpu.createRenderPipelineAsync({layout: 'auto', vertex: {module: gpu.createShaderModule({code: 'x'})}});
    host.settle(calls.at(-1)[3], true, 77);
    host.page.EgretPage.turn();
    return made;
  })();
  const group = gpu.createBindGroup({layout: gpu.createBindGroupLayout({entries: []}), entries: []});
  const view = gpu.createTexture({size: [4, 4], format: 'rgba8unorm', usage: 16}).createView();
  calls.length = 0;
  const encoder = gpu.createCommandEncoder(), pass = encoder.beginRenderPass({colorAttachments: [{view, ...COLOR}]});
  pass.setPipeline(pipeline);
  pass.setBindGroup(1, group, new Uint32Array([9, 256, 512]), 1, 2);
  pass.setVertexBuffer(2, buffer, 64);
  pass.drawIndexed(6, 1, 3, -2, 5);
  pass.end();
  gpu.queue.submit([encoder.finish()]);
  assert.deepEqual(names(calls), ['encoder', 'beginPass', 'replay', 'endPass', 'finish', 'submit']);
  const [, , words] = calls[2], groupNumber = words[3], bufferNumber = words[7];
  assert.deepEqual(words, [1, 77, 2 | 1 << 8 | 2 << 16, groupNumber, 256, 512, 3 | 2 << 8, bufferNumber, 64, 0xffffffff, 6, 6, 1, 3, 0xfffffffe, 5]);
  assert.throws(() => pass.draw(3), {name: 'InvalidStateError'});
  assert.throws(() => pass.end(), {name: 'InvalidStateError'});
  assert.throws(() => encoder.beginRenderPass({colorAttachments: []}), {name: 'InvalidStateError'});
});

test('WG06 more draws than the words hold cross in parts, in order', async () => {
  const host = open(), gpu = await device(host), {calls} = host;
  const view = gpu.createTexture({size: [4, 4], format: 'rgba8unorm', usage: 16}).createView();
  const encoder = gpu.createCommandEncoder(), pass = encoder.beginRenderPass({colorAttachments: [{view, ...COLOR}]});
  calls.length = 0;
  for (let index = 0; index < 1000; index++) pass.draw(3, 1, index);
  pass.end();
  const parts = calls.filter(([name]) => name === 'replay').map(([, , words]) => words);
  assert.ok(parts.length > 1);
  assert.deepEqual(parts.flat().filter((_, at) => at % 5 === 3), Array.from({length: 1000}, (_, index) => index));
});

test('WG07 pipelines of a frame are all asked for before the first pass that waits for one, and the order stays', async () => {
  const host = open(), gpu = await device(host), {calls} = host, module = gpu.createShaderModule({code: 'x'});
  const [one, two] = [0, 1].map(() => gpu.createTexture({size: [4, 4], format: 'rgba8unorm', usage: 17}));
  calls.length = 0;
  const encoder = gpu.createCommandEncoder();
  for (const texture of [one, two]) {
    const pass = encoder.beginRenderPass({colorAttachments: [{view: texture.createView(), ...COLOR}]});
    pass.setPipeline(gpu.createRenderPipeline({layout: 'auto', vertex: {module}}));
    pass.draw(3);
    pass.end();
    encoder.copyTextureToTexture({texture: one}, {texture: two}, [4, 4]);
  }
  assert.deepEqual(names(calls).filter(name => name !== 'view'), ['encoder', 'beginPass', 'pipeline', 'pipeline']);
  gpu.queue.submit([encoder.finish()]);
  assert.deepEqual(names(calls).filter(name => name !== 'view').slice(4), ['replay', 'endPass', 'copyTexture', 'beginPass', 'replay', 'endPass', 'copyTexture', 'finish', 'submit']);
  const passes = calls.filter(([name]) => name === 'replay').map(([, pass]) => pass), pipelines = calls.filter(([name]) => name === 'replay').map(([, , words]) => words[1]);
  assert.notEqual(passes[0], passes[1]);
  assert.notEqual(pipelines[0], pipelines[1]);
  // With nothing to build, calls go through at once again.
  calls.length = 0;
  gpu.createCommandEncoder().beginRenderPass({colorAttachments: [{view: one.createView(), ...COLOR}]});
  assert.equal(names(calls).at(-1), 'beginPass');
});

test('WG08 what the host does not have says so by name, and wrong words name the ones it knows', async () => {
  const host = open(), gpu = await device(host);
  assert.throws(() => gpu.createComputePipeline({}), {name: 'NotSupportedError', message: /GPUDevice\.createComputePipeline/});
  assert.throws(() => gpu.createBuffer({size: 4, usage: 32, mappedAtCreation: true}), {name: 'NotSupportedError', message: /mappedAtCreation/});
  assert.throws(() => gpu.createTexture({size: [1, 1], format: 'rgba9', usage: 16}), {name: 'TypeError', message: /'rgba9' is not one of .*rgba8unorm/});
  assert.throws(() => gpu.queue.writeBuffer(gpu.createBuffer({size: 8, usage: 8}), 0, new Uint8Array(6)), {name: 'OperationError', message: /multiple of 4/});
  await assert.rejects((await host.page.navigator.gpu.requestAdapter()).requestDevice({requiredFeatures: ['bgra8unorm-storage']}),
    {name: 'TypeError', message: /bgra8unorm-storage/});
});

test('WG09 errors reach the device, and a lost device settles what waited for it', {timeout: 20000}, async () => {
  const host = open(), gpu = await device(host), errors = [];
  gpu.addEventListener('uncapturederror', event => {
    event.preventDefault();
    errors.push([event.error.constructor.name, event.error.message]);
  });
  host.events.push(1, 0, 'validation', 'too large');
  host.page.EgretPage.turn();
  assert.deepEqual(errors, [['GPUValidationError', 'too large']]);
  assert.equal(host.said.length, 0);
  const mapping = gpu.createBuffer({size: 16, usage: 1}).mapAsync(1), done = gpu.queue.onSubmittedWorkDone();
  assert.equal(host.page.EgretPage.waiting(), true);
  host.events.push(2, 0, 'unknown', 'the driver went away');
  host.page.EgretPage.turn();
  assert.deepEqual([(await gpu.lost).reason, (await gpu.lost).message], ['unknown', 'the driver went away']);
  await assert.rejects(mapping);
  await done;
  assert.equal(host.page.EgretPage.waiting(), false);
});

test('WG09a the adapter stays usable across loss until its own wrapper is collected', async () => {
  const held = new WeakMap();
  class Registry {
    constructor(clean) { this.clean = clean; }
    register(object, value) { held.set(object, () => this.clean(value)); }
    unregister(object) { return held.delete(object); }
  }
  const {page, events, calls} = open({registry: Registry});
  const adapter = await page.navigator.gpu.requestAdapter();
  const first = await adapter.requestDevice();
  first.destroy();
  events.push(2, 0, 'destroyed', 'gone');
  page.EgretPage.turn();
  assert.equal((await first.lost).reason, 'destroyed');
  assert.ok(await adapter.requestDevice());
  assert.deepEqual(names(calls), ['destroyDevice']);
  // Deliver the registry callback deterministically, without scheduling a real GC.
  assert.ok(held.has(adapter));
  held.get(adapter)();
  assert.deepEqual(names(calls), ['destroyDevice']);
  page.EgretPage.turn();
  assert.deepEqual(calls.at(-1), ['release', 13, 0]);
});

// A deterministic cleanup delivery at a turn boundary. The weak map captures
// only the registry's packed number, not the wrapper which names it.
function collecting(options = {}) {
  const held = new WeakMap();
  class Registry {
    constructor(clean) { this.clean = clean; }
    register(object, value) { held.set(object, () => this.clean(value)); }
    unregister(object) { return held.delete(object); }
  }
  return {...open({...options, registry: Registry}), collect(object) {
    const clean = held.get(object);
    assert.ok(held.delete(object), 'one delivery per registration');
    clean();
  }};
}

test('WG09b finalizers cannot force replay, even across an idle host turn', async () => {
  const host = collecting(), gpu = await device(host), {calls, page} = host;
  const view = gpu.createTexture({size: [4, 4], format: 'rgba8unorm', usage: 16}).createView();
  const encoder = gpu.createCommandEncoder(), pass = encoder.beginRenderPass({colorAttachments: [{view, ...COLOR}]});
  const buffer = gpu.createBuffer({size: 64, usage: 32});
  pass.setVertexBuffer(0, buffer);
  calls.length = 0;
  host.collect(buffer);
  page.EgretPage.turn();
  assert.deepEqual(calls, []);
  pass.end();
  assert.deepEqual(names(calls), ['replay', 'endPass']);
  const number = calls[0][2][1];
  encoder.finish();
  page.EgretPage.frame(0);
  assert.deepEqual(names(calls).slice(2), ['release', 'finish']);
  assert.deepEqual(calls[2], ['release', 0, number]);
});

test('WG09c deferred replay fails at finish, keeps command order and releases each collected number once', async () => {
  const failure = Error('injected replay failure');
  const host = collecting({replayError: failure}), gpu = await device(host), {calls, page} = host;
  const module = gpu.createShaderModule({code: 'x'});
  const view = gpu.createTexture({size: [4, 4], format: 'rgba8unorm', usage: 16}).createView();
  const encoder = gpu.createCommandEncoder(), pass = encoder.beginRenderPass({colorAttachments: [{view, ...COLOR}]});
  const pipeline = gpu.createRenderPipeline({layout: 'auto', vertex: {module}});
  pass.setPipeline(pipeline);
  pass.draw(3);
  pass.end();
  calls.length = 0;
  host.collect(pipeline);
  host.collect(module);
  page.EgretPage.turn();
  assert.deepEqual(calls, []);
  assert.throws(() => encoder.finish(), error => error === failure);
  page.EgretPage.frame(0);
  page.EgretPage.turn();
  assert.deepEqual(names(calls), ['replay', 'endPass', 'release', 'release', 'release']);
  assert.deepEqual(calls.slice(2).map(([, kind]) => kind), [8, 7, 10]);
  assert.equal(calls[2][2], calls[0][2][1]);
  assert.throws(() => encoder.finish(), /finished/);
});

test('WG09d a failed immediate replay still drains pending resources at end of frame', async () => {
  const failure = Error('immediate replay');
  const host = collecting({replayError: failure}), gpu = await device(host), {calls, page} = host;
  const view = gpu.createTexture({size: [4, 4], format: 'rgba8unorm', usage: 16}).createView();
  const encoder = gpu.createCommandEncoder(), pass = encoder.beginRenderPass({colorAttachments: [{view, ...COLOR}]});
  const buffer = gpu.createBuffer({size: 64, usage: 32});
  pass.setVertexBuffer(0, buffer);
  calls.length = 0;
  host.collect(buffer);
  assert.deepEqual(calls, []);
  assert.throws(() => page.EgretPage.frame(0), error => error === failure);
  page.EgretPage.frame(1);
  assert.deepEqual(names(calls), ['replay', 'release']);
  assert.deepEqual(calls[1], ['release', 0, calls[0][2][1]]);
});

test('WG09e an otherwise idle page drains collected objects even after an unused pipeline', async () => {
  const host = collecting(), gpu = await device(host), {calls, page} = host;
  const module = gpu.createShaderModule({code: 'x'});
  const pipeline = gpu.createRenderPipeline({layout: 'auto', vertex: {module}});
  calls.length = 0;
  host.collect(pipeline);
  host.collect(module);
  assert.deepEqual(calls, []);
  page.EgretPage.turn();
  page.EgretPage.turn();
  assert.deepEqual(calls.map(([name, kind]) => [name, kind]), [['release', 8], ['release', 7]]);
});

test('WG09f failed replay releases consumed command buffers exactly once', async () => {
  const failure = Error('submit replay');
  const host = collecting({replayError: failure}), gpu = await device(host), {calls, page} = host;
  const commands = gpu.createCommandEncoder().finish();
  const view = gpu.createTexture({size: [4, 4], format: 'rgba8unorm', usage: 16}).createView();
  const pass = gpu.createCommandEncoder().beginRenderPass({colorAttachments: [{view, ...COLOR}]});
  pass.draw(3);
  calls.length = 0;
  assert.throws(() => gpu.queue.submit([commands]), error => error === failure);
  assert.throws(() => gpu.queue.submit([commands]), /submitted already/);
  page.EgretPage.frame(0);
  assert.deepEqual(names(calls), ['replay', 'release']);
  assert.equal(calls[1][1], 11);
});

test('WG10 the texture of a canvas ends with its frame', async () => {
  const host = open(), gpu = await device(host), canvas = host.page.document.querySelector('canvas'), context = canvas.getContext('webgpu');
  assert.throws(() => context.getCurrentTexture(), {name: 'InvalidStateError'});
  context.configure({device: gpu, format: host.page.navigator.gpu.getPreferredCanvasFormat()});
  canvas.width = 640;
  canvas.height = 360;
  const texture = context.getCurrentTexture();
  assert.equal(context.getCurrentTexture(), texture, 'one frame has one texture');
  assert.deepEqual([texture.width, texture.height, texture.format], [640, 360, 'bgra8unorm']);
  host.page.EgretPage.frame(16);
  assert.notEqual(context.getCurrentTexture(), texture);
  assert.throws(() => texture.createView());
});

test('WG11 pictures are compared by their pixels and times by their middle', () => {
  const picture = (...pixels) => ({width: pixels.length, height: 1, pixels: Uint8Array.from(pixels.flatMap(red => [red, 0, 0, 255]))});
  const {largest, percentAbove, difference} = comparePixels(picture(1, 2, 3, 40), picture(1, 2, 5, 10));
  assert.deepEqual([largest, percentAbove[0], percentAbove[2], percentAbove[16]], [30, 50, 25, 25]);
  assert.deepEqual([difference[8], difference[12]], [16, 240]);
  assert.equal(comparePixels(picture(7), picture(7)).psnr, null);
  assert.throws(() => comparePixels(picture(1), picture(1, 2)), /1x1 and 2x1/);
  assert.deepEqual(summary([3, 1, 2]), {median: 2, p95: 3, most: 3});
});

test('WG12 a scene is packed with the browser renderer, its files and what the host reads', {skip: !process.env.EGRET_PLAYER_ESBUILD && 'needs EGRET_PLAYER_ESBUILD'}, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'egret-webgpu-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const files = path.join(directory, 'files'), out = path.join(directory, 'scene'), esbuild = process.env.EGRET_PLAYER_ESBUILD;
  await mkdir(path.join(files, 'data'), {recursive: true});
  await writeFile(path.join(files, 'data/level.json'), '{}');
  const example = path.join(root, 'examples/open-world/empty.mjs');
  await prepareWebGpuScene({esbuild, out, example, assets: files, search: '?time=1', title: 'Yard'});
  assert.deepEqual(JSON.parse(await readFile(path.join(out, 'desktop-scene.json'), 'utf8')),
    {schemaVersion: 1, renderer: 'webgpu', dynamicViewport: true, width: 1280, height: 720, title: 'Yard', search: '?time=1'});
  assert.deepEqual(Object.keys(JSON.parse(await readFile(path.join(out, 'assets.json'), 'utf8'))), ['data/level.json']);
  assert.match(await readFile(path.join(out, 'scene.js'), 'utf8'), /@fragment/);
  await assert.rejects(prepareWebGpuScene({esbuild, out, example}), /already exists/);
  await assert.rejects(prepareWebGpuScene({esbuild, out: `${out}2`, example, search: 'time=1'}), /question mark/);
  await assert.rejects(prepareWebGpuScene({esbuild, out: `${out}2`}), /one of --entry or --example/);
});
