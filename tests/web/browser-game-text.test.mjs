// SPDX-License-Identifier: Apache-2.0
// Public BrowserGame conveniences; controlled canvas/GL ports establish API, measured
// layout, lifetime and reuse, not native font coverage or rendered pixel quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserGame } from '@egret/engine/web/game';
import { createBitmapText } from '@egret/engine/bitmapfont';
import { glPorts } from '../fixtures/gl-shared-rendering.mjs';
import { realm } from '../text/canvas-text-provider-double-helpers.mjs';

async function fixture(t, pixelRatio = 1) {
  const strokes = [];
  const double = realm(t, {
    measure(text, call) {
      const size = Number(/([\d.]+)px/.exec(call.state.font)?.[1] ?? 10);
      const width = Array.from(text).reduce(
        (sum, ch) => sum + size * (/[^\x00-\x7f]/.test(ch) ? 1 : ch === ' ' ? 0.25 : 0.5),
        0
      );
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
  double.Context.prototype.strokeText = function (...args) {
    strokes.push(args);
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
    pixelRatio,
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  // Dispose before the controlled realm's globals are restored.
  return { game, double, strokes };
}

test('BrowserGame paragraph labels wrap, clamp, expose committed metrics and snapshot an ordered family list', async t => {
  const { game, double } = await fixture(t);
  try {
    const owner = game.engine.createScope();
    const families = ['A, B', 'sans-serif'];
    const pending = game.createParagraphLabel({
      scope: owner,
      text: '一二三四五六七八九十甲乙丙',
      width: 40,
      fontFamilies: families,
      fontSize: 10,
      locale: 'zh'
    });
    families[0] = 'unwanted';
    const label = await pending;
    game.stage.addChild(label.display);
    await label.ready;
    assert.equal(label.metrics.width, 40);
    assert.equal(label.metrics.lines.length, 4);
    assert.equal(label.bounds.height, label.metrics.height);
    assert.equal(label.bounds.width, 40);
    assert.ok(double.measurements.some(call => call.state.font === '10px "A, B", sans-serif'));
    assert.ok(double.measurements.every(call => !call.state.font.includes('unwanted')));

    label.set({ maxLines: 1 });
    const old = label.ready;
    label.set({ text: '甲乙丙丁戊己庚辛壬癸', width: 50, maxLines: 2 });
    await assert.rejects(old, { code: 'PARAGRAPH_STALE' });
    await label.ready;
    assert.equal(label.metrics.lines.length, 2);
    assert.equal(label.metrics.truncated, false);
    assert.equal(label.bounds.width, 50);
    label.set({ maxLines: 1 });
    await label.ready;
    assert.equal(label.metrics.truncated, true);
    assert.equal(label.metrics.lines.length, 1);
    assert.ok(double.fills.some(call => call.args[0] === '…'));
    assert.throws(() => label.set({ width: NaN }), { code: 'PARAGRAPH_REQUEST_INVALID' });
    assert.equal(label.text, '甲乙丙丁戊己庚辛壬癸');
    label.set({ maxLines: undefined });
    await label.ready;
    assert.equal(label.metrics.lines.length, 2);
    assert.equal(label.metrics.truncated, undefined);
    owner.dispose();
    assert.equal(label.display.isDisposed, true);
  } finally {
    await game.dispose();
  }
});

// Break caught: quote a label's family list whole as one name, so that `A, B` and `sans-serif` name no font; or lose a
// name with a comma that the list quotes.
test('a label takes a CSS family list: its names quoted, its generic families as keywords', async t => {
  const { game, double } = await fixture(t);
  try {
    for (const [fontFamily, font] of [
      ['A, B', 'normal 400 10px "A", "B"'],
      ['sans-serif', 'normal 400 10px sans-serif'],
      ['"A, B", serif', 'normal 400 10px "A, B", serif'],
      ['Microsoft YaHei', 'normal 400 10px "Microsoft YaHei"']
    ]) {
      const label = await game.createLabel({ text: 'AB', fontFamily, fontSize: 10 });
      await label.ready;
      assert.ok(
        double.checks.some(([checked]) => checked === font),
        fontFamily + ': ' + JSON.stringify(double.checks.map(([checked]) => checked))
      );
    }
  } finally {
    await game.dispose();
  }
});

test('one generated fixed-advance glyph atlas serves changing counters without new font rasterization', async t => {
  const { game, double, strokes } = await fixture(t);
  try {
    const owner = game.engine.createScope();
    const glyphs = await game.createGlyphFont({
      scope: owner,
      characters: '0123456789:/+-',
      fontFamilies: ['A, B', 'sans-serif'],
      fontSize: 20,
      fontWeight: 700,
      strokeWidth: 1,
      strokeColor: 0x241637
    });
    assert.equal(glyphs.pages.length, 1);
    assert.equal(glyphs.font.glyphs.length, 14);
    assert.equal(new Set(glyphs.font.glyphs.map(glyph => glyph.xAdvance)).size, 1);
    const page = glyphs.pages[0];
    const counters = [
      owner.use(createBitmapText({ ...glyphs, text: '00:00' })),
      owner.use(createBitmapText({ ...glyphs, text: '0/100', color: 0xaa7733 }))
    ];
    for (const counter of counters) game.stage.addChild(counter.display);
    assert.ok(double.reads.length > 0);
    assert.ok(double.fills.length >= 14);
    assert.ok(strokes.length >= 14);
    assert.ok(double.measurements.some(call => call.state.font.includes('"A, B", sans-serif')));
    const before = [double.reads.length, double.fills.length, double.measurements.length];
    const width = counters[0].width,
      firstMesh = counters[0].meshes[0];
    for (let i = 0; i < 120; i++) {
      counters[0].text = '00:' + String(i % 60).padStart(2, '0');
      counters[1].text = String(i) + '/100';
      assert.equal(counters[0].width, width);
      assert.equal(counters[0].meshes[0], firstMesh);
      assert.equal(counters[0].layout.missing, 0);
    }
    assert.deepEqual([double.reads.length, double.fills.length, double.measurements.length], before);
    assert.equal(glyphs.pages[0], page);
    assert.ok(page.value.width > 0);
    // Borrowers are retired before their owner releases the page.
    owner.dispose();
    assert.equal(counters[0].state, 'closed');
    assert.throws(() => page.value, { code: 'ASSET_LEASE_RELEASED' });
  } finally {
    await game.dispose();
  }
});

test('the public conveniences refuse ambiguous or unbounded requests before raster work', async t => {
  const { game, double } = await fixture(t);
  try {
    await assert.rejects(game.createParagraphLabel({ width: 100, fontFamily: 'Arial', fontFamilies: ['serif'] }));
    await assert.rejects(game.createGlyphFont({ characters: '00', fontSize: 20 }));
    await assert.rejects(game.createGlyphFont({ characters: '0\n1', fontSize: 20 }));
    await assert.rejects(game.createGlyphFont({ characters: '123', fontSize: 100000 }));
    assert.equal(double.reads.length, 0);
  } finally {
    await game.dispose();
  }
});

// Break caught: a canvas with more than four pixels for a unit, as of a small stage in a large window, having no words
// at all, because their pictures were asked for with as many.
test('words are drawn whatever the pixel ratio of the canvas, with four pixels for a unit at most', async t => {
  for (const [pixelRatio, line, paragraph] of [
    [0.3, 0.5, 0.3],
    [1.5, 1.5, 1.5],
    [4.64, 4, 4]
  ])
    await t.test(String(pixelRatio), async t => {
      const { game, double } = await fixture(t, pixelRatio);
      try {
        for (const [make, density, look] of [
          ['createLabel', line, { text: 'AB' }],
          ['createAtlasLabel', line, { text: 'CD' }],
          ['createParagraphLabel', paragraph, { text: 'EF', width: 90 }]
        ]) {
          const from = double.fills.length,
            label = await game[make]({ ...look, fontSize: 10 });
          await label.ready;
          const drawn = double.fills.slice(from);
          assert.ok(drawn.length > 0, make);
          for (const { transform } of drawn) assert.deepEqual([transform[0], transform[3]], [density, density], make);
        }
      } finally {
        await game.dispose();
      }
    });
});

// Break caught: the text cache keeping the pictures of words that nobody shows any more, so that a game that shows one
// large title after another, as the number of each level, stops showing them.
test('one large title after another is drawn, however many they are', async t => {
  const { game } = await fixture(t, 2);
  try {
    for (const make of ['createAtlasLabel', 'createLabel']) {
      const title = await game[make]({ fontSize: 120 });
      for (let level = 1; level <= 30; level++) {
        title.text = 'LEVEL ' + level;
        await title.ready;
      }
      assert.ok(game.getLabelStatus().cache.liveImageBytes <= 16777216);
      title.dispose();
    }
  } finally {
    await game.dispose();
  }
});

// Break caught: large words made together refusing one another's room in the text cache, so that a game drawn with as
// many pixels as the screen shows lacks some of its titles.
test('large words made or changed together are all drawn', async t => {
  for (const [make, count] of [
    // Together more than the cache may hold. A label on a shared page gives its place back once drawn.
    ['createAtlasLabel', 10],
    // A label of its own keeps its place: these fit together.
    ['createLabel', 5]
  ])
    await t.test(make, async t => {
      const { game } = await fixture(t, 4);
      try {
        const labels = await Promise.all(
          Array.from({ length: count }, (_, i) => game[make]({ text: 'LARGE WORDS ' + i, fontSize: 90 }))
        );
        await Promise.all(labels.map(label => label.ready));
        for (const label of labels) label.text = label.text.replace('WORDS', 'TEXTS');
        await Promise.all(labels.map(label => label.ready));
        const { cache, refusals } = game.getLabelStatus();
        assert.equal(refusals, 0);
        assert.ok(cache.liveImageBytes > 0 && cache.liveImageBytes <= 16777216, String(cache.liveImageBytes));
      } finally {
        await game.dispose();
      }
    });
});

// Break caught: words that do not fit holding up the words after them, or not being told.
test('words for which there is no room are refused, and the words after them are drawn', async t => {
  const { game } = await fixture(t, 4);
  try {
    const large = await Promise.all(
      Array.from({ length: 12 }, (_, i) => game.createLabel({ text: 'LARGE WORDS ' + i, fontSize: 90 }))
    );
    const small = await game.createAtlasLabel({ text: 'small', fontSize: 10 });
    const ended = await Promise.allSettled(large.map(label => label.ready));
    await small.ready;
    const refused = ended.filter(({ status }) => status === 'rejected');
    assert.ok(refused.length > 0 && refused.length < 12, String(refused.length));
    for (const { reason } of refused) assert.equal(reason.code, 'TEXT_CACHE_BUDGET');
    assert.equal(game.getLabelStatus().refusals, refused.length);
    // Room again once the labels drawn have ended, though their pictures were kept for the next who asks for them.
    ended.forEach(({ status }, i) => status === 'fulfilled' && large[i].dispose());
    const again = large[ended.findIndex(({ status }) => status === 'rejected')];
    again.text = 'LARGE TEXTS';
    await again.ready;
  } finally {
    await game.dispose();
  }
});
