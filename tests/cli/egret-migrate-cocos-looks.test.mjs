// SPDX-License-Identifier: Apache-2.0
// Words, pictures and drawings as a game from Cocos Creator 3.8 shows them, made by the kit on a genuine engine.
// tests/fixtures/migrate-cocos/look.json holds what Cocos 3.8.8 made of the same in a browser, with one and with two pixels
// to a unit: where lines break, where each piece of a picture lies, the points that a line goes along. It holds as well how
// wide the words were there, which the canvas of these tests answers with, and how far the two pictures of a cell were from
// each other: no test here draws a pixel.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createSkinUi } from '@egret/engine/web/skin';
import { drawn, findOnStage } from '../../tools/egret-migrate/rewrite/find.mjs';
import { describeGame } from '../../tools/egret-migrate/rewrite/game-page.mjs';
import { workspaceModules } from '../../tools/pack-single-file.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  measured = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/migrate-cocos/look.json'), 'utf8'));

// A project in small: the files of the kit, and the engine under the name that they know.
const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-looks-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
  },
  load = name => import(pathToFileURL(path.join(project, name)).href),
  kit = Object.fromEntries(
    ['label.ts', 'picture.ts'].map(name => [
      name,
      fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit-cocos', name), 'utf8')
    ])
  ),
  from = name => JSON.stringify(import.meta.resolve(name));
put('package.json', '{ "type": "module" }');
put('node_modules/@egret/2d/package.json', '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }');
put(
  'node_modules/@egret/2d/index.mjs',
  `import * as egret from ${from('@egret/engine')};
export * from ${from('@egret/engine')};
export { createShader2D, createShaderMaterial2D } from ${from('@egret/engine/shader2d')};
/** Without a graphics card it is the game of a test that says whether there are shaders. */
export const prepareShaders2D = async (game, materials) =>
  materials.map(() => ({ state: game.hasShaders ? 'ready' : 'failed' }));
/** A mesh that keeps what its shader is told. */
export class Mesh2D extends egret.Mesh2D {
  told = {};
  setShaderParameter(name, value) {
    this.told[name] = value;
    super.setShaderParameter(name, value);
  }
}
/** A shape that keeps what is drawn in it as well. The graphics of a Sprite stay what they are, so it holds one. */
export class Shape extends egret.DisplayObjectContainer {
  told = {};
  drawn = [];
  graphics = new Proxy(this.addChild(new egret.Sprite()).graphics, {
    get: (all, name) => (...given) => {
      if (name === 'clear') this.drawn.length = 0;
      else this.drawn.push([name, ...given]);
      all[name](...given);
      return this.graphics;
    },
    set: (all, name, value) => {
      this.drawn.push([name, value]);
      all[name] = value;
      return true;
    }
  });
  setShaderParameter(name, value) {
    this.told[name] = value;
    super.setShaderParameter(name, value);
  }
}
`
);
put(
  'page.mjs',
  `/** How wide words are in a font, by both. */
export const widths = {};
/** What the canvas holds: the size that it was told, and each line of words where it stands, with its font. */
export const paper = { width: 300, height: 150, lines: new Map() };
const canvas = {
    get width() {
      return Math.floor(paper.width);
    },
    get height() {
      return Math.floor(paper.height);
    },
    set width(width) {
      Object.assign(paper, { width, lines: new Map() });
    },
    set height(height) {
      Object.assign(paper, { height, lines: new Map() });
    },
    getContext: () => board
  },
  board = {
    canvas,
    font: '10px sans-serif',
    textBaseline: 'alphabetic',
    measureText(words) {
      // How high a letter is over a line tells where the middle of the font lies: 0.35 of its height over the one below it.
      if (words === 'H') {
        const letters = Number.parseFloat(/([\\d.]+)px/.exec(board.font)[1]);
        return { width: letters / 2, actualBoundingBoxAscent: letters * (board.textBaseline === 'middle' ? 0.4 : 0.75) };
      }
      const width = words === '' ? 0 : widths[board.font]?.[words];
      if (width === undefined) throw new Error(\`Nobody measured \${JSON.stringify(words)} in \${board.font}.\`);
      return { width };
    },
    fillRect() {},
    strokeText() {},
    fillText: (words, x, y) => paper.lines.set(y, { words, x, y, font: board.font }),
    getImageData: (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) })
  };
export const document = { createElement: () => canvas };
`
);
put('label.ts', `import { document } from './page.mjs';\n${kit['label.ts']}`);
put('picture.ts', kit['picture.ts']);
const { widths, paper } = await load('page.mjs'),
  { label, lightOf, rich, richRuns } = await load('label.ts'),
  { keepHard, look, picture, pieOf, preparePictures, Pen } = await load('picture.ts');
for (const [font, words] of Object.entries(measured.widths)) widths[font] = words;
/** A font in which each sign is as wide as it is high, which is so of Chinese ones in every font. It knows no hidden signs. */
const SQUARE = { fontFamily: 'Square' },
  squareWidths = letters =>
    new Proxy(
      {},
      { get: (_, words) => (/[^ -~\u4e00-\u9fff\uff00-\ufffd]/.test(words) ? undefined : letters * words.length) }
    );
for (const letters of [0, 20, 28, 600]) widths[`${letters}px Square`] = squareWidths(letters);

/** Lets what was promised come true. */
const settle = () => new Promise(resolve => setImmediate(resolve));
/** An interface on a stage of 1280 by 720. A picture is as large as it was in the measurements, unless its name says more. */
async function open(t, { density = 1, hasShaders = false, slices = {} } = {}) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new egret.Sprite())),
    size = { width: 1280, height: 720 },
    canvas = { width: 1280 * density, height: 720 * density },
    pointer = createPointerInput({ engine, scope, ...size }),
    /** The papers that are on the graphics card. */
    papers = new Set(),
    errors = [],
    typeOf = (name, create, end) => {
      const type = egret.createAssetType(name, egret.isTexture);
      engine.assets.register(type, { load: async ({ id }) => create(id.slice(6)), dispose: end });
      return id => engine.assets.acquire(egret.createAssetRef(type, `files/${id}`));
    },
    loadTexture = typeOf(
      'test-pictures',
      name => {
        const [width, height] = measured.art[name] ?? /(\d+)x(\d+)/.exec(name).slice(1).map(Number);
        return egret.createTexture(
          egret.createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4) })
        );
      },
      texture => texture.dispose()
    ),
    loadPaper = typeOf(
      'test-papers',
      name => {
        const made = egret.createWritableTexture(...name.split(' ').map(Number).slice(0, 2));
        papers.add(made);
        return made;
      },
      texture => {
        papers.delete(texture);
        texture.dispose();
      }
    );
  let count = 0,
    seconds = 0;
  const game = {
      ...{ engine, scope, ui: layer, fontFamily: 'Test', canvas, screen: { x: 0, y: 0, ...size } },
      ...{ safe: { x: 0, y: 0, ...size }, hasShaders, onTap: node => void (node.touchEnabled = true) },
      browser: {
        ...{ pointer, stage: engine.stage, frame: size, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
        ...{ loadTexture, createWritableTexture: (width, height) => loadPaper(`${width} ${height} ${++count}`) },
        // The letters themselves are not drawn.
        async createAtlasLabel() {
          const display = new egret.Sprite();
          return { display, ready: Promise.resolve(), set() {}, dispose: () => display.dispose() };
        }
      }
    },
    ui = createSkinUi(game, {
      ...{ locale: 'en', slices, onError: error => errors.push(error) },
      measureText: (words, font) => ({ width: (words.length * Number.parseFloat(/([\d.]+)px/.exec(font)[1])) / 2 })
    });
  t.after(async () => {
    await settle();
    assert.deepEqual(errors, []);
    scope.dispose();
    await engine.dispose();
  });
  await ui.pictures.load(Object.keys(measured.art));
  await preparePictures(game);
  engine.advanceTime(0);
  const pass = () => engine.advanceTime((seconds += 1 / 60));
  return {
    ...{ ui, layer, canvas, papers, errors, pass },
    tap(globalX, globalY) {
      const sample = { globalX, globalY, buttons: 1, timestamp: seconds * 1000 },
        contact = pointer.begin({ pointerId: 1, pointerType: 'touch', ...sample });
      pass();
      pointer.end(contact, sample);
      pass();
    }
  };
}
/** What a label shows: its words, or how wide the paper is that they are on. */
const shown = one =>
  Array.from({ length: one.numChildren }, (_, i) => one.getChildAt(i))
    .filter(({ visible }) => visible)
    .map(({ look, textureLease }) => (look ? look.text : textureLease.value.width));
