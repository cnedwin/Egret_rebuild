// SPDX-License-Identifier: Apache-2.0
// Text too large for one raster at the density asked for, through the public text and paragraph entries, a genuine
// Engine and the Canvas providers over test-owned Canvas stand-ins: the density it is drawn at instead, where the
// providers draw it, how the display places it, what is told, and what is still refused. The stand-ins are CPU
// controls whose bytes are neither glyph nor native pixels; real pixels need a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, createImageData2D } from '@egret/engine';
import { createParagraph, createParagraphCache } from '@egret/engine/paragraph';
import { createCanvasParagraphProvider } from '@egret/engine/web/paragraph';
import { host } from '../helpers/engine.mjs';
import { captureDrawn } from '../helpers/drawn-frame.mjs';
import { release } from './text-raster-public-helpers.mjs';
import { METRICS, realm, factory, setup, wcRequest } from './canvas-text-provider-double-helpers.mjs';

const REDUCED_TEXT = Object.freeze({ code: 'TEXT_RASTER_DENSITY_REDUCED', phase: 'assets', severity: 'warning' });
const REDUCED_PARAGRAPH = Object.freeze({ code: 'PARAGRAPH_DENSITY_REDUCED', phase: 'assets', severity: 'warning' });
const SHADOW = Object.freeze({ color: 0x102030, alpha: 0.5, offsetX: 3, offsetY: 4, blur: 2 });

// Ink -1..5000 across and 16..22 down about the baseline 20: 10005 by 15 raster pixels at density 2, too wide for 4096.
// The largest 256th that fits is 209/256: 4088 by 9 from (-3, 11).
const WIDE = Object.freeze({ ...METRICS, actualBoundingBoxRight: 5000 });
const LOWERED = 209 / 256;

test('OT01 the Canvas text provider draws a raster too wide for its density at the lowered density of the plan', async t => {
  const native = realm(t, { measure: text => (text.length ? { ...WIDE } : undefined) }),
    base = await setup(t, (await factory())());
  const result = await base.cache.acquire(wcRequest({ density: 2 }));
  const raster = result.metrics.raster;
  assert.deepEqual(
    [raster.pixelLeft, raster.pixelTop, raster.width, raster.height, raster.density],
    [-3, 11, 4088, 9, LOWERED]
  );
  assert.equal(result.request.density, 2, 'the request keeps the density it asked for');
  assert.equal(base.state.rasterContexts[0].reservedImageBytes, 4 * 4088 * 9, 'the bytes charged are those drawn');
  // The glyphs are drawn at the plan's density, and read back at its size.
  const glyphs = native.fills.at(-1);
  assert.deepEqual(glyphs.transform, [LOWERED, 0, 0, LOWERED, 3, -11]);
  assert.deepEqual(native.reads.at(-1).width, 4088);
  assert.equal(result.lease.value.imageData.width, 4088);
  assert.deepEqual(base.diagnostics, [REDUCED_TEXT]);
  release(result);
  await base.cache.whenIdle();
});

test('OT02 a shadow on lowered text is cast at the density the text is drawn at', async t => {
  const native = realm(t, { measure: text => (text.length ? { ...WIDE } : undefined) }),
    base = await setup(t, (await factory())());
  const result = await base.cache.acquire(wcRequest({ density: 2, shadow: SHADOW }));
  const raster = result.metrics.raster,
    density = raster.density;
  assert.equal(density, LOWERED);
  const [shadowPass, glyphs] = native.fills.slice(-2),
    away = raster.width + 16;
  assert.deepEqual(
    [shadowPass.state.shadowBlur, shadowPass.state.shadowOffsetX, shadowPass.state.shadowOffsetY],
    [2 * density, 3 * density + away, 4 * density]
  );
  assert.deepEqual(shadowPass.transform, [density, 0, 0, density, -raster.pixelLeft - away, -raster.pixelTop]);
  assert.deepEqual(glyphs.transform, [density, 0, 0, density, -raster.pixelLeft, -raster.pixelTop]);
  release(result);
  await base.cache.whenIdle();
});

