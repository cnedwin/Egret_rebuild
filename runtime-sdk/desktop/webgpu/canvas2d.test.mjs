// SPDX-License-Identifier: Apache-2.0
// Desktop text canvases over a two-pixel ink sample. The sample has a
// negative left bearing and one translucent pixel to test clipping and alpha.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const scripts = await Promise.all(['page.js', 'canvas2d.js'].map(file =>
  readFile(new URL('../host/src/webgpu/' + file, import.meta.url), 'utf8')));

function open(raster = true) {
  const native = {platform: 'Win32', processors: 4, search: '', contextFor: () => ({kind: 'webgpu'})};
  const calls = [], desktop = {languages: () => 'zh-CN,en', setCursor() {}};
  if (raster) {
    desktop.measureTextInkRuns = json => {
      const [run] = JSON.parse(json);
      calls.push(run);
      return [{width: 8, ascent: 6, descent: 2, left: -1, right: 1, top: -4, bottom: -3}];
    };
    desktop.drawTextRuns = (w, h, json) => {
      const [run] = JSON.parse(json);
      calls.push({...run, w, h});
      const pixels = new Uint8Array(w * h * 4);
      for (const [at, alpha] of [[run.x - 1, 255], [run.x, 128]]) {
        const row = run.y + 2;
        if (at >= 0 && at < w && row >= 0 && row < h)
          pixels.set([(run.color >> 16) & 255, (run.color >> 8) & 255, run.color & 255, alpha], 4 * (row * w + at));
      }
      return {width: w, height: h, pixels};
    };
  }
  const context = vm.createContext({EgretWebGPUHost: native, EgretDesktop: desktop, DOMException, performance, console,
    AbortSignal, AbortController, queueMicrotask, setTimeout, clearTimeout});
  for (const script of scripts) vm.runInContext(script, context);
  const page = vm.runInContext('globalThis', context);
  return {page, calls, native, desktop};
}
const pixels = (ctx, x, y, w = 1, h = 1) => [...ctx.getImageData(x, y, w, h).data];

test('WG2D1 keep the main canvas on WebGPU and isolate each detached label, including a resize to the same size', () => {
  const {page, native} = open(), {document} = page;
  const main = document.querySelector('canvas');
  assert.equal(main.getContext('2d'), null);
  assert.equal(main.getContext('webgpu').kind, 'webgpu');
  assert.equal(main.getContext('2d'), null);
  const a = document.createElement('canvas'), b = new page.OffscreenCanvas(3, 2);
  a.width = 3;
  a.height = 2;
  const one = a.getContext('2d'), two = b.getContext('2d');
  assert.equal(one.canvas, a);
  assert.equal(two.canvas, b);
  assert.equal(a.getContext('webgpu'), null);
  assert.equal(b.getContext('webgpu'), null);
  one.fillStyle = 'red';
  one.fillRect(0, 0, 3, 2);
  one.save();
  assert.deepEqual(pixels(one, 1, 1), [255, 0, 0, 255]);
  assert.deepEqual(pixels(two, 1, 1), [0, 0, 0, 0]);
  a.width = 3;
  assert.equal(one, a.getContext('2d'));
  one.restore();
  assert.equal(one.fillStyle, '#000000');
  assert.deepEqual(pixels(one, 1, 1), [0, 0, 0, 0]);
  b.width = 0;
  assert.equal(native.pixelsOf(b).length, 0);
  b.width = 3;
  assert.equal(two, b.getContext('2d'));
});

