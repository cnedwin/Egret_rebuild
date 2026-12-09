// SPDX-License-Identifier: Apache-2.0
// A shadow on the labels of a browser game, through the public BrowserGame over the controlled canvas and GL ports of
// the other label tests: a label, an atlas label and a paragraph label each cast it, scaled by the game's pixel ratio,
// and lose it when it is taken away. The ports establish what is asked of a canvas, not rendered pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserGame } from '@egret/engine/web/game';
import { glPorts } from '../fixtures/gl-shared-rendering.mjs';
import { realm } from '../text/canvas-text-provider-double-helpers.mjs';

async function fixture(t) {
  const double = realm(t, {
    measure(text, call) {
      const size = Number(/([\d.]+)px/.exec(call.state.font)?.[1] ?? 10);
      const width = Array.from(text).reduce((sum, ch) => sum + size * (ch === ' ' ? 0.25 : 0.5), 0);
      return {
        width,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: width,
        actualBoundingBoxAscent: size * 0.7,
        actualBoundingBoxDescent: size * 0.1,
        fontBoundingBoxAscent: size * 0.8,
        fontBoundingBoxDescent: size * 0.2
      };
    }
  });
  // A paragraph casts its shadow from a canvas drawn on another: the double records each such draw with its state.
  const draws = [];
  double.Context.prototype.drawImage = function (image, x, y) {
    draws.push({ canvas: this.canvas.id, image: image.id, x, y, state: { ...this.values } });
  };
  for (const [key, value] of Object.entries({
    createImageBitmap() {},
    ImageBitmap: class {
      close() {}
    }
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => (old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key)));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  const { canvas } = glPorts();
  canvas.ownerDocument = double.document;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 180 });
  const game = await createBrowserGame({
    canvas,
    width: 320,
    height: 180,
    backend: 'webgl2',
    pixelRatio: 2,
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  return { game, double, draws };
}
const SHADOW = Object.freeze({ color: 0x102030, alpha: 0.5, offsetX: 2, offsetY: 1, blur: 3 });
const cast = call => call.state.shadowBlur !== 0 || call.state.shadowOffsetX !== 0 || call.state.shadowOffsetY !== 0;

// Break caught: a label option that never reaches the text request, a shadow cast at stage size on a raster of twice
// the density, or one that stays after it is taken away.
test('BGS01 a label and an atlas label cast the shadow they are given at the game pixel ratio, and lose it', async t => {
  const { game, double } = await fixture(t);
  try {
    const label = await game.createLabel({ text: 'Hi', fontSize: 10, shadow: SHADOW });
    await label.ready;
    const shadowed = double.fills.filter(cast);
    assert.equal(shadowed.length, 1, 'one shadow pass');
    assert.deepEqual(
      [
        shadowed[0].state.shadowColor,
        shadowed[0].state.shadowBlur,
        shadowed[0].state.shadowOffsetY,
        shadowed[0].args[0]
      ],
      ['#102030', 6, 2, 'Hi']
    );
    const ink = label.display.getStatus().metrics.inkBounds;
    label.set({ shadow: undefined });
    await label.ready;
    assert.equal(double.fills.filter(cast).length, 1, 'no new shadow pass');
    const plain = label.display.getStatus().metrics.inkBounds;
    // Its blur reaches 4.5 past its shape, which lies 2 to the right and 1 down: 2.5 more to the left, 6.5 to the right,
    // 3.5 up and 5.5 down.
    assert.deepEqual(
      [plain.x - ink.x, ink.width - plain.width, plain.y - ink.y, ink.height - plain.height],
      [2.5, 9, 3.5, 9]
    );
    const atlas = await game.createAtlasLabel({ text: 'Ok', fontSize: 10, shadow: { color: 0xff0000, offsetY: 2 } });
    await atlas.ready;
    const sharp = double.fills.filter(cast).at(-1);
    assert.deepEqual([sharp.args[0], sharp.state.shadowColor, sharp.state.shadowOffsetY], ['Ok', '#ff0000', 4]);
    assert.throws(() => label.set({ shadow: { color: 0, blur: 200 } }), { code: 'TEXT_REQUEST_INVALID' });
  } finally {
    await game.dispose();
  }
});

// Break caught: a paragraph label that drops its shadow, keeps one taken away, or casts it at stage size.
test('BGS02 a paragraph label casts its shadow at the game pixel ratio and loses it when it is taken away', async t => {
  const { game, draws } = await fixture(t);
  try {
    const label = await game.createParagraphLabel({ text: 'Hello there', width: 200, fontSize: 10, shadow: SHADOW });
    await label.ready;
    assert.equal(draws.length, 1);
    assert.deepEqual(
      [draws[0].state.shadowColor, draws[0].state.shadowBlur, draws[0].state.shadowOffsetY],
      ['#102030', 6, 2]
    );
    assert.equal(draws[0].state.shadowOffsetX - -draws[0].x, 4, 'thrown back by the distance it was drawn away');
    const height = label.metrics.height;
    label.set({ shadow: undefined });
    await label.ready;
    assert.equal(draws.length, 1);
    assert.equal(label.metrics.height, height, 'the shadow is no part of the metrics');
    label.set({ shadow: { ...SHADOW, alpha: 0 } });
    await label.ready;
    assert.equal(draws.length, 1, 'a shadow that cannot be seen is none');
  } finally {
    await game.dispose();
  }
});