/** The measurements are rounded to a ten thousandth, and what is reckoned with them is off by as large a share. */
const isNear = (one, other) => Math.abs(one - other) < 2e-4 + 1e-6 * Math.abs(other);
function near(found, wanted, about) {
  assert.ok(
    found.flat(9).length === wanted.flat(9).length && found.flat(9).every((one, i) => isNear(one, wanted.flat(9)[i])),
    `${about}: ${JSON.stringify(found)}, and in Cocos ${JSON.stringify(wanted)}`
  );
}

/** The name of a font, whose letters may have been reckoned another way. */
const rounded = font => font.replace(/[\d.]+(?=px)/, one => Number(Number(one).toFixed(3)));
/** What a paper holds, in pixels: the lines, their font, how high their letters are and where the first of them stands. */
function onPaper() {
  const lines = [...paper.lines.values()],
    [{ x, y, font }] = lines;
  return {
    lines: lines.map(({ words }) => words),
    font,
    letters: Number.parseFloat(/[\d.]+(?=px)/.exec(font)),
    at: [x, y]
  };
}
/** The same of the words that `ui.label` shows in a label, with so many pixels to a unit. */
function inLetters(one, scale) {
  const { look, spot } = one.getChildAt(0),
    letters = look.size * scale,
    { x = spot.centerX === undefined ? one.area.width - spot.right : one.area.width / 2 + spot.centerX } = spot;
  return {
    lines: look.text.split('\n'),
    font: `${look.italic ? 'italic ' : ''}${look.bold ? 'bold ' : ''}${letters}px ${look.fontFamily}`,
    letters,
    // It has the middle of a font in the middle of a line.
    at: [x * scale, spot.y * scale + letters * (0.5 + 0.35)]
  };
}
for (const [i, density] of [1, 2].entries())
  test(`words break, shrink and stand as in Cocos: ${density} pixels to a unit`, async t => {
    const { ui, layer } = await open(t, { density });
    for (const [name, { look, told }] of Object.entries(measured.words)) {
      paper.lines = new Map();
      const one = label(ui, { in: layer, ...look }),
        wanted = told[i] ?? told[0],
        { size = 40, overflow } = look,
        // As many pixels to a unit as its letters say, or where they shrink its paper.
        scale = overflow === 'shrink' ? wanted.paper[0] / wanted.size[0] : wanted.letters / size,
        isDrawn = paper.lines.size > 0,
        { lines, font, letters, at } = isDrawn ? onPaper() : inLetters(one, scale);
      assert.deepEqual([lines, rounded(font)], [wanted.lines, rounded(wanted.font)], name);
      near([letters], [wanted.letters], `${name}: how high the letters are`);
      near(at, wanted.at, `${name}: where the first line stands`);
      if (isDrawn) near([paper.width, paper.height], wanted.paper, `${name}: the paper`);
      near([one.area.width, one.area.height], wanted.size, `${name}: the box`);
      one.dispose();
    }
  });

/** A colour as the measurements write it. */
const hex = (color, alpha = 1) => `#${(color * 256 + Math.round(alpha * 255)).toString(16).padStart(8, '0')}`;
test('what stands between marks looks and lies as in Cocos', async t => {
  const { ui, layer, tap } = await open(t);
  for (const [name, { look, told }] of Object.entries(measured.rich)) {
    const heard = [],
      [wanted] = told,
      all = rich(ui, { in: layer, ...look, onLink: link => heard.push(link) }),
      parts = Array.from({ length: all.numChildren }, (_, i) => all.getChildAt(i));
    near([all.area.width, all.area.height], wanted.size, `${name}: the box`);
    assert.deepEqual(
      parts.map(part => {
        const { text = 0, size, color, alpha, stroke, strokeColor, strokeAlpha } = part,
          marks = ['bold', 'italic', 'underline'].filter(name => part[name]),
          rim = stroke > 0 ? [stroke, hex(strokeColor, strokeAlpha)] : [];
        return [text, text === 0 ? '' : [size, hex(color, alpha), ...marks, ...rim].join(' ')];
      }),
      wanted.parts.map(([words, , , , , look]) => [words, look]),
      name
    );
    for (const [i, [words, x, y, width, height, , link]] of wanted.parts.entries()) {
      const part = parts[i];
      near([part.x, part.y, part.area.width, part.area.height], [x, y, width, height], `${name}: ${words}`);
      tap(x + width / 2, y + height / 2);
      assert.deepEqual(heard.splice(0), link ? [link] : [], `${name}: ${words}`);
    }
    all.dispose();
  }
});

test('a picture lies on its box as in Cocos', async t => {
  const { ui, layer } = await open(t);
  /** The stretches of a side that the pieces of a mesh cover, and what of the picture is on them. */
  const sideOf = ({ positions, uvs }, axis) => {
    const all = new Map();
    for (let i = 0; i < positions.length; i += 8) {
      const stretch = [positions[i + axis], positions[i + 4 + axis], uvs[i + axis], uvs[i + 4 + axis]];
      all.set(stretch.join(), stretch);
    }
    return [...all.values()].sort(([a], [b]) => a - b);
  };
  for (const [name, { look, told }] of Object.entries(measured.pictures)) {
    const { dx, dy, ...options } = look,
      [{ across, down, triangles }] = told;
    if (!across && !triangles) continue;
    const one = picture(ui, { in: layer, ...options }),
      mesh = one.numChildren > 0 ? one.getChildAt(0) : undefined;
    if (across?.length === 0) assert.ok(!mesh?.visible, name);
    else if (across) {
      near(sideOf(mesh.geometry, 0), across, `${name}: across`);
      near(sideOf(mesh.geometry, 1), down, `${name}: down`);
    } else {
      // Points all over the box are in the pie of the shader where they are in a triangle of Cocos.
      const [x, y, begin, turn] = pieOf(look, look.fillStart, look.fillRange, look.fillCenter ?? [0, 0]),
        sideOf = (angle, atX, atY) => Math.cos(angle) * (y - atY) - Math.sin(angle) * (atX - x),
        isIn = (atX, atY) => {
          const [first, last] = [sideOf(begin, atX, atY), -sideOf(begin + turn, atX, atY)];
          return turn > 6.283 || (turn > 3.1416 ? Math.max(first, last) : Math.min(first, last)) > 0;
        },
        isCovered = (atX, atY) =>
          triangles.some(([x0, y0, x1, y1, x2, y2]) => {
            const turns = [
              [x0, y0, x1, y1],
              [x1, y1, x2, y2],
              [x2, y2, x0, y0]
            ].map(([a, b, c, d]) => Math.sign((c - a) * (atY - b) - (d - b) * (atX - a)));
            return turns.every(turn => turn > 0) || turns.every(turn => turn < 0);
          });
      for (let atY = 0.61; atY < look.height; atY += 2)
        for (let atX = 0.37; atX < look.width; atX += 2)
          assert.equal(isIn(atX, atY), isCovered(atX, atY), `${name} at ${atX}, ${atY}`);
    }
    one.dispose();
  }
});

