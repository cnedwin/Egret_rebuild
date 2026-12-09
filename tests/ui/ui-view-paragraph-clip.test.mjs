// SPDX-License-Identifier: Apache-2.0
// Words of a view laid out as paragraphs are cut to their box only while they are laid out past it. A label that fits
// carries no clip of its own, so its draw has the clips of the panels round it and nothing more, and labels side by
// side can be drawn together. The view is shown by the public view runtime of `@egret/engine/ui` on a genuine Engine,
// through a host of this test's own sprites; the paragraphs come from the public paragraph entry with a provider of this
// test that lays out eight units a character. It states what is drawn and clipped, not fonts, pixels or speed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, createImageData2D, Sprite } from '@egret/engine';
import { createParagraphCache } from '@egret/engine/paragraph';
import { gameViewRuntime } from '@egret/engine/ui';
import { host } from '../helpers/engine.mjs';

const SCREEN = { x: 0, y: 0, width: 480, height: 320 };
const CHARACTER = 8;
const style = { fontFamilies: ['Unit'], lineHeight: 20 };

/** Lines of whole words, eight units a character; a word wider than the line stays whole and reaches past it. */
function layout(text, width, lineHeight) {
  const lines = [];
  let start = 0,
    line = '';
  for (const word of text.split(' ')) {
    const next = line === '' ? word : line + ' ' + word;
    if (line !== '' && next.length * CHARACTER > width) {
      lines.push({ start, text: line });
      start += line.length + 1;
      line = word;
    } else line = next;
  }
  lines.push({ start, text: line });
  return lines.map((entry, index) => ({
    start: entry.start,
    end: entry.start + entry.text.length,
    baseline: index * lineHeight + 15,
    ascent: 15,
    descent: 5,
    height: lineHeight,
    width: entry.text.length * CHARACTER
  }));
}
const provider = {
  identity: 'unit.view-paragraph-clip.v1',
  // A view aligns its words, which a provider must say it can.
  capabilities: { textAlign: true },
  async prepare(request) {
    const lineHeight = request.lineHeight ?? 20,
      lines = layout(request.text, request.width, lineHeight),
      height = lines.length * lineHeight;
    const wide = Math.max(1, Math.ceil(Math.max(...lines.map(line => line.width)))),
      tall = Math.max(1, Math.ceil(height));
    // The image reaches a unit past the ink on every side, as a raster with guard pixels does.
    return {
      metrics: { width: request.width, height, lines },
      image: createImageData2D({
        width: wide + 2,
        height: tall + 2,
        pixels: new Uint8Array((wide + 2) * (tall + 2) * 4).fill(255)
      }),
      offsetX: -1,
      offsetY: -1
    };
  }
};
/** Plain words of a button: a sprite that holds its text. */
class Words extends Sprite {
  #text = '';
  color = 0;
  size = 16;
  ready = Promise.resolve();
  get text() {
    return this.#text;
  }
  set text(value) {
    this.#text = String(value);
  }
}
async function stage(t) {
  const engine = await createEngine({ host: host().adapter });
  t.after(() => engine.dispose());
  const scope = engine.createScope(),
    ui = scope.use(new Sprite());
  engine.stage.addChild(ui);
  const failures = [];
  const game = {
    engine,
    ui,
    screen: SCREEN,
    safe: SCREEN,
    orientation: 'landscape',
    paused: false,
    surface: { screen: { width: 480, height: 320, scale: 1 }, stage: engine.stage, pointer: undefined },
    sprite(draw, layer = ui) {
      const node = scope.use(new Sprite());
      if (draw !== undefined) draw(node.graphics);
      layer.addChild(node);
      return node;
    },
    remove(node) {
      node.parent?.removeChild(node);
      node.dispose();
    },
    text(words, options = {}) {
      const node = scope.use(new Words());
      node.text = words;
      (options.layer ?? ui).addChild(node);
      return node;
    },
    image: () => Promise.reject(new Error('no pictures in these views')),
    onTap() {}
  };
  const session = gameViewRuntime.createPlayViewSession(game, {
    failed: cause => failures.push(cause),
    semantics: () => undefined
  });
  const paragraphCache = createParagraphCache(engine.assets, { provider });
  return { engine, session, paragraphCache, failures };
}
/** Lets the paragraph module load and every paragraph lay out and publish its picture. */
async function settle() {
  for (let turn = 0; turn < 12; turn++) await new Promise(resolve => setImmediate(resolve));
}
/** The sprite that holds a part's paragraph: the one child of the part's node that holds a paragraph. */
const boxOf = (view, name) => {
  const node = view.get(name);
  for (let index = 0; index < node.numChildren; index++) {
    const child = node.getChildAt(index);
    if (child.numChildren === 1) return child;
  }
  throw new Error(name + ' has no paragraph');
};
/** The draws of the frame that are pictures of paragraphs, with the clips each carries. */
const pictures = engine =>
  engine
    .captureSharedFrame({ width: SCREEN.width, height: SCREEN.height })
    .commands.filter(command => command.kind === 'image');

