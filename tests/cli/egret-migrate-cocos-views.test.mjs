// SPDX-License-Identifier: Apache-2.0
// The skins that `egret-migrate rewrite` writes for the scenes and prefabs of Cocos Creator 3.8. Each test makes small files
// of its own, written the way the editor writes them. The skins are run on a genuine engine with the kit that they use, and
// what they show has to stand where the nodes say; the last test has a compiler read all of them.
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
import { readTree } from '../../tools/egret-migrate/origins/cocos3/nodes.mjs';
import { clipText } from '../../tools/egret-migrate/origins/cocos3/clips.mjs';
import { createCocosViews } from '../../tools/egret-migrate/origins/cocos3/views.mjs';
import { SINGLE_FILE_ENTRIES, STUDIO_ENTRIES, workspaceModules } from '../../tools/pack-single-file.mjs';
import {
  change,
  colour,
  hang,
  nested,
  node,
  part,
  prefabText as prefab,
  quat,
  ref,
  sceneText as scene,
  size,
  small,
  target,
  vec2,
  vec3
} from '../fixtures/migrate-cocos/editor.mjs';
import { flush, host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  rewrite = path.join(root, 'tools/egret-migrate/rewrite');

/* Files as the editor writes them. */

const WHITE = colour(255, 255, 255),
  /** Every picture is as large as this says: without the clear edges that the editor cut off, and with them. */
  PICTURES = {
    ...{ star: { size: [40, 30] }, panel: { size: [60, 60], slice: [10, 12, 14, 16] }, bar: { size: [100, 20] } },
    leaf: { size: [20, 10], whole: [40, 40], offset: [2, 6] }
  },
  art = name => name && ref(name, 'cc.SpriteFrame'),
  at = (across, up, more) => ({ _lpos: vec3(across, up), ...more }),
  turned = degrees => ({ _lrot: quat(degrees), _euler: vec3(0, 0, degrees) }),
  rect = (width, height, across = 0.5, up = 0.5) =>
    part('cc.UITransform', { _contentSize: size(width, height), _anchorPoint: vec2(across, up) }),
  faint = opacity => part('cc.UIOpacity', { _opacity: opacity }),
  sprite = (picture, more) =>
    part('cc.Sprite', {
      ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: WHITE, _spriteFrame: art(picture), _type: 0, _fillType: 0 },
      ...{ _sizeMode: 1, _fillCenter: vec2(0, 0), _fillStart: 0, _fillRange: 0, _isTrimmedMode: true },
      ...{ _useGrayscale: false, _atlas: null, ...more }
    }),
  /** A picture as large as it is. */
  shown = (picture, more) => [rect(...PICTURES[picture].size), sprite(picture, more)],
  label = (text, more) =>
    part('cc.Label', {
      ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: WHITE, _string: text, _horizontalAlign: 1 },
      ...{ _verticalAlign: 1, _actualFontSize: 40, _fontSize: 40, _fontFamily: 'Arial', _lineHeight: 40, _overflow: 0 },
      ...{
        _enableWrapText: true,
        _font: null,
        _isSystemFontUsed: true,
        _spacingX: 0,
        _isItalic: false,
        _isBold: false
      },
      ...{ _isUnderline: false, _underlineHeight: 2, _cacheMode: 0, _enableOutline: false, _enableShadow: false },
      ...more
    }),
  /** Marks of a `Widget`: the edges and the middles that hold a node. */
  [TOP, MID, BOTTOM, LEFT, CENTER, RIGHT] = [1, 2, 4, 8, 16, 32],
  widget = (alignFlags, more) =>
    part('cc.Widget', {
      ...{ _alignFlags: alignFlags, _target: null, _left: 0, _right: 0, _top: 0, _bottom: 0, _horizontalCenter: 0 },
      ...{ _verticalCenter: 0, _isAbsLeft: true, _isAbsRight: true, _isAbsTop: true, _isAbsBottom: true },
      ...{ _isAbsHorizontalCenter: true, _isAbsVerticalCenter: true, _alignMode: 2, ...more }
    }),
  stretched = () => widget(TOP | BOTTOM | LEFT | RIGHT),
  layout = (type, more) =>
    part('cc.Layout', {
      ...{ _resizeMode: 0, _layoutType: type, _cellSize: size(40, 40), _startAxis: 0, _paddingLeft: 0, _spacingX: 0 },
      ...{ _paddingRight: 0, _paddingTop: 0, _paddingBottom: 0, _spacingY: 0, _verticalDirection: 1, _constraint: 0 },
      ...{ _horizontalDirection: 0, _constraintNum: 2, _affectedByScale: false, _isAlign: false, ...more }
    }),
  /** What a tap calls: `tap(node, 'Buy.onClose')`. */
  tap = (target, call, customEventData = '') => {
    const [name, handler] = call.split('.');
    return small('ClickEvent', { target, component: '', _componentId: `script:${name}`, handler, customEventData });
  },
  button = (transition = 0, more = {}) =>
    part('cc.Button', {
      ...{ clickEvents: [], _interactable: true, _transition: transition, _normalColor: WHITE, _pressedColor: WHITE },
      ...{ _hoverColor: colour(211, 211, 211), _disabledColor: colour(124, 124, 124), _normalSprite: null },
      ...{ _hoverSprite: null, _pressedSprite: null, _disabledSprite: null, _duration: 0.1, _zoomScale: 1.2 },
      ...{ _target: null, ...more }
    }),
  script = (name, fields) => part(`script:${name}`, fields);

/* A project in small. */

const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-views-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
    return path.join(project, name);
  },
  load = name => import(pathToFileURL(path.join(project, name)).href);
put('package.json', '{ "type": "module" }');
put('node_modules/@egret/2d/package.json', '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }');
put(
  'node_modules/@egret/2d/index.mjs',
  ['@egret/engine', '@egret/engine/shader2d']
    .map(one => `export * from ${JSON.stringify(import.meta.resolve(one))};\n`)
    .join('')
);
put(
  'src/kit/page.mjs',
  `// The canvas of a page, as far as the kit goes: every character is half as wide as it is high.
const nothing = () => {},
  canvas = { width: 1, height: 1, getContext: () => pen },
  pen = {
    ...{ canvas, font: '', fillRect: nothing, fillText: nothing, strokeText: nothing },
    measureText: words => ({ width: (words.length * Number.parseFloat(/([\\d.]+)px/.exec(pen.font)[1])) / 2 }),
    getImageData: (x, y, width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
  };
export const document = { createElement: () => canvas };
export const window = new EventTarget();
`
);
const kit = path.join(rewrite, 'kit-cocos'),
  /** What a file of the kit takes from the page. */
  PAGE = { 'label.ts': 'document', 'mask.ts': 'window' };
for (const name of fs.readdirSync(kit)) {
  const text = fs.readFileSync(path.join(kit, name), 'utf8');
  put(`src/kit/${name}`, PAGE[name] ? `import { ${PAGE[name]} } from './page.mjs';\n${text}` : text);
}
put('src/stage.ts', "export const STAGE = { width: 720, height: 1280, fit: 'fixedWidth' };\n");
for (const name of fs.readdirSync(path.join(rewrite, 'template-cocos/src/app')))
  put(`src/app/${name}`, fs.readFileSync(path.join(rewrite, 'template-cocos/src/app', name), 'utf8'));

/** All that was written, but for what tells where its parts are. A compiler reads it at last. */
const written = new Map(),
  taken = new Set(),
  freePlace = file => {
    let place = file;
    for (let i = 2; taken.has(place); i++) place = `${file}${i}`;
    taken.add(place);
    return place;
  };
/**
 * Writes the skins for some files. In place of the ids of the editor stand names: `star` is a picture, `Card` the prefab in
 * `assets/Card.prefab`, `open` a clip, `digits` a font and `script:Card` a script. Skins are asked for by the names of their
 * files.
 */
function write(files, { clips = {}, fonts = {}, trace } = {}) {
  const owner = `game${taken.size}`,
    named = new Map(
      Object.keys(files).map(file => {
        const [, name, kind] = /([^/]+)\.(\w+)$/.exec(file);
        return [name, { id: name, name, file, kind }];
      })
    ),
    fileOf = clip => `assets/${clip}.anim`,
    assets = {
      at(id) {
        const kind = id in PICTURES ? 'frame' : id in clips ? 'clip' : 'other';
        return (
          named.get(id) ??
          (id === '' ? undefined : { id, name: id, kind, ...(kind === 'clip' && { file: fileOf(id) }) })
        );
      },
      script: type => {
        const name = /^script:(\w+)$/.exec(type)?.[1];
        return name && { file: `assets/${name}.ts`, class: name, id: name };
      }
    };
  for (const [file, text] of Object.entries(files)) put(`${owner}/${file}`, text);
  // Of a clip itself, only what it moves is read here.
  for (const [name, tracks] of Object.entries(clips))
    put(
      `${owner}/${fileOf(name)}`,
      JSON.stringify(Object.keys(tracks).map(way => ({ __type__: 'cc.animation.HierarchyPath', path: way })))
    );
  const trees = Object.keys(files).map(file => ({
      ...readTree(file, { root: path.join(project, owner) }, assets),
      name: /([^/]+)\.\w+$/.exec(file)[1]
    })),
    views = createCocosViews({
      ...{ trees, assets, fonts, faces: { round: 'round-font' }, sounds: new Map([['pop', 'pop-sound']]) },
      ...{ say: en => en, freePlace, trace },
      pictures: new Map(
        Object.entries(PICTURES).map(
          ([
            id,
            {
              size: [width, height],
              whole,
              offset = [0, 0],
              slice
            }
          ]) => [
            id,
            {
              ...{ id, width, height, offset, slice },
              ...(whole && { whole: { id: `${id}-whole`, width: whole[0], height: whole[1] } })
            }
          ]
        )
      ),
      clips: new Map(
        Object.entries(clips).map(([name, tracks]) => {
          const clip = { rate: 60, frames: 60, tracks },
            file = freePlace(`src/data/clips/${name}`);
          written.set(`${file}.ts`, clipText(name, clip, { from: fileOf(name) }));
          put(`${file}.ts`, written.get(`${file}.ts`));
          return [name, { ...clip, file }];
        })
      )
    });
  for (const { path: file, text } of views.files) {
    put(file, text);
    if (!trace) written.set(file, text);
  }
  const skin = name => views.files.find(one => one.skin.includes(`/${name}.`));
  return {
    ...views,
    skin,
    tree: name => trees.find(one => one.name === name),
    /** The code of a skin, without what stands above it. */
    code: name => skin(name).text.replace(/^[^]*?\n(?=export function)/, ''),
    told: views.problems.map(one => one.text)
  };
}

/** An interface on a stage. */
async function open(t) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new egret.Sprite())),
    pictures = egret.createAssetType('test-pictures', egret.isTexture),
    window = { x: 0, y: 0, width: 720, height: 1280 };
  t.after(() => engine.dispose());
  engine.assets.register(pictures, {
    async load({ id }) {
      const { size, whole } = PICTURES[id.replace(/^files\/|-whole$/g, '')],
        [width, height] = id.endsWith('-whole') ? whole : size;
      return egret.createTexture(
        egret.createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4) })
      );
    },
    dispose: texture => texture.dispose()
  });
  const game = {
      ...{ engine, scope, ui: layer, fontFamily: 'Arial', canvas: window, screen: window, safe: window },
      browser: {
        ...{ pointer: createPointerInput({ engine, scope, width: 720, height: 1280 }), stage: engine.stage },
        ...{ frame: window, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
        loadTexture: name => engine.assets.acquire(egret.createAssetRef(pictures, `files/${name}`)),
        // The words themselves are not drawn.
        createWritableTexture: () => new Promise(() => {}),
        async createAtlasLabel() {
          const display = new egret.Sprite();
          return { display, ready: Promise.resolve(), set() {}, dispose: () => display.dispose() };
        }
      }
    },
    ui = createSkinUi(game, {
      ...{ locale: 'zh-CN', slices: { panel: PICTURES.panel.slice } },
      textInput: Object.fromEntries(['open', 'move', 'setValue', 'commit', 'cancel'].map(name => [name, () => {}])),
      onError: error => assert.fail(error.message),
      measureText: (words, font) => ({ width: (words.length * Number.parseFloat(/([\d.]+)px/.exec(font)[1])) / 2 })
    });
  // As in the new game: what goes by a middle stands there to the part of a unit.
  (await load('src/app/window.ts')).keepFractions(ui);
  await ui.pictures.load([...Object.keys(PICTURES), 'leaf-whole']);
  return { engine, layer, ui };
}
/** Shows a skin on a stage, or in a box of a size. There are `parts` by the paths of nodes if it was written with `trace`. */
async function show(t, { path: file, name }, room) {
  const { ui, layer, engine } = await open(t),
    parts = {},
    skin = (await load(file))[name];
  ui.trace = (part, key) => (parts[key] = part);
  const view = ui.view(skin, { in: layer, x: 0, y: 0, ...room });
  await flush();
  return { view, parts, engine };
}