/** Whether two lines go along the same points, wherever one that goes round begins, and whichever way it goes. */
function isSameWay(one, other) {
  const isAt = (a, b) => a.every((value, axis) => isNear(value, b[axis])),
    // Where it stands still, it has the same point twice, and where it goes round as well.
    [points, wanted] = [one, other].map(way => way.filter((point, i) => !isAt(point, way.at(i - 1))));
  return (
    points.length === wanted.length &&
    [wanted, wanted.toReversed()].some(way =>
      points.some((_, first) => way.every((point, i) => isAt(point, points[(first + i) % points.length])))
    )
  );
}
test('a drawing goes along the points that Cocos goes along', async t => {
  const { ui, layer } = await open(t),
    box = ui.box({ in: layer, width: 10, height: 10 }),
    pen = new Pen(ui, box),
    shape = () => box.getChildAt(0).getChildAt(0);
  for (const [name, { look, told }] of Object.entries(measured.drawings)) {
    const path = look.slice(
      0,
      look.findIndex(([verb]) => verb === 'fill' || verb === 'stroke')
    );
    pen.clear();
    for (const [verb, ...given] of path) pen[verb](...given);
    // The points of a line of one pixel are those of its path.
    pen.stroke(1, 0);
    const ways = [];
    for (const [verb, x, y] of shape().drawn)
      if (verb === 'moveTo') ways.push([[x, y]]);
      else if (verb === 'lineTo') ways.at(-1).push([x, y]);
    // A path that ends where it begins draws nothing.
    const wanted = told[0].ways.filter(way => way.length > 1);
    assert.equal(ways.length, wanted.length, name);
    for (const [i, way] of ways.entries())
      assert.ok(
        isSameWay(way, wanted[i]),
        `${name}: ${JSON.stringify(way)}, and in Cocos ${JSON.stringify(wanted[i])}`
      );
  }
});

test('what is not given is as in a new part of Cocos', async t => {
  const { ui, layer } = await open(t),
    { Label, RichText, Sprite } = measured.fresh,
    [aligns, levels] = [
      ['left', 'center', 'right'],
      ['top', 'middle', 'bottom']
    ],
    words = ({ fontSize, lineHeight, fontFamily, horizontalAlign, verticalAlign }) => ({
      ...{
        size: fontSize,
        lineHeight,
        fontFamily,
        align: aligns[horizontalAlign],
        verticalAlign: levels[verticalAlign]
      }
    }),
    colour = name => Number.parseInt(name.slice(1, 7), 16),
    /** What is there of a part: its size, the words that were drawn last, and what is in it. */
    seen = (make, look) => {
      const part = make(ui, { in: layer, ...look }),
        parts = Array.from({ length: part.numChildren }, (_, i) => part.getChildAt(i)),
        found = parts.map(({ x, y, area, visible, look, geometry, sharedMaterial }) => [
          ...[x, y, { ...area }, visible, { ...look }, geometry?.positions, geometry?.uvs, sharedMaterial]
        ]);
      found.push({ ...part.area }, structuredClone(paper));
      part.dispose();
      return found;
    };
  for (const text of ['描边', '阴影\n描边'])
    assert.deepEqual(
      seen(label, { text }),
      seen(label, {
        ...{ text, ...words(Label), color: colour(Label.color), bold: Label.isBold, italic: Label.isItalic },
        ...{ underline: Label.isUnderline, stroke: 0, overflow: ['none'][Label.overflow], wrap: Label.enableWrapText }
      })
    );
  const { text } = measured.rich['bold, italic, underlined'].look;
  assert.deepEqual(
    seen(rich, { text }),
    seen(rich, { text, ...words(RichText), color: colour(RichText.fontColor), width: RichText.maxWidth || undefined })
  );
  const { fillStart, fillRange, fillCenter, grayscale: gray, color } = Sprite,
    fill = ['stretch', 'slice', 'repeat', 'around'][Sprite.type];
  assert.deepEqual(
    seen(picture, { picture: 'nine' }),
    seen(picture, { picture: 'nine', fill, fillStart, fillRange, fillCenter, gray, tint: colour(color) })
  );
  assert.deepEqual([fillStart, fillRange, fillCenter], [0, 0, [0, 0]]);
  // Nothing of it is filled, so there is nothing to see until it is.
  const bar = picture(ui, { in: layer, picture: 'nine', fill: 'across' });
  assert.equal(bar.numChildren, 0);
  bar.fillRange = 0.5;
  assert.deepEqual(bar.getChildAt(0).geometry.positions, [0, 0, 24, 0, 24, 32, 0, 32]);

  // `undefined` and `null` are not given either: what a game has read somewhere is often one of them.
  const LETTERS = ['size', 'lineHeight', 'color', 'align', 'verticalAlign', 'fontFamily', 'pivot'],
    RIMS = ['bold', 'italic', 'underline', 'stroke', 'strokeColor', 'strokeAlpha', 'shadow', 'overflow', 'wrap', 'lit'];
  for (const [make, given, names] of [
    [label, { text: '描边' }, [...LETTERS, ...RIMS]],
    [rich, { text }, [...LETTERS, 'onLink']],
    [
      picture,
      { picture: 'nine' },
      ['slice', 'fill', 'fillStart', 'fillRange', 'fillCenter', 'tint', 'blend', 'gray', 'pivot']
    ]
  ])
    for (const nothing of [undefined, null]) {
      const plain = seen(make, given),
        [first] = Object.keys(given);
      for (const name of names)
        assert.deepEqual(seen(make, { ...given, [name]: nothing }), plain, `${make.name}: ${name}`);
      assert.deepEqual(seen(make, { [first]: nothing }), seen(make, {}), `${make.name}: ${first}`);
      // Nor is what was there before kept.
      const one = make(ui, { in: layer, ...given });
      one[first] = nothing;
      assert.deepEqual([one.area.width, one[first]], [0, undefined]);
      if (make === label) assert.deepEqual(shown(one), []);
      one.dispose();
    }
  // Letters without a height are not seen, and leave the box a size.
  for (const make of [label, rich]) {
    const one = make(ui, { in: layer, text: '描边', size: 0, ...SQUARE });
    assert.deepEqual([one.area.width, Number.isFinite(one.area.height)], [0, true]);
    assert.deepEqual(shown(make === label ? one : one.getChildAt(0)), []);
  }
});