test('OT03 a text field shows lowered text at its logical size and keeps the density in its metrics', async t => {
  realm(t, { measure: text => (text.length ? { ...WIDE } : undefined) });
  const base = await setup(t, (await factory())());
  base.field.setRequest(wcRequest({ density: 2 }));
  const metrics = await base.field.prepare();
  assert.equal(metrics.raster.density, LOWERED);
  assert.equal(base.field.getStatus().metrics.raster.density, LOWERED);
  base.engine.stage.addChild(base.field);
  const frame = captureDrawn(base.engine, { width: 80, height: 80 });
  const image = frame.commands.find(command => command.kind === 'image');
  assert.deepEqual(image.rect, { x: -3 / LOWERED, y: 11 / LOWERED, width: 4088 / LOWERED, height: 9 / LOWERED });
  assert.deepEqual(image.sourceRect, { x: 0, y: 0, width: 4088, height: 9 });
  base.scope.dispose();
  await base.cache.whenIdle();
});

test('OT04 text that does not fit even at the 12-pixel em floor is refused with the raster limit and draws nothing', async t => {
  // Font size 20 keeps 154/256 at least; 100000 across is 60157 pixels there.
  const native = realm(t, {
      measure: text => (text.length ? { ...METRICS, actualBoundingBoxRight: 100000 } : undefined)
    }),
    base = await setup(t, (await factory())());
  await assert.rejects(base.cache.acquire(wcRequest({ density: 2 })), { code: 'TEXT_REQUEST_LIMIT' });
  assert.equal(native.reads.length, 0);
  assert.equal(base.state.rasterContexts.length, 0);
  assert.deepEqual(base.diagnostics, []);
});

/** Canvases whose 2D contexts measure a Latin letter as half its size and record what is drawn. */
function paragraphCanvas() {
  const calls = [];
  const createCanvas = () => {
    const canvas = { width: 0, height: 0 };
    const context = {
      font: '10px sans-serif',
      fillStyle: '#000000',
      textBaseline: 'alphabetic',
      textAlign: 'left',
      shadowColor: 'rgba(0, 0, 0, 0)',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      transform: [1, 0, 0, 1, 0, 0],
      measureText(text) {
        const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)[1]);
        let width = 0;
        for (const ch of text) width += ch === ' ' ? size / 4 : size / 2;
        return {
          width,
          actualBoundingBoxLeft: 0,
          actualBoundingBoxRight: width,
          actualBoundingBoxAscent: size * 0.7,
          actualBoundingBoxDescent: size * 0.1,
          fontBoundingBoxAscent: size * 0.8,
          fontBoundingBoxDescent: size * 0.2
        };
      },
      fillText(text, x, y) {
        calls.push({ name: 'fillText', transform: [...this.transform] });
      },
      setTransform(...values) {
        this.transform = values;
      },
      clearRect() {},
      drawImage() {
        calls.push({ name: 'drawImage', shadowBlur: this.shadowBlur });
      },
      fillRect() {},
      getImageData(x, y, w, h) {
        calls.push({ name: 'getImageData', args: [x, y, w, h] });
        return { data: new Uint8ClampedArray(w * h * 4).fill(255) };
      }
    };
    canvas.getContext = () => context;
    return canvas;
  };
  return { createCanvas, calls };
}
const paragraphRequest = changes => ({
  text: 'H'.repeat(500),
  width: 3000,
  fontFamilies: ['sans-serif'],
  fontSize: 10,
  locale: 'en',
  direction: 'ltr',
  fillColor: 0xffffff,
  density: 2,
  ...changes
});
async function paragraphFixture(t, provider) {
  const diagnostics = [];
  const engine = await createEngine({ host: host().adapter, onDiagnostic: value => diagnostics.push(value) });
  const scope = engine.createScope();
  t.after(async () => {
    scope.dispose();
    await engine.dispose();
  });
  const cache = createParagraphCache(engine.assets, { provider });
  return { engine, scope, cache, diagnostics, paragraph: () => createParagraph(engine, scope, cache) };
}