/** Where the corners of a node are in its prefab, as its numbers say, with `y` downwards. */
function cornersOf({ root }, way) {
  const chain = [root];
  for (const part of way.split('/').slice(1))
    chain.push(chain.at(-1).children.find(one => one.path === `${chain.at(-1).path}/${part}`));
  const [width, height] = chain.at(-1).size,
    [across, up] = chain.at(-1).anchor;
  return [
    ...[
      [0, 1],
      [1, 1],
      [0, 0],
      [1, 0]
    ]
  ].map(([right, high]) => {
    let [x, y] = [(right - across) * width, (high - up) * height];
    for (const { pos, scale, euler } of chain.slice(1).reverse()) {
      const turn = (euler[2] * Math.PI) / 180,
        [a, b] = [x * scale[0], y * scale[1]];
      [x, y] = [pos[0] + a * Math.cos(turn) - b * Math.sin(turn), pos[1] + a * Math.sin(turn) + b * Math.cos(turn)];
    }
    return [root.anchor[0] * root.size[0] + x, (1 - root.anchor[1]) * root.size[1] - y];
  });
}
/** Where the corners of a part are in a view. */
const cornersIn = (view, part) => {
  const { width, height } = part.area;
  return [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height]
  ].map(([x, y]) => {
    const { x: across, y: down } = part.localToGlobal(x, y),
      own = view.root.globalToLocal(across, down);
    return [own.x, own.y];
  });
};
/** What `tell` says before a finger comes down on the middle of a part, while it is held there, and after that. */
async function underFinger(part, tell) {
  const { frame } = await load('src/app/frame.ts'),
    { pointer } = part.shared.game.browser,
    { x: globalX, y: globalY } = part.localToGlobal(part.area.width / 2, part.area.height / 2),
    sample = () => ({ globalX, globalY, buttons: 1, timestamp: performance.now() }),
    pass = () => {
      for (let i = 0; i < 12; i++) frame.step(1 / 60);
      return tell();
    },
    before = pass(),
    contact = pointer.begin({ pointerId: 1, pointerType: 'touch', ...sample() }),
    held = pass();
  pointer.end(contact, sample());
  return [before, held, pass()];
}
/** These stand in the code as they are. */
function has(code, ...pieces) {
  for (const piece of pieces) assert.ok(code.includes(piece), `${piece}\nis not in\n${code}`);
}
function assertNear(found, wanted, message) {
  const isNear = found.flat().every((one, i) => Math.abs(one - wanted.flat()[i]) < 0.01);
  assert.ok(isNear, `${message}: ${JSON.stringify(found)} is not ${JSON.stringify(wanted)}`);
}

/* The tests. */

test('a prefab becomes a function that reads as if somebody had written it', () => {
  const icon = node('icon', { ...at(10.5, 0), parts: shown('star') }),
    game = node('Buy'),
    close = node('close', {
      ...at(210, 260),
      parts: [rect(40, 30), sprite('star'), button(0, { clickEvents: [tap(game, 'Buy.onClose')] })]
    });
  Object.assign(game, {
    _components: [
      ...[rect(720, 1280), stretched()],
      script('Buy', { icon, coins: [art('star'), art('leaf')], prices: [100, 250], tone: colour(255, 128, 0) })
    ],
    _children: [
      node('mask', { parts: [rect(720, 1280), sprite('panel', { _color: colour(0, 0, 0, 150) }), stretched()] }),
      node('main', {
        parts: [rect(500, 600), sprite('panel', { _type: 1, _sizeMode: 0 }), part('cc.BlockInputEvents')],
        children: [node('title', { ...at(0, 250), parts: [rect(100, 50.4), label('Magic')] }), icon, close]
      })
    ]
  });
  const { skin, names, problems } = write({ 'assets/ui/Buy.prefab': prefab(game) }),
    { text, ...about } = skin('Buy');
  assert.deepEqual(problems, []);
  assert.deepEqual([...names], [['assets/ui/Buy.prefab', { name: 'buySkin', file: 'src/skins/ui/Buy' }]]);
  assert.deepEqual(about, {
    ...{ path: 'src/skins/ui/Buy.ts', name: 'buySkin', skin: 'assets/ui/Buy.prefab' },
    ...{ pictures: ['panel', 'star', 'leaf'], fonts: [] }
  });
  assert.equal(
    text,
    `// Made from assets/ui/Buy.prefab.
import type { SkinBox, SkinUi } from '@egret/2d';
import { face } from '../../kit/touch.ts';
import { label } from '../../kit/label.ts';
import { picture } from '../../kit/picture.ts';

/** What the editor has for Buy. */
export const BUY = { coins: ['star', 'leaf'], prices: [100, 250], tone: 0xff8000 } as const;

/**
 * Script: Buy, assets/Buy.ts.
 * It fills what it is put in.
 * Taps: close → Buy.onClose.
 */
export function buySkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 720, height: 1280 });
  picture(ui, {
    in: root, width: '100%', height: '100%', picture: 'panel', slice: [0, 0, 0, 0], tint: 0x000000, alpha: 150 / 255
  });
  const main = picture(ui, {
    in: root, centerX: 0, centerY: 0, width: 500, height: 600, picture: 'panel', solid: true
  });
  label(ui, { in: main, centerX: 0, centerY: -250, text: 'Magic' });
  const icon = picture(ui, { in: main, centerX: 10.5, centerY: 0, picture: 'star' });
  const close = ui.button({ in: main, centerX: 210, centerY: -260, width: 40, height: 30, skin: face('star') });
  return { icon, close };
}
`
  );
});

/** Every node with a part stands where its numbers say. */
async function standsRight(t, made, name) {
  const { view, parts } = await show(t, made.skin(name)),
    // What is hidden in a row has no place there.
    ways = Object.keys(parts).filter(way => !way.includes('|') && (parts[way].visible || !parts[way].spot.collapse));
  for (const way of ways) {
    const [found, wanted] = [cornersIn(view, parts[way]), cornersOf(made.tree(name), way)],
      middle = corners => [0, 1].map(i => corners.reduce((sum, corner) => sum + corner[i], 0) / 4);
    // A row that had no height is as high as what is in it.
    if (wanted[0][0] < wanted[1][0] && wanted[0][1] < wanted[2][1]) assertNear(found, wanted, way);
    assertNear(middle(found), middle(wanted), way);
  }
  return { view, parts, ways };
}

test('things stand where the nodes stood: by their points, turned, turned over and beside whole units', async t => {
  const wheel = node('wheel', {
      ...at(-120, 80, turned(30)),
      parts: shown('star'),
      children: [
        node('spoke', { ...at(11, -7, { _lscale: vec3(-1, 2, 1) }), parts: [rect(40, 30, 0.2, 1), sprite('star')] }),
        node('point', { ...at(5, 5, turned(-60)), children: [node('end', { ...at(0, 9), parts: shown('bar') })] })
      ]
    }),
    // A script has these, and may turn them or show another picture.
    door = node('door', { ...at(33.5, -20), parts: [rect(60, 60, 0, 0.5), sprite('panel')] }),
    knob = node('knob', { ...at(0.5, 41), parts: [rect(21, 10), button()] }),
    files = {
      'assets/Yard.prefab': prefab(
        node('Yard', {
          parts: [rect(301, 200, 0.5, 0), script('Yard', { door, knob })],
          children: [
            ...[wheel, door, knob],
            node('low', { ...at(-150.5, 0), parts: [rect(100, 20, 0, 0), sprite('bar')] }),
            node('box', { ...at(20, 30), parts: [rect(33, 11)], children: [node('in', { parts: shown('star') })] }),
            node('odd', { ...at(20, 130, { _lscale: vec3(1, -1, 1) }), parts: [rect(25, 15), sprite('leaf')] })
          ]
        })
      )
    };
  assert.equal((await standsRight(t, write(files, { trace: true }), 'Yard')).ways.length, 10);
  has(
    write(files).code('Yard'),
    `  root.place({ anchor: [150.5, 200] });
  const wheel = picture(ui, { in: root, centerX: -120, centerY: 20, rotation: -30, picture: 'star' });
  picture(ui, { in: wheel, anchor: [8, 0], x: 31, y: 22, scale: [-1, 2], picture: 'star' });
`,
    // The edge at its point stays where it is with another picture.
    "  const door = picture(ui, { in: root, x: 184, centerY: 120, picture: 'panel' });",
    '  const knob = ui.button({ in: root, centerX: 0.5, centerY: 59, width: 21, height: 10, skin: face() });',
    '  return { door, knob };'
  );
});

test('a row, a column and a grid place what they hold as in the original', async t => {
  const star = (name, x, y = 0, more = {}) => node(name, { ...at(x, y), parts: shown('star'), ...more }),
    hiddenStar = () => star('gone', 0, 0, { _active: false }),
    // With nothing in it, a row that is as wide as what it holds has less than no width.
    spare = node('spare', { ...at(0, -180), parts: [rect(-10, 60), layout(1, { _resizeMode: 1, _spacingX: 10 })] }),
    hidden = hiddenStar(),
    files = {
      'assets/Bag.prefab': prefab(
        node('Bag', {
          parts: [rect(400, 400), script('Bag', { spare, hidden })],
          children: [
            node('row', {
              ...at(0, 150),
              parts: [rect(150, 0), layout(1, { _resizeMode: 1, _spacingX: 10, _paddingLeft: 5, _paddingRight: 5 })],
              children: [star('a', -50), hidden, star('b', 0, 7), star('c', 50, -0.5)]
            }),
            node('column', {
              ...at(-150, 0),
              parts: [rect(60, 200), layout(2, { _spacingY: 4, _paddingTop: 20 })],
              children: [
                ...[star('d', 0, 65), star('e', 0, 31)],
                star('f', 3, -3, { parts: [...shown('star'), script('Star')] })
              ]
            }),
            node('grid', {
              ...at(60, 0),
              parts: [
                rect(130, 64, 0.5, 1),
                layout(3, { _resizeMode: 1, _spacingX: 5, _spacingY: 4, _constraint: 2, _constraintNum: 3 })
              ],
              children: [star('g', -45, -15), star('h', 0, -15), star('i', 45, -15), star('j', -45, -49), hiddenStar()]
            }),
            // Nothing in these comes or goes, so all of it can stay where it is.
            node('still', {
              ...at(0, -120),
              parts: [rect(90, 30), layout(1)],
              children: [star('k', -25), star('l', 25)]
            }),
            node('alone', { ...at(0, -150), parts: [rect(90, 30), layout(1)], children: [hiddenStar()] }),
            spare
          ]
        })
      )
    };
  await standsRight(t, write(files, { trace: true }), 'Bag');
  has(
    write(files).code('Bag'),
    `  const row = ui.box({
    in: root, centerX: 0, centerY: -150, height: 30, layout: 'row', align: 'center', gap: 10, padding: [0, 5, 0, 5]
  });
  picture(ui, { in: row, picture: 'star' });
  const hidden = picture(ui, { in: row, picture: 'star', visible: false, collapse: true });
  const b = picture(ui, { in: row, picture: 'star' });
  const c = picture(ui, { in: row, picture: 'star' });
  // A row or a column puts things in its middle, on whole units, and an edge may go by a share of its box. These stand beside that.
  b.anchorOffsetY = 7;
  c.anchorOffsetY = -0.5;
`,
    `  const f = picture(ui, { in: column, picture: 'star', collapse: true });
  f.anchorOffsetX = -3;
`,
    `  const grid = ui.box({ in: root, centerX: 60, y: 200, width: 130, layout: 'grid', gap: 5, rowGap: 4, columns: 3 });
  for (let i = 0; i < 4; i++) picture(ui, { in: grid, picture: 'star' });
`,
    '  const still = ui.box({ in: root, centerX: 0, centerY: 120, width: 90, height: 30 });',
    `  const spare = ui.box({ in: root, centerX: 0, centerY: 180, height: 60, layout: 'row', align: 'center', gap: 10 });
  return { spare, hidden, f };
`
  );
});