test('signs that ui.label does not take are drawn as a canvas has them, or left out', async t => {
  const { ui, layer } = await open(t),
    look = { ...{ in: layer, size: 20, lineHeight: 20 }, ...SQUARE };
  for (const [given, wanted] of [
    ['金币\t100', '金币 100'],
    ['一\v二\f三\u2028四\u2029五', '一 二 三 四 五'],
    ['一\r\n二', '一 \n二'],
    // Copied words may say which way they go.
    ['\u202a12\u202c\u20663\u2069\u007f4\u0000', '1234'],
    // Words that are said letter by letter are cut inside of a sign.
    ['你好😀'.slice(0, 3), '你好\ufffd']
  ]) {
    const one = label(ui, { ...look, text: given }),
      lines = wanted.split('\n');
    assert.deepEqual([one.text, shown(one)], [given, [wanted]]);
    // What is measured is what is drawn.
    assert.equal(one.area.width, 20 * Math.max(...lines.map(line => line.length)));
    one.underline = true;
    assert.deepEqual(onPaper().lines, lines);
    one.dispose();
  }
  const all = rich(ui, { ...look, text: '金币\t<color=#f00>100</color>' });
  assert.deepEqual([shown(all.getChildAt(0)), all.getChildAt(1).x], [['金币 '], 60]);
});

test('a box that lines break in goes along with what is around it', async t => {
  const { ui, layer, pass } = await open(t),
    room = ui.box({ in: layer, width: 300, height: 400 }),
    text = '从前有一座山山里有座庙',
    [share, sides, own] = [{ width: '100%', overflow: 'grow' }, { left: 0, right: 0, overflow: 'grow' }, {}].map(look =>
      label(ui, { in: room, text, size: 20, lineHeight: 20, ...SQUARE, ...look })
    ),
    sizes = () => {
      pass();
      return [share, sides, own].map(({ area }) => [area.width, Math.round(area.height / 20 - 0.26)]);
    };
  assert.deepEqual(sizes(), [
    [300, 1],
    [300, 1],
    [220, 1]
  ]);
  room.place({ width: 100 });
  assert.deepEqual(sizes(), [
    [100, 3],
    [100, 3],
    [220, 1]
  ]);
  room.place({ width: 160 });
  assert.deepEqual(sizes(), [
    [160, 2],
    [160, 2],
    [220, 1]
  ]);
});

test('a part may lie between two units, as in Cocos', async t => {
  const { ui, layer } = await open(t),
    room = ui.box({ in: layer, width: 101, height: 61 }),
    middle = { in: room, centerX: 0, centerY: 0 },
    parts = [
      label(ui, { ...middle, text: '12,345,678', size: 40 }),
      picture(ui, { ...middle, picture: 'tile', width: 20, height: 14 }),
      rich(ui, { ...middle, text: '描边' })
    ];
  for (const { x, y, area } of parts) near([x, y], [(101 - area.width) / 2, (61 - area.height) / 2], 'where it stands');
  assert.deepEqual([parts[1].x, parts[1].y], [40.5, 23.5]);
});

test('a part keeps the point by which it stands, whatever its size is, as in Cocos', async t => {
  const { ui, layer } = await open(t),
    gun = picture(ui, { in: layer, x: 300, y: 200, pivot: [0, 0.5], picture: 'nine' }),
    price = label(ui, { in: layer, x: 300, y: 400, pivot: [1, 0.5], text: '描边' }),
    /** Where the left end and the right end of the middle line of a part are. */
    ends = one =>
      [0, 1].map(share => {
        const { x, y } = one.localToGlobal(share * one.area.width, one.area.height / 2);
        return [x, y];
      }),
    { width } = price.area;
  assert.deepEqual(ends(gun), [
    [300, 200],
    [348, 200]
  ]);
  near(
    ends(price),
    [
      [300 - width, 400],
      [300, 400]
    ],
    'words before their point'
  );
  gun.rotation = 90;
  near(
    ends(gun),
    [
      [300, 200],
      [300, 248]
    ],
    'turned'
  );
  // One that is on its way has no size yet.
  gun.picture = 'late 60x50';
  await settle();
  near(
    ends(gun),
    [
      [300, 200],
      [300, 260]
    ],
    'another picture'
  );
  price.text = '12,345,678';
  assert.notEqual(price.area.width, width);
  near(ends(price)[1], [300, 400], 'other words');
  price.set({ pivot: [0, 0.5], scale: [2, 1] });
  near(
    ends(price),
    [
      [300, 400],
      [300 + 2 * price.area.width, 400]
    ],
    'another point'
  );
});

test('words stay until the next ones are drawn, and give back their paper', async t => {
  const { ui, layer, papers } = await open(t),
    one = label(ui, { in: layer, text: '描边', overflow: 'clamp', width: 200, height: 60 }),
    lease = () => one.getChildAt(0).textureLease;
  assert.equal(one.numChildren, 0);
  await settle();
  const first = lease();
  assert.deepEqual([first.value.width, first.value.height, papers.size], [200, 60, 1]);
  // A paper of the same size is written again.
  one.text = '阴影';
  assert.equal(lease(), first);
  await settle();
  assert.equal(lease(), first);
  one.set({ width: 220 });
  assert.equal(lease(), first);
  await settle();
  assert.deepEqual([lease().value.width, papers.size], [220, 1]);
  // A box that only goes elsewhere has nothing drawn.
  const { lines } = paper;
  one.set({ x: 5, text: '阴影' });
  assert.equal(paper.lines, lines);
  // Of two changes at once the last is shown, whichever paper is there first.
  const { browser } = ui.game,
    { createWritableTexture } = browser;
  browser.createWritableTexture = async (width, height) => {
    if (width === 240) await settle();
    return createWritableTexture(width, height);
  };
  one.width = 240;
  one.width = 260;
  await settle();
  await settle();
  assert.deepEqual([lease().value.width, papers.size], [260, 1]);
  one.text = '描边';
  one.width = 180;
  one.dispose();
  await settle();
  assert.equal(papers.size, 0);
});

test('no words have no paper, whatever is around them, and what goes wrong with one is told', async t => {
  const { ui, layer, papers, errors } = await open(t, { hasShaders: true }),
    shadow = { color: 0, x: 2, y: 2, blur: 2 };
  // Without words there would be room for their shadow on it.
  for (const text of ['', '\n']) {
    const one = label(ui, { in: layer, text, shadow });
    await settle();
    assert.deepEqual([shown(one), papers.size], [[], 0]);
    for (const words of ['阴影', '描边']) {
      one.text = words;
      await settle();
      assert.deepEqual([shown(one).length, papers.size], [1, 1]);
      one.text = text;
      await settle();
      assert.deepEqual([shown(one), papers.size], [[], 1]);
    }
    one.dispose();
    await settle();
    assert.equal(papers.size, 0);
  }
  const { browser } = ui.game;
  for (const make of [
    () => Promise.reject(new Error('There is no paper.')),
    async () => ({
      value: {
        write() {
          throw new Error('It takes nothing.');
        }
      },
      release() {}
    })
  ]) {
    browser.createWritableTexture = make;
    label(ui, { in: layer, text: '阴影', shadow });
    await settle();
  }
  assert.deepEqual(
    errors.splice(0).map(({ message }) => message),
    ['There is no paper.', 'It takes nothing.']
  );
});