test('WG2D2 shape a Chinese label with native ink metrics and composite straight RGBA over a background', () => {
  const {page, calls} = open();
  const ctx = new page.OffscreenCanvas(320, 200).getContext('2d');
  ctx.font = 'italic bold 24px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const box = ctx.measureText('白鹭');
  assert.deepEqual([box.width, box.actualBoundingBoxLeft, box.actualBoundingBoxAscent], [8, 5, 2]);
  assert.deepEqual(calls[0], {fontFamily: '"Microsoft YaHei", sans-serif', size: 24, weight: 700, italic: true, text: '白鹭'});
  ctx.fillStyle = '#00f';
  ctx.fillRect(16, 8, 1, 1);
  ctx.save();
  ctx.fillStyle = 'rgba(255,0,0,0.5)';
  ctx.fillText('白鹭', 20, 10);
  assert.deepEqual([calls.at(-1).w, calls.at(-1).h], [6, 5], 'rasterize the label, not the whole canvas');
  assert.deepEqual(pixels(ctx, 15, 8, 2), [255, 0, 0, 128, 64, 0, 191, 255]);
  ctx.restore();
  assert.equal(ctx.fillStyle, '#00f');
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText('白鹭', 4, 1, 4);
  assert.equal(calls.at(-1).maxWidth, 4);
  assert.deepEqual(pixels(ctx, 0, 3), [0, 0, 255, 128]);
});

test('WG2D3 clip reads, isolate snapshots and release transferred images without reusing their data', async () => {
  const {page, native} = open(), canvas = new page.OffscreenCanvas(3, 2);
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  ctx.globalAlpha = 0.001;
  ctx.fillStyle = 'red';
  ctx.fillRect(0, 0, 1, 1);
  assert.deepEqual(pixels(ctx, 0, 0), [0, 0, 0, 0], 'transparent texels must have zero RGB');
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = '#0f08';
  ctx.fillRect(3, 2, -4, -3);
  ctx.clearRect(1, 0, 2, 2);
  assert.deepEqual(pixels(ctx, -1, 0, 3), [0, 0, 0, 0, 0, 255, 0, 68, 0, 0, 0, 0]);
  const original = native.pixelsOf(canvas);
  ctx.getImageData(0, 0, 1, 1).data.fill(0);
  assert.equal(original[3], 68);
  const snapshot = await page.createImageBitmap(canvas), transferred = canvas.transferToImageBitmap();
  assert.deepEqual([...native.pixelsOf(snapshot)], [...original]);
  assert.notEqual(native.pixelsOf(snapshot), original);
  assert.equal(native.pixelsOf(transferred), original);
  assert.ok(native.pixelsOf(canvas).every(n => n === 0));
  transferred.close();
  transferred.close();
  assert.throws(() => native.pixelsOf(transferred), {name: 'InvalidStateError'});
  assert.equal(native.pixelsOf(snapshot)[3], 68);
  canvas.height = 0;
  await assert.rejects(page.createImageBitmap(canvas), {name: 'InvalidStateError'});
  snapshot.close();
});

test('WG2D4 enforce the native budget before allocation and report missing capabilities honestly', () => {
  const {page, desktop} = open(), limit = {name: 'RangeError'};
  assert.throws(() => new page.OffscreenCanvas(4097, 1), limit);
  assert.throws(() => new page.OffscreenCanvas(1025, 1024), limit);
  const canvas = new page.OffscreenCanvas(4096, 256), ctx = canvas.getContext('2d');
  assert.throws(() => { canvas.height = 257; }, limit);
  assert.equal(canvas.height, 256);
  assert.throws(() => ctx.getImageData(0, 0, 4096, 257), limit);
  assert.throws(() => ctx.getImageData(0, 0, 0, 1), {name: 'IndexSizeError'});
  const missing = {name: 'NotSupportedError'};
  assert.throws(() => { ctx.font = 'large fantasy'; }, missing);
  assert.throws(() => { ctx.fillStyle = 'linear-gradient()'; }, missing);
  assert.throws(() => ctx.measureText('a'.repeat(4097)), missing);
  desktop.drawTextRuns = () => null;
  assert.throws(() => ctx.fillText('字', 20, 20), missing);
  const absent = open(false).page;
  assert.equal(absent.OffscreenCanvas, undefined);
  assert.equal(absent.document.createElement('canvas').getContext('2d'), null);
});