test('what no row or grid here can do stands where it stood, and is told', async t => {
  const star = (name, across, up = 0, more) => node(name, { ...at(across, up), parts: shown('star'), ...more }),
    // It comes at some time, so these would be rows if they could.
    hidden = () => star('hidden', 0, 0, { _active: false }),
    row = (name, up, look, ...children) =>
      node(name, { ...at(0, up), parts: [rect(150, 40), layout(1, look)], children: [...children, hidden()] }),
    files = {
      'assets/Rows.prefab': prefab(
        node('Rows', {
          parts: [rect(400, 400)],
          children: [
            row('back', 150, { _horizontalDirection: 1 }, star('a', 55), star('b', 15)),
            row(
              'shared',
              100,
              { _resizeMode: 2 },
              node('c', { ...at(-37.5, 0), parts: [rect(75, 30), sprite('star', { _sizeMode: 0 })] })
            ),
            row('small', 50, {}, star('d', -55, 0, { _lscale: vec3(0.5, 0.5, 1) }), star('e', -15)),
            // These are as wide as they look.
            row('large', 0, { _affectedByScale: true }, star('f', -35, 0, { _lscale: vec3(2, 2, 1) }), star('g', 25)),
            node('cells', {
              ...at(0, -100),
              parts: [rect(130, 64), layout(3)],
              children: [star('h', -45, 17), node('i', { ...at(5, 22), parts: shown('panel') }), hidden()]
            })
          ]
        })
      )
    },
    made = write(files);
  await standsRight(t, write(files, { trace: true }), 'Rows');
  assert.deepEqual(made.told, [
    'What a layout holds stands where it stood, as the layout begins at the right or at the bottom: `Rows/back`',
    'What a layout holds stands where it stood, as the layout sizes what it holds: `Rows/shared`',
    'What a layout holds stands where it stood, as the layout does not see how its parts are scaled: `Rows/small`',
    'What a layout holds stands where it stood, as the layout has cells of several sizes: `Rows/cells`'
  ]);
  has(
    made.code('Rows'),
    `  for (const [centerX, visible] of [[55, true], [15, true], [0, false]] as const)
    picture(ui, { in: back, centerX, centerY: 0, picture: 'star', visible });
`,
    "  const large = ui.box({ in: root, centerX: 0, centerY: 0, width: 150, height: 40, layout: 'row', align: 'center' });"
  );
});