test('the tool that looks at a game reads the words of a label, whatever draws them', async t => {
  const { ui, layer, canvas, pass } = await open(t),
    one = label(ui, { in: layer, name: 'title', text: '描边' }),
    told = () => {
      const { tree } = describeGame(),
        found = [];
      (function look(node) {
        if (node.text !== undefined) found.push([node.id, node.text]);
        node.children?.forEach(look);
      })(tree);
      return found;
    };
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
  globalThis.window = {
    __wingController: { runtime: { rawGame: { canvas, ui: layer, screen: { width: 1280, height: 720 } } } }
  };
  t.after(() => delete globalThis.window);
  await settle();
  pass();
  // `ui.label` draws them, in a part without a name. Steps ask for a name and words together.
  assert.deepEqual(told(), [['title', '描边']]);
  one.set({ underline: true });
  await settle();
  pass();
  assert.deepEqual(told(), [['title', '描边']]);
});

test('the tool that looks at a game knows what the original called a picture', async t => {
  const { ui, layer, canvas } = await open(t),
    [cake, whole] = ['cake 40x40', 'cake 40x40-whole'];
  for (const [i, name] of [cake, whole].entries()) picture(ui, { in: layer, name: `${i}`, picture: name });
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
  globalThis.window = {
    __wingController: { runtime: { rawGame: { canvas, ui: layer, screen: { width: 1280, height: 720 } } } }
  };
  t.after(() => delete globalThis.window);
  await settle();
  const told = describeGame({ [cake]: cake, [whole]: cake });
  assert.deepEqual(
    drawn(told)
      .filter(one => one.picture)
      .map(one => [one.id, one.picture, one.called]),
    [
      ['0', cake, undefined],
      ['1', whole, cake]
    ]
  );
  assert.equal(findOnStage(told, { picture: cake }).id, '1');
});

test('a rich text keeps the parts that it still needs, and says which link was tapped', async t => {
  const { ui, layer, papers, tap } = await open(t),
    heard = [],
    // Words with a line under them are drawn on a paper.
    text = '<u><on click="go" param="7">点我</on>别点<color=#00c click="open">也能点</color></u>',
    one = rich(ui, { in: layer, text, size: 30, onLink: link => heard.push(link) });
  await settle();
  const first = one.getChildAt(0);
  assert.deepEqual([one.numChildren, papers.size], [3, 3]);
  one.text = '<u><on click="go" param="7">点我</on>别点</u>';
  await settle();
  assert.deepEqual([one.numChildren, papers.size, one.getChildAt(0) === first], [2, 2, true]);
  tap(30, 25);
  one.onLink = link => heard.push(`now ${link}`);
  tap(30, 25);
  tap(150, 25);
  assert.deepEqual(heard, ['go 7', 'now go 7']);
  one.dispose();
  await settle();
  assert.equal(papers.size, 0);
  // Cocos shows all of this as it is written, with its marks, for the first sign in it closes nothing.
  assert.deepEqual(richRuns('a > b <color=#f00>red</color>'), [
    { text: 'a > b ' },
    { text: 'red', color: 0xff0000, alpha: 1 }
  ]);
});

test('what a link calls may write other words, or take the box away', async t => {
  const { ui, layer, tap } = await open(t),
    heard = [],
    one = rich(ui, {
      ...{ in: layer, size: 20, ...SQUARE, text: '<on click="more">更多</on>' },
      onLink(link) {
        heard.push(link);
        one.text = `<on click="${link === 'more' ? 'less' : 'more'}">更多</on>`;
      }
    });
  // The words that stand there now are for the next tap.
  tap(10, 10);
  assert.deepEqual(heard, ['more']);
  tap(10, 10);
  assert.deepEqual(heard.splice(0), ['more', 'less']);
  one.set({
    text: '<on click="close">关闭</on><on click="other">别的</on>',
    onLink(link) {
      heard.push(link);
      one.dispose();
    }
  });
  // Where one link ends and the next one begins, both are touched.
  tap(40, 10);
  assert.deepEqual([heard, one.isDisposed], [['close'], true]);
});

test('a line of a rich text stands by the width that Cocos has measured, word by word', async t => {
  const { ui, layer } = await open(t),
    words = '恭喜玩家获得限定皮肤一个，快去看看吧',
    look = { ...{ in: layer, width: 400, size: 28, lineHeight: 40 }, ...SQUARE };
  widths['italic 28px Square'] = squareWidths(28);
  // Where Cocos 3.8.8 has the words before the mark, those that still go in their line, and those of the next one. An outline
  // or letters that lean give each word more room, and Cocos counts that for a line that is broken.
  for (const [align, text, wanted] of [
    ['center', `系统：<outline color=#000000 width=2>${words}</outline>`, [14, 98, 72]],
    ['right', `系统：<outline color=#000000 width=2>${words}</outline>`, [28, 112, 144]],
    ['center', `系统：<i>${words}</i>`, [5.22, 89.22, 71.02]],
    ['center', `系统：${words}`, [4, 102]]
  ]) {
    const all = rich(ui, { ...look, align, text }),
      found = Array.from({ length: all.numChildren }, (_, i) => Number(all.getChildAt(i).x.toFixed(2)));
    assert.deepEqual(found, wanted, `${align}, ${text}`);
  }
});

test('a picture is as large as it is unless told, and has the borders that the interface knows', async t => {
  const { ui, layer } = await open(t, { slices: { nine: [10, 8, 14, 6] } }),
    one = picture(ui, { in: layer, picture: 'nine' }),
    pieces = () => one.getChildAt(0).geometry.positions.length / 8;
  assert.deepEqual([one.area.width, one.area.height, pieces()], [48, 32, 9]);
  one.slice = [0, 0, 0, 0];
  assert.equal(pieces(), 1);
  // The one before stays until the next one is there, which may take a while.
  one.picture = 'late 60x50';
  assert.deepEqual([one.area.width, one.getChildAt(0).textureLease.value.width], [48, 48]);
  await settle();
  assert.deepEqual([one.area.width, one.area.height, one.getChildAt(0).textureLease.value.width], [60, 50, 60]);
  one.picture = undefined;
  assert.deepEqual([one.area.width, one.getChildAt(0).visible], [0, false]);
  one.set({ picture: 'tile', width: 30, blend: 'add', tint: 0xff0000 });
  const mesh = one.getChildAt(0);
  assert.deepEqual([one.area.width, one.area.height, mesh.visible], [30, 14, true]);
  assert.equal(mesh.sharedMaterial, look({ blend: 'add', tint: 0xff0000 }));
});