test('OT05 the Canvas paragraph provider draws a paragraph too wide for its density at a lowered one', async t => {
  // 500 letters of 5 make one line 2500 across, ink 1..9 down: 5004 pixels at density 2. 419/256 makes 4096 by 18.
  const canvas = paragraphCanvas(),
    provider = createCanvasParagraphProvider({ createCanvas: canvas.createCanvas }),
    f = await paragraphFixture(t, provider),
    density = 419 / 256;
  const prepared = await f.cache.acquire(paragraphRequest());
  assert.equal(prepared.density, density, 'the prepared paragraph says the density it was drawn at');
  assert.deepEqual([prepared.lease.value.imageData.width, prepared.lease.value.imageData.height], [4096, 18]);
  assert.deepEqual([prepared.offsetX, prepared.offsetY], [-2 / density, -1 / density]);
  assert.equal(prepared.metrics.width, 3000, 'the layout is that of the request');
  const glyph = canvas.calls.find(call => call.name === 'fillText');
  assert.deepEqual(glyph.transform, [density, 0, 0, density, 2, 1]);
  assert.deepEqual(canvas.calls.find(call => call.name === 'getImageData').args, [0, 0, 4096, 18]);
  assert.deepEqual(f.diagnostics, [REDUCED_PARAGRAPH]);
  prepared.lease.release();
  // A paragraph on the stage scales the image back to its logical size.
  const node = f.paragraph();
  node.setRequest(paragraphRequest());
  await node.prepare();
  const bitmap = node.getChildAt(0);
  assert.deepEqual(
    [bitmap.x, bitmap.y, bitmap.scaleX, bitmap.scaleY],
    [-2 / density, -1 / density, 1 / density, 1 / density]
  );
});

test('OT06 a paragraph that does not fit even at the 12-pixel em floor is refused with the image limit', async t => {
  // Four hundred lines of 20 are 8000 tall; font size 20 keeps 154/256 at least, still 4800 pixels.
  const canvas = paragraphCanvas(),
    provider = createCanvasParagraphProvider({ createCanvas: canvas.createCanvas }),
    f = await paragraphFixture(t, provider);
  await assert.rejects(
    f.cache.acquire(paragraphRequest({ text: 'H\n'.repeat(400), fontSize: 20, density: 1 })),
    error => error.code === 'ASSET_LOAD_FAILED' && error.cause?.code === 'PARAGRAPH_IMAGE_LIMIT'
  );
  assert.equal(canvas.calls.filter(call => call.name === 'getImageData').length, 0);
  assert.deepEqual(f.diagnostics, []);
});

test('OT07 the paragraph cache keeps a provider density no higher than the request and refuses any other', async t => {
  const answer = { density: undefined };
  const provider = {
    identity: 'literal.oversize',
    async prepare(request) {
      const image = createImageData2D({ width: 4, height: 2, pixels: new Uint8Array(32) });
      return {
        metrics: { width: request.width, height: 10, lines: [] },
        image,
        offsetX: 0,
        offsetY: 0,
        ...(answer.density === undefined ? {} : { density: answer.density })
      };
    }
  };
  const f = await paragraphFixture(t, provider);
  for (const [given, kept] of [
    [undefined, 2],
    [2, 2],
    [1.25, 1.25]
  ]) {
    answer.density = given;
    f.cache.invalidate();
    const prepared = await f.cache.acquire(paragraphRequest({ text: 'x' }));
    assert.equal(prepared.density, kept, String(given));
    prepared.lease.release();
  }
  assert.deepEqual(f.diagnostics, [REDUCED_PARAGRAPH], 'only the lower one is told');
  for (const given of [2.5, 0, -1, Number.NaN, Infinity, '1']) {
    answer.density = given;
    f.cache.invalidate();
    await assert.rejects(
      f.cache.acquire(paragraphRequest({ text: 'x' })),
      error => error.code === 'ASSET_LOAD_FAILED' && error.cause?.code === 'PARAGRAPH_PROVIDER_RESULT_INVALID',
      String(given)
    );
  }
});