test('what the edges of the screen hold goes with them, and the rest stays by the middle', async t => {
  const logo = node('logo', {
      ...at(-300, 600),
      parts: [...shown('star'), widget(TOP | LEFT, { _top: 25, _left: 40 })]
    }),
    title = node('title', {
      ...at(0, -584.8),
      // The editor has put it there with the height that it had then.
      parts: [rect(80, 40), label('left'), widget(BOTTOM | CENTER, { _bottom: 35.2, _alignMode: 0 })]
    }),
    // It grows to the right from a point beside the middle of the screen.
    score = node('score', { ...at(100, 200), parts: [rect(80, 50.4, 0, 0.5), label('1234')] }),
    made = write(
      {
        'assets/Home.prefab': prefab(
          node('Home', {
            parts: [rect(720, 1280), stretched(), script('Home', { score })],
            children: [
              ...[logo, title, score],
              node('sun', { ...at(200, 384), parts: [...shown('star'), widget(TOP, { _top: 0.2, _isAbsTop: false })] }),
              node('bar', {
                ...at(0, -100),
                parts: [
                  rect(700, 20),
                  sprite('bar', { _sizeMode: 0 }),
                  widget(LEFT | RIGHT, { _left: 10, _right: 10 })
                ],
                children: [node('end', { ...at(340, 0), parts: [...shown('star'), widget(RIGHT, { _right: -10 })] })]
              }),
              node('half', {
                ...at(180, 90),
                parts: [
                  ...shown('star'),
                  widget(MID | CENTER, { _verticalCenter: 90, _horizontalCenter: 0.25, _isAbsHorizontalCenter: false })
                ]
              }),
              // What it goes by stood elsewhere, and is not known here.
              node('far', { ...at(5, 6), parts: [...shown('star'), widget(LEFT, { _target: logo, _left: 7 })] }),
              node('odd', { ...at(0, 0.5), parts: [rect(33, 20)] }),
              // A widget goes by a node as if that was not turned.
              node('ribbon', {
                ...at(320, 615),
                ...turned(-45),
                parts: [...shown('star'), widget(TOP | RIGHT, { _top: 10, _right: 20 })]
              }),
              node('rail', {
                ...at(360, 0),
                parts: [rect(720, 1280, 1, 0.5), stretched()],
                children: [node('flag', { ...at(-50, 0), _lscale: vec3(-1, 1, 1), parts: shown('star') })]
              })
            ]
          })
        )
      },
      { trace: true }
    );
  const corners = async (room, text) => {
    const { view, parts } = await show(t, made.skin('Home'), room);
    view.score.text = text;
    await flush();
    return Object.fromEntries(
      Object.entries(parts).map(([way, part]) => [
        way.replace(/^.*\//, ''),
        cornersIn(view, part)[0].map(one => +one.toFixed(2))
      ])
    );
  };
  assert.deepEqual(await corners({ width: 720, height: 1280 }, '1234'), {
    ...{ logo: [40, 25], title: [320, 1199.6], sun: [540, 256], bar: [10, 730], end: [680, 725] },
    ...{ half: [520, 535], far: [345, 619], odd: [343.5, 629.5], score: [460, 414.8] },
    ...{ ribbon: [676.46, 0.25], rail: [0, 0], flag: [690, 625] }
  });
  assert.deepEqual(await corners({ width: 900, height: 1560 }, '1234567'), {
    ...{ logo: [40, 25], title: [410, 1479.6], sun: [630, 312], bar: [10, 870], end: [860, 865] },
    ...{ half: [655, 675], far: [435, 759], odd: [433.5, 769.5], score: [550, 554.8] },
    ...{ ribbon: [856.46, 0.25], rail: [0, 0], flag: [870, 765] }
  });
});

test('a button does under a finger what it did, and stands on its picture', async t => {
  const face = node('face', { parts: shown('panel') }),
    files = {
      'assets/Keys.prefab': prefab(
        node('Keys', {
          parts: [rect(400, 400)],
          children: [
            node('plain', { ...at(0, 100), parts: [...shown('star'), button(0, { _interactable: false })] }),
            node('toned', {
              ...at(50, 100),
              parts: [
                ...shown('star'),
                button(1, {
                  ...{ _hoverColor: colour(0, 255, 0), _pressedColor: colour(255, 255, 255, 100) },
                  ...{ _disabledColor: colour(1, 2, 3), _duration: 0.3 }
                })
              ]
            }),
            node('usual', { ...at(80, 100), parts: [...shown('star'), button(1)] }),
            node('swapped', {
              ...at(100, 100),
              parts: [...shown('star'), button(2, { _normalSprite: art('star'), _pressedSprite: art('leaf') })]
            }),
            node('pushed', {
              ...at(0, 0),
              parts: [rect(60, 60), button(3, { _zoomScale: 0.8, _target: face })],
              children: [face]
            }),
            // A script of the game is built on the button of the engine. The words of this one are all that is seen of it.
            node('own', {
              ...at(0, -100),
              parts: [
                rect(80, 50.4),
                label('Play'),
                Object.assign(button(3), { __type__: 'script:Loud', sound: ref('pop', 'cc.AudioClip') })
              ]
            }),
            node('tinted', { ...at(0, -150), parts: [...shown('star', { _color: colour(255, 0, 0) }), button()] }),
            node('off', { ...at(0, -180), parts: [...shown('star'), Object.assign(button(3), { _enabled: false })] })
          ]
        })
      )
    };
  await standsRight(t, write(files, { trace: true }), 'Keys');
  const made = write(files);
  assert.deepEqual(made.told, ['What a button is tinted with has to be solid here: `Keys/toned`']);
  has(made.skin('Keys').text, "export const LOUD = { sound: 'pop-sound' } as const;");
  has(
    made.code('Keys'),
    `  const plain = ui.button({
    in: root, centerX: 0, centerY: -100, width: 40, height: 30, enabled: false, skin: face('star')
  });
`,
    '  press(frame, toned, { colors: { over: 0x00ff00, disabled: 0x010203 }, seconds: 0.3 });',
    '  press(frame, usual, { colors: {} });',
    "  press(frame, swapped, { pictures: { up: 'star', down: 'leaf' } });",
    `  const pushed = ui.button({ in: root, centerX: 0, centerY: 0, width: 60, height: 60, skin: face() });
  const face2 = picture(ui, { in: pushed, centerX: 0, centerY: 0, picture: 'panel' });
  press(frame, pushed, { scale: 0.8, target: face2 });
`,
    `  label(ui, { in: own, centerX: 0, centerY: 0, text: 'Play' });
  press(frame, own, { scale: 1.2 });
`,
    "skin: face('star', { tint: 0xff0000 })",
    // One that is switched off is a picture.
    "  picture(ui, { in: root, centerX: 0, centerY: 180, picture: 'star' });",
    '  return { plain, toned, usual, swapped, pushed, own, tinted };'
  );
});

test('a finger makes a button larger around its middle, and changes what the button shows', async t => {
  const key = (name, across, up, more) =>
      node(name, { ...at(across, up), parts: [...shown('star'), button(3)], ...more }),
    mark = node('mark', { parts: shown('leaf') }),
    pictures = { _normalSprite: art('star'), _pressedSprite: art('panel') },
    made = write({
      'assets/Tab.prefab': prefab(node('Tab', { parts: [rect(60, 60, 0.5, 0), sprite('panel'), button(3)] })),
      'assets/Dock.prefab': prefab(
        node('Dock', {
          parts: [rect(400, 400), stretched()],
          children: [
            node('odd', {
              ...at(100, 100.5),
              parts: [rect(33, 20), sprite('star', { _sizeMode: 0 }), button(3)]
            }),
            node('row', {
              parts: [rect(150, 40), layout(1, { _spacingX: 10 })],
              children: [
                key('left', -55, 0),
                key('high', -5, 12),
                key('low', 45, -3),
                key('gone', 0, 0, { _active: false })
              ]
            }),
            node('play', {
              ...at(0, 100),
              parts: [rect(80, 50.4), label('Play'), button(1, { _normalColor: colour(1, 2, 3), _pressedColor: WHITE })]
            }),
            node('sound', {
              ...at(0, -100),
              parts: [
                ...shown('star'),
                Object.assign(button(2, { ...pictures, _isChecked: true, _checkMark: mark._components[1] }), {
                  ...{ __type__: 'cc.Toggle', checkEvents: [] }
                })
              ],
              children: [mark]
            })
          ]
        })
      )
    });
  has(
    made.code('Dock'),
    "  const high = ui.button({ in: row, anchor: [20, 3], width: 40, height: 30, skin: face('star') });",
    '  for (const one of [high, low]) one.anchorOffsetY = 15;',
    `  const playLabel = label(ui, { in: play, centerX: 0, centerY: 0, text: 'Play' });
  press(frame, play, { colors: { up: 0x010203 }, target: playLabel });
`,
    "  press(frame, sound, { pictures: { up: 'star', down: 'panel' } });"
  );
  const { view } = await show(t, made.skin('Dock')),
    { odd, left, high, low, play, sound } = view,
    /** How far the edges of a button are from the point where the middle of its node stood. */
    reachOf = (part, x, y) => () => {
      const [[left, top], , , [right, bottom]] = cornersIn(view, part);
      return [x - left, y - top, right - x, bottom - y];
    };
  for (const [part, x, y, atRest] of [
    [odd, 300, 99.5, [16.5, 10, 16.5, 10]],
    [left, 145, 200, [20, 15, 20, 15]],
    [high, 195, 188, [20, 15, 20, 15]],
    [low, 245, 203, [20, 15, 20, 15]]
  ])
    assertNear(await underFinger(part, reachOf(part, x, y)), [atRest, atRest.map(one => one * 1.2), atRest], 'reach');
  const tab = (await show(t, made.skin('Tab'))).view.button,
    topOf = () => tab.localToGlobal(0, 0).y - tab.parent.localToGlobal(0, 0).y;
  // This one stands on its lower edge.
  assertNear([await underFinger(tab, topOf)], [[0, -12, 0]], 'top');
  const words = play.getChildAt(1);
  assert.deepEqual(await underFinger(play, () => words.color), [0x010203, 0xffffff, 0x010203]);
  assert.deepEqual(await underFinger(sound, () => [sound.parts.icon.picture, sound.isOn]), [
    ['star', true],
    ['panel', true],
    ['star', false]
  ]);
});

test('switches: one by itself, and several of which one is on', async t => {
  const mark = more => node('mark', { ...at(2, 0), parts: shown('leaf'), ...more }),
    toggle = (checkMark, more) =>
      Object.assign(button(0, { _isChecked: true, _checkMark: checkMark.component, checkEvents: [], ...more }), {
        __type__: 'cc.Toggle'
      }),
    one = (name, more, place, _name = 'mark') => {
      const inner = mark({ _name, ...(more?._isChecked === false && { _active: false }) });
      return node(name, {
        ...place,
        parts: [...shown('star'), toggle({ component: inner._components[1] }, more)],
        children: [inner, node('words', { ...at(50, 0), parts: [rect(40, 50.4), label('on')] })]
      });
    },
    sound = one('sound', {}, at(0, 100)),
    first = one('first', { _isChecked: false }, at(-60, 0)),
    second = one('second', {}, at(60, 0)),
    files = {
      'assets/Settings.prefab': prefab(
        node('Settings', {
          parts: [rect(400, 400), script('Settings', { sound: sound._components[2], marks: [mark] })],
          children: [
            sound,
            node('tabs', {
              ...at(0, 0),
              parts: [rect(300, 40), part('cc.ToggleContainer', { _allowSwitchOff: true, checkEvents: [] })],
              children: [first, second]
            })
          ]
        })
      )
    };
  await standsRight(t, write(files, { trace: true }), 'Settings');
  const made = write(files),
    { view } = await show(t, made.skin('Settings'));
  assert.deepEqual(made.told, [
    'All switches of a group can be off in the original, and one is always on here: `Settings/tabs/first`, `Settings/tabs/second`'
  ]);
  has(
    made.code('Settings'),
    `  const sound = ui.toggle({
    in: root, centerX: 0, centerY: -100, width: 40, height: 30, on: true,
    skin: (ui, root) => {
      const soundSprite = picture(ui, { in: root, width: '100%', height: '100%', picture: 'star' });
      const mark = picture(ui, { in: root, centerX: 2, centerY: 0, picture: 'leaf' });
      return { icon: soundSprite, show: (_state, isOn = false) => void (mark.visible = isOn) };
    }
  });
  label(ui, { in: sound, centerX: 50, centerY: 0, text: 'on' });
`,
    "width: 40, height: 30, group: 'Settings/tabs', value: 'first',",
    "width: 40, height: 30, group: 'Settings/tabs', value: 'second', on: true,",
    '  return { sound, first, second };'
  );
  assert.deepEqual(
    [view.sound, view.first, view.second].map(one => one.isOn),
    [true, false, true]
  );

  // One of a group is on when it comes up, whatever its switches say.
  const groups = { none: [false, false], both: [true, true] },
    tabs = Object.entries(groups).map(([name, all]) =>
      node(name, {
        parts: [rect(300, 40), part('cc.ToggleContainer', { _allowSwitchOff: false, checkEvents: [] })],
        // The name that the skin has for it is taken by a node as well.
        children: all.map((_isChecked, i) => one(`${name}${i}`, { _isChecked }, at(100 * i, 0), 'isOn'))
      })
    ),
    switches = tabs.flatMap(tab => tab._children),
    given = Object.fromEntries(switches.map(one => [one._name, one._components[2]])),
    top = node('Tabs', { parts: [rect(400, 400), script('Tabs', given)], children: tabs }),
    { view: shownTabs } = await show(t, write({ 'assets/Tabs.prefab': prefab(top) }).skin('Tabs'));
  assert.deepEqual(
    switches.map(one => [one._name, shownTabs[one._name].isOn]),
    Object.entries({ none0: true, none1: false, both0: true, both1: false })
  );
});

test('a slider, a progress bar and a field to type in', async t => {
  const handle = node('Handle', { ...at(-60, 0), parts: [...shown('star'), button(1)] }),
    upright = node('Handle', { ...at(0, 25), parts: shown('star') }),
    bar = node('Bar', { ...at(-100, 0), parts: [rect(50, 20, 0, 0.5), sprite('bar', { _type: 1, _sizeMode: 0 })] }),
    back = node('Bar', { ...at(100, 0), parts: [rect(50, 20, 1, 0.5), sprite('bar', { _type: 1, _sizeMode: 0 })] }),
    pie = node('Pie', {
      parts: [
        rect(60, 60),
        sprite('panel', { _type: 3, _fillType: 2, _fillCenter: vec2(0.5, 0.5), _fillStart: 0.25, _fillRange: -0.25 })
      ]
    }),
    sprited = one => one._components.find(part => part.__type__ === 'cc.Sprite'),
    slide = more =>
      part('cc.Slider', { slideEvents: [], _handle: sprited(handle), _direction: 0, _progress: 0.2, ...more }),
    progress = more =>
      part('cc.ProgressBar', {
        ...{ _barSprite: sprited(bar), _mode: 0, _totalLength: 200, _progress: 0.25, _reverse: false },
        ...more
      }),
    volume = node('volume', {
      ...at(0, 150),
      parts: [rect(200, 20), sprite('bar', { _sizeMode: 0 }), slide()],
      children: [handle]
    }),
    height = node('height', {
      ...at(180, 100),
      parts: [rect(20, 100), slide({ _handle: sprited(upright), _direction: 1, _progress: 0.75 })],
      children: [upright]
    }),
    health = node('health', {
      ...at(0, 50),
      parts: [rect(200, 20), sprite('bar', { _sizeMode: 0 }), progress()],
      children: [bar]
    }),
    mana = node('mana', {
      ...at(0, 0),
      parts: [rect(200, 20), progress({ _barSprite: sprited(back), _reverse: true })],
      children: [back]
    }),
    clock = node('clock', {
      ...at(0, -80),
      parts: [rect(60, 60), progress({ _barSprite: sprited(pie), _mode: 2, _totalLength: 1, _reverse: true })],
      children: [pie]
    }),
    /** A field, with the label of what is typed and that of what to type. */
    fieldOf = (name, y, words, more) => {
      const labels = Object.entries({ TEXT_LABEL: '', PLACEHOLDER_LABEL: words }).map(([one, text]) =>
        node(one, {
          ...at(-98, 20),
          _active: text !== '',
          parts: [
            rect(198, 40, 0, 1),
            label(text, {
              ...{ _fontSize: 20, _lineHeight: 25, _horizontalAlign: 0, _overflow: 1 },
              _color: text === '' ? colour(255, 255, 255) : colour(187, 187, 187)
            })
          ]
        })
      );
      return node(name, {
        ...at(0, y),
        parts: [
          rect(200, 40),
          sprite('panel', { _type: 1, _sizeMode: 0 }),
          part('cc.EditBox', {
            ...{ editingDidBegan: [], textChanged: [], editingDidEnded: [], editingReturn: [] },
            ...{ _textLabel: labels[0]._components[1], _placeholderLabel: labels[1]._components[1] },
            ...{ _returnType: 1, _useOriginalSize: true, _tabIndex: 0, _backgroundImage: art('panel'), ...more }
          })
        ],
        children: labels
      });
    },
    field = fieldOf('name', -150, 'Your name', { _string: 'Ann', _inputFlag: 0, _inputMode: 6, _maxLength: 8 }),
    notes = fieldOf('notes', 180, 'Notes', { _string: '', _inputFlag: 3, _inputMode: 0, _maxLength: -1 }),
    partIn = (one, type) => one._components.find(part => part.__type__ === `cc.${type}`),
    files = {
      'assets/Form.prefab': prefab(
        node('Form', {
          parts: [
            rect(400, 400),
            script('Form', {
              ...{ volume: partIn(volume, 'Slider'), health: partIn(health, 'ProgressBar') },
              ...{ mana: partIn(mana, 'ProgressBar'), clock: partIn(clock, 'ProgressBar') },
              ...{ field: partIn(field, 'EditBox') }
            })
          ],
          children: [volume, height, health, mana, clock, field, notes]
        })
      )
    };
  const made = write(files),
    { view, parts } = await standsRight(t, write(files, { trace: true }), 'Form');
  await show(t, made.skin('Form'));
  assert.deepEqual(made.told, [
    'The thumb of a slider looks the same under a finger: `Form/volume/Handle`',
    'What is typed here is not made capital by itself: `Form/notes`'
  ]);
  has(
    made.code('Form'),
    // The middle of the thumb goes from end to end, so the track is longer by half a thumb on both sides.
    `  const volume = ui.slider({
    in: root, centerX: 0, centerY: -150, width: 200, height: 20, max: 1, value: 0.2, seconds: 0,
    skin: (ui, root) => {
      picture(ui, { in: root, width: '100%', height: '100%', picture: 'bar' });
      const track = ui.box({ in: root, left: -20, right: -20, height: '100%' });
      const handle = picture(ui, { in: root, picture: 'star', centerY: 0 });
      return { track, thumb: handle };
    }
  });
`,
    'width: 20, height: 100, vertical: true, max: 1, value: 0.75, seconds: 0,',
    `  const field = ui.field({
    in: name, left: 2, right: 0, top: 0, bottom: 0, size: 20, verticalAlign: 'middle', text: 'Ann',
    prompt: 'Your name', promptColor: 0xbbbbbb, maxLength: 8, password: true, enterKeyHint: 'done'
  });
`,
    "size: 20, prompt: 'Notes', promptColor: 0xbbbbbb, lines: true,",
    `  return {
    volume,
    health: (share: number) => void (bar.set({ width: 200 * Math.max(0, Math.min(1, share)) })),
    mana: (share: number) => void (bar2.set({ width: 200 * Math.max(0, Math.min(1, share)) })),
    clock: (share: number) => void (pie.fillRange = -Math.max(0, Math.min(1, share))),
    field, height, notesField
  };
`
  );
  view.health(0.5);
  view.mana(2);
  view.clock(0.75);
  await flush();
  const edges = way => cornersIn(view, parts[`Form/${way}`]).map(([x]) => x);
  assert.deepEqual(edges('health/Bar'), [100, 200, 100, 200]);
  assert.deepEqual(edges('mana/Bar'), [100, 300, 100, 300]);
  assert.equal(parts['Form/clock/Pie'].fillRange, -0.75);
});

test('what scrolls holds what is in it, and what turns pages does as well', async t => {
  const item = (name, y) => node(name, { ...at(0, y), parts: shown('panel') }),
    content = node('content', {
      ...at(0, 100),
      parts: [rect(200, 384, 0.5, 1), layout(2, { _resizeMode: 1, _spacingY: 21 })],
      children: [item('one', -30), item('two', -111), item('three', -192), item('four', -273), item('five', -354)]
    }),
    scroller = part('cc.ScrollView', {
      ...{ bounceDuration: 0.5, brake: 0.75, elastic: true, inertia: true, horizontal: false, vertical: true },
      ...{ cancelInnerEvents: true, scrollEvents: [], _content: content, _horizontalScrollBar: null }
    }),
    handle = node('bar', { ...at(0, 40), parts: [rect(6, 80), sprite('bar', { _sizeMode: 0 })] }),
    list = node('list', {
      ...at(-100, 0),
      parts: [rect(200, 200), sprite('panel', { _type: 1, _sizeMode: 0 }), scroller],
      children: [
        node('scrollBar', {
          ...at(95, 0),
          parts: [
            rect(6, 200),
            part('cc.ScrollBar', {
              ...{ _scrollView: scroller, _handle: handle._components[1], _direction: 1, _enableAutoHide: true },
              _autoHideTime: 0.5
            })
          ],
          children: [handle]
        }),
        node('view', {
          parts: [
            rect(200, 200),
            part('cc.Mask', { _type: 0, _inverted: false, _segments: 64, _alphaThreshold: 0.1 }),
            part('cc.Graphics')
          ],
          children: [content]
        })
      ]
    }),
    pages = node('pages', { ...at(100, 0), parts: [rect(200, 200)] }),
    sheets = node('content', {
      ...at(-100, 0),
      parts: [rect(400, 200, 0, 0.5), layout(1, { _resizeMode: 1 })],
      children: [
        node('first', { ...at(100, 0), parts: [rect(200, 200)], children: [node('in', { parts: shown('star') })] }),
        node('second', { ...at(300, 0), parts: [rect(200, 200)] })
      ]
    });
  Object.assign(pages, {
    _children: [
      node('view', { parts: [rect(200, 200), part('cc.Mask', { _type: 0, _inverted: false })], children: [sheets] })
    ]
  });
  pages._components.push(
    Object.assign(
      part('cc.PageView', {
        ...{ bounceDuration: 1, brake: 0.3, elastic: false, inertia: true, horizontal: true, vertical: true },
        ...{ cancelInnerEvents: false, scrollEvents: [], _content: sheets },
        ...{ autoPageTurningThreshold: 100, pageTurningSpeed: 0.2, pageEvents: [], _sizeMode: 0, _direction: 0 },
        ...{ _scrollThreshold: 0.5, _pageTurningEventTiming: 0.1, _indicator: null }
      }),
      { node: pages }
    )
  );
  const files = {
    'assets/Shelf.prefab': prefab(
      node('Shelf', {
        parts: [rect(400, 200), script('Shelf', { list: scroller, content, pages: pages._components.at(-1) })],
        children: [list, pages]
      })
    )
  };
  const made = write(files);
  assert.deepEqual(made.told, []);
  await show(t, made.skin('Shelf'));
  const { view, parts } = await standsRight(t, write(files, { trace: true }), 'Shelf'),
    { frame } = await load('src/app/frame.ts');
  frame.step(1 / 60);
  view.list.scrollTo({ y: 92 });
  view.pages.turnTo(1, 0);
  await flush();
  assert.deepEqual([view.list.scrollY, view.list.maxY, view.pages.scrollX, view.pages.page], [92, 184, 200, 1]);
  // The handle is in the middle of its strip, and as much of that as can be seen of the list.
  const [[, top], , , [, bottom]] = cornersIn(view, parts['Shelf/list/scrollBar/bar']);
  assertNear([top, bottom], [100 - 200 / 3.84, 100 + 200 / 3.84], 'the ends of the handle');
  has(
    made.code('Shelf'),
    `  const view = scroll(ui, frame, {
    in: list, width: '100%', height: '100%', horizontal: false, brake: 0.75, bounceSeconds: 0.5
  });
  const content = ui.box({ in: view.content, centerX: 0, width: 200, layout: 'column', align: 'center', gap: 21 });
  for (let i = 0; i < 5; i++) picture(ui, { in: content, picture: 'panel' });
`,
    `  const view2 = pages(ui, frame, {
    in: pages2, width: '100%', height: '100%', brake: 0.3, seconds: 0.2, bounce: false, takes: false
  });
  const content2 = ui.box({ in: view2.content, centerY: 0, height: 200, layout: 'row', align: 'center' });
`,
    `  scrollBar(view, bar, { vertical: true, hideSeconds: 0.5 });
  return { list: view, content, pages: view2, second };
`
  );
});

test('masks, particles and what has to be made anew', async t => {
  const cut = (name, x, more, parts = []) =>
      node(name, {
        ...at(x, 0),
        parts: [
          rect(60, 60),
          part('cc.Mask', { _type: 0, _inverted: false, _segments: 64, _alphaThreshold: 0.1, ...more }),
          ...parts
        ],
        children: [node('in', { parts: shown('star') })]
      }),
    glow = part('cc.ParticleSystem2D', {
      ...{ _custom: true, _spriteFrame: art('star'), _file: null, _srcBlendFactor: 2, _dstBlendFactor: 1 },
      ...{ duration: -1, emissionRate: 10, life: 2, lifeVar: 0 },
      ...{ _totalParticles: 150, _startColor: colour(255, 200, 0), _startColorVar: colour(0, 0, 0, 0) },
      ...{ posVar: vec2(30, 0), playOnLoad: true }
    }),
    files = {
      'assets/Yard.prefab': prefab(
        node('Yard', {
          parts: [rect(600, 600)],
          children: [
            cut('square', -200),
            cut('round', -100, { _type: 1, _segments: 32 }),
            cut('shaped', 0, { _type: 3, _alphaThreshold: 0.3, _inverted: true }, [sprite('star')]),
            cut('hole', 0, { _inverted: true }),
            cut('drawn', 100, { _type: 2 }, [part('cc.Graphics')]),
            node('glow', { ...at(200, 0), parts: [rect(0, 0), glow] }),
            node('hero', {
              ...at(0, 200),
              parts: [
                rect(100, 200, 0.5, 0),
                part('sp.Skeleton', {
                  ...{ _skeletonData: ref('hero', 'sp.SkeletonData'), defaultSkin: 'red', defaultAnimation: 'walk' },
                  ...{ loop: true, _timeScale: 1 }
                })
              ]
            }),
            node('map', {
              ...at(0, -100),
              parts: [rect(300, 200), part('cc.TiledMap', { _tmxFile: ref('level', 'cc.TiledMapAsset') })]
            }),
            node('odd', { ...at(0, -200), parts: [rect(10, 10), part('cc.Billboard')] })
          ]
        })
      )
    },
    made = write(files);
  await show(t, made.skin('Yard'));
  await standsRight(t, write(files, { trace: true }), 'Yard');
  assert.deepEqual(made.told, [
    'The shape that cuts out what it holds has to be made anew: `Yard/drawn`',
    'A Spine animation has to be made anew, and an empty box holds its place: `Yard/hero`',
    'A tiled map has to be made anew, and an empty box holds its place: `Yard/map`',
    'Nothing here does what a `cc.Billboard` does: `Yard/odd`'
  ]);
  has(
    made.skin('Yard').text,
    // What is filled in for those stands beside the function, for whoever makes them.
    `/** What the editor has for sp.Skeleton. */
export const SKELETON = {
  skeletonData: 'hero', defaultSkin: 'red', defaultAnimation: 'walk', loop: true, timeScale: 1
} as const;
`,
    '  const square = ui.box({ in: root, centerX: -200, centerY: 0, width: 60, height: 60, clip: true });',
    '  mask(round, { round: 32 });',
    // What the editor saves as the threshold has no effect in Cocos.
    "  mask(shaped, { picture: 'star', inverted: true });",
    '  mask(hole, { inverted: true });',
    `  particles(ui, frame, {
    in: root, centerX: 200, centerY: 0, picture: 'star', blend: 'add', life: 2, startColor: '#ffc800', posVar: [30, 0]
  });
  // A Spine animation stood here, and has to be made anew.
  const hero = ui.box({ in: root, centerX: 0, centerY: -300, width: 100, height: 200 });
`,
    '  return { hero, map, odd };'
  );
});

test('words look as they did: their rims, shadows, lines and marks', () => {
  const words = (name, y, text, more, [width, height] = [100, 50.4], others = []) =>
      node(name, { ...at(0, y), parts: [rect(width, height), label(text, more), ...others] }),
    rich = (name, y, text, more, [width, height]) =>
      node(name, {
        ...at(0, y),
        parts: [
          rect(width, height),
          part('cc.RichText', {
            ...{
              ...{ _lineHeight: 40, _string: text, _horizontalAlign: 0, _verticalAlign: 0, _fontSize: 40 },
              ...{ _fontColor: WHITE, _maxWidth: 0, _fontFamily: 'Arial', _font: null, _isSystemFontUsed: true },
              ...{ _userDefinedFont: null, _cacheMode: 0, _imageAtlas: null, _handleTouchEvent: true },
              ...more
            }
          })
        ]
      }),
    files = {
      'assets/Text.prefab': prefab(
        node('Text', {
          parts: [rect(600, 1000)],
          children: [
            words('plain', 400, "It's «50%» \\ off"),
            words('rim', 340, 'Rim', {
              _enableOutline: true,
              _outlineColor: colour(10, 20, 30, 128),
              _outlineWidth: 3
            }),
            words('old', 280, 'Old', { _isBold: true, _color: colour(255, 0, 0, 51) }, undefined, [
              part('cc.LabelOutline', { _color: colour(0, 0, 0), _width: 2 }),
              part('cc.LabelShadow', { _color: colour(0, 0, 0, 100), _offset: vec2(3, -4), _blur: 1 })
            ]),
            words(
              ...['two', 200, 'One\nand more'],
              { _horizontalAlign: 0, _verticalAlign: 2, _lineHeight: 0, _fontSize: 30 },
              [120, 67.8]
            ),
            words(
              'held',
              100,
              'Too much for it',
              { _overflow: 1, _enableWrapText: false, _verticalAlign: 0 },
              [100, 40]
            ),
            words('small', 50, 'Shrinks', { _overflow: 2 }, [100, 40]),
            words('long', 0, 'Goes on in the next line', { _overflow: 3, _horizontalAlign: 2 }, [200, 90.4]),
            words('letters', -100, 'abc', { _cacheMode: 2 }, [60, 40]),
            words('high', -150, 'def', { _cacheMode: 2, _verticalAlign: 0 }, [60, 40]),
            words('low', -150, 'ghi', { _cacheMode: 2, _verticalAlign: 2 }, [60, 40]),
            words('kept', -200, 'Own', { _font: ref('round', 'cc.TTFFont'), _isSystemFontUsed: false }),
            rich('marks', -250, '<b>Bold</b> and <color=#ff0000>red', {}, [300, 50.4]),
            rich(
              'wide',
              -350,
              'It has<br/>two lines',
              { _maxWidth: 200, _horizontalAlign: 1, _fontSize: 30, _lineHeight: 36 },
              [200, 81.36]
            ),
            words('none', -400, ''),
            words('lit', -440, 'Lit', { _srcBlendFactor: 1 }),
            words('glow', -470, 'Glow', { _dstBlendFactor: 1 })
          ]
        })
      )
    },
    made = write(files);
  assert.deepEqual(made.told, [
    'The original lights up the whole box of these words. Here only the words are seen: `Text/lit`',
    'Nothing here mixes words by the factors 2 1: `Text/glow`'
  ]);
  has(
    made.code('Text'),
    "  label(ui, { in: root, centerX: 0, centerY: -400, text: 'It\\'s «50%» \\\\ off' });",
    "text: 'Rim', stroke: 3, strokeColor: 0x0a141e, strokeAlpha: 128 / 255",
    `text: 'Old', color: 0xff0000, bold: true, stroke: 2,
    shadow: { color: 0x000000, alpha: 100 / 255, x: 3, y: 4, blur: 1 }, alpha: 51 / 255`,
    "text: 'One\\nand more', size: 30, lineHeight: 0, align: 'left',\n    verticalAlign: 'bottom'\n  });",
    `width: 100, height: 40, text: 'Too much for it', verticalAlign: 'top',
    overflow: 'clamp', wrap: false`,
    "width: 100, height: 40, text: 'Shrinks', overflow: 'shrink' });",
    "width: 200, text: 'Goes on in the next line', align: 'right', overflow: 'grow'",
    // The node is lower where the engine keeps letters by themselves: they stand in its middle, begin with it, or end below it.
    "  label(ui, { in: root, centerX: 0, centerY: 100, text: 'abc' });",
    "  label(ui, { in: root, centerX: 0, centerY: 155.2, text: 'def', verticalAlign: 'top' });",
    "  label(ui, { in: root, centerX: 0, centerY: 149.8, text: 'ghi', verticalAlign: 'bottom' });",
    // A font that is a file is loaded under the name of its slot.
    "text: 'Own', fontFamily: 'round-font' });",
    "  rich(ui, { in: root, centerX: 0, centerY: 250, text: '<b>Bold</b> and <color=#ff0000>red' });",
    `width: 200, text: 'It has<br/>two lines', size: 30, lineHeight: 36,
    align: 'center'`
  );
});

test('letters of a bitmap font stand where the engine has them, however large they are and however they are held', () => {
  const digits = (name, place, more, held = [90, 30]) =>
      node(name, {
        ...place,
        parts: [
          rect(...held),
          label('x12', {
            ...{ _font: ref('digits', 'cc.BitmapFont'), _isSystemFontUsed: false, _fontSize: 16, _lineHeight: 30 },
            ...more
          })
        ]
      }),
    twice = { _lscale: vec3(2, 2, 1) },
    files = {
      'assets/Score.prefab': prefab(
        node('Score', {
          parts: [
            rect(600, 400),
            part('cc.Animation', { playOnLoad: false, _clips: [ref('hit', 'cc.AnimationClip')], _defaultClip: null })
          ],
          children: [
            digits('middle', at(0, 0), { _spacingX: 3 }),
            digits('corner', at(-200, 50, twice), { _verticalAlign: 2 }, [90, 30, 0, 1]),
            digits('gain', at(200, 100, twice), { _verticalAlign: 0 }, [90, 30, 1, 1]),
            digits('lines', at(0, -100), { _string: '1\n234', _horizontalAlign: 0 }, [90, 60])
          ]
        })
      )
    },
    // Letters in the project are 32 high in a line of 40, so these are drawn at half their size.
    fonts = { digits: { picture: 'digits', size: 32, data: 'info size=32\ncommon lineHeight=40 base=30' } },
    clips = {
      hit: {
        gain: {
          scaleX: [
            [0, 2],
            [60, 1]
          ]
        }
      }
    },
    made = write(files, { fonts, clips });
  assert.deepEqual(made.told, []);
  assert.deepEqual(made.skin('Score').fonts, ['digits']);
  // In the middle, Cocos has the letters and not the line of the font: these numbers are those of its engine 3.8.8.
  has(
    made.code('Score'),
    "ui.digits({ in: root, centerX: 0, centerY: 2, scale: 0.5, font: 'digits', text: 'x12', letterSpacing: 6 });",
    "ui.digits({ in: root, x: 100, centerY: -2, font: 'digits', text: 'x12' });",
    "const gain = ui.digits({ in: root, anchor: [180, 0], x: 500, y: 100, font: 'digits', text: 'x12' });",
    "ui.digits({ in: root, centerX: 0, centerY: 102, scale: 0.5, font: 'digits', text: '1\\n234', lineSpacing: 20 });"
  );
});

test('pictures: with their clear edges or without, in nine parts, in tiles, in part, and in other colours', async t => {
  const one = (name, x, y, look, place = {}) => node(name, { ...at(x, y), parts: [rect(60, 60), look], ...place }),
    kept = node('kept', { ...at(0, 200), parts: [rect(0, 0), sprite()] }),
    files = {
      'assets/Art.prefab': prefab(
        node('Art', {
          parts: [rect(600, 600), script('Art', { kept })],
          children: [
            node('cut', { ...at(-200, 200), parts: shown('leaf') }),
            node('whole', {
              ...at(-100, 200),
              parts: [rect(40, 40), sprite('leaf', { _isTrimmedMode: false, _sizeMode: 2 })]
            }),
            kept,
            one('nine', -200, 100, sprite('panel', { _type: 1, _sizeMode: 0 }), { _lscale: vec3(2, 2, 1) }),
            node('large', { ...at(-100, 100), parts: [rect(90, 90), sprite('panel', { _type: 1, _sizeMode: 0 })] }),
            node('plain', { ...at(0, 100), parts: [rect(90, 90), sprite('panel', { _sizeMode: 0 })] }),
            node('tiles', { ...at(100, 100), parts: [rect(120, 90), sprite('star', { _type: 2, _sizeMode: 0 })] }),
            one('part', -200, 0, sprite('panel', { _type: 3, _fillType: 1, _fillStart: 0, _fillRange: 0.4 })),
            one('none', -100, 0, sprite('panel', { _type: 3, _fillType: 0 })),
            one('gray', 0, 0, sprite('panel', { _useGrayscale: true, _color: colour(0, 128, 255, 102) }), {}),
            one('light', 100, 0, sprite('panel', { _dstBlendFactor: 1 })),
            one('dark', 200, 0, sprite('panel', { _srcBlendFactor: 7, _dstBlendFactor: 0 })),
            one('odd', -200, -100, sprite('panel', { _srcBlendFactor: 9, _dstBlendFactor: 9 })),
            one('own', -100, -100, sprite('panel', { _customMaterial: ref('wave', 'cc.Material') })),
            one('lost', 0, -100, sprite()),
            one('off', 100, -100, Object.assign(sprite('panel'), { _enabled: false })),
            one('under', 200, -100, Object.assign(sprite('panel'), { _enabled: false }), {
              _children: [node('on', { parts: shown('star') })]
            }),
            one('faint', -200, -200, sprite('panel'), {
              _components: [rect(60, 60), sprite('panel', { _color: colour(255, 255, 255, 51) }), faint(127.5)]
            }),
            one('clear', -100, -200, sprite('panel'), { _components: [rect(60, 60), sprite('panel'), faint(0)] })
          ]
        })
      )
    },
    made = write(files);
  await standsRight(t, write(files, { trace: true }), 'Art');
  assert.deepEqual(made.told, [
    'Nothing here mixes colours by the factors 9 9: `Art/odd`',
    'The material `wave` has to be made anew: `Art/own`'
  ]);
  assert.deepEqual(made.skin('Art').pictures, ['leaf', 'leaf-whole', 'panel', 'star']);
  assert.equal(
    made.code('Art'),
    `export function artSkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 600, height: 600 });
  picture(ui, { in: root, centerX: -200, centerY: -200, picture: 'leaf' });
  picture(ui, { in: root, centerX: -100, centerY: -200, picture: 'leaf-whole' });
  const kept = picture(ui, { in: root, centerX: 0, centerY: -200 });
  picture(ui, { in: root, centerX: -200, centerY: -100, scale: 2, picture: 'panel' });
  picture(ui, { in: root, centerX: -100, centerY: -100, width: 90, height: 90, picture: 'panel' });
  picture(ui, { in: root, centerX: 0, centerY: -100, width: 90, height: 90, picture: 'panel', slice: [0, 0, 0, 0] });
  picture(ui, { in: root, centerX: 100, centerY: -100, width: 120, height: 90, picture: 'star', fill: 'repeat' });
  picture(ui, { in: root, centerX: -200, centerY: 0, picture: 'panel', fill: 'up', fillRange: 0.4 });
  picture(ui, { in: root, centerX: -100, centerY: 0, picture: 'panel', fill: 'across', fillRange: 0 });
  picture(ui, { in: root, centerX: 0, centerY: 0, picture: 'panel', gray: true, tint: 0x0080ff, alpha: 102 / 255 });
  picture(ui, { in: root, centerX: 100, centerY: 0, picture: 'panel', blend: 'add' });
  picture(ui, { in: root, centerX: 200, centerY: 0, picture: 'panel', blend: 'multiply' });
  picture(ui, { in: root, centerX: -200, centerY: 100, picture: 'panel' });
  picture(ui, { in: root, centerX: -100, centerY: 100, picture: 'panel' });
  const lost = ui.box({ in: root, centerX: 0, centerY: 100, width: 60, height: 60 });
  picture(ui, { in: root, centerX: 100, centerY: 100, picture: 'panel', visible: false });
  const under = ui.box({ in: root, centerX: 200, centerY: 100, width: 60, height: 60 });
  picture(ui, { in: under, centerX: 0, centerY: 0, picture: 'star' });
  picture(ui, { in: root, centerX: -200, centerY: 200, picture: 'panel', alpha: 0.1 });
  picture(ui, { in: root, centerX: -100, centerY: 200, picture: 'panel', alpha: 0 });
  return { kept, lost };
}
`
  );
});

test('what is alike is written once, and lists come out in the order that the script has', async t => {
  const star = (i, more) => node(`star${i}`, { ...at(i * 50 - 150, 100), parts: shown('star'), ...more }),
    stars = [1, 2, 3, 4, 5].map(i => star(i)),
    prizes = [1, 2, 3].map(i => {
      const words = node('words', { ...at(0, -40), parts: [rect(40, 50.4), label(`x${i}`)] }),
        art = node('art', { ...at(0, 10), parts: [rect(60, 60), sprite('panel')] });
      return {
        art,
        words,
        all: node(`prize${i}`, {
          ...at(i * 90 - 180, -50 * i),
          parts: [rect(80, 100), button(3)],
          children: [art, words]
        })
      };
    }),
    // Of two that are alike, each is written out.
    pair = [1, 2].map(i => node(`pair${i}`, { ...at(i * 60, 200), parts: shown('leaf') })),
    single = node('single', { ...at(-200, 200), parts: shown('star') }),
    dots = [1, 2, 3].map(i => node(`dot${i}`, { ...at(i * 30, 250), parts: shown('leaf') })),
    files = {
      'assets/Prizes.prefab': prefab(
        node('Prizes', {
          parts: [
            rect(600, 600),
            script('Prizes', {
              ...{ stars: stars.toReversed(), labels: prizes.map(({ words }) => words._components[1]) },
              ...{ icons: prizes.map(({ art }) => art._components[1]), all: [single, ...prizes.map(one => one.all)] },
              // One of these has a use of its own.
              middle: dots[1]
            })
          ],
          children: [...stars, ...prizes.map(one => one.all), ...pair, single, ...dots]
        })
      )
    },
    made = write(files);
  await standsRight(t, write(files, { trace: true }), 'Prizes');
  assert.deepEqual(made.told, []);
  assert.equal(
    made.code('Prizes'),
    `export function prizesSkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 600, height: 600 });
  const stars = ([-100, -50, 0, 50, 100] as const).map(centerX =>
    picture(ui, { in: root, centerX, centerY: -100, picture: 'star' })
  );
  const labels = ([[-90, 50, 'x1'], [0, 100, 'x2'], [90, 150, 'x3']] as const).map(([centerX, centerY, text]) => {
    const prize = ui.button({ in: root, centerX, centerY, width: 80, height: 100, skin: face() });
    const art = picture(ui, { in: prize, centerX: 0, centerY: -10, picture: 'panel' });
    const words = label(ui, { in: prize, centerX: 0, centerY: 40, text });
    press(frame, prize, { scale: 1.2 });
    return { prize, art, words };
  });
  picture(ui, { in: root, centerX: 60, centerY: -200, picture: 'leaf' });
  picture(ui, { in: root, centerX: 120, centerY: -200, picture: 'leaf' });
  const single = picture(ui, { in: root, centerX: -200, centerY: -200, picture: 'star' });
  picture(ui, { in: root, centerX: 30, centerY: -250, picture: 'leaf' });
  const middle = picture(ui, { in: root, centerX: 60, centerY: -250, picture: 'leaf' });
  picture(ui, { in: root, centerX: 90, centerY: -250, picture: 'leaf' });
  return {
    stars: [...stars].reverse(),
    labels: labels.map(one => one.words),
    icons: labels.map(one => one.art),
    all: [single, ...labels.map(one => one.prize)],
    middle
  };
}
`
  );
  const { view } = await show(t, made.skin('Prizes'));
  assert.deepEqual(
    view.stars.map(one => one.x),
    [380, 330, 280, 230, 180]
  );
  assert.deepEqual(
    view.labels.map(one => one.text),
    ['x1', 'x2', 'x3']
  );
  assert.deepEqual(
    view.all.slice(1),
    view.icons.map(one => one.parent)
  );
});

test('what was filled in for scripts stands beside the skin, under the names that they have for it', async t => {
  const fighter = (name, across, power) =>
      node(name, {
        ...at(across, 0),
        parts: [...shown('star'), script('Fighter', { power, tone: colour(1, 2, 3, 4) })]
      }),
    [hero, foe] = [fighter('hero', 0, 3), fighter('foe', 100, 5)],
    title = node('title', { ...at(0, 50), parts: [rect(100, 50.4), label('Hi')] }),
    slot = i =>
      node(`slot${i}`, { ...at(i * 50, -50), parts: [rect(40, 40), script('Slot', { loud: true, size: 2 })] }),
    files = {
      'assets/Field.prefab': prefab(
        node('Field', {
          parts: [
            rect(400, 400),
            script('Field', {
              ...{ hero, speed: 0.1 + 0.2, title: title._components[1], names: ['a', "b's"], empty: null, nothing: [] },
              ...{ self: true },
              ...{
                sound: ref('pop', 'cc.AudioClip'),
                enemy: ref('Enemy', 'cc.Prefab'),
                way: ref('walk', 'cc.AnimationClip')
              },
              ...{
                steps: [{ __type__: 'Step', at: vec2(1, 2), icon: art('leaf') }],
                fighter: hero._components[2],
                table: ref('table', 'cc.JsonAsset')
              }
            }),
            // What two scripts call the same is given back to each.
            script('Judge', { title: foe })
          ],
          children: [hero, foe, title, slot(1), slot(2), slot(3)]
        })
      ),
      'assets/Enemy.prefab': prefab(node('Enemy', { parts: shown('star') }))
    },
    made = write(files, {
      clips: {
        walk: {
          '': {
            x: [
              [0, 0],
              [60, 10]
            ]
          }
        }
      }
    });
  assert.deepEqual(made.told, [
    'All 3 parts of `Slot` have the same filled in, and the skins do not repeat it: { loud: true, size: 2 }'
  ]);
  has(
    made.skin('Field').text,
    `import { enemySkin } from './Enemy.ts';
import { label } from '../kit/label.ts';
import { picture } from '../kit/picture.ts';
import { walk } from '../data/clips/walk.ts';

/** What the editor has for Field. */
export const FIELD = {
  speed: 0.3, names: ['a', 'b\\'s'], self: true, sound: 'pop-sound', enemy: enemySkin, way: walk,
  steps: [{ at: [1, 2], icon: 'leaf' }], table: 'table'
} as const;

/** What the editor has for Fighter. */
export const FIGHTER = { hero: { power: 3, tone: '#01020304' }, foe: { power: 5, tone: '#01020304' } } as const;

/**
 * Script: Field, assets/Field.ts.
 * Script: Judge, assets/Judge.ts.
 * Script: Fighter, assets/Fighter.ts.
 */
`,
    '  return { hero, title, fighter: hero, title2, slot1, slot2, slot3 };'
  );
  const { view } = await show(t, made.skin('Field'));
  assert.equal(view.fighter, view.hero);
});

test('what plays animations has the parts for them, and says how to play each', async t => {
  const plays = (ids, playOnLoad = false) =>
      part('cc.Animation', {
        ...{
          playOnLoad,
          _clips: ids.map(id => ref(id, 'cc.AnimationClip')),
          _defaultClip: ref(ids[0], 'cc.AnimationClip')
        }
      }),
    light = () => node('light', { ...at(0, 20), parts: shown('leaf') }),
    wing = (name, across) => node(name, { ...at(across, 0), parts: shown('leaf') }),
    lamp = (name, place, playOnLoad) =>
      node(name, { ...place, parts: [...shown('star'), plays(['spin'], playOnLoad)], children: [light()] }),
    [hall, ...others] = [lamp('hall', at(-100, 0), true), ...[1, 2, 3].map(i => lamp(`lamp${i}`, at(0, -50 * i)))],
    door = node('door', {
      ...at(100, 0),
      parts: [...shown('panel'), plays(['swing', 'close'])],
      children: [wing('left', -20), wing('right', 20)]
    }),
    files = {
      'assets/House.prefab': prefab(
        node('House', {
          parts: [rect(400, 400), script('House', { door: door._components[2], hall })],
          children: [hall, door, ...others]
        })
      ),
      'assets/Bell.prefab': prefab(node('Bell', { parts: [...shown('star'), plays(['ring', 'swing'], true)] })),
      'assets/Bird.prefab': prefab(node('Bird', { parts: [...shown('star'), plays(['fly'])] })),
      'assets/Door.prefab': prefab(node('Door', { parts: [...shown('star'), button(), plays(['fly', 'ring'])] }))
    },
    clips = {
      spin: {
        '': {
          rotation: [
            [0, 0],
            [60, 360]
          ]
        },
        light: {
          alpha: [
            [0, 1],
            [60, 0]
          ]
        }
      },
      swing: {
        left: {
          x: [
            [0, -20],
            [60, -40]
          ]
        },
        right: {
          x: [
            [0, 20],
            [60, 40]
          ]
        }
      },
      close: {
        left: {
          x: [
            [0, -40],
            [60, -20]
          ]
        },
        'lost/one': {
          x: [
            [0, 40],
            [60, 20]
          ]
        }
      },
      ring: {
        '': {
          rotation: [
            [0, 0],
            [60, 20]
          ]
        }
      },
      fly: {
        '': {
          alpha: [[0, 0.5]],
          picture: [
            [0, 'star'],
            [30, 'leaf']
          ]
        }
      }
    },
    made = write(files, { clips });
  await standsRight(t, write(files, { clips, trace: true }), 'House');
  assert.deepEqual(made.told, []);
  has(
    made.code('House'),
    `  const hallParts = { '': hall, light };
  frame.add({ start: () => playClip(clips, spin, hallParts) }, hall);
  const doorParts = { '': door, left, right, 'lost/one': undefined };
  return {
    door: {
      swing: (options?: ClipOptions) => playClip(clips, swing, doorParts, options),
      close: (options?: ClipOptions) => playClip(clips, close, doorParts, options)
    },
    hall,
    spin: (options?: ClipOptions) => playClip(clips, spin, { '': lamps[0]!.lamp, light: lamps[0]?.light2 }, options),
`
  );
  // What plays when it is first seen is told by the box of a prefab as well: it may play again.
  has(
    made.code('Bell'),
    '  frame.add({ start: () => playClip(clips, ring, parts) }, root);',
    '    ring: (options?: ClipOptions) => playClip(clips, ring, parts, options),'
  );
  const { frame } = await load('src/app/frame.ts');
  // Where a clip changes the picture of something that is a box here, that is told apart from the box, which moves.
  for (const [name, look, ...code] of [
    [
      'Bird',
      'birdSprite',
      "  return { fly: (options?: ClipOptions) => playClip(clips, fly, { '': [root, birdSprite] }, options) };"
    ],
    [
      'Door',
      'doorSprite',
      "  const button = ui.button({ in: root, width: '100%', height: '100%', skin: face() });",
      "  const parts = { '': [root, doorSprite] } as const;"
    ]
  ]) {
    has(made.code(name), ...code);
    const { view: flying, parts } = await show(t, write(files, { clips, trace: true }).skin(name)),
      picture = parts[`${name}|cc.Sprite`];
    flying.fly();
    for (const seconds of [1 / 60, 1 / 2]) frame.step(seconds);
    assert.deepEqual(
      [picture.picture, picture.alpha, flying.root.alpha, look in flying],
      ['leaf', 1, 0.5, false],
      name
    );
  }

  const { view } = await show(t, made.skin('House')),
    lamps = [2, 3].map(i => view.root.getChildAt(i));
  view.spin2();
  for (const seconds of [1 / 60, 1 / 4]) frame.step(seconds);
  // The one in the hall and the second of the others play, each around its middle.
  assert.deepEqual(
    [view.hall, ...lamps].map(one => one.rotation),
    [90, 0, 90]
  );
  assert.deepEqual(
    [view.hall, lamps[1]].map(one => [one.x, one.y]),
    [
      [100, 200],
      [200, 300]
    ]
  );
});

test('a prefab in another file is shown by its own skin, and what is different there is changed after that', async t => {
  /** What a script of the file names in a prefab that stands in it. */
  const reach = (source, property, to, id) => ({
      ...{ __type__: 'cc.TargetOverrideInfo', source, sourceInfo: null, propertyPath: [property] },
      ...{ target: to, targetInfo: target(id) }
    }),
    card = () => {
      const icon = node('icon', { ...at(0, 20), parts: shown('star') }),
        name = node('name', { ...at(0, -30), parts: [rect(80, 50.4), label('Card')] }),
        buy = node('buy', { ...at(0, -60), parts: [...shown('bar'), button(3)] }),
        top = node('Card', {
          parts: [...shown('panel'), script('Card', { icon: icon._components[1], price: 3, page: null })],
          children: [icon, name, buy]
        });
      buy._components[2].clickEvents = [tap(top, 'Card.onBuy')];
      return top;
    },
    named = (id, name, x, ...changes) =>
      nested('Card', id, {
        propertyOverrides: [change(['Card'], ['_name'], name), change(['Card'], ['_lpos'], vec3(x, 0)), ...changes]
      }),
    plain = named('one', 'plain', -150),
    rare = named(
      ...['two', 'rare', 0],
      change(['Card'], ['_lrot'], quat(90)),
      change(['Card'], ['_euler'], vec3(0, 0, 90)),
      change(['icon:Sprite'], ['_spriteFrame'], art('leaf')),
      change(['icon:UITransform'], ['_contentSize'], size(20, 10)),
      change(['name:Label'], ['_string'], 'Rare'),
      change(['name'], ['_lpos'], vec3(5, -30)),
      change(['Card:Card'], ['price'], 30)
    ),
    shop = script('Shop', { best: null, title: null }),
    more = named('three', 'more', 150, change(['Card:Card'], ['page'], shop));
  more._prefab.instance.mountedChildren = [hang(['buy'], node('hint', { ...at(0, -20), parts: shown('leaf') }))];
  const page = node('Shop', { parts: [rect(600, 400), shop], children: [plain, rare, more] });
  page._prefab.targetOverrides = [
    reach(shop, 'best', rare, ['Card:Card']),
    reach(shop, 'title', plain, ['name:Label'])
  ];
  const files = { 'assets/Shop.prefab': prefab(page), 'assets/Card.prefab': prefab(card()) },
    made = write(files);
  assert.deepEqual(made.told, []);
  has(
    made.skin('Shop').text,
    // What is not said here is as in the prefab.
    'export const CARD = { rare: { price: 30 } } as const;',
    `  const plain = ui.view(cardSkin, { in: root, centerX: -150, centerY: 0 });
  const best = ui.view(cardSkin, { in: root, centerX: 0, centerY: 0, rotation: -90 });
  best.icon.set({ picture: 'leaf' });
  best.name.set({ centerX: 5, text: 'Rare' });
  const more = ui.view(cardSkin, { in: root, centerX: 150, centerY: 0 });
  picture(ui, { in: more.buy, centerX: 0, centerY: 20, picture: 'leaf' });
  return { best, title: plain.name, more: { node: more, page: root }, plain };
`
  );
  // The prefab gives back what others have a use for.
  has(made.code('Card'), '  return { icon, buy, name };');
  const { view } = await show(t, made.skin('Shop')),
    {
      plain: first,
      best,
      more: { node: last }
    } = view;
  for (const [part, way] of [
    [first.name, 'plain/name'],
    [best.icon, 'rare/icon'],
    [best.name, 'rare/name'],
    [last.buy, 'more/buy'],
    [last.buy.getChildAt(1), 'more/buy/hint']
  ])
    assertNear(cornersIn(view, part), cornersOf(made.tree('Shop'), `Shop/${way}`), way);
});

test('a prefab in a prefab is reached through both, and one that has become another thing is written out', async t => {
  const card = node('Card', {
      ...{ _lscale: vec3(0.5, 0.5, 1) },
      parts: [rect(60, 60, 0, 0.5), sprite('panel'), faint(127.5)],
      children: [
        node('icon', { ...at(30, 10), parts: shown('star') }),
        node('words', { ...at(30, -10), parts: [rect(40, 50.4), label('No')] })
      ]
    }),
    named = (prefab, name, x, y, ...changes) =>
      nested(prefab, name, {
        propertyOverrides: [change([prefab], ['_name'], name), change([prefab], ['_lpos'], vec3(x, y)), ...changes]
      }),
    row = node('Row', {
      parts: [rect(200, 60), layout(1, { _spacingX: 10, _affectedByScale: true })],
      children: [
        node('first', { ...at(-80, 0), parts: shown('star') }),
        named('Card', 'card', -50, 0),
        node('last', { ...at(0, 0), _active: false, parts: shown('star') })
      ]
    }),
    [one, two, three] = [
      named('Row', 'one', 0, 100),
      named('Row', 'two', 0, 0, change(['Row:Layout'], ['_spacingX'], 40)),
      named(
        'Card',
        'three',
        0,
        -100,
        change(['Card'], ['_lscale'], vec3(1, 1, 1)),
        change(['Card:UIOpacity'], ['_opacity'], 255),
        change(['Card'], ['_active'], false)
      )
    ],
    page = script('Page', { icon: null }),
    top = node('Page', { parts: [rect(400, 400), page], children: [one, two, three] });
  top._prefab.targetOverrides = [
    {
      __type__: 'cc.TargetOverrideInfo',
      source: page,
      sourceInfo: null,
      propertyPath: ['icon'],
      target: one,
      targetInfo: target(['card', 'icon'])
    }
  ];
  const files = {
      'assets/Page.prefab': prefab(top),
      'assets/Row.prefab': prefab(row),
      'assets/Card.prefab': prefab(card)
    },
    made = write(files);
  assert.deepEqual(made.told, []);
  has(made.code('Row'), '  return { card, icon: card.icon };');
  has(
    made.code('Page'),
    `  const one2 = ui.view(rowSkin, { in: root, centerX: 0, centerY: -100 });
  const two = ui.box({
    in: root, centerX: 0, centerY: 0, width: 200, height: 60, layout: 'row', align: 'center', gap: 40
  });
  picture(ui, { in: two, picture: 'star' });
  const card = ui.view(cardSkin, { in: two });
  picture(ui, { in: two, picture: 'star', visible: false, collapse: true });
  const three = ui.view(cardSkin, { in: root, centerX: 30, centerY: 100, visible: false });
  three.root.set({ scale: 1, alpha: 1 });
  return { icon: one2.icon, one2, card, three };
`
  );
  const { view } = await show(t, made.skin('Page'));
  for (const [part, way] of [
    [view.icon, 'one/card/icon'],
    [view.three.icon, 'three/icon']
  ])
    assertNear(cornersIn(view, part), cornersOf(made.tree('Page'), `Page/${way}`), way);
});

// Break caught: what a skin of its own shows was moved and changed as if that were a part, and it is what the skin gives back.
test('the box of a prefab is moved and changed by its root', async t => {
  const card = node('Card', { parts: [rect(60, 60), faint(255)], children: [node('icon', { parts: shown('star') })] }),
    named = (prefab, name, x, ...changes) =>
      nested(prefab, name, {
        propertyOverrides: [change([prefab], ['_name'], name), change([prefab], ['_lpos'], vec3(x, 0)), ...changes]
      }),
    row = node('Row', {
      parts: [rect(200, 61), layout(1, { _spacingX: 10 }), script('Row', { length: 2 })],
      children: [named('Card', 'left', -70), named('Card', 'right', 0)]
    }),
    page = node('Page', {
      parts: [rect(400, 401)],
      children: [named('Row', 'row', 0, change(['left', 'Card:UIOpacity'], ['_opacity'], 51))]
    }),
    files = {
      'assets/Page.prefab': prefab(page),
      'assets/Row.prefab': prefab(row),
      'assets/Card.prefab': prefab(card)
    },
    made = write(files);
  assert.deepEqual(made.told, []);
  has(made.code('Row'), '  for (const one of [left.root, right.root]) one.anchorOffsetY = 0.5;');
  has(made.code('Page'), '  row.left.root.set({ alpha: 51 / 255 });');
  const { view } = await show(t, made.skin('Page'));
  assert.equal(view.row.left.root.alpha, 0.2);
  for (const [i, name] of ['left', 'right'].entries())
    assertNear(cornersIn(view, view.row.root.getChildAt(i)), cornersOf(made.tree('Page'), `Page/row/${name}`), name);
});

test('a scene is as large as its canvas, and what stands beside that goes by the lower left corner', async t => {
  const title = node('title', { ...at(0, 300), parts: [rect(200, 50.4), label('Hello'), widget(TOP, { _top: 100 })] }),
    canvas = node('Canvas', {
      ...at(360, 640),
      parts: [
        rect(720, 1280),
        part('cc.Canvas', { _cameraComponent: null, _alignCanvasWithScreen: true }),
        stretched(),
        script('Main', { title })
      ],
      children: [node('Camera', { ...at(0, 0, { _lpos: vec3(0, 0, 1000) }), parts: [part('cc.Camera')] }), title]
    }),
    files = {
      'assets/scenes/Main.scene': scene([
        canvas,
        node('Manager', { parts: [script('Manager', { level: 1 })] }),
        node('corner', { ...at(20, 30), parts: shown('star') })
      ])
    },
    made = write(files);
  assert.deepEqual(made.told, []);
  assert.deepEqual(Object.fromEntries(made.names), {
    'assets/scenes/Main.scene': { name: 'mainSkin', file: 'src/skins/scenes/Main' }
  });
  has(
    made.code('Main'),
    `  const title = label(ui, { in: root, centerX: 0, top: 100, text: 'Hello' });
  const manager = ui.box({ in: root, left: 0, bottom: 0, width: 0, height: 0 });
  picture(ui, { in: root, left: 0, bottom: 15, picture: 'star' });
`
  );
  const { view } = await show(t, made.skin('Main'), { width: 720, height: 1560 });
  assert.deepEqual([view.title.y, view.manager.y], [100, 1560]);
});

test('what the top of a prefab is besides a box fills that box', async t => {
  // It begins 30 above the box.
  const content = node('content', {
      ...at(-20, 130),
      parts: [rect(160, 300, 0.5, 1)],
      children: [node('item', { ...at(0, -50), parts: shown('star') })]
    }),
    area = part('cc.ScrollView', {
      ...{ bounceDuration: 1, brake: 0.5, elastic: true, inertia: true, horizontal: false, vertical: true },
      ...{ cancelInnerEvents: true, scrollEvents: [], _content: content }
    }),
    key = node('Key', {
      parts: [...shown('panel'), button(3), script('Key', { word: null })],
      children: [node('star', { ...at(0, 5), parts: shown('star') })]
    });
  key._components[2].clickEvents = [tap(key, 'Key.onTap', 'enter')];
  const thumb = node('Handle', { ...at(-50, 0), parts: shown('star') }),
    typed = node('TEXT_LABEL', { parts: [rect(196, 40), label('')] });
  const files = {
      'assets/Key.prefab': prefab(key),
      'assets/List.prefab': prefab(
        node('List', { parts: [rect(200, 200), widget(TOP | BOTTOM | LEFT | RIGHT), area], children: [content] })
      ),
      'assets/Volume.prefab': prefab(
        node('Volume', {
          parts: [
            rect(100, 20),
            sprite('bar', { _sizeMode: 0 }),
            part('cc.Slider', {
              ...{ slideEvents: [tap(thumb, 'Volume.onSlide')], _handle: thumb._components[1], _direction: 0 },
              ...{ _progress: 0 }
            })
          ],
          children: [thumb]
        })
      ),
      'assets/Input.prefab': prefab(
        node('Input', {
          parts: [
            rect(200, 40),
            part('cc.EditBox', {
              ...{ _textLabel: typed._components[1], _placeholderLabel: null, _returnType: 0, _string: '' },
              ...{ _inputFlag: 5, _inputMode: 6, _maxLength: -1 }
            })
          ],
          children: [typed]
        })
      ),
      'assets/Hole.prefab': prefab(
        node('Hole', {
          ...at(10, -20),
          parts: [rect(100, 100), part('cc.Mask', { _type: 0, _inverted: false }), part('cc.Graphics')],
          children: [node('star', { ...at(40, 0), parts: shown('star') })]
        })
      ),
      'assets/Line.prefab': prefab(
        node('Line', {
          parts: [rect(100, 30, 0, 0.5), layout(1, { _resizeMode: 1 }), widget(TOP | RIGHT, { _top: 10, _right: 20 })],
          children: [
            node('one', { ...at(20, 0), parts: shown('star') }),
            node('two', { ...at(60, 0), _active: false, parts: shown('star') })
          ]
        })
      )
    },
    made = write(files);
  assert.deepEqual(made.told, []);
  for (const [name, notes, ...lines] of [
    [
      ...['Key', "Script: Key, assets/Key.ts.\n * Taps: button → Key.onTap('enter')."],
      "  const button = ui.button({ in: root, width: '100%', height: '100%', skin: face('panel') });",
      '  return { button };'
    ],
    [
      ...['List', 'It fills what it is put in.'],
      "  const list = scroll(ui, frame, { in: root, width: '100%', height: '100%', horizontal: false });",
      '  list.scrollY = 30;',
      '  const content = ui.box({ in: list.content, centerX: -20, width: 160, height: 300 });',
      '  return { list };'
    ],
    ['Volume', 'Taps: slider.slideEvents → Volume.onSlide.', '  const slider = ui.slider({', '  return { slider };'],
    ['Input', undefined, '  const inputField = ui.field({\n    in: root, left: 2,', '  return { inputField };'],
    [
      ...['Hole', 'Unless code puts it elsewhere it stands at 10, 20 from the middle.'],
      "  const inside = ui.box({ in: root, width: '100%', height: '100%', clip: true });"
    ],
    [
      ...['Line', 'It is held by the edges of its box: { right: 20, top: 10 }.'],
      "  root.natural({ height: 30 });\n  root.place({ anchor: [0, 15] });\n  root.arrange({ layout: 'row', align: 'center' });"
    ]
  ]) {
    await show(t, made.skin(name));
    has(made.skin(name).text, `${notes ? `/**\n * ${notes}\n */\n` : '\n'}export function`, ...lines);
  }
});

test('a strict compiler has nothing to say about any of these skins', {
  skip: !fs.existsSync(path.join(root, 'packages/engine/dist/web/skin.d.ts')) && 'the engine is not built'
}, () => {
  const sources = {
    ...Object.fromEntries(fs.readdirSync(kit).map(name => [name, fs.readFileSync(path.join(kit, name), 'utf8')]))
  };
  for (const [name, text] of Object.entries(sources)) put(`typed/src/kit/${name}`, text);
  for (const [file, text] of written) put(`typed/${file}`, text);
  put('typed/src/app/frame.ts', fs.readFileSync(path.join(project, 'src/app/frame.ts'), 'utf8'));
  put(
    'typed/egret2d.d.ts',
    [...SINGLE_FILE_ENTRIES, ...STUDIO_ENTRIES].map(one => `export * from '${one}';\n`).join('')
  );
  const compilerOptions = {
    ...{ target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', lib: ['ES2022', 'DOM', 'DOM.Iterable'] },
    ...{ allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, types: [] },
    ...{ strict: true, noUncheckedIndexedAccess: true, noUnusedLocals: true, noUnusedParameters: true },
    ...{ erasableSyntaxOnly: true, verbatimModuleSyntax: true },
    paths: {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      '@egret/2d': ['./egret2d.d.ts']
    }
  };
  put('typed/tsconfig.json', JSON.stringify({ compilerOptions, include: ['src/skins/**/*'] }));
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(project, 'typed'), '--pretty', 'false'],
    { encoding: 'utf8' }
  );
  assert.equal(stderr, '');
  // What it says about the kit is for the tests of the kit, but where it cannot read that, it says nothing about the rest.
  assert.deepEqual(
    stdout.split('\n').filter(line => /\/src\/(?:skins|data)\/|error TS1\d{3}:/.test(line)),
    []
  );
});