test('a picture stays as it is until the next one is there, and what is said with that waits as well', async t => {
  const slices = { nine: [10, 8, 14, 6], 'late 60x50': [20, 15, 10, 5] },
    { ui, layer, errors } = await open(t, { slices }),
    one = picture(ui, { in: layer, picture: 'nine', width: 120, height: 80 }),
    mesh = one.getChildAt(0),
    /** Where the pieces of a picture end, and the picture. */
    seen = () => {
      const { positions } = mesh.geometry,
        ends = axis => [...new Set(positions.filter((_, i) => i % 2 === axis))].sort((a, b) => a - b);
      return [ends(0), ends(1), mesh.textureLease.value.width];
    };
  assert.deepEqual(seen(), [[0, 10, 106, 120], [0, 8, 74, 80], 48]);
  one.set({ picture: 'late 60x50', tint: 0xff0000 });
  assert.deepEqual([seen(), mesh.sharedMaterial === look()], [[[0, 10, 106, 120], [0, 8, 74, 80], 48], true]);
  // Another size of the box, and a colour that is said by itself, are for what is seen.
  one.width = 150;
  one.tint = 0x00ff00;
  assert.deepEqual(seen(), [[0, 10, 136, 150], [0, 8, 74, 80], 48]);
  assert.equal(mesh.sharedMaterial, look({ tint: 0x00ff00 }));
  await settle();
  assert.deepEqual(seen(), [[0, 20, 140, 150], [0, 15, 75, 80], 60]);
  // Borders belong to a picture, so they are never for the one before it. One that never comes changes nothing.
  one.picture = 'late 70x40';
  one.slice = [1, 1, 1, 1];
  assert.deepEqual(seen(), [[0, 20, 140, 150], [0, 15, 75, 80], 60]);
  await settle();
  assert.deepEqual(seen(), [[0, 1, 149, 150], [0, 1, 79, 80], 70]);
  one.slice = undefined;
  one.set({ picture: 'gone', fill: 'across', fillRange: 0.5 });
  await settle();
  assert.deepEqual([seen(), errors.splice(0).length], [[[0, 150], [0, 80], 70], 1]);
  one.set({ picture: 'nine', fill: undefined });
  assert.deepEqual(seen(), [[0, 10, 136, 150], [0, 8, 74, 80], 48]);
  // A box may be gone by the time that its picture comes.
  picture(ui, { in: layer, picture: 'late 20x21' }).dispose();
  await settle();
});

test('a picture that does not come is asked for and told of once, until it is named again', async t => {
  const { ui, layer, errors } = await open(t),
    { browser } = ui.game,
    { loadTexture } = browser,
    asked = [];
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  browser.loadTexture = name => {
    asked.push(name);
    return loadTexture(name);
  };
  const bar = picture(ui, { in: layer, picture: 'gone', width: 96, height: 64, fill: 'across' }),
    /** How often it was asked for since, and told of. */
    count = async () => {
      await settle();
      return [asked.splice(0).filter(name => name.startsWith('gone')).length, errors.splice(0).length];
    },
    [tries, told] = await count();
  assert.deepEqual([tries > 0, told], [true, 1]);
  for (let i = 1; i <= 9; i++) {
    bar.set({ fillRange: i / 9, tint: i });
    assert.deepEqual(await count(), [0, 0]);
  }
  // The network may be there again. A game that writes the name in each frame asks once a second.
  for (const [later, wanted] of [
    [0, [tries, 0]],
    [900, [0, 0]],
    [100, [tries, 0]]
  ]) {
    now += later;
    bar.picture = 'gone';
    assert.deepEqual(await count(), wanted, `${later} later`);
  }
  now += 1000;
  browser.loadTexture = () => loadTexture('nine');
  bar.picture = 'gone';
  await settle();
  assert.equal(bar.getChildAt(0).textureLease.value.width, 48);

  // Of several among words, those that come are seen, and the others are told of once.
  browser.loadTexture = name => {
    asked.push(name);
    return loadTexture(name);
  };
  const words = coins => `<img src='late 20x20'/>${coins}<img src='gone too'/>${coins}<img src='gone too'/>`,
    all = rich(ui, { in: layer, size: 20, lineHeight: 20, ...SQUARE, text: words(1) }),
    [first, once] = await count();
  assert.deepEqual([first, once], [tries, 1]);
  assert.deepEqual([all.getChildAt(0).getChildAt(0).textureLease.value.width, all.area.width], [20, 60]);
  all.color = 0xff0000;
  assert.deepEqual(await count(), [0, 0]);
  now += 1000;
  all.text = words(2);
  assert.deepEqual(await count(), [tries, 0]);
});

test('a picture that is told to has hard edges between its dots, whatever draws it, and no other has', async t => {
  const { ui, layer } = await open(t, { hasShaders: true }),
    tint = 0xff8000,
    materials = [look({ tint }), look({ tint }, 'nearest')];
  keepHard(['hard 20x14', 'hard 30x30']);
  await ui.pictures.load(['hard 20x14', 'soft 20x14']);
  const one = picture(ui, { in: layer, picture: 'hard 20x14', tint }),
    mesh = one.getChildAt(0);
  assert.equal(new Set(materials).size, 2);
  assert.equal(materials.indexOf(mesh.sharedMaterial), 1);
  one.exact = true;
  assert.equal(mesh.told.hard, 1);
  one.picture = 'soft 20x14';
  assert.equal(mesh.told.hard, 0);
  one.exact = false;
  assert.equal(materials.indexOf(mesh.sharedMaterial), 0);
  // It is for the picture that is seen, not for the one that is on its way.
  one.picture = 'hard 30x30';
  assert.equal(materials.indexOf(mesh.sharedMaterial), 0);
  await settle();
  assert.equal(materials.indexOf(mesh.sharedMaterial), 1);
  // Among words it is known by its name as well, and words are as they were.
  const words = rich(ui, { in: layer, text: "<img src='hard 20x14'/>" }),
    title = label(ui, { in: layer, text: '描边', underline: true });
  await settle();
  assert.equal(words.getChildAt(0).getChildAt(0).sharedMaterial, look({}, 'nearest'));
  assert.equal(title.getChildAt(0).told.hard, 0);
});

test('ui.label draws the words that have nothing which it has not, below all else in the box', async t => {
  const { ui, layer, papers, pass } = await open(t);
  const one = label(ui, { in: layer, text: '描边', stroke: 2, strokeColor: 0x202020, align: 'left' }),
    { size, stroke, strokeColor, align } = one.getChildAt(0).look;
  assert.deepEqual([size, stroke, strokeColor, align, papers.size], [40, 2, 0x202020, 'left', 0]);
  // A shadow, a line under the words, an outline that is seen through, words that are cut off, little pictures among them and
  // letters higher than `ui.label` has them are drawn on a paper.
  for (const [more, less] of [
    [{ shadow: { color: 0, x: 2, y: 2, blur: 0 } }, { shadow: undefined }],
    [{ underline: true }, { underline: false }],
    [{ strokeAlpha: 0.5 }, { strokeAlpha: 1 }],
    [{ lit: true }, { lit: false }],
    [{ overflow: 'clamp', width: 200, height: 60 }, { overflow: 'none' }],
    [
      { text: '😀 表情 👍🏽 ok', size: 30 },
      { text: '描边', size: 40 }
    ],
    [
      { ...SQUARE, size: 600 },
      { fontFamily: 'Arial', size: 40 }
    ]
  ]) {
    one.set(more);
    await settle();
    assert.equal(typeof shown(one)[0], 'number', JSON.stringify(more));
    one.set(less);
    assert.deepEqual(shown(one), ['描边'], JSON.stringify(less));
  }
  // Without words, or without room for them, there is nothing to see.
  one.set({ text: '', stroke: 0 });
  assert.deepEqual(shown(one), []);
  one.set({ overflow: 'shrink', wrap: false, width: 0, height: 0 });
  assert.deepEqual(shown(one), []);
  one.set({ text: '描边', width: 1, height: 1 });
  await settle();
  assert.deepEqual(shown(one), []);

  // In a skin a box has no room before all of it is laid out. Until then it is not known where lines break.
  const { story, note, over } = ui.view(
    (ui, root) => {
      const story = label(ui, { in: root, left: 0, right: 0, text: '描边', overflow: 'grow' }),
        over = ui.box({ in: story, width: 10, height: 10 });
      return { story, over, note: rich(ui, { in: root, width: '50%', text: '描边' }) };
    },
    { in: layer, width: 300, height: 200 }
  );
  pass();
  assert.deepEqual([story.getChildAt(0).look.text, story.getChildAt(1)], ['描边', over]);
  assert.deepEqual([note.numChildren, note.area.width], [1, 150]);
});

