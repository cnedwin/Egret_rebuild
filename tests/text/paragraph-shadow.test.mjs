// SPDX-License-Identifier: Apache-2.0
// A paragraph's shadow through the public paragraph entry, a genuine Engine and the canvas paragraph provider over a
// stand-in 2D context whose letters have known widths and whose state is recorded at every call: the image it adds,
// how it is cast at two densities, its key, and what is refused. The stand-in is a CPU control; its bytes are not glyph
// pixels. Real pixels at densities 1 and 2 are checked in a browser separately.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '@egret/engine';
import { createParagraph, createParagraphCache } from '@egret/engine/paragraph';
import { createCanvasParagraphProvider } from '@egret/engine/web/paragraph';
import { host } from '../helpers/engine.mjs';

const STATE = [
  'font',
  'fillStyle',
  'shadowColor',
  'shadowBlur',
  'shadowOffsetX',
  'shadowOffsetY',
  'globalAlpha',
  'globalCompositeOperation'
];
/** Canvases whose contexts measure a Latin letter as half the size and record what is drawn, with the state then. */
function standIn({ shadows = true } = {}) {
  const canvases = [],
    calls = [];
  const createCanvas = () => {
    const canvas = { id: canvases.length, width: 0, height: 0, sizes: [] };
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
        calls.push(record(canvas, this, 'fillText', [text, x, y]));
      },
      setTransform(...values) {
        this.transform = values;
      },
      clearRect() {},
      getImageData(x, y, w, h) {
        calls.push(record(canvas, this, 'getImageData', [x, y, w, h]));
        return { data: new Uint8ClampedArray(w * h * 4).fill(255) };
      }
    };
    if (shadows) {
      context.drawImage = function (image, x, y) {
        calls.push(record(canvas, this, 'drawImage', [image.id, x, y, image.width, image.height]));
      };
      context.fillRect = function (...args) {
        calls.push(record(canvas, this, 'fillRect', args));
      };
    }
    canvas.getContext = () => context;
    canvases.push(canvas);
    return canvas;
  };
  return { createCanvas, canvases, calls };
}
function record(canvas, context, name, args) {
  return {
    canvas: canvas.id,
    name,
    args,
    transform: [...context.transform],
    state: Object.fromEntries(STATE.map(key => [key, context[key]]))
  };
}
const request = changes => ({
  text: 'Hi',
  width: 100,
  fontFamilies: ['sans-serif'],
  fontSize: 10,
  locale: 'en',
  direction: 'ltr',
  fillColor: 0xffffff,
  density: 1,
  ...changes
});
async function fixture(t, provider) {
  const engine = await createEngine({ host: host().adapter });
  const scope = engine.createScope();
  t.after(async () => {
    scope.dispose();
    await engine.dispose();
  });
  const cache = createParagraphCache(engine.assets, { provider });
  return { engine, scope, cache, paragraph: () => createParagraph(engine, scope, cache) };
}
const SHADOW = Object.freeze({ color: 0x102030, alpha: 0.5, offsetX: 4, offsetY: 3, blur: 2 });

// Break caught: a shadow cut off at the image's edge, cast at stage size on a dense image, blurred glyph by glyph,
// left on the glyphs drawn after it, or counted in the paragraph's metrics.
test('PS01 a shadow widens the image by its offset and three deviations of its blur and is cast once, at any density', async t => {
  const canvas = standIn(),
    provider = createCanvasParagraphProvider({ createCanvas: canvas.createCanvas });
  assert.equal(provider.capabilities.shadow, true);
  const { paragraph } = await fixture(t, provider);
  // Without a shadow the ink is 0..10 across and 1..9 down, about the baseline 8. With it the ink reaches 10 + 4 + 3
  // across and 9 + 3 + 3 down; two guard pixels lie on every side.
  for (const [density, image] of [
    [1, { left: -2, top: -1, width: 21, height: 18 }],
    [2, { left: -2, top: 0, width: 38, height: 32 }]
  ]) {
    const plain = paragraph(),
      shadowed = paragraph();
    plain.setRequest(request({ density }));
    shadowed.setRequest(request({ density, shadow: SHADOW }));
    const metrics = await plain.prepare();
    const from = canvas.calls.length;
    assert.deepEqual(await shadowed.prepare(), metrics, 'the metrics are those of the text');
    const calls = canvas.calls.slice(from);
    const read = calls.find(call => call.name === 'getImageData');
    assert.deepEqual(read.args, [0, 0, image.width, image.height]);
    const bitmap = shadowed.getChildAt(0);
    assert.deepEqual(
      [bitmap.x, bitmap.y, bitmap.scaleX],
      [image.left / density, image.top / density, 1 / density],
      'the image is placed where its shadow begins'
    );
    // The glyphs are drawn opaque on a mask of the image's size, where the image draws them.
    const mask = calls.filter(call => call.canvas !== read.canvas && call.name === 'fillText');
    assert.deepEqual(
      mask.map(call => call.args[0]),
      ['H', 'i']
    );
    assert.ok(mask.every(call => call.state.fillStyle === '#000000' && call.state.shadowBlur === 0));
    assert.deepEqual(mask[0].transform, [density, 0, 0, density, -image.left, -image.top]);
    // The mask is drawn once, a whole image to the left, its shadow thrown back and scaled by the density.
    const cast = calls.filter(call => call.name === 'drawImage');
    const away = image.width + 16;
    assert.equal(cast.length, 1);
    assert.deepEqual(cast[0].args, [mask[0].canvas, -away, 0, image.width, image.height]);
    assert.deepEqual(cast[0].transform, [1, 0, 0, 1, 0, 0]);
    assert.deepEqual(
      [cast[0].state.shadowColor, cast[0].state.shadowBlur, cast[0].state.shadowOffsetX, cast[0].state.shadowOffsetY],
      ['#102030', 2 * density, 4 * density + away, 3 * density]
    );
    // Then it is made half transparent, over the whole image, and the glyphs follow without a shadow.
    const order = calls.filter(call => call.canvas === read.canvas).map(call => call.name);
    assert.deepEqual(order, ['drawImage', 'fillRect', 'fillText', 'fillText', 'getImageData']);
    const fade = calls.find(call => call.name === 'fillRect');
    assert.deepEqual(fade.args, [0, 0, image.width, image.height]);
    assert.deepEqual([fade.state.globalCompositeOperation, fade.state.globalAlpha], ['destination-in', 0.5]);
    const glyph = calls.find(call => call.canvas === read.canvas && call.name === 'fillText');
    assert.deepEqual(
      [glyph.state.shadowColor, glyph.state.shadowBlur, glyph.state.globalAlpha, glyph.state.globalCompositeOperation],
      ['rgba(0, 0, 0, 0)', 0, 1, 'source-over']
    );
    assert.deepEqual(glyph.transform, [density, 0, 0, density, -image.left, -image.top]);
    // The mask's canvas is let go.
    assert.equal(canvas.canvases[mask[0].canvas].width, 0);
  }
});

