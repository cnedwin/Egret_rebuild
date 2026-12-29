// SPDX-License-Identifier: Apache-2.0
// The script half of the desktop host's browser renderer, without the host: page.js and webgpu.js run in a realm of
// their own over a stand-in that notes each native call. verify.mjs checks the same against a real GPU.
import assert from 'node:assert/strict';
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
function open({assets = {}, density = 1} = {}) {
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
  const native = {tables: tables(), platform: 'MacIntel', search: '?word=%E7%99%BD', processors: 8,
    stream: () => words, events: () => events.length ? events.splice(0) : undefined, utf8Encode: bytes,
    utf8Decode: (data, fatal) => new TextDecoder('utf-8', {fatal, ignoreBOM: true}).decode(data),
    readAsset: (name, ticket) => name in assets ? settle(ticket, true, bytes(assets[name])) : settle(ticket, false, 'NotFoundError'),
    replay: (pass, count) => { calls.push(['replay', pass, [...new Uint32Array(words, 0, count)]]); },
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