// Break caught: words that a game began in an older Cocos lays on with other factors were only drawn as they are. In the
// original the whole box of them is lit, and the rim of their letters is brighter.
test('lit words are laid on twice, below all else in the box: as they are, and with the light that they let through', async t => {
  const { ui, layer, papers } = await open(t, { hasShaders: true }),
    one = label(ui, { in: layer, text: '描边', lit: true }),
    over = ui.box({ in: one, width: 10, height: 10 }),
    children = () => Array.from({ length: one.numChildren }, (_, i) => one.getChildAt(i));
  await settle();
  const [words, light, last] = children();
  assert.deepEqual([one.numChildren, last === over, papers.size], [3, true, 2]);
  assert.notEqual(words.textureLease, light.textureLease);
  assert.deepEqual(
    [words, light].map(({ sharedMaterial }) => sharedMaterial),
    [look({}, 'nearest'), look({ blend: 'add' }, 'nearest')]
  );
  // Other words of the same size are written on the same papers.
  const leases = [words, light].map(({ textureLease }) => textureLease);
  one.text = '阴影';
  await settle();
  assert.deepEqual(
    [words, light].map(({ textureLease }) => textureLease).map((lease, i) => lease === leases[i]),
    [true, true]
  );
  one.set({ lit: false, underline: true });
  await settle();
  assert.deepEqual([words.visible, light.visible], [true, false]);
  one.dispose();
  // The light goes over the words, whatever the label has shown before.
  const other = label(ui, { in: layer, text: '描边', underline: true });
  await settle();
  const [first] = [other.getChildAt(0)];
  other.underline = false;
  assert.deepEqual(shown(other), ['描边']);
  other.lit = true;
  await settle();
  const at = Array.from({ length: other.numChildren }, (_, i) => other.getChildAt(i)).filter(({ visible }) => visible);
  assert.deepEqual([at.length, at[0] === first, at[1].sharedMaterial === light.sharedMaterial], [2, true, true]);
  other.dispose();
  await settle();
  assert.equal(papers.size, 0);
  // A dot gives as much of its colour as it lets through of what is below it. The trace of red that a paper has is red as well.
  assert.deepEqual(
    [...lightOf(Uint8ClampedArray.of(200, 100, 0, 255, 200, 100, 0, 51, 255, 0, 0, 1, 0, 0, 0, 0))],
    [...[0, 0, 0, 255], ...[160, 80, 0, 255], ...[254, 0, 0, 255], ...[0, 0, 0, 255]]
  );
});

test('letters lower than ui.label has them are drawn on a paper', async t => {
  const { ui, layer } = await open(t, { density: 2 }),
    // One pixel high, which is half a unit.
    one = label(ui, { in: layer, ...measured.words['shrunk, and nothing fits'].look });
  await settle();
  assert.deepEqual(shown(one), [240]);
});

test('a shader sees where a picture ends, so that it is drawn over its edges', async t => {
  const { ui, layer } = await open(t, { hasShaders: true }),
    bar = picture(ui, {
      in: layer,
      picture: 'nine',
      width: 96,
      height: 64,
      fill: 'across',
      fillRange: 0.5,
      tint: 0xff8000
    }),
    mesh = bar.getChildAt(0);
  // Most pictures need none, and are drawn along with others that have the same material.
  assert.deepEqual(mesh.geometry.positions, [0, 0, 48, 0, 48, 64, 0, 64]);
  assert.deepEqual([mesh.material, mesh.told, mesh.sharedMaterial === look({ tint: 0xff8000 })], [null, {}, true]);
  bar.exact = true;
  // One piece with two units more on each side, and where in the picture it begins and ends.
  assert.deepEqual(mesh.geometry.positions, [-2, -2, 50, -2, 50, 66, -2, 66]);
  near([...mesh.told.share], [-1 / 48, -1 / 32, 52 / 96, 68 / 64], 'the share of the picture');
  near([...mesh.told.edges], [0, 0, 48, 64], 'the edges');
  near([...mesh.told.colour], [1, 128 / 255, 0], 'the colour');
  assert.deepEqual([mesh.told.gray, mesh.told.exact], [0, 1]);
  bar.set({ fillStart: 1, fillRange: -0.25, gray: true, exact: false });
  near([...mesh.told.edges], [72, 0, 96, 64], 'the edges from the right');
  assert.deepEqual([mesh.told.gray, mesh.told.exact], [1, 0]);
  bar.set({ fill: 'around', fillStart: 0.25, fillRange: -0.5, fillCenter: [0.5, 0.25], gray: false });
  near([...mesh.told.pie], [48, 48, -Math.PI / 2, Math.PI], 'the pie');
  // Borders have pieces of their own, and the rim has the dots at the ends of the picture.
  const sliced = picture(ui, {
      ...{ in: layer, picture: 'nine', width: 96, height: 64, slice: [10, 8, 14, 6], gray: true }
    }).getChildAt(0),
    { material } = sliced;
  assert.equal(sliced.geometry.positions.length, 25 * 8);
  near([...sliced.told.edges], [0, 0, 96, 64], 'the edges of one with borders');
  // A picture that is turned has smooth edges, and stands in pixels again where it stands upright.
  bar.fill = 'stretch';
  assert.equal(mesh.material, null);
  for (const [turn, wanted] of [
    [30, material],
    [90, null],
    [-45, material],
    [-45, material],
    [0, null]
  ]) {
    if (turn === 90) bar.set({ rotation: turn });
    else bar.rotation = turn;
    assert.deepEqual([bar.rotation, mesh.material === wanted], [turn, true], `turned by ${turn}`);
  }
});

test('a pen draws each shape by itself, in pixels, and draws in the same ones again', async t => {
  const { ui, layer, canvas, pass } = await open(t, { hasShaders: true }),
    box = ui.box({ in: layer, width: 100, height: 100 }),
    over = ui.box({ in: box, width: 10, height: 10 }),
    pen = new Pen(ui, box).rect(0, 0, 60, 40).fill(0x3c5ac8, 0.5).stroke(4, 0x141414),
    sheet = box.getChildAt(0),
    [area, line] = [sheet.getChildAt(0), sheet.getChildAt(1)],
    pointsOf = ({ drawn }) =>
      drawn.filter(([verb]) => verb === 'moveTo' || verb === 'lineTo').map(([, ...point]) => point);
  // What is in the box lies over it.
  assert.deepEqual([box.getChildAt(1), sheet.numChildren, area.alpha, line.alpha], [over, 2, 0.5, 1]);
  // The band of an area begins half a pixel inside of it, and that of a line up to a pixel and a half.
  near(
    pointsOf(area),
    [
      [0.5, 0.5],
      [59.5, 0.5],
      [59.5, 39.5],
      [0.5, 39.5]
    ],
    'the area'
  ); // prettier-ignore
  near(
    pointsOf(line),
    [
      [0, 0],
      [60, 0],
      [60, 40],
      [0, 40],
      [0, 0]
    ],
    'the line'
  ); // prettier-ignore
  near([area.told.line, line.told.line, line.drawn.find(([verb]) => verb === 'lineStyle')[1]], [0, 1, 1], 'the shader');
  assert.deepEqual([area.told.joined, line.told.joined], [1, 0]);
  // What is drawn next begins a path of its own.
  pen.moveTo(0, 0).lineTo(20, 0).stroke(1, 0);
  near(
    pointsOf(sheet.getChildAt(2)),
    [
      [0, 0],
      [20, 0]
    ],
    'the next line'
  ); // prettier-ignore
  pen.clear().circle(50, 50, 10).fill(0xc82828);
  assert.deepEqual([sheet.numChildren, sheet.getChildAt(0) === area, area.alpha, line.drawn.length], [3, true, 1, 0]);
  assert.ok(pointsOf(area).every(([x, y]) => Math.abs(Math.hypot(x - 50, y - 50) - 9.5) < 0.1));
  // What is round is mixed with what is under it, and so is what is thinner than a pixel.
  pen.rect(0, 0, 60, 0.6).fill(0);
  assert.deepEqual([area.told.joined, line.told.joined], [0, 0]);
  // Where a unit takes two pixels, they are finer.
  Object.assign(canvas, { width: 2560, height: 1440 });
  pass();
  assert.deepEqual([area.scaleX, area.told.joined, line.told.joined], [0.5, 0, 1]);
  assert.ok(pointsOf(area).every(([x, y]) => Math.abs(Math.hypot(x - 100, y - 100) - 19.5) < 0.1));
});