test('VP01 two labels that fit their boxes carry no clip of their own, and draw with the same clips', async t => {
  const { engine, session, paragraphCache, failures } = await stage(t);
  const view = session.view(
    {
      root: {
        type: 'panel',
        layout: 'column',
        gap: 8,
        children: [
          { type: 'text', name: 'title', text: 'Gate of the north', width: 200, height: 40, paragraph: style },
          { type: 'text', name: 'detail', text: 'Two lines of words here', width: 120, height: 48, paragraph: style }
        ]
      }
    },
    { paragraphCache }
  );
  await settle();
  assert.deepEqual(failures, []);
  for (const name of ['title', 'detail']) assert.equal(boxOf(view, name).clipRect, undefined, name);
  // The frame is the two pictures one after the other: no clip opens or closes between them.
  const frame = engine.captureSharedFrame({ width: SCREEN.width, height: SCREEN.height });
  assert.deepEqual(
    frame.commands.map(command => command.kind),
    ['image', 'image']
  );
  assert.deepEqual(
    frame.commands.map(command => command.clips),
    [[], []]
  );
  view.dispose();
});

test('VP02 words laid out past their box are cut to it: too many lines, or a word wider than the line', async t => {
  const { engine, session, paragraphCache, failures } = await stage(t);
  const view = session.view(
    {
      root: {
        type: 'panel',
        layout: 'column',
        children: [
          { type: 'text', name: 'tall', text: 'one two three four five six', width: 80, height: 40, paragraph: style },
          { type: 'text', name: 'wide', text: 'Unbreakable', width: 60, height: 40, paragraph: style },
          { type: 'text', name: 'fits', text: 'Fits', width: 60, height: 40, paragraph: style }
        ]
      }
    },
    { paragraphCache }
  );
  await settle();
  assert.deepEqual(failures, []);
  assert.deepEqual(boxOf(view, 'tall').clipRect, { x: 0, y: 0, width: 80, height: 40 });
  assert.deepEqual(boxOf(view, 'wide').clipRect, { x: 0, y: 0, width: 60, height: 40 });
  assert.equal(boxOf(view, 'fits').clipRect, undefined);
  assert.deepEqual(
    pictures(engine).map(command => command.clips.length > 0),
    [true, true, false]
  );
  view.dispose();
});

test('VP03 a label is clipped while its words reach past it, and not once they fit again', async t => {
  const { engine, session, paragraphCache, failures } = await stage(t);
  const state = { words: 'Short' };
  const view = session.view(
    { root: { type: 'text', name: 'line', text: 'Short', width: 100, height: 20, paragraph: style } },
    { paragraphCache, state, bind: { line: { text: s => s.words } } }
  );
  await settle();
  assert.equal(boxOf(view, 'line').clipRect, undefined);
  state.words = 'Much longer words than fit';
  view.refresh();
  await settle();
  assert.deepEqual(boxOf(view, 'line').clipRect, { x: 0, y: 0, width: 100, height: 20 });
  assert.equal(pictures(engine)[0].clips.length > 0, true);
  state.words = 'Short again';
  view.refresh();
  await settle();
  assert.equal(boxOf(view, 'line').clipRect, undefined);
  assert.deepEqual(pictures(engine)[0].clips, []);
  assert.deepEqual(failures, []);
  view.dispose();
});

test('VP04 the words of a button sit inside its padding, and are clipped there only when they reach past it', async t => {
  const { session, paragraphCache, failures } = await stage(t);
  const view = session.view(
    {
      root: {
        type: 'panel',
        layout: 'column',
        children: [
          // A button's paragraph is its description, below its title and eight units in from each side.
          {
            type: 'button',
            name: 'calm',
            text: 'Go',
            description: 'Fits here',
            width: 160,
            height: 80,
            paragraph: style
          },
          {
            type: 'button',
            name: 'busy',
            text: 'Go',
            description: 'Far more words than the space below the title holds',
            width: 160,
            height: 60,
            paragraph: style
          }
        ]
      }
    },
    { paragraphCache }
  );
  await settle();
  assert.deepEqual(failures, []);
  const calm = boxOf(view, 'calm'),
    busy = boxOf(view, 'busy');
  assert.equal(calm.x, 8);
  assert.equal(calm.clipRect, undefined);
  assert.equal(busy.x, 8);
  assert.equal(busy.clipRect?.width, 144);
  assert.ok(busy.clipRect.height > 0 && busy.clipRect.height < 60 - busy.y + 1);
  view.dispose();
});

test('VP05 labels in a scrolling panel draw with the panel clip alone, the same for each', async t => {
  const { engine, session, paragraphCache, failures } = await stage(t);
  const children = Array.from({ length: 6 }, (_, index) => ({
    type: 'text',
    name: 'row' + index,
    text: 'Row ' + index,
    width: 200,
    height: 30,
    paragraph: style
  }));
  const view = session.view(
    { root: { type: 'panel', layout: 'column', scroll: 'vertical', width: 220, height: 100, children } },
    { paragraphCache }
  );
  await settle();
  assert.deepEqual(failures, []);
  for (const child of children) assert.equal(boxOf(view, child.name).clipRect, undefined, child.name);
  const drawn = pictures(engine);
  assert.ok(drawn.length >= 3);
  assert.ok(drawn.every(command => command.clips.length > 0));
  for (const command of drawn) assert.deepEqual(command.clips, drawn[0].clips);
  view.dispose();
});