// Break caught: an opaque shadow faded for nothing, a shadow drawn at the alpha of the glyphs, or a negative offset
// that does not widen the image to the left.
test('PS02 an opaque shadow is not faded, and one cast up and to the left widens the image that way', async t => {
  const canvas = standIn(),
    provider = createCanvasParagraphProvider({ createCanvas: canvas.createCanvas });
  const { paragraph } = await fixture(t, provider);
  const node = paragraph();
  node.setRequest(request({ shadow: { color: 0, offsetX: -3, offsetY: -2 } }));
  await node.prepare();
  const read = canvas.calls.find(call => call.name === 'getImageData');
  // Ink 0..10 by 1..9, and a sharp shadow from -3 across and -1 down: -5 and -3 with the guard pixels.
  assert.deepEqual(read.args, [0, 0, 17, 14]);
  assert.deepEqual([node.getChildAt(0).x, node.getChildAt(0).y], [-5, -3]);
  assert.equal(canvas.calls.filter(call => call.name === 'fillRect').length, 0);
});

// Break caught: defaults keyed apart from the same shadow written out, a shadow that cannot be seen given an image of
// its own, or a changed field sharing the old image.
test('PS03 a shadow is part of the key with its defaults filled in; alpha 0 is no shadow', async t => {
  const asked = [];
  const canvas = createCanvasParagraphProvider(standIn());
  const provider = {
    identity: 'recording',
    capabilities: canvas.capabilities,
    prepare(value, context) {
      asked.push(value);
      return canvas.prepare(value, context);
    }
  };
  const { cache, paragraph } = await fixture(t, provider);
  const show = async changes => {
    const node = paragraph();
    node.setRequest(request(changes));
    await node.prepare();
    return node;
  };
  await show({});
  await show({ shadow: { color: 0x102030 } });
  assert.deepEqual(asked[1].shadow, { color: 0x102030, alpha: 1, offsetX: 0, offsetY: 0, blur: 0 });
  assert.ok(Object.isFrozen(asked[1].shadow));
  await show({ shadow: { color: 0x102030, alpha: 1, offsetX: 0, offsetY: 0, blur: 0 } });
  await show({ shadow: { ...SHADOW, alpha: 0 } });
  assert.equal(asked.length, 2, 'the same shadow written out, and one that cannot be seen, draw nothing new');
  assert.equal(asked[0].shadow, undefined);
  for (const change of [{ color: 0x102031 }, { alpha: 0.6 }, { offsetX: 2 }, { offsetY: 5 }, { blur: 3 }])
    await show({ shadow: { ...SHADOW, ...change } });
  await show({ shadow: SHADOW });
  assert.equal(asked.length, 8);
  assert.equal(cache.getStatus().entries, 8);
});

// Break caught: a bad shadow admitted, or a provider that cannot cast one asked to.
test('PS04 a shadow that is not sound is refused at once; a provider that cannot cast one is never asked to', async t => {
  const canvas = standIn({ shadows: false }),
    provider = createCanvasParagraphProvider({ createCanvas: canvas.createCanvas });
  assert.equal(provider.capabilities.shadow, undefined, 'a context that cannot draw a canvas casts no shadow');
  const { paragraph } = await fixture(t, provider);
  const node = paragraph();
  for (const shadow of [
    null,
    1,
    [],
    {},
    { color: -1 },
    { color: 0x1000000 },
    { color: 1.5 },
    { color: 0, alpha: 1.5 },
    { color: 0, alpha: '1' },
    { color: 0, offsetX: 513 },
    { color: 0, offsetY: Number.NaN },
    { color: 0, blur: -1 },
    { color: 0, blur: 129 }
  ])
    assert.throws(() => node.setRequest(request({ shadow })), { code: 'PARAGRAPH_REQUEST_INVALID' }, String(shadow));
  node.setRequest(request({ shadow: SHADOW }));
  await assert.rejects(node.prepare(), { code: 'PARAGRAPH_FEATURE_UNSUPPORTED' });
  assert.equal(canvas.calls.length, 0, 'nothing was drawn');
  node.setRequest(request({ shadow: { ...SHADOW, alpha: 0 } }));
  await node.prepare();
  assert.equal(canvas.calls.filter(call => call.name === 'getImageData').length, 1);
});
