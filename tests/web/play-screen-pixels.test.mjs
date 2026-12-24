// SPDX-License-Identifier: Apache-2.0
// `play({ pixelRatio: 'screen' })`: how many pixels its canvas has on pages of several sizes and densities. Pages and
// GL ports are the test's own; what a browser shows of it is not established here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { play } from '@egret/engine/play';
import { glPorts } from '../fixtures/gl-shared-rendering.mjs';
import { laidOutPage } from '../helpers/laid-out-page.mjs';

/** The size of the canvas of a game on a page, in pixels, and of its stage, in units. */
async function drawn({ look, ratio = 1, seen, ...options }) {
  const { canvas: own = false, ...asked } = options,
    page = laidOutPage({ ports: glPorts({ workingEncoding: 0x2601 }), ...look, empty: !own }),
    globals = {
      ...page.globals,
      devicePixelRatio: ratio,
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {}
    },
    before = Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, value });
  try {
    const game = await play({
      backend: 'webgl2',
      audio: false,
      ...(own ? { canvas: page.canvas } : { parent: page.holder }),
      setup() {},
      ...asked
    });
    try {
      assert.ok(game.browser.drawFrame(game.browser.frame));
      const { width, height } = game.browser.frame,
        { canvas } = game;
      seen?.(canvas.parentElement);
      return { pixels: [canvas.width, canvas.height], stage: [width, height] };
    } finally {
      await game.dispose();
    }
  } finally {
    for (const [name, descriptor] of before)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
  }
}
const LANDSCAPE = { width: 1280, height: 720, fit: 'fixedHeight', orientation: 'landscape' },
  PORTRAIT = { width: 720, height: 1280, fit: 'fixedWidth', orientation: 'portrait' },
  sharp = { pixelRatio: 'screen' };

test('SP01 with the screen, a unit has as many pixels as it covers there, rounded up', async () => {
  for (const [game, width, height, ratio, stage, pixels] of [
    [LANDSCAPE, 1280, 720, 1, [1280, 720], 1],
    // As sharp as the stage is made, in a small window too.
    [LANDSCAPE, 640, 360, 1, [1280, 720], 1],
    [LANDSCAPE, 1920, 950, 1, [1455, 720], 2],
    [LANDSCAPE, 1536, 730, 1.25, [1514, 720], 2],
    [LANDSCAPE, 844, 390, 3, [1558, 720], 2],
    [PORTRAIT, 390, 844, 3, [720, 1558], 2],
    [{ width: 480, height: 270 }, 1440, 810, 2, [480, 270], 6]
  ]) {
    const name = `${width} x ${height} at ${ratio}`,
      got = await drawn({ look: { width, height }, ratio, ...game, ...sharp });
    assert.deepEqual(got.stage, stage, name);
    assert.deepEqual(got.pixels, [stage[0] * pixels, stage[1] * pixels], name);
  }
});

test('SP02 a very large screen has as many as a frame can hold an effect of, and the stage covers all of them', async () => {
  for (const [width, height, ratio] of [
    [1440, 790, 2],
    [2560, 1300, 1.5],
    [3840, 2160, 1],
    [2992, 1711, 2],
    [1920, 1080, 3]
  ]) {
    const name = `${width} x ${height} at ${ratio}`,
      { pixels, stage } = await drawn({ look: { width, height }, ratio, ...LANDSCAPE, ...sharp }),
      density = pixels[1] / stage[1];
    assert.ok(density > 2 && density <= Math.ceil((height / 720) * ratio), `${name}: ${density}`);
    // The layer that an effect draws into, and the two it works with, at four bytes a pixel.
    assert.ok(pixels[0] * pixels[1] * 12 <= 64 * 2 ** 20, name);
    assert.ok(pixels[0] - stage[0] * density < 0.5, name);
  }
});

test('SP03 a game that is turned, or stands in a box beside a mouse, has the pixels of what is seen of it', async () => {
  const held = await drawn({ look: { width: 844, height: 390 }, ratio: 3, ...LANDSCAPE, ...sharp }),
    turned = await drawn({ look: { width: 390, height: 844 }, ratio: 3, ...LANDSCAPE, ...sharp });
  assert.deepEqual(turned, held);
  // 506 pixels of the page wide in the middle of the window: 1.4 of the screen's for a unit, and not 4.
  const beside = await drawn({ look: { width: 1440, height: 900, hand: 'mouse' }, ratio: 2, ...PORTRAIT, ...sharp });
  assert.deepEqual(beside, { pixels: [1440, 2560], stage: [720, 1280] });
});

test('SP04 without it, or on a canvas of the page, a game has the pixels it always had', async () => {
  const look = { width: 1920, height: 950 };
  for (const [ratio, density] of [
    [1, 1],
    [1.5, 1.5],
    [3, 2]
  ]) {
    const { pixels, stage } = await drawn({ look, ratio, ...LANDSCAPE });
    assert.deepEqual(pixels, [Math.ceil(stage[0] * density), Math.ceil(stage[1] * density)], String(ratio));
    const design = { width: 1280, height: 720 };
    assert.deepEqual(
      await drawn({ look, ratio, canvas: true, ...design, ...sharp }),
      await drawn({ look, ratio, canvas: true, ...design }),
      String(ratio)
    );
  }
  for (const options of [{ pixelRatio: 'sharp' }, { pixelRatio: 'screen', wholeScale: true }])
    await assert.rejects(play({ width: 1280, height: 720, ...options }), { code: 'PLAY_OPTIONS_INVALID' });
});

// Break caught: a sky that fills the window with a black line at the left and at the right of it.
test('SP05 what a stage that fills the window leaves at its edges has its colour, and bars are black', async () => {
  const around = async options => {
    let colour;
    const seen = holder => (colour = holder.style.background);
    await drawn({ look: { width: 1920, height: 950 }, background: 0x08d3e8, seen, ...LANDSCAPE, ...options });
    return colour;
  };
  assert.equal(await around({}), '#08d3e8');
  assert.equal(await around({ fit: 'expand' }), '#08d3e8');
  assert.equal(await around({ fit: 'contain' }), '#000000');
  assert.equal(await around({ fit: 'expand', wholeScale: true }), '#000000');
  assert.equal(await around({ transparent: true }), 'transparent');
  assert.equal(await around({ background: undefined }), '#000000');
});
