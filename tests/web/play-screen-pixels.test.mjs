// SPDX-License-Identifier: Apache-2.0
// How many pixels the canvas of a game has on pages of several sizes and densities, with `pixelRatio: 'screen'` and
// without, and that a stage which fills the window leaves no line of the page beside it. Pages and GL ports are the
// test's own; examples/play/verify-screen-pixels.mjs looks at what a browser shows.
import assert from 'node:assert/strict';
import test from 'node:test';
import { play } from '@egret/engine/play';
import { play3dAttached } from '@egret/engine/webgl2/world3d';
import { glPorts } from '../fixtures/gl-shared-rendering.mjs';
import { laidOutPage } from '../helpers/laid-out-page.mjs';

/** The size of the canvas of a game on a page, in pixels, and of its stage, in units. */
async function drawn({ look, ratio = 1, seen, attached = false, intrinsic, ...options }) {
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
    if (intrinsic) [page.canvas.width, page.canvas.height] = intrinsic;
    const start = attached ? async input => (await play3dAttached({ ...input, world() {} })).game : play;
    const game = await start({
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
      seen?.(canvas.parentElement, game.browser, page);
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

test('UI density for attached 3D follows the displayed stage and leaves explicit ratios and regular Play alone', async () => {
  const look = { width: 960, height: 540 },
    design = { width: 480, height: 270 },
    game = { look, ...design, attached: true };
  const stage = [480, 270];
  assert.deepEqual(await drawn(game), { pixels: [960, 540], stage });
  const own = { ...game, canvas: true, look: { ...look, forces: true } };
  assert.deepEqual(await drawn(own), { pixels: [960, 540], stage });
  assert.deepEqual(await drawn({ ...own, pixelRatio: 1 }), { pixels: stage, stage });
  assert.deepEqual(await drawn({ ...game, ratio: 1.5 }), { pixels: [1440, 810], stage });
  assert.deepEqual(await drawn({ ...game, pixelRatio: 1.5 }), { pixels: [720, 405], stage });
  assert.deepEqual(await drawn({ ...game, wholeScale: true }), { pixels: stage, stage });
  assert.deepEqual(await drawn({ look, ...design }), { pixels: stage, stage });
  const large = await drawn({ ...game, ratio: 4 });
  assert.ok(large.pixels[0] > 960 && large.pixels[0] * large.pixels[1] <= 5500000);
});

test('UI density leaves an intrinsically sized canvas stable and reserves room for the stage after rotation', async () => {
  const fixed = { width: 480, height: 270, attached: true };
  assert.deepEqual(
    await drawn({ ...fixed, look: { width: 960, height: 540 }, canvas: true, intrinsic: [960, 540], ratio: 2 }),
    { pixels: [960, 540], stage: [480, 270] }
  );
  const look = { width: 430, height: 932 };
  const seen = (_parent, browser, page) => {
    page.resize(look.height, look.width);
    assert.equal(browser.frame.width, 585);
    assert.ok(browser.drawFrame(browser.frame));
    assert.ok(page.canvas.width * page.canvas.height <= 5500000);
  };
  await drawn({ ...fixed, look, ratio: 3, fit: 'fixedHeight', seen });
});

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

test('SP04 without it, or on a canvas of the page, a game has its ratio of pixels', async () => {
  const look = { width: 1920, height: 950 };
  for (const [ratio, density] of [
    [1, 1],
    [1.5, 1.5],
    [3, 2]
  ]) {
    const { pixels, stage } = await drawn({ look, ratio, ...LANDSCAPE });
    assert.deepEqual(stage, [1455, 720], String(ratio));
    // 2182.5 of them at 1.5: half a pixel would show what the canvas is cleared to.
    assert.deepEqual(pixels, [Math.floor(1455 * density), 720 * density], String(ratio));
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

/** The fits with which the stage takes all of the window, with designs of both shapes. */
const FILLING = ['expand', 'fixedWidth', 'fixedHeight', 'fixedNarrow', 'fixedWide'].flatMap(fit => [
    { width: 414, height: 736, fit },
    { width: 1280, height: 720, fit }
  ]),
  /** Windows with odd and even sides, and those of phones whose screens are no whole number of the page's pixels. */
  WINDOWS = [
    [390, 844, 3],
    [393, 851, 2.75],
    [853, 1279, 1.5],
    [844, 390, 3],
    [1023, 767, 1],
    [1366, 657, 1.25],
    [1080 / 2.625, 1920 / 2.625, 2.625],
    [2400 / 2.75, 1080 / 2.75, 2.75],
    // An element of the page may have any size, and its computed one is told to a few digits.
    [2400 / 2.75, 1080 / 2.75, 1]
  ];

// Break caught: a line of the page at the top and at the bottom of a phone, or at the right of a window.
test('SP06 a stage that fills the window is as large as it, in whole units, and is touched where it is seen', async () => {
  for (const game of FILLING)
    for (const [width, height, ratio] of WINDOWS) {
      const name = `${game.fit} of ${game.width} x ${game.height} in ${width} x ${height} at ${ratio}`,
        seen = (holder, browser, page) => {
          const canvas = page.boxOf(page.canvas),
            around = page.boxOf(holder),
            { width: wide, height: high } = browser.frame;
          assert.deepEqual([canvas.left, canvas.top], [around.left, around.top], name);
          // No smaller, nor larger by a step in which a page is laid out.
          for (const side of ['width', 'height']) {
            const more = canvas[side] - around[side];
            assert.ok(more > -1e-9 && more < 1 / 64 / ratio, `${name}, ${side}: ${canvas[side]}`);
          }
          assert.deepEqual([browser.screen.left, browser.screen.top], [0, 0], name);
          assert.deepEqual(browser.screen.safe, { x: 0, y: 0, width: wide, height: high }, name);
          for (const [x, y] of [
            [0, 0],
            [0.5, 0.25],
            [1, 1]
          ]) {
            const at = browser.toStage(canvas.left + x * canvas.width, canvas.top + y * canvas.height);
            assert.ok(Math.abs(at.x - x * wide) < 1e-6 && Math.abs(at.y - y * high) < 1e-6, name);
          }
        },
        { stage } = await drawn({ look: { width, height, ratio }, ratio, seen, ...game });
      assert.ok(stage.every(Number.isSafeInteger), name + ': ' + stage);
      // A unit is as wide as it is high, but for the part of one that whole units leave.
      const across = width / stage[0],
        down = height / stage[1];
      assert.ok(Math.abs(width - stage[0] * down) < down || Math.abs(height - stage[1] * across) < across, name);
    }
  // A phone of 1080 by 2400 pixels has the stage of its shape, 9 to 20, and not one of what `clientWidth` says.
  const { stage } = await drawn({
    look: { width: 1080 / 2.75, height: 2400 / 2.75, ratio: 2.75 },
    ratio: 2.75,
    ...PORTRAIT
  });
  assert.deepEqual(stage, [720, 1600]);
});

// Break caught: a page that opens with its game a little smaller, and keeps a line beside it once that has ended.
test('SP07 the window is measured in its own pixels, whatever the page shows it as', async () => {
  for (const scale of [0.999, 0.5]) {
    let size;
    const look = { width: 411.4, height: 731.4, ratio: 2, scale },
      seen = (_holder, browser, page) =>
        (size = [
          parseFloat(page.canvas.style.width),
          parseFloat(page.canvas.style.height),
          browser.screen.scale * 720
        ]);
    await drawn({ look, ratio: 2, seen, width: 720, height: 1280, fit: 'fixedWidth' });
    [411.4, 731.4, 411.4].forEach((side, index) =>
      assert.ok(Math.abs(size[index] - side) < 1 / 128, `${scale}: ${size}`)
    );
  }
});

// Break caught: a line in the colour the canvas is cleared to at the right or below, on a desktop at 125 % or 150 %, and
// in a page shown at 110 % or 67 %, where a side of 375 or of 750 units ends a hair beyond the middle of a pixel.
test('SP08 the stage covers the middle of the last pixels of its canvas for certain, whatever their ratio', async () => {
  // A GPU may place an edge no finer than to a sixteenth of a pixel. A browser tells its ratio in 32 bits.
  const least = 0.5 + 1 / 16,
    [zoomedIn, zoomedOut] = [Math.fround(1.1), Math.fround(0.67)];
  for (const game of [LANDSCAPE, PORTRAIT, { width: 333, height: 201 }, { width: 750, height: 375 }])
    for (const [width, height] of [
      [1920, 950],
      [1366, 657],
      [391, 845]
    ])
      for (const pixelRatio of [zoomedOut, 0.9420289855, 1, 1.1, zoomedIn, 1.25, 1.5, 2.625]) {
        const { pixels, stage } = await drawn({ look: { width, height }, pixelRatio, ...game });
        pixels.forEach((count, side) => {
          const covered = stage[side] * pixelRatio - (count - 1),
            name = `${game.width} x ${game.height} in ${width} x ${height} at ${pixelRatio}: ${count} of ${stage[side] * pixelRatio}`;
          assert.ok(covered > least - 1e-9 && covered <= 1 + least + 1e-9, name);
        });
      }
});

// Break caught: a line of what is behind the canvas at the right of an element in the midst of a page, or below it.
test('SP09 a canvas is laid out as large as an element of any size, which is told to a few digits', async () => {
  for (const ratio of [Math.fround(1.1), 1.25, 1.5, 2, 2.625])
    for (let step = 0; step < 24; step++) {
      // A browser lays out in 64ths of a pixel of the screen, and takes a size down to one.
      const steps = [18_000 + 37 * step, 40_000 + 53 * step],
        [width, height] = steps.map(count => count / 64 / ratio),
        seen = (_holder, _browser, { canvas: { style } }) =>
          assert.deepEqual(
            [style.width, style.height].map(side => Math.floor(Math.fround(parseFloat(side) * ratio) * 64)),
            steps,
            `${width} x ${height} at ${ratio}: ${style.width} x ${style.height}`
          );
      await drawn({ look: { width, height, ratio }, ratio, seen, ...PORTRAIT, orientation: 'any' });
    }
});

// Break caught: a line of the page above a turned game, as thick as a pixel of the screen, whose last line is cut off.
test('SP10 a game that is turned lies on all of a window that is no whole number of pixels', async () => {
  for (const [across, down, ratio] of [
    [1920, 1080, 2.625],
    [2400, 1080, 2.75],
    [2340, 1080, 2.8125]
  ])
    for (const [game, width, height] of [
      [PORTRAIT, across, down],
      [LANDSCAPE, down, across]
    ]) {
      const seen = (holder, _browser, page) => {
        const canvas = page.boxOf(page.canvas),
          around = page.boxOf(holder);
        for (const side of ['left', 'top', 'width', 'height'])
          assert.ok(
            Math.abs(canvas[side] - around[side]) * ratio < 0.01,
            `${width} x ${height} at ${ratio}, ${side}: ${canvas[side]}`
          );
      };
      await drawn({ look: { width: width / ratio, height: height / ratio, ratio }, ratio, seen, ...game });
    }
});