test('words are drawn anew where a unit takes other pixels', async t => {
  const { ui, layer, canvas, pass } = await open(t);
  const { look, told } = measured.words['a shadow'];
  label(ui, { in: layer, ...look });
  near([paper.width], [told[0].paper[0]], 'one pixel');
  Object.assign(canvas, { width: 2560, height: 1440 });
  pass();
  near([paper.width], [told[1].paper[0]], 'two pixels');
});

test('side by side in a browser the two looked alike', () => {
  // How far a colour was off at most, of 255, and how many pixels were so by more than 16, with one and two pixels to a unit:
  // of words that are drawn on a paper, of pictures that are `exact` or have hard dots, of others that lie side by side, and
  // of drawings. The rims of the letters that `ui.label` draws are always somewhat different, and were not compared.
  const most = { words: [16, 0], pictures: [50, 2], pairs: [1, 0], drawings: [64, 18] },
    box = ([x, y, width, height]) => [
      [x, height],
      [x + width, height],
      [y, width],
      [y + height, width]
    ],
    ends = (side, from, long) =>
      [...new Set(side.flatMap(([start, end]) => [start, end]))].map(at => [at + from, long]),
    longOf = side => side.at(-1)[1] - side[0][0],
    /** The upright edges in a cell: how far each is from its middle, across or down, and how long it is. */
    edges = {
      // A line under words goes from end to end, and lit ones have a box that is seen.
      words: ({ underline, lit, size }, { size: [width, height] }) =>
        lit
          ? box([-width / 2, -height / 2, width, height])
          : underline
            ? [
                [-width / 2, size / 8],
                [width / 2, size / 8]
              ]
            : [],
      pictures: ({ width, height, dx = 0, dy = 0 }, { across, down }) =>
        across?.length
          ? [...ends(across, dx - width / 2, longOf(down)), ...ends(down, dy - height / 2, longOf(across))]
          : [],
      // Between two of one colour that lie side by side there is nothing to see, wherever they meet.
      pairs: () => [],
      drawings: look => {
        const all = look.filter(([verb]) => verb === 'rect').map(([, ...one]) => box(one)),
          far = (side, pick) => pick(...all.map(one => one[side][0])),
          [left, right, top, bottom] = [far(0, Math.min), far(1, Math.max), far(2, Math.min), far(3, Math.max)];
        return all.length ? box([left, top, right - left, bottom - top]) : [];
      }
    };
  for (const [kind, [largest, count]] of Object.entries(most))
    for (const [name, { look, told, gap = [] }] of Object.entries(measured[kind]))
      for (const [i, [off, seen]] of gap.entries()) {
        // A pixel that such an edge goes through belongs to one side of it here, and in Cocos to both.
        const between = edges[kind](look, told[i] ?? told[0]).filter(
            ([at]) => !isNear(at * (i + 1), Math.round(at * (i + 1)))
          ),
          // Where a paper is stretched, so are some pixels at the rim of lit letters, which are mixed of two pictures.
          more = between.reduce((sum, [, long]) => sum + long * (i + 1) + 2, look.lit ? 32 : 0);
        assert.ok(
          off <= (more > 0 ? 128 : largest) && seen <= count + more,
          `${kind}, ${name}: ${off}, ${seen}, and ${more} may be`
        );
      }
});

test('the kit suits a strict compiler', () => {
  for (const [name, text] of Object.entries(kit)) put(`typed/src/kit/${name}`, text);
  put(
    'typed/src/panel.ts',
    `import type { PlayGame, SkinUi } from '@egret/2d';
import { label, rich, type Label } from './kit/label.ts';
import { keepHard, Pen, picture, preparePictures } from './kit/picture.ts';

export async function open(game: PlayGame, ui: SkinUi): Promise<Label> {
  await preparePictures(game);
  keepHard(['bar']);
  const frame = picture(ui, { in: ui.screen(), centerX: 0, centerY: -30, picture: 'panel', slice: [20, 20, 20, 20] }),
    bar = picture(ui, { in: frame, x: 20, y: 8, picture: 'bar', fill: 'across', fillRange: 0.4 }),
    title = label(ui, { in: frame, top: 12, centerX: 0, text: 'Level 3', size: 32, shadow: { color: 0, x: 2, y: 2, blur: 2 } });
  bar.fillRange = 0.6;
  bar.set({ tint: 0xff0000, x: 30, blend: 'add' });
  title.text = 4;
  title.shadow = undefined;
  title.set({ overflow: 'shrink', width: 200, height: 40 });
  rich(ui, { in: frame, text: '<b>bold</b>', width: 300, onLink: link => (title.text = link) }).align = 'center';
  new Pen(ui, frame).roundRect(0, 0, 200, 80, 12).fill(0xfff4dc).stroke(2, 0x5a4632, 0.5);
  // @ts-expect-error Words stand in no such way.
  title.align = 'middle';
  // @ts-expect-error A picture has no words.
  picture(ui, { in: frame, text: 'panel' });
  return title;
}
`
  );
  put(
    'typed/egret2d.d.ts',
    ['', '/shader2d', '/play', '/web/skin'].map(name => `export * from '@egret/engine${name}';\n`).join('')
  );
  const compilerOptions = {
    ...{ target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler' },
    ...{ allowImportingTsExtensions: true, noEmit: true, strict: true, exactOptionalPropertyTypes: true },
    ...{ noUncheckedIndexedAccess: true, noUnusedLocals: true, noUnusedParameters: true, noImplicitOverride: true },
    ...{ erasableSyntaxOnly: true, verbatimModuleSyntax: true, skipLibCheck: true, types: [] },
    paths: {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      '@egret/2d': ['./egret2d.d.ts']
    }
  };
  put('typed/tsconfig.json', JSON.stringify({ compilerOptions, include: ['src/**/*'] }));
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(project, 'typed'), '--pretty', 'false'],
    { encoding: 'utf8' }
  );
  assert.equal(stdout + stderr, '');
});
